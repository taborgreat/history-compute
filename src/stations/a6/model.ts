/**
 * A6 · ASCII (1963, 1967), headless: one shared 7-bit code between two
 * different makers' machines.
 *
 *   your terminal: keys → 7 code bits (+ parity) → start-stop line, 110 baud → the other maker's printer
 *                                                                               parity check → carriage
 *
 * A key (or a click on the chart) gives the character's number, 0–127, in
 * seven bits; the transmitter adds the parity bit and sends start, b1…b7,
 * parity, two stops (src/core/serial.ts). The far printer checks the parity,
 * looks the number up in the same table and does what it says: strike a
 * letter, or for a control move its carriage (CR), turn its platen (LF), back
 * up a space (BS), ring its bell (BEL). The carriage is the library's
 * (src/parts/carriage).
 *
 *  v1  ASA X3.4-1963: capitals, digits, punctuation, controls; columns 6 and 7
 *      unassigned, so lower case cannot be sent (a capitals-only keyboard sends
 *      the capitals), and position 0/8 is "format effector 0", with no motion.
 *  v2  USAS X3.4-1967: lower case in columns 6 and 7, one bit (b6) from the
 *      capitals; 0/8 is backspace.
 */
import { asciiEntry, decodeAscii, encodeAscii, hex, type AsciiEntry } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { SerialRx, SerialTx, type FrameUnit } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { createCarriage, TELEPRINTER_CARRIAGE, type Carriage } from '../../parts/carriage';
import { DEFAULTS, formatFor, TAB_EVERY, TYPIST_GAP, yearOf, type AsciiConfig, type AsciiVersion } from './common';

export interface SentChar {
  /** What was typed ('a'), and the code that went (0x41 in 1963: folded). */
  ch: string;
  code: number;
  /** The eight bits as sent: the seven, and the parity bit in b8. */
  byte: number;
  t: Time;
}

export interface ReceivedChar {
  /** The seven bits as they arrived. */
  code: number;
  parityOk: boolean;
  framingOk: boolean;
  /** What the printer did: 'printed A', 'carriage return', 'line feed', … */
  action: string;
  entry: AsciiEntry;
  t: Time;
}

export interface AsciiModel extends StationModel {
  readonly year: AsciiVersion;
  readonly config: Readonly<AsciiConfig>;
  configure(patch: Partial<AsciiConfig>): void;
  readonly changed: Emitter<void>;
  /** The start-stop line: true is mark (current on). */
  readonly line: Signal<boolean>;
  readonly tx: SerialTx;
  readonly rx: SerialRx;
  /** The far printer's carriage (the library part). */
  readonly carriage: Carriage;
  /** Type a character at your terminal. Returns the codes queued (none if the code has no place for it). */
  type(ch: string): number[];
  /** Send one code (a click on the chart, a control button). */
  sendCode(code: number): void;
  /** Flip one bit of the next character on the line: 0–6 are b1–b7, 7 the parity bit (a burst of noise). */
  flipNext(bit: number): void;
  readonly flipArmed: number | null;
  readonly lastSent: SentChar | null;
  readonly lastReceived: ReceivedChar | null;
  /** Every character received, in order (the last few hundred). */
  readonly log: ReceivedChar[];
  /** Characters the parity check caught; flips that went through unseen. */
  readonly caught: number;
  readonly missed: number;
  /** Times the bell has rung, and when last. */
  readonly bells: number;
  readonly lastBell: Time | null;
  /** The seven bits now on show at your terminal, b7 first (the last code sent). */
  bitsShown(): number[] | null;
  sendAll(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
}

export function createAscii(ctx: ModelContext): AsciiModel {
  const { sim, courier, wire, paper, params, version } = ctx;
  const year = yearOf(version);
  const cfg: AsciiConfig = { ...DEFAULTS };
  if (typeof params.parity === 'string') cfg.parity = params.parity as AsciiConfig['parity'];
  if (typeof params.baud === 'number') cfg.baud = params.baud;
  if (params.lowercase === 'fold' || params.lowercase === 'drop') cfg.lowercase = params.lowercase;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];

