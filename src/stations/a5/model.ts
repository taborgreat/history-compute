/**
 * A5 · the teleprinter, start-stop and paper tape: the headless machine.
 *
 *   your office                                   the line                     the far office (closed at night)
 *   keyboard (QWERTY, the carried part) ─┐
 *   tape punch ← keys (LOCAL)            ├─ contacts in series in one neutral loop ─ far selector → page printer
 *   tape reader (transmitter-distributor)┘   (v3: through the telex exchange,      far answerback drum
 *   dial (v3) ── breaks the loop ──────────    joined when the dialled number is the far firm's)
 *   your selector → your page printer (a copy of everything on the loop)
 *
 * v1 sends Murray's code in lockstep from tape; v2 frames every character
 * start-stop (serialLink framing from src/core/serial.ts); v3 is the Model 15
 * on telex, dialled, at 50 baud. See common.ts.
 *
 * The message: the machine encodes (the keyboard's code bars), sends, carries
 * and prints it; tape holds it; on telex the dial and exchange route it; a
 * clerk at the far firm delivers it.
 */
import { combinationOf, encodeIta2, fiveUnitName, FiveUnitEncoder, unitString, type Unit } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { SerialRx, SerialTx } from '../../core/serial';
import { boolSignal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { hours, minutes, ms, sec, type Time } from '../../core/time';
import { createDial, type RotaryDial } from '../../parts/dial';
import { createKeyboard, teleprinterLayout, type Keyboard, type KeyDef } from '../../parts/keyboard';
import { PaperTape, TapePunch, TapeReader } from '../../parts/paper-tape';
import { charUs, configFor, FIRM_ANSWERBACK, FIRM_NUMBER, lineSpeed, TIMES, unitUs, versionOf, type A5Config, type A5Version } from './common';
import { CopyDesk } from './desk';
import { TelexExchange } from './exchange';
import { SyncReceiver, SyncTransmitter } from './lockstep';
import { buildLoop, type Loop } from './loop';
import { PagePrinter } from './printer';

export type LineMode = 'line' | 'local';

/** Another firm's telex to the far office, at an hour of the night (mission). */
export interface NightCall {
  /** Hours since midnight. */
  at: number;
  from: string;
  text: string;
}

export interface FarOffice {
  /** Telexes on the far roll: yours and any others that came in. */
  messages: { from: string; startedAt: Time; text: string }[];
  /** When your message had all printed there (null until then). */
  yoursPrintedAt: Time | null;
  /** Was anyone in the far office when it printed? */
  attendedWhenPrinted: boolean | null;
  /** When a clerk took it to the addressee (null until then). */
  deliveredAt: Time | null;
  /** When the far office opens and closes, hours of the day. */
  opens: number;
  closes: number;
}

export interface TeleprinterStats {
  /** Characters of the message sent and printed at the far end. */
  sent: number;
  printedFar: number;
  /** Line time for the message, µs, and the line's speed. */
  lineTime: Time | null;
  cpm: number;
  wpm: number;
  /** Rows of tape punched. */
  tapeRows: number;
  slips: number;
  /** Characters the far printer got wrong (v1 drift, a bad clock), against what was sent. */
  garbled: number;
}

export interface TeleprinterModel extends StationModel {
  readonly version: A5Version;
  readonly config: A5Config;
  readonly keyboard: Keyboard;
  readonly loop: Loop;
  /** Your printer (a copy of everything on the loop) and the far machine. */
  readonly mine: PagePrinter;
  readonly far: PagePrinter;
  /** The tape in your punch, the punch, and the reader. */
  readonly tape: PaperTape;
  readonly punch: TapePunch;
  readonly reader: TapeReader;
  /** Tapes torn off the punch, kept on the desk. */
  readonly tapes: PaperTape[];
  readonly dial: RotaryDial | null;
  readonly exchange: TelexExchange | null;
  readonly lineMode: LineMode;
  setLineMode(m: LineMode): void;
  punchOn: boolean;
  /** Tear the punched tape off (a fresh tape goes in) and return it. */
  tearOffTape(): PaperTape;
  /** Put a tape in the reader and send it (the line's full speed). Default: the tape in the punch. */
  sendTape(tape?: PaperTape): boolean;
  /** v3: CALL (take the line), dial, CLEAR. */
  call(): boolean;
  dialNumber(n: string): void;
  clearCall(): void;
  /** An operator types text at the keys, shifting as needed, at operator speed; done() when the last key is struck. `fresh`: begin with a shift (a tape to be sent later). */
  typeText(text: string, done?: () => void, fresh?: boolean): void;
  readonly operatorBusy: boolean;
  stopOperator(): void;
  /** A character typed on the computer's keyboard: the teleprinter keys for it, shifting first if needed. */
  keyIn(ch: string): boolean;
  /** The case your keyboard last set. */
  readonly keyCase: 'letters' | 'figures';
  /** The far receiver's clock error (fraction): start-stop absorbs a little; lockstep does not. */
  clockError: number;
  /** v1: put the far distributor back in phase with yours. */
  rephase(): void;
  /** The far selector cam: when it was released (a start unit), and one turn's time. */
  readonly cams: { mine: Time | null; far: Time | null; turnUs: Time; lockstep: boolean; epoch: Time };
  readonly farOffice: FarOffice;
  /** The answerback your printer printed last, and when. */
  readonly answerback: { text: string; at: Time | null };
  stats(): TeleprinterStats;
  /** The tape's rows as the far end will print them (for reading the tape by eye). */
  tapeText(t?: PaperTape): string;
  /** Mission: the far office's hours and the night's other telexes. */
  startNight(calls: NightCall[]): void;
  readonly changed: Emitter<void>;
}

/** The night's other traffic in the mission. */
export const NIGHT_CALLS: NightCall[] = [
  { at: 23.2, from: 'Schmidt & Co., Bremen', text: 'CANCEL ORDER 1142. LETTER FOLLOWS. SCHMIDT' },
  { at: 2.6, from: 'Nordbank, Kiel', text: 'PAYMENT RECEIVED WITH THANKS. NORDBANK' },
  { at: 5.9, from: 'Lloyd agents, Bremerhaven', text: 'SS HANSA DELAYED 24 HOURS BY FOG. LLOYD' },
];

/** Sorting one telex off the night's roll, by hand, µs (assumed). */
const SORT_EACH = minutes(2);
/** From the far printer to the addressee's desk in office hours, µs (assumed). */
const DAY_DELIVERY = minutes(10);

export function createTeleprinter(ctx: ModelContext): TeleprinterModel {
  const { sim, courier, wire, paper } = ctx;
  const version = versionOf(ctx.version);
  const config: A5Config = { ...configFor(version) };
  if (typeof ctx.params.clockError === 'number') config.clockError = ctx.params.clockError;
  if (typeof ctx.params.operatorWpm === 'number') config.operatorWpm = ctx.params.operatorWpm;
  const code = config.code;
  const fmt = config.format;
  const U = unitUs(fmt);
  const CH = charUs(config);
  const lockstep = config.framing === 'lockstep';
  const changed = new Emitter<void>();

  // ---- the loop, the two printers, the selectors ------------------------------------------------------------
  const loop = buildLoop(sim, config);
  const mine = new PagePrinter(sim, 'your printer', code);
  const far = new PagePrinter(sim, 'the far printer', code);
  if (config.exchange) far.motorOn = false; // unattended: started by an incoming call
  const keyboard = createKeyboard(sim, teleprinterLayout(code), { travel: ms(16) });
  const desk = new CopyDesk(courier, code);
  const cams = { mine: null as Time | null, far: null as Time | null, turnUs: CH, lockstep, epoch: 0 };

  // transmitters: each a contact in series in the loop
  const contact = (name: string, sw: { set(v: boolean): void }) => {
    const s = boolSignal(sim, name, true);
    s.on((c) => sw.set(c.value));
    return s;
  };
  const kbSig = contact('keyboard contact', loop.aKeyboard);
  const tdSig = contact('tape transmitter contact', loop.aTape);
  const bSig = contact('far transmitting contact', loop.bContact);
  const nightSig = contact('night caller', loop.night);
  const kbTx = lockstep ? null : new SerialTx(sim, fmt, kbSig);
  const tdTx = lockstep ? null : new SerialTx(sim, fmt, tdSig);
  const syncTx = lockstep ? new SyncTransmitter(sim, U, tdSig) : null;
  const bTx = new SerialTx(sim, lockstep ? { ...fmt, stopBits: 1.5 } : fmt, bSig);
  const nightTx = new SerialTx(sim, lockstep ? { ...fmt, stopBits: 1.5 } : fmt, nightSig);
  if (syncTx) cams.epoch = syncTx.epoch;

  // receivers
  let rxMine: SerialRx | null = null;
  let rxFar: SerialRx | null = null;
  let syncRx: SyncReceiver | null = null;
  if (lockstep) {
    syncRx = new SyncReceiver(sim, U, loop.bSelector.operated);
    syncRx.clockError = config.clockError;
    syncTx!.started.on(({ t }) => syncRx!.watch(t - CH, t + 2 * CH));
    syncRx.received.on(({ code: c, t }) => far.receive(c, t));
  } else {
    rxMine = new SerialRx(sim, fmt, loop.aSelector.operated);
    rxFar = new SerialRx(sim, fmt, loop.bSelector.operated);
    rxFar.clockError = config.clockError;
    rxMine.received.on(({ code: c, t }) => mine.receive(c, t));
    rxFar.received.on((r) => onFarChar(r.code, r.t, r.framingError, r.samples.filter((s) => s.kind === 'data').map((s) => s.v)));
    rxMine.sampled.on((s) => {
      if (s.kind === 'start') cams.mine = s.t - U / 2;
    });
    rxFar.sampled.on((s) => {
      if (s.kind === 'start') cams.far = s.t - U / 2;
      farSamples.mark(s.t - U * 0.12, s.t + U * 0.12, s.kind === 'stop' ? '▴' : '·', 0, s.kind === 'start' || s.kind === 'stop' ? '#c9a2ff' : '#6fd3ff');
    });
  }

  // ---- your tape: the punch and the reader -----------------------------------------------------------------
  let tape = new PaperTape(5, 'tape 1');
  const tapes: PaperTape[] = [];
  const punch = new TapePunch(sim, tape, { cycleUs: TIMES.punchCycle });
  punch.on = lockstep; // v1: the keyboard is a perforator; v2/v3: switched on for offline work
  const reader = new TapeReader(sim);
  /** For each tape row, whether it carries part of the message (rows punched by the operator from the message). */
  let lineMode: LineMode = 'line';

  // ---- Wire lens -----------------------------------------------------------------------------------------------
  wire.span = lockstep ? sec(2) : sec(2.5);
  const lineTrack = wire.track({ id: 'line', label: 'Line current at the far end', kind: 'digital', high: 'mark', low: 'space', color: '#ffb347' });
  lineTrack.bind(loop.bMark);
  const farSamples = wire.track({ id: 'selector', label: 'Far selector magnet (· where the cam samples)', kind: 'digital', high: 'pulled', low: 'released', color: '#6fd3ff' });
  farSamples.bind(loop.bSelector.operated);
  const mineTrack = wire.track({ id: 'mine', label: 'Your loop', kind: 'digital', high: 'mark', low: 'space', color: '#7ee081' });
  mineTrack.bind(loop.aMark);
  const exTrack = config.exchange ? wire.track({ id: 'exchange', label: 'Exchange line relay', kind: 'digital', high: 'made', low: 'broken', color: '#c9a2ff' }) : null;
  if (exTrack && loop.exRelay) exTrack.bind(loop.exRelay.operated);

  // the units and letters are marked on the loops they actually travel: yours always, the far line when it is joined
  const reachesFar = () => lineMode === 'line' && (!config.exchange || !!exchange?.connected);
  const tracksFor = (mine: boolean) => (mine ? (reachesFar() ? [mineTrack, lineTrack] : [mineTrack]) : reachesFar() ? [lineTrack, mineTrack] : [lineTrack]);
  const markUnits = (tx: SerialTx | null, mineSide: boolean) =>
    tx?.unit.on((u) => {
      const label = u.kind === 'start' ? 'S' : u.kind === 'stop' ? 'stop' : String(u.index + 1);
      for (const tr of tracksFor(mineSide)) tr.mark(u.t0, u.t1, label, 0, u.kind === 'data' ? (u.value ? '#ffb347' : '#50555c') : '#c9a2ff');
    });
  markUnits(kbTx, true);
  markUnits(tdTx, true);
  markUnits(bTx, false);
  markUnits(nightTx, false);
  syncTx?.unit.on((u) => {
    for (const tr of tracksFor(true)) tr.mark(u.t0, u.t1, String(u.index + 1), 0, u.value ? '#ffb347' : '#50555c');
  });
  const caseOn = new Map<object, 'letters' | 'figures'>();
  const markChar = (src: object, mineSide: boolean, c: number, t: Time) => {
    const k = caseOn.get(src) ?? 'letters';
    const name = fiveUnitName(code, c, k);
    if (c === code.ltrs) caseOn.set(src, 'letters');
    if (c === code.figs) caseOn.set(src, 'figures');
    for (const tr of tracksFor(mineSide)) tr.mark(t, t + CH, name === ' ' ? 'SP' : name, 1);
  };
  for (const [tx, mineSide] of [
    [kbTx, true],
    [tdTx, true],
    [bTx, false],
    [nightTx, false],
  ] as const)
    tx?.started.on(({ code: c, t }) => markChar(tx, mineSide, c, t));
  if (syncTx) syncTx.started.on(({ code: c, t }) => markChar(syncTx, true, c, t));

  // ---- Paper lens: one row per character the far machine selects -------------------------------------------------
  paper.define(lockstep ? 'Characters at the far distributor' : 'Characters at the far selector', [
    { key: 'start', label: lockstep ? 'Slip' : 'Start', hint: lockstep ? 'how far the far distributor’s sampling has slid off the middle of the units' : 'the start unit: the line went to space and released the cam', predict: false },
    { key: 'units', label: 'Units 1–5', hint: 'what the cam found in the middle of each unit: 1 mark (current), 0 space' },
    { key: 'stop', label: 'Stop', hint: 'the stop unit: the line back at mark' },
    { key: 'case', label: 'Case', hint: 'letters or figures, as the last shift left it' },
    { key: 'prints', label: 'Prints', hint: 'what the printer does with it' },
    { key: 'column', label: 'Column', hint: 'where the carriage stands afterwards' },
  ]);

  // ---- what the far end receives ---------------------------------------------------------------------------------
  const farOffice: FarOffice = { messages: [], yoursPrintedAt: null, attendedWhenPrinted: null, deliveredAt: null, opens: 8, closes: 18 };
  let farSource: 'you' | 'far' | 'night' = 'you';
  let farGot = '';
  let garbled = 0;
  const sentQueue: number[] = []; // what your machine has put on the line, for counting the far end's errors
  const onFarChar = (c: number, t: Time, framingError: boolean, units: boolean[]) => {
    farSource = !bTx.idle ? 'far' : !nightTx.idle ? 'night' : 'you';
    if (farSource === 'you' && far.motorOn) {
      const want = sentQueue.shift();
      if (want !== undefined && want !== c) garbled++;
    }
    const inCase = far.case;
    far.receive(c, t);
    const name = fiveUnitName(code, c, inCase);
    paper.row({
      start: lockstep ? (syncRx ? `${syncRx.slipAt(t).toFixed(2)} u` : '') : 'space',
      units: units.length ? units.map((v) => (v ? '1' : '0')).join('') : unitString(c),
      stop: lockstep ? '—' : framingError ? 'SPACE (error)' : 'mark',
      case: inCase,
      prints: far.motorOn ? name : '(motor stopped)',
      column: far.carriage.column + 1,
    });
  };
  if (lockstep) syncRx!.received.on(({ code: c, t, samples }) => onFarCharLockstep(c, t, samples.map((s) => s.v)));
  const onFarCharLockstep = (c: number, t: Time, units: boolean[]) => {
    // (far.receive already called by the receiver hook above for printing order; record the row and the errors)
    const want = c === 0 && sentQueue.length === 0 ? undefined : sentQueue.shift();
    if (want !== undefined && want !== c) garbled++;
    if (c === 0 && want === undefined) return; // blank between messages: nothing to note
    paper.row({
      start: `${syncRx!.slipAt(t).toFixed(2)} u`,
      units: units.map((v) => (v ? '1' : '0')).join(''),
      stop: '—',
      case: far.case,
      prints: fiveUnitName(code, c, far.case),
      column: far.carriage.column + 1,
    });
  };

  let lastYouPrint: Time | null = null;
  let doneCheck: EventHandle | null = null;
  far.printed.on((p) => {
    if (farSource !== 'you') return;
    const out = p.out === '\r' ? '' : p.out;
    if (out) {
      farGot += out;
      lastYouPrint = sim.now;
      courier.receive(out);
      courier.record('decode', 'machine', 'the far printer', farGot.replace(/\n/g, ' / ').slice(-200));
      // when the message has all gone and nothing more of yours comes, it has all printed
      sim.cancel(doneCheck);
      doneCheck = sim.after(2 * CH, checkPrinted, 'is it all printed?');
    }
    changed.emit();
  });
  const checkPrinted = () => {
    doneCheck = null;
    if (!courier.allSent || lastYouPrint === null || farOffice.yoursPrintedAt !== null) return;
    if (busySending()) {
      doneCheck = sim.after(2 * CH, checkPrinted, 'is it all printed?');
      return;
    }
    farOffice.yoursPrintedAt = lastYouPrint;
    const tod = sim.timeOfDay(lastYouPrint);
    farOffice.attendedWhenPrinted = tod === null ? true : tod >= farOffice.opens && tod < farOffice.closes;
    scheduleDelivery();
    changed.emit();
  };

  // ---- the far machine's answerback (v3) --------------------------------------------------------------------------
  const answerback = { text: '', at: null as Time | null };
  let abCapture: string | null = null;
  if (config.exchange) {
    far.wru.on(() => {
      if (!far.motorOn) return;
      sim.after(TIMES.answerbackTrip, () => {
        // the drum sends: CR LF, letters, the far firm's identification
        const units = encodeIta2(`\r\n${FIRM_ANSWERBACK}`);
        abCapture = '';
        bTx.sendAll(units.map((u) => combinationOf(u)));
      }, 'the answerback drum turns');
    });
    mine.printed.on((p) => {
      if (abCapture !== null && p.out && p.out !== '\r' && p.out !== '\n') abCapture += p.out;
    });
    // when the drum has sent its last character and your printer has printed it, the answerback is in
    bTx.sent.on(() => {
      // (`sent` fires before the transmitter takes the next character: an empty queue means this was the last)
      if (bTx.queue.length > 0 || abCapture === null) return;
      sim.after(TIMES.printDelay + ms(40), () => {
        if (abCapture === null) return;
        answerback.text = abCapture.trim();
        answerback.at = sim.now;
        abCapture = null;
        desk.followCase(far.case);
        changed.emit();
      }, 'the answerback has printed');
    });
  }

  // ---- your keyboard: its code bars set the transmitter (or the punch) ------------------------------------------------
  keyboard.lock = (key) => {
    if (key.code === undefined) return null;
    if (lockstep) return null; // a perforator: the punch takes keys as fast as they come
    return kbTx && !kbTx.idle ? 'locked: the transmitter is still sending the last character' : null;
  };
  keyboard.pressed.on(({ key, by }) => {
    if (by === 'hand') operator.stop();
    if (key.code === undefined) return;
    const c = key.code;
    if (punch.on) {
      punch.punch(c);
      tapeRowsPunched++;
    }
    if (lockstep) return; // Murray: the keyboard perforates; the tape is sent afterwards
    kbTx!.send(c);
  });
  let tapeRowsPunched = 0;
  const onLine = () => lineMode === 'line' && (!config.exchange || exchange!.connected);
  const goesOut = (c: number, how: string) => {
    if (!onLine()) return;
    sentQueue.push(c);
    if (sentQueue.length > 200) sentQueue.shift();
    const before = courier.message?.sent ?? 0;
    desk.sent(c);
    if ((courier.message?.sent ?? 0) > before) recordSending(how);
  };
  kbTx?.started.on(({ code: c }) => goesOut(c, 'the keyboard transmitter'));
  tdTx?.started.on(({ code: c }) => goesOut(c, 'the tape transmitter'));
  syncTx?.started.on(({ code: c }) => goesOut(c, 'the tape transmitter, in step'));

  // the tape reader feeds a transmitter
  let phaseOnFirstRow = false;
  const tdSend = (c: number) => {
    if (lockstep) {
      if (phaseOnFirstRow && c !== 0 && syncRx && syncTx) {
        phaseOnFirstRow = false;
        syncRx.rephase(syncTx.epoch);
        cams.epoch = syncRx.epoch;
      }
      syncTx!.send(c);
    } else tdTx!.send(c);
  };
  tdTx?.sent.on(() => reader.ready());
  syncTx?.sent.on(() => reader.ready());

  // ---- the message's trail -----------------------------------------------------------------------------------------
  let firstSentAt: Time | null = null;
  let lastSentAt: Time | null = null;
  const recordSending = (how: string) => {
    firstSentAt ??= sim.now;
    lastSentAt = sim.now;
    const form = desk.sentForm.replace(/\r/g, '').replace(/\n/g, ' / ').slice(-60);
    courier.record('encode', 'machine', 'the keyboard’s five code bars', `${code.name}: ${firstUnits()}`);
    courier.record('send', 'machine', how, lockstep ? '5 units a character, in lockstep' : `start + 5 units + stop, ${fmt.baud} baud`);
    courier.record(
      'carry',
      'machine',
      config.exchange ? 'the telex line, through the exchange' : 'the line',
      `${Math.round(config.lineAmps * 1000)} mA neutral loop: ${form}`,
    );
    if (config.exchange) courier.record('route', 'machine', 'the dial and the telex exchange', `dialled ${FIRM_NUMBER}, put through`);
    if (tapeRowsPunched > 0) courier.record('hold', 'machine', 'paper tape', `${tape.length + tapes.reduce((n, t) => n + t.length, 0)} rows of five-hole tape`);
    changed.emit();
  };
  const firstUnits = () => {
    const t = (courier.message?.text ?? '').slice(0, 4);
    return new FiveUnitEncoder(code, { shift: 'letters' })
      .encode(t)
      .map((u: Unit) => u.code)
      .join(' ');
  };
  const busySending = () => (kbTx ? !kbTx.idle : false) || (tdTx ? !tdTx.idle : false) || (syncTx ? !syncTx.idle : false) || reader.running || operator.busy;

  // ---- the far office: delivery by a clerk ----------------------------------------------------------------------------
  let deliveryAt: EventHandle | null = null;
  const scheduleDelivery = () => {
    if (deliveryAt || farOffice.deliveredAt !== null) return;
    const tod = sim.timeOfDay();
    let wait = DAY_DELIVERY;
    if (tod !== null && !(tod >= farOffice.opens && tod < farOffice.closes)) {
      // nobody there: the telex waits on the roll until the office opens, then is sorted from the night's pile
      const untilOpen = ((farOffice.opens - tod + 24) % 24) * hours(1);
      wait = untilOpen + SORT_EACH * Math.max(1, farOffice.messages.length + 1);
    }
    deliveryAt = sim.after(
      wait,
      () => {
        deliveryAt = null;
        farOffice.deliveredAt = sim.now;
        courier.record('deliver', 'person', 'a clerk at the far firm', `the telex, torn off the roll${farOffice.messages.length ? ` with ${farOffice.messages.length} other${farOffice.messages.length > 1 ? 's' : ''}` : ''}`);
        courier.record('understand', 'person', 'the firm', farGot.replace(/\n/g, ' ').trim());
        changed.emit();
      },
      'a clerk takes the telex to its reader',
    );
  };

  // ---- v3: the dial and the exchange ------------------------------------------------------------------------------------
  const dial = config.exchange ? createDial(sim) : null;
  dial?.contact.on((c) => loop.aDial.set(c.value));
  const exchange = config.exchange ? new TelexExchange(sim, loop) : null;
  let motorTimer: EventHandle | null = null;
  const farMotor = (on: boolean, delay: Time) => {
    sim.cancel(motorTimer);
    motorTimer = sim.after(delay, () => {
      motorTimer = null;
      far.motorOn = on;
      changed.emit();
    }, on ? 'the far motor starts' : 'the far motor stops');
  };
  exchange?.changed.on((s) => {
    if (s === 'connected') {
      farMotor(true, TIMES.motorStart);
      farOffice.messages.push({ from: 'you', startedAt: sim.now, text: '' });
    }
    if (s === 'idle') farMotor(false, TIMES.motorRunOn);
    changed.emit();
  });
  exchange?.digit.on((d) => exTrack?.mark(d.t - ms(350), d.t, String(d.digit), 1));

  // ---- the operator: a person at the keys ---------------------------------------------------------------------------------
  const operator = (() => {
    const queue: { key: string; then?: () => void }[] = [];
    let handle: EventHandle | null = null;
    let fast = false;
    const strokeUs = () => (fast ? ms(70) : 60e6 / (config.operatorWpm * 6));
    const o = {
      busy: false,
      /** Queue keys; `quick`: a person at the keys typing as fast as the keyboard lets them. */
      type(keys: { key: string; then?: () => void }[], quick = false) {
        fast = quick;
        queue.push(...keys);
        if (!handle) handle = sim.after(quick ? 0 : ms(300), step, 'the operator starts typing');
        o.busy = true;
      },
      stop() {
        queue.length = 0;
        sim.cancel(handle);
        handle = null;
        o.busy = false;
      },
    };
    const step = () => {
      handle = null;
      const next = queue[0];
      if (!next) {
        o.busy = false;
        return;
      }
      if (kbTx && !kbTx.idle && !lockstep) {
        handle = sim.after(ms(20), step, 'the operator waits for the keyboard to unlock');
        return;
      }
      queue.shift();
      if (next.key) keyboard.tap(next.key, ms(60), 'auto');
      next.then?.();
      if (queue.length) handle = sim.after(strokeUs(), step, 'the operator strikes the next key');
      else o.busy = false;
    };
    return o;
  })();

  const keyFor = (c: number): KeyDef | undefined =>
    keyboard.defs.find((k) => k.kind === 'char' && k.code === c) ?? keyboard.defs.find((k) => k.code === c);

  /** The keys for some text: from the far printer's present case, or (for a tape to be sent later) with a shift first. */
  const keysFor = (text: string, fresh: boolean): string[] => {
    const enc = new FiveUnitEncoder(code, { shift: lockstep ? 'letters' : fresh ? undefined : desk.farCase });
    return enc
      .encode(text)
      .map((u) => keyFor(combinationOf(u))?.id)
      .filter((k): k is string => !!k);
  };

  const typeText = (text: string, done?: () => void, fresh = false) => {
    const keys: { key: string; then?: () => void }[] = keysFor(text, fresh).map((key) => ({ key }));
    if (done) keys.push({ key: '', then: done });
    operator.type(keys);
  };

  /** The case your keyboard has last set (from the shift keys pressed). */
  let keyCase: 'letters' | 'figures' = 'letters';
  keyboard.pressed.on(({ key }) => {
    if (key.code === code.ltrs) keyCase = 'letters';
    if (key.code === code.figs) keyCase = 'figures';
  });
  /** A character typed on the computer: the keys for it (with a shift first if the case is wrong), queued behind the keyboard's lock. */
  const keyIn = (ch: string): boolean => {
    let keys: string[];
    if (ch === '\n' || ch === '\r') keys = code.shiftsSpace ? ['cr'] : ['cr', 'lf'];
    else {
      const enc = new FiveUnitEncoder(code, { shift: keyCase });
      keys = enc
        .encode(ch)
        .map((u) => keyFor(combinationOf(u))?.id)
        .filter((k): k is string => !!k);
      if (enc.shift) keyCase = enc.shift;
    }
    if (!keys.length) return false;
    operator.type(keys.map((key) => ({ key })), true);
    return true;
  };

  // ---- the procedures the auto-operator follows -----------------------------------------------------------------------------
  const tearOffTape = (): PaperTape => {
    const old = tape;
    if (old.length) tapes.push(old);
    tape = new PaperTape(5, `tape ${tapes.length + 1}`);
    punch.load(tape);
    changed.emit();
    return old;
  };

  const sendTape = (t?: PaperTape): boolean => {
    const which = t ?? tape;
    if (!which.length || reader.running) return false;
    if (!t) {
      // tear it off the punch and thread it into the reader
      tearOffTape();
    }
    reader.load(which);
    reader.start(tdSend);
    changed.emit();
    return true;
  };

  const setLineMode = (m: LineMode) => {
    if (m === lineMode) return;
    lineMode = m;
    loop.setLine(m === 'line');
    if (!lockstep) punch.on = m === 'local' ? true : punch.on;
    changed.emit();
  };

  // auto-carry: the whole procedure for the version, through the real keys, tape, dial and exchange
  let autoChunk = '';
  let autoAfter: EventHandle | null = null;
  const later = (dt: Time, fn: () => void, label: string) => {
    autoAfter = sim.after(dt, () => {
      autoAfter = null;
      fn();
    }, label);
  };
  const waitUntil = (pred: () => boolean, fn: () => void, label: string, every = ms(100), limit = minutes(10)) => {
    const t0 = sim.now;
    const look = () => {
      if (pred()) return fn();
      if (sim.now - t0 > limit) return;
      later(every, look, label);
    };
    look();
  };

  const carry = (opts: { maxChars?: number } = {}) => {
    const rest = Array.from(courier.remaining());
    if (!rest.length) return;
    autoChunk = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length)).join('');
    if (version === 'v2') {
      setLineMode('line');
      typeText(autoChunk);
      return;
    }
    // v1 and v3: punch the tape first, offline, at the operator's pace
    if (version === 'v3') setLineMode('local');
    punch.on = true;
    punch.feedBlank(6);
    typeText(
      autoChunk,
      () => {
        waitUntil(() => punch.idle, () => {
          punch.feedBlank(6);
          waitUntil(
            () => punch.idle,
            () => {
              if (version === 'v1') {
                // the far distributor is put in phase with ours as the message begins
                phaseOnFirstRow = true;
                sendTape();
              } else callAndSend();
            },
            'the operator tears off the tape',
          );
        }, 'the punch finishes');
      },
      true,
    );
  };

  const callAndSend = () => {
    setLineMode('line');
    if (!exchange || !dial) return;
    const send = () => {
      // ask who is there (FIGS D: WRU) and wait for the answerback (the tape begins with LTRS), send the tape, then clear
      operator.type([{ key: 'figs' }, { key: 'D' }]);
      waitUntil(
        () => answerback.at !== null && bTx.idle && !operator.busy,
        () => {
          if (tape.dataCodes().length) sendTape();
          else if (tapes.length) sendTape(tapes[tapes.length - 1]);
          waitUntil(
            () => !reader.running && (tdTx ? tdTx.idle : true),
            () => later(sec(1), () => clearCall(), 'the operator clears the call'),
            'the tape runs',
          );
        },
        'the answerback comes back',
      );
    };
    if (exchange.connected) return send();
    call();
    later(sec(1), () => dial.dialNumber(FIRM_NUMBER), 'the operator dials');
    waitUntil(() => exchange.connected && far.motorOn, () => later(ms(500), send, 'the operator asks who is there'), 'the call is put through', ms(200), minutes(2));
  };

  const call = (): boolean => {
    if (!exchange) return false;
    if (lineMode !== 'line') setLineMode('line');
    return exchange.call();
  };
  const clearCall = () => {
    exchange?.clear();
    changed.emit();
  };

  // ---- night traffic (the mission) ------------------------------------------------------------------------------------------
  const startNight = (calls: NightCall[]) => {
    const start = sim.clockStart;
    if (start === null) return;
    for (const c of calls) {
      const dh = (c.at - start + 24) % 24;
      sim.at(hours(dh), () => {
        if (exchange?.connected) return; // the far line is in use: they would try again later
        if (exchange) exchange.farBusy = true;
        farMotor(true, TIMES.motorStart);
        sim.after(TIMES.motorStart + sec(2), () => {
          const units = encodeIta2(`\r\n${c.text}\r\n`);
          farOffice.messages.push({ from: c.from, startedAt: sim.now, text: c.text });
          nightTx.sendAll(units.map((u) => combinationOf(u)));
          const done = () => {
            if (!nightTx.idle) return void sim.after(sec(1), done, 'another telex is printing');
            if (exchange) exchange.farBusy = false;
            farMotor(false, TIMES.motorRunOn);
            changed.emit();
          };
          sim.after(sec(1), done, 'another telex is printing');
        }, 'another firm sends its telex');
      }, `a telex from ${c.from}`);
    }
  };

  // ---- the adapter ----------------------------------------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'none', // the message was written before it came to the machine
    encode: 'machine', // the keyboard's code bars set the five units
    send: 'machine',
    carry: 'machine',
    route: config.exchange ? 'machine' : 'none', // the dial and the exchange (v3); a private wire has nothing to choose
    hold: 'machine', // paper tape, and the printed roll
    deliver: 'person', // a clerk at the far firm
    decode: 'machine', // the far printer prints the letters
    understand: 'person',
    reply: 'none',
  };
  const adapter: StationAdapter = {
    does,
    code: code.name === 'Murray' ? 'Murray’s code (five units)' : code.name === 'US TTY' ? 'ITA2 letters, US Teletype figures (five units)' : 'ITA2 (five units)',
    encode: (text) => new FiveUnitEncoder(code, { shift: 'letters' }).encode(text),
    decode: (units) => {
      const forms = units.map((u) => combinationOf(u));
      let s = '';
      let k: 'letters' | 'figures' = 'letters';
      for (const c of forms) {
        if (c === code.ltrs) {
          k = 'letters';
          if (code.shiftsSpace) s += ' ';
          continue;
        }
        if (c === code.figs) {
          k = 'figures';
          if (code.shiftsSpace) s += ' ';
          continue;
        }
        const ch = (k === 'letters' ? code.letters : code.figures)[c];
        if (ch !== null && ch !== undefined && ch !== '*') s += ch;
      }
      return s;
    },
    carry,
  };

  const stats = (): TeleprinterStats => {
    const sp = lineSpeed(config);
    return {
      sent: courier.message?.sent ?? 0,
      printedFar: farGot.length,
      lineTime: firstSentAt !== null && lastSentAt !== null ? lastSentAt - firstSentAt + CH : null,
      cpm: sp.cpm,
      wpm: sp.wpm,
      tapeRows: tapeRowsPunched,
      slips: desk.slips,
      garbled,
    };
  };

  const tapeText = (t: PaperTape = tape): string => {
    let k: 'letters' | 'figures' = 'letters';
    let s = '';
    for (const c of t.codes()) {
      if (c === code.ltrs) k = 'letters';
      else if (c === code.figs) k = 'figures';
      else {
        const ch = (k === 'letters' ? code.letters : code.figures)[c];
        if (ch) s += ch;
      }
    }
    return s;
  };

  const state = (): Record<string, unknown> => ({
    version,
    code: code.name,
    framing: config.framing,
    'line speed': `${fmt.baud} baud, ${Math.round(lineSpeed(config).wpm)} words a minute`,
    'line switch': lineMode,
    punch: punch.on ? 'on' : 'off',
    'tape rows': tape.length,
    exchange: exchange ? exchange.state : 'private wire',
    'far motor': far.motorOn ? 'running' : 'stopped',
    'far printed': farGot,
    answerback: answerback.text,
    garbled,
    'clock error': config.clockError,
    sent: courier.message?.sent ?? 0,
  });

  const model: TeleprinterModel = {
    version,
    config,
    adapter,
    keyboard,
    loop,
    mine,
    far,
    get tape() {
      return tape;
    },
    punch,
    reader,
    tapes,
    dial,
    exchange,
    get lineMode() {
      return lineMode;
    },
    setLineMode,
    get punchOn() {
      return punch.on;
    },
    set punchOn(v: boolean) {
      punch.on = v;
      changed.emit();
    },
    tearOffTape,
    sendTape,
    call,
    dialNumber: (n) => dial?.dialNumber(n),
    clearCall,
    typeText,
    get operatorBusy() {
      return operator.busy;
    },
    stopOperator: () => operator.stop(),
    keyIn,
    get keyCase() {
      return keyCase;
    },
    get clockError() {
      return config.clockError;
    },
    set clockError(e: number) {
      config.clockError = e;
      if (rxFar) rxFar.clockError = e;
      if (syncRx) syncRx.clockError = e;
      changed.emit();
    },
    rephase() {
      if (syncRx && syncTx) {
        syncRx.rephase(syncTx.epoch);
        cams.epoch = syncRx.epoch;
      }
      changed.emit();
    },
    cams,
    farOffice,
    answerback,
    stats,
    tapeText,
    startNight,
    changed,
    state,
    dispose() {
      operator.stop();
      sim.cancel(autoAfter);
      sim.cancel(deliveryAt);
      sim.cancel(doneCheck);
      sim.cancel(motorTimer);
      keyboard.dispose();
      mine.dispose();
      far.dispose();
      punch.dispose();
      reader.dispose();
      dial?.dispose();
      exchange?.dispose();
      syncRx?.dispose();
      loop.dispose();
      changed.clear();
    },
  };
  return model;
}