  // ---- the line, the transmitter, the receiver ---------------------------------------------------
  const line = boolSignal(sim, 'the line (mark)', true);
  const tx = new SerialTx(sim, formatFor(cfg), line);
  const rx = new SerialRx(sim, formatFor(cfg), line);
  const carriage = createCarriage(sim, TELEPRINTER_CARRIAGE);

  // ---- Wire lens -------------------------------------------------------------------------------------
  wire.span = sec(1.2);
  const lineTrack = wire.track({ id: 'line', label: `The line, ${cfg.baud} baud`, kind: 'digital', high: 'mark', low: 'space', color: '#e8e2d6' });
  lineTrack.bind(line);
  const bytes = wire.bytes({ id: 'bytes', label: 'Characters (sent ▸ / printed ◂)' });

  // ---- Paper lens: one row per character the printer receives -------------------------------------------
  paper.define('Characters on the line', [
    { key: 'sent', label: 'Typed', hint: 'the character as it left your terminal', predict: false },
    { key: 'code', label: 'Code', hint: 'its number, in hex' },
    { key: 'col', label: 'Column', hint: 'on the chart: b7 b6 b5' },
    { key: 'row', label: 'Row', hint: 'on the chart: b4 b3 b2 b1' },
    { key: 'bits', label: 'b7…b1 received', hint: 'the seven bits as they arrived, b7 first' },
    { key: 'parity', label: 'Parity bit', hint: 'the eighth bit as it arrived: it should make the count of ones even (or odd)' },
    { key: 'check', label: 'Check', hint: 'does the count of ones still come out right?' },
    { key: 'printer', label: 'Printer does', hint: 'what the far printer does with it' },
    { key: 'column', label: 'Carriage col', hint: 'where the carriage stands afterwards', predict: false },
    { key: 'line', label: 'Paper line', hint: 'which line the platen is on afterwards', predict: false },
  ]);

  // ---- the noise: flip one bit of the next character ------------------------------------------------
  let flipArmed: number | null = null;
  let flipping: { code: number; bit: number } | null = null;
  offs.push(
    tx.started.on(({ code }) => {
      if (flipArmed !== null) {
        flipping = { code, bit: flipArmed };
        flipArmed = null;
      } else flipping = null;
    }),
    tx.unit.on((u: FrameUnit) => {
      const name = u.kind === 'start' ? 'S' : u.kind === 'stop' ? 'stop' : u.kind === 'parity' ? 'P' : `${u.index + 1}`;
      const hit = flipping && ((u.kind === 'data' && u.index === flipping.bit) || (u.kind === 'parity' && flipping.bit === 7));
      if (hit) {
        // a burst of noise turns this unit over
        line.set(!u.value);
        lineTrack.mark(u.t0, u.t1, '⚡', 0, '#ff5a5a');
      } else lineTrack.mark(u.t0, u.t1, name, 0);
      if (u.kind === 'start') {
        const e = asciiEntry(u.code & 0x7f, year);
        lineTrack.mark(u.t0, u.t0 + frameTime(), visible(e), 1);
      }
    }),
  );
  const frameTime = () => (1e6 / cfg.baud) * (1 + 7 + (cfg.parity === 'none' ? 0 : 1) + 2);

  // ---- your terminal: typing ------------------------------------------------------------------------------
  interface Queued {
    code: number;
    ch: string;
    /** Source characters this code finishes (the courier moves on by this many once it has gone). */
    advance: number;
    fromMessage: boolean;
  }
  const outbox: Queued[] = [];
  /** For each character on the line, in order: is it part of the message? (One line: they arrive in the order they went.) */
  const inFlight: boolean[] = [];
  let lastSent: SentChar | null = null;

  /** The codes a character goes as: a newline is RETURN and LINE FEED, as on a teleprinter. */
  const codesFor = (ch: string): number[] => {
    if (ch === '\n') return [0x0d, 0x0a];
    if (ch === '\r') return [0x0d];
    return encodeAscii(ch, { version: year, lowercase: cfg.lowercase }).map((u) => parseInt(u.code, 16));
  };

  const queue = (items: Queued[]) => {
    for (const q of items) {
      outbox.push(q);
      tx.send(q.code);
    }
  };
  offs.push(
    tx.started.on(({ code, t }) => {
      const q = outbox[0];
      if (!q) return;
      const byte = cfg.parity === 'none' ? code : code | (parityOf(code) << 7);
      lastSent = { ch: q.ch, code, byte, t };
      inFlight.push(q.fromMessage);
      bytes.push(code, 'tx', t);
      changed.emit();
    }),
    tx.sent.on(() => {
      const q = outbox.shift();
      if (!q) return;
      if (q.fromMessage && q.advance > 0) {
        courier.advance(q.advance);
        courier.record('encode', 'machine', 'your terminal’s keyboard', `${typedForm()}`);
        courier.record('send', 'machine', 'your terminal', `start · 7 bits, low-order first · ${cfg.parity === 'none' ? 'no parity' : `${cfg.parity} parity`} · 2 stops at ${cfg.baud} baud`);
      }
    }),
  );
  const parityOf = (code: number) => {
    let ones = 0;
    for (let i = 0; i < 7; i++) ones += (code >> i) & 1;
    switch (cfg.parity) {
      case 'even':
        return ones % 2;
      case 'odd':
        return 1 - (ones % 2);
      case 'mark':
        return 1;
      default:
        return 0;
    }
  };
  let typedCodes: number[] = [];
  const typedForm = () => typedCodes.slice(-16).map((c) => hex(c)).join(' ');

  const type = (ch: string, fromMessage = false, advance = 1): number[] => {
    const codes = codesFor(ch);
    if (!codes.length) {
      // no place for it in this code: nothing can be typed
      if (fromMessage && advance > 0) courier.advance(advance);
      return [];
    }
    typedCodes.push(...codes);
    if (typedCodes.length > 64) typedCodes = typedCodes.slice(-32);
    queue(codes.map((code, i) => ({ code, ch, advance: i === codes.length - 1 ? advance : 0, fromMessage })));
    return codes;
  };

  // ---- the other maker's printer: parity check, then the table, then the carriage ------------------------
  const log: ReceivedChar[] = [];
  let lastReceived: ReceivedChar | null = null;
  let caught = 0;
  let missed = 0;
  let bells = 0;
  let lastBell: Time | null = null;
  let receivedHere = '';

  offs.push(
    rx.received.on((r) => {
      const entry = asciiEntry(r.code, year);
      const parityOk = !r.parityError;
      const framingOk = !r.framingError;
      const wasFlipped = flipping !== null;
      let action: string;
      if (!parityOk || !framingOk) {
        caught++;
        action = !parityOk ? 'parity error: not printed' : 'framing error: not printed';
      } else {
        if (wasFlipped && cfg.parity === 'none') missed++;
        action = act(entry);
      }
      const fromMessage = inFlight.shift() ?? false;
      const rc: ReceivedChar = { code: r.code, parityOk, framingOk, action, entry, t: r.t };
      lastReceived = rc;
      log.push(rc);
      if (log.length > 500) log.splice(0, log.length - 400);
      bytes.push(r.code, 'rx', r.t);
      paper.row(
        {
          sent: lastSent ? visible(asciiEntry(lastSent.code, year)) : '',
          code: hex(r.code),
          col: (r.code >> 4) & 7,
          row: r.code & 15,
          bits: bitsB7(r.code),
          parity: cfg.parity === 'none' ? '—' : (r.samples.find((x) => x.kind === 'parity')?.v ? '1' : '0'),
          check: cfg.parity === 'none' ? 'none' : parityOk ? 'ok' : 'ERROR',
          printer: action,
          column: carriage.column + 1,
          line: carriage.line + 1,
        },
        wasFlipped ? 'a bit was flipped on the line' : undefined,
      );
      if (fromMessage) deliverToCourier(rc);
      changed.emit();
    }),
  );

  /** What the printer does with a character that passed the check. */
  const act = (e: AsciiEntry): string => {
    const c = e.code;
    if (e.kind === 'graphic' && e.char) {
      const col = carriage.column;
      carriage.strike(e.char);
      return `printed ${e.char} in column ${col + 1}`;
    }
    if (e.kind === 'space') {
      carriage.space();
      return 'space';
    }
    if (c === 0x0d) {
      carriage.carriageReturn();
      return 'carriage return: carriage to the left margin';
    }
    if (c === 0x0a) {
      carriage.lineFeed(1);
      return 'line feed: platen turns one line';
    }
    if (c === 0x08) {
      if (year === 1963) return 'format effector 0: no motion assigned in 1963';
      carriage.backspace();
      return 'backspace: carriage back one space';
    }
    if (c === 0x07) {
      bells++;
      lastBell = sim.now;
      return 'bell rings';
    }
    if (c === 0x09) {
      const to = Math.min(carriage.spec.columns - 1, (Math.floor(carriage.column / TAB_EVERY) + 1) * TAB_EVERY);
      while (carriage.column < to && !carriage.atMargin) carriage.space();
      return `tab: carriage to column ${carriage.column + 1}`;
    }
    if (e.kind === 'unassigned') return 'unassigned in 1963: nothing';
    if (e.kind === 'delete') return 'delete (rub out): nothing';
    return `${e.abbr}: no motion on this printer`;
  };

  const deliverToCourier = (rc: ReceivedChar) => {
    if (!courier.message) return;
    // the far end receives what its printer shows: graphics and spaces as they are, a line feed as a new line
    let text = '';
    if (!rc.parityOk || !rc.framingOk) text = '�';
    else if (rc.entry.kind === 'graphic' || rc.entry.kind === 'space') text = rc.entry.char ?? '';
    else if (rc.entry.code === 0x0a) text = '\n';
    if (!text) return;
    courier.receive(text);
    receivedHere += text;
    courier.record('carry', 'machine', 'the line', `${cfg.baud} baud, 1 start · 7 data · ${cfg.parity === 'none' ? '' : 'parity · '}2 stop units a character`);
    courier.record('decode', 'machine', 'the other maker’s printer', receivedHere);
    courier.record('hold', 'machine', 'the printed page', receivedHere);
  };

  // ---- the auto-typist (adapter.carry) --------------------------------------------------------------------
  let auto: { budget: number } | null = null;
  let autoTimer: EventHandle | null = null;
  const typeNext = () => {
    autoTimer = null;
    if (!auto) return;
    const ch = courier.peek();
    if (ch === null || auto.budget <= 0) {
      auto = null;
      return;
    }
    auto.budget--;
    const codes = type(ch, true, 1);
    if (!codes.length) {
      autoTimer = sim.after(0, typeNext, 'the typist skips a character the code lacks');
      return;
    }
  };
  offs.push(
    tx.sent.on(() => {
      // (the transmitter still counts itself busy while it says a character is sent: look at its queue)
      if (!auto || autoTimer || tx.queue.length > 0) return;
      autoTimer = sim.after(TYPIST_GAP, typeNext, 'the typist strikes the next key');
    }),
  );

  // ---- the adapter (spec 2.2b) --------------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'none', // the message was written before it was typed
    encode: 'machine', // the terminal's keyboard sets the seven code bits
    send: 'machine', // the transmitter: start, 7 bits, parity, stops
    carry: 'machine', // the line
    route: 'none', // one line, two machines
    hold: 'machine', // the printed page
    deliver: 'none', // it prints at your friend's end
    decode: 'machine', // the far printer looks the number up in the same table
    understand: 'person', // your friend reads it
    reply: 'none', // a reply is a message typed back the same way
  };
  const adapter: StationAdapter = {
    does,
    code: `ASCII (${year})`,
    encode: (text) => encodeAscii(text, { version: year, lowercase: cfg.lowercase, parity: cfg.parity }),
    decode: (units) => decodeAscii(units, { version: year, parity: cfg.parity }),
    carry: (opts) => {
      if (courier.allSent) return;
      auto = { budget: opts?.maxChars ?? Infinity };
      if (tx.idle && !autoTimer) autoTimer = sim.after(TYPIST_GAP, typeNext, 'the typist starts');
    },
  };

  const configure = (patch: Partial<AsciiConfig>) => {
    Object.assign(cfg, patch);
    cfg.baud = Math.min(9600, Math.max(45, cfg.baud));
    tx.format = formatFor(cfg);
    rx.format = formatFor(cfg);
    lineTrack.def.label = `The line, ${cfg.baud} baud`;
    changed.emit();
  };

  const state = (): Record<string, unknown> => ({
    code: `ASCII ${year}${year === 1963 ? ' (capitals only)' : ' (with lower case)'}`,
    parity: cfg.parity,
    'line speed': `${cfg.baud} baud, ${(cfg.baud / (1 + 7 + (cfg.parity === 'none' ? 0 : 1) + 2)).toFixed(1)} characters a second`,
    'last sent': lastSent ? `${visible(asciiEntry(lastSent.code, year))} ${hex(lastSent.code)} = ${bitsB7(lastSent.code)}` : '—',
    'last received': lastReceived ? `${visible(lastReceived.entry)} ${lastReceived.parityOk ? 'parity ok' : 'PARITY ERROR'}` : '—',
    'errors caught by parity': caught,
    'carriage column': carriage.column + 1,
    'paper line': carriage.line + 1,
    sent: courier.message?.sent ?? 0,
  });

  return {
    year,
    adapter,
    get config() {
      return cfg;
    },
    configure,
    changed,
    line,
    tx,
    rx,
    carriage,
    type: (ch) => type(ch, false, 0),
    sendCode(code) {
      const e = asciiEntry(code, year);
      typedCodes.push(code & 0x7f);
      queue([{ code: code & 0x7f, ch: e.char ?? e.abbr, advance: 0, fromMessage: false }]);
    },
    flipNext(bit) {
      flipArmed = Math.max(0, Math.min(7, Math.round(bit)));
      changed.emit();
    },
    get flipArmed() {
      return flipArmed;
    },
    get lastSent() {
      return lastSent;
    },
    get lastReceived() {
      return lastReceived;
    },
    log,
    get caught() {
      return caught;
    },
    get missed() {
      return missed;
    },
    get bells() {
      return bells;
    },
    get lastBell() {
      return lastBell;
    },
    bitsShown: () => (lastSent ? bitsB7First(lastSent.code) : null),
    sendAll: () => adapter.carry?.(),
    stopAuto() {
      auto = null;
      sim.cancel(autoTimer);
      autoTimer = null;
    },
    get autoRunning() {
      return auto !== null;
    },
    state,
    dispose() {
      for (const off of offs) off();
      sim.cancel(autoTimer);
      carriage.dispose();
      changed.clear();
    },
  };
}

/** The seven bits as the standard writes them, b7 first: '100 0001'. */
export function bitsB7(code: number): string {
  const s = (code & 0x7f).toString(2).padStart(7, '0');
  return `${s.slice(0, 3)} ${s.slice(3)}`;
}

function bitsB7First(code: number): number[] {
  const out: number[] = [];
  for (let i = 6; i >= 0; i--) out.push((code >> i) & 1);
  return out;
}

/** A character as people see it on the chart: 'A', 'SP', 'CR', 'BEL'. */
export function visible(e: AsciiEntry): string {
  if (e.kind === 'graphic') return e.abbr;
  return e.abbr || (e.kind === 'unassigned' ? '—' : '?');
}
