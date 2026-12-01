/**
 * A4 · Baudot's multiplex printing telegraph, headless: a quadruple on one
 * wire from Paris to Bordeaux.
 *
 *   Paris (the correcting end)                          Bordeaux (the corrected end)
 *   + / − main battery ─ keys ─ 24 segments ─ brush ─ the line ─ polarized relay ─ earth
 *                                                                   │ working contact
 *                         10 V local battery ─ relay tongue ─ brush ─ 20 receiving contacts ─ magnets ─ earth
 *                                                               └─ movable contact ─ electro-corrector
 *
 * Paris's brush hands the line to each of the twenty keys in turn: a key down
 * sends a positive current, a key at rest a negative one. At Bordeaux a
 * polarized relay follows the current, and its tongue, through Bordeaux's
 * brush turning in step, works each receiving magnet in turn from the local
 * battery: each printer gets its own clerk's five units once a turn, and
 * prints a letter. Bordeaux runs a little fast; once a turn Paris sends a
 * correcting current, and when it finds Bordeaux's brush on the movable
 * contact the electro-corrector holds Bordeaux's brushes back by 4°. If
 * Bordeaux ever runs slow, nothing can bring it forward: its brushes slip
 * behind, units fall on the wrong magnets, and the printers garble.
 *
 * The circuits are real (src/core/circuit.ts), the relay is the library's
 * polar relay, and every receiving magnet is the library's Electromagnet
 * (src/parts/relay/magnet.ts): a magnet works only if its contact gives it
 * current long enough to pull in.
 */
import { BAUDOT, decodeBaudot, encodeBaudot, FiveUnitDecoder } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Circuit, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { numSignal, type Signal } from '../../core/signal';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { createDistributor, phaseLead, type Distributor } from '../../parts/distributor/model';
import { Electromagnet } from '../../parts/relay/magnet';
import { createRelay, type Relay } from '../../parts/relay/model';
import { AutoClerk, CourierText, LocalText, TelegramForm } from './clerk';
import {
  cadenceSegment,
  CONTACT_FROM,
  CONTACT_TO,
  CORR_COLOR,
  CORR_MINUS,
  CORRECTION_STEP,
  CORRECTOR_OHMS,
  DEFAULTS,
  DELIVER_KM,
  GUM_TIME,
  KEY_NAMES,
  LINE_OHMS,
  LOCAL_VOLTS,
  MAGNET_OHMS,
  MAGNET_PULL_IN,
  MAGNET_TAU,
  MAGNET_TRAVEL,
  MAIN_R_INTERNAL,
  MAIN_VOLTS,
  MOVABLE_FROM,
  PRINT_AFTER_TURNS,
  RELAY_OHMS,
  RELAY_PULL_IN,
  RELAY_TAU,
  RELAY_TRAVEL,
  roleOf,
  SECTOR_COLORS,
  SECTORS,
  SEGMENTS,
  TAKE_AFTER,
  TRAFFIC,
  UNITS,
  unitsOf,
  type BaudotConfig,
} from './common';
import { BaudotKeyboard } from './keyboard';
import { BaudotReceiver, type PrintedChar } from './receiver';

export type DeliveryPhase = 'waiting' | 'sending' | 'printing' | 'gumming' | 'with the boy' | 'delivered';

/** Bordeaux is out of step when its brushes are this far from Paris's, in units. */
export const STEP_LIMIT = 0.3;
/** Bordeaux starts this far ahead of Paris, in units: in step. */
const START_LEAD = 0.05;
/** With nothing sent for this long, the simulation stops stepping the brushes until something is sent. */
const REST_AFTER: Time = sec(30);
/** A clerk takes the next telegram from the pile after this pause (assumed). */
const NEXT_TELEGRAM: Time = sec(2);
/** Bordeaux's governor cannot lose more than this, turns a minute (the drift stops somewhere). */
const SAG_MAX = 3;
const ERROR_COLOR = '#ff5a5a';

export interface Delivery {
  phase: DeliveryPhase;
  printedAt: Time | null;
  boyDeparts: Time | null;
  boyArrives: Time | null;
  deliveredAt: Time | null;
}

export interface SectorReport {
  sector: number;
  /** The telegram being sent now. */
  text: string;
  startedAt: Time | null;
  finishedAt: Time | null;
  /** Telegrams finished by this clerk. */
  finished: number;
  /** The printer's strip. */
  printed: string;
  /** Characters printed from units that were not this clerk's own five. */
  wrong: number;
}

export interface BaudotModel extends StationModel {
  readonly config: Readonly<BaudotConfig>;
  configure(patch: Partial<BaudotConfig>): void;
  readonly changed: Emitter<void>;
  readonly paris: Distributor;
  readonly bordeaux: Distributor;
  /** What Paris's brush puts on the line now: +1 a key down (positive current), −1 at rest (negative), 0 no current. */
  readonly line: Signal<number>;
  /** The current arriving at Bordeaux, A (signed). */
  readonly lineCurrent: Signal<number>;
  readonly lineCircuit: Circuit;
  readonly localCircuit: Circuit;
  /** Bordeaux's polarized line relay (the library relay, polar). */
  readonly relay: Relay;
  /** The twenty receiving magnets, sector by sector (index 5·sector + unit), and the electro-corrector. */
  readonly magnets: Electromagnet[];
  readonly corrector: Electromagnet;
  readonly keyboards: BaudotKeyboard[];
  readonly receivers: BaudotReceiver[];
  /** [0] is your telegram (the shared message); [1..3] the other clerks'. */
  readonly forms: TelegramForm[];
  readonly clerks: AutoClerk[];
  /** Your finger on key `unit` (0 = I … 4 = V) of your keyboard. Stops your clerk. */
  press(unit: number, down: boolean): void;
  /** Let your clerk send the rest of your telegram. */
  sendAll(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
  /** Bordeaux's brushes ahead (+) or behind (−) of Paris's, in units, wrapped to ±12. */
  lead(): number;
  readonly inStep: boolean;
  /** Times the corrector has held Bordeaux back. */
  readonly corrections: number;
  /** Characters printed wrong on all four printers since the start, and since the drift began. */
  readonly garbled: number;
  readonly garbledSinceDrift: number;
  /** Units that worked a magnet of the wrong slot. */
  readonly misrouted: number;
  readonly delivery: Readonly<Delivery>;
  sectors(): SectorReport[];
  /** Start the other clerks (1–3) on their telegrams now. */
  startOthers(): void;
  /** The other clerks wait and start with your first chord (the mission). */
  othersWaitForYou(): void;
  /** Fires once, when all four clerks' first telegrams have been printed. */
  readonly roundDone: Emitter<Time>;
  readonly roundAt: Time | null;
  /** Each clerk's first telegram: its text and when its first and last chords went out. */
  readonly firstRound: readonly ({ text: string; start: Time; end: Time } | null)[];
  /** Bordeaux's governor starts losing `rate` turns a minute, every minute. */
  drift(rate: number): void;
  readonly driftFrom: Time | null;
  /** The worst phase error since the drift began, units. */
  readonly worstLead: number;
  /** The simulation has stopped stepping the brushes (nothing sent for a while). */
  readonly resting: boolean;
}

export function createBaudot(ctx: ModelContext): BaudotModel {
  const { sim, courier, wire, paper, params } = ctx;
  const cfg: BaudotConfig = { ...DEFAULTS };
  for (const k of ['rpm', 'farOffset', 'others', 'sag'] as const) if (typeof params[k] === 'number') cfg[k] = params[k] as number;
  if (typeof params.correction === 'boolean') cfg.correction = params.correction;
  const changed = new Emitter<void>();
  const roundDone = new Emitter<Time>();
  const timers = new Set<EventHandle>();
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
  };
  const offs: (() => void)[] = [];

  // ---- the line: main batteries, Paris's brush, the wire, Bordeaux's polarized relay ------------------
  const lineCircuit = new Circuit(sim, 'the line');
  const plus = lineCircuit.node('+ main battery');
  const minus = lineCircuit.node('− main battery');
  const send = lineCircuit.node('Paris line terminal');
  const far = lineCircuit.node('Bordeaux line terminal');
  lineCircuit.battery('positive main battery', plus, lineCircuit.gnd, MAIN_VOLTS, MAIN_R_INTERNAL);
  lineCircuit.battery('negative main battery', lineCircuit.gnd, minus, MAIN_VOLTS, MAIN_R_INTERNAL);
  const toPlus = lineCircuit.switch('Paris brush on a key down (+)', plus, send, false);
  const toMinus = lineCircuit.switch('Paris brush on a key at rest (−)', minus, send, false);
  lineCircuit.resistor('the line, Paris to Bordeaux', send, far, LINE_OHMS);
  const relay = createRelay(sim, {
    name: 'Bordeaux line relay',
    kind: 'polar',
    pullIn: RELAY_PULL_IN,
    tau: RELAY_TAU,
    travel: RELAY_TRAVEL,
    ohms: RELAY_OHMS,
    windings: [{ circuit: lineCircuit, a: far, b: lineCircuit.gnd }],
  });
  const lineCurrent = numSignal(sim, 'line current at Bordeaux', 0);
  const line = numSignal(sim, 'what Paris sends', 0);
  /** Time the line has been positive during the segment under Paris's brush (a key pressed mid-segment counts for its share). */
  let plusTime = 0;
  let lineSince = sim.now;
  const putOnLine = (v: number) => {
    if (line.value > 0) plusTime += sim.now - lineSince;
    lineSince = sim.now;
    line.set(v);
    // break before make: never both batteries at once
    if (v <= 0) toPlus.set(false);
    if (v >= 0) toMinus.set(false);
    if (v > 0) toPlus.set(true);
    if (v < 0) toMinus.set(true);
    // read once both contacts are set (not the instant between them)
    lineCurrent.set(relay.coils[0].current);
  };

  // ---- Bordeaux's local circuit: the relay's working contact feeds the brush, the brush each magnet --------
  const localCircuit = new Circuit(sim, 'the local circuit at Bordeaux');
  const pa = localCircuit.node('local battery +');
  const tongue = localCircuit.node('relay tongue (ring IV)');
  localCircuit.battery('local battery (PA)', pa, localCircuit.gnd, LOCAL_VOLTS, 0.5);
  relay.contact(localCircuit, pa, tongue, 'NO', 'relay working contact');
  const contacts: Switch[] = [];
  const magnets: Electromagnet[] = [];
  const magnetSpec = { pullIn: MAGNET_PULL_IN, tau: MAGNET_TAU, travel: MAGNET_TRAVEL };
  for (let k = 0; k < SECTORS * UNITS; k++) {
    const s = Math.floor(k / UNITS);
    const name = `printer ${s + 1} magnet ${KEY_NAMES[k % UNITS]}`;
    const n = localCircuit.node(name);
    contacts.push(localCircuit.switch(`receiving contact ${k + 1}`, tongue, n, false));
    const coil = localCircuit.coil(name, n, localCircuit.gnd, MAGNET_OHMS);
    magnets.push(new Electromagnet(sim, name, magnetSpec, [{ coil }]));
  }
  const mcNode = localCircuit.node('movable contact');
  const movable = localCircuit.switch('movable contact', tongue, mcNode, false);
  const corrCoil = localCircuit.coil('electro-corrector', mcNode, localCircuit.gnd, CORRECTOR_OHMS);
  const corrector = new Electromagnet(sim, 'electro-corrector', magnetSpec, [{ coil: corrCoil }]);
  /** A magnet's armature reached its front stop since its contact last closed: its lever is set. */
  const worked = Array(SECTORS * UNITS).fill(false) as boolean[];
  magnets.forEach((m, k) => offs.push(m.struck.on((side) => side === 'front' && (worked[k] = true))));

  // ---- the two distributors ----------------------------------------------------------------------
  const half = 0.5 / SEGMENTS;
  const paris = createDistributor(sim, { name: 'Paris', segments: SEGMENTS, rpm: cfg.rpm, phase: -half });
  const bordeaux = createDistributor(sim, { name: 'Bordeaux', segments: SEGMENTS, rpm: cfg.rpm + cfg.farOffset, phase: -half + START_LEAD / SEGMENTS });
  let driftFrom: Time | null = null;
  const farTarget = () => {
    const sag = driftFrom === null ? 0 : Math.min(SAG_MAX, (cfg.sag * (sim.now - driftFrom)) / 60e6);
    return cfg.rpm + cfg.farOffset - sag;
  };
  const governFar = () => bordeaux.setRpm(farTarget());

  // the corrector: its armature shoots the pin into the star wheel, and the brushes lose 4°
  offs.push(
    corrector.struck.on((side) => {
      if (side !== 'front' || !cfg.correction) return;
      pushLead();
      bordeaux.retard(CORRECTION_STEP);
      if (recording()) leadTrack.mark(sim.now, sim.now + bordeaux.segmentTime, '↶', 0, CORR_COLOR);
    }),
  );

  // ---- the people and their machines ------------------------------------------------------------------
  const keyboards = Array.from({ length: SECTORS }, (_, s) => new BaudotKeyboard(sim, s));
  const receivers = Array.from({ length: SECTORS }, (_, s) => new BaudotReceiver(sim, s));
  const queues: string[][] = [[], ...TRAFFIC.map((q) => [...q])];
  const forms = Array.from({ length: SECTORS }, (_, s) => new TelegramForm(sim, s === 0 ? new CourierText(courier) : new LocalText(queues[s][0] ?? '')));
  const queueAt = [0, 0, 0, 0];
  const finishedCount = [0, 0, 0, 0];
  const nextBeat = (s: number) => (after: Time) => paris.timeOf(paris.nextAngleOf(cadenceSegment(s), 0, paris.angle(after)));
  const clerks = Array.from({ length: SECTORS }, (_, s) => new AutoClerk(sim, keyboards[s], forms[s], nextBeat(s), s === 0 ? 'your clerk' : `clerk ${s + 1}`));

  // the other clerks take their next telegram from the pile when one is done
  for (let s = 1; s < SECTORS; s++) {
    offs.push(
      forms[s].finished.on(() => {
        finishedCount[s]++;
        const nextText = queues[s][queueAt[s] + 1];
        if (nextText === undefined) return;
        pendingNext++;
        later(
          NEXT_TELEGRAM,
          () => {
            pendingNext--;
            queueAt[s]++;
            forms[s].setSource(new LocalText(nextText));
            if (s <= cfg.others) {
              wake();
              clerks[s].start();
            }
          },
          `clerk ${s + 1} takes the next telegram`,
        );
      }),
    );
  }
  let othersStarted = false;
  let waitForYou = false;
  let pendingNext = 0;
  const startOthers = () => {
    if (othersStarted) return;
    othersStarted = true;
    wake();
    for (let s = 1; s <= Math.min(3, cfg.others); s++) if (!forms[s].done) clerks[s].start();
  };
  if (cfg.others > 0) later(sec(1), () => !waitForYou && startOthers(), 'the other clerks start');

  // ---- recording --------------------------------------------------------------------------------------
  let activeUntil = -1;
  const recording = () => sim.now <= activeUntil;
  const busy = () =>
    keyboards.some((k) => k.fingers.some(Boolean) || k.latched.some(Boolean)) || clerks.some((c) => c.running) || Math.abs(phaseLead(paris, bordeaux)) > STEP_LIMIT;
  const noteActivity = () => {
    if (busy()) activeUntil = sim.now + 2 * paris.turnTime;
  };

  // Wire lens
  wire.span = sec(1);
  const amps = workingMilliamps();
  const lineTrack = wire.track({ id: 'line', label: 'Line current at Bordeaux', kind: 'analog', unit: 'mA', min: -amps * 1.3, max: amps * 1.3, color: '#e8e2d6' });
  const relayTrack = wire.track({ id: 'relay', label: 'Bordeaux relay (marking / spacing)', kind: 'digital', high: 'mark', low: 'space', color: '#bfb6a6' });
  const leadTrack = wire.track({ id: 'lead', label: 'Bordeaux ahead (+) / behind (−)', kind: 'analog', unit: 'units', min: -1.5, max: 1.5, color: CORR_COLOR, interp: 'linear' });
  offs.push(lineTrack.bind(scaled(lineCurrent, 1000)));
  relayTrack.bind(relay.operated);
  let lastLeadPush = Infinity;
  function pushLead() {
    const v = Math.max(-1.5, Math.min(1.5, phaseLead(paris, bordeaux)));
    if (Math.abs(v - lastLeadPush) > 0.004) {
      leadTrack.push(Math.round(v * 1000) / 1000);
      lastLeadPush = v;
    }
  }

  // Paper lens
  paper.define('Units on the line', [
    { key: 'turn', label: 'Turn', hint: "Paris distributor's turn" },
    { key: 'seg', label: 'Segment', hint: 'the segment under Paris’s brush (1–24)' },
    { key: 'who', label: 'Belongs to', hint: 'whose slot this is: a clerk, the correcting current, or spare' },
    { key: 'key', label: 'Key', hint: 'which of the clerk’s five keys (I–V)' },
    { key: 'sent', label: 'Sent', hint: '+ a key down (marking), − a key at rest (spacing), none: no current' },
    { key: 'lands', label: 'Works', hint: 'the Bordeaux magnet whose contact the brush was on while this unit arrived' },
    { key: 'lead', label: 'Bordeaux ahead', hint: 'how far Bordeaux’s brushes are ahead of Paris’s, in units', predict: false },
    { key: 'note', label: 'Note', predict: false },
  ]);

  // ---- Paris: what each segment puts on the line ------------------------------------------------------
  type Seg = { t0: Time; turn: number; idx: number };
  let cur: Seg | null = null;
  const parisLog: Seg[] = [];
  const units = Array.from({ length: SECTORS }, () => Array(UNITS).fill(0) as number[]);
  const lineDecoders = Array.from({ length: SECTORS }, () => new FiveUnitDecoder(BAUDOT, { shift: 'letters' }));
  /** Which Bordeaux contact read each Paris unit, by serial (turn·24 + segment). */
  const landing = new Map<number, string>();
  let pendingRow: { seg: Seg; v: number } | null = null;
  const pendingLineMarks: { t0: Time; t1: Time; text: string }[][] = Array.from({ length: SECTORS }, () => []);
  const lastChord = [0, 0, 0, 0];
  const lastShown = ['', '', '', ''];

  const writeRow = (seg: Seg, v: number) => {
    const r = roleOf(seg.idx);
    const serial = seg.turn * SEGMENTS + seg.idx;
    const lands = landing.get(serial);
    landing.delete(serial);
    let note = '';
    if (r.kind === 'key' && r.unit === UNITS - 1 && lastChord[r.sector] !== 0) {
      const c = lastChord[r.sector];
      const shown = lastShown[r.sector];
      note = `clerk ${r.sector + 1}: ${shown === ' ' ? (c === BAUDOT.ltrs ? 'letter blank' : 'figure blank') : shown} (${unitsOf(c)})`;
    }
    if (r.kind === 'correct' && r.sign > 0) note = 'correcting current';
    paper.row(
      {
        turn: seg.turn + 1,
        seg: seg.idx + 1,
        who: r.kind === 'key' ? `clerk ${r.sector + 1}` : r.kind === 'correct' ? 'correction' : 'spare',
        key: r.kind === 'key' ? KEY_NAMES[r.unit] : r.kind === 'correct' ? (r.sign > 0 ? '+' : '−') : '',
        sent: v > 0 ? '+' : v < 0 ? '−' : 'none',
        lands: lands ?? '—',
        lead: (Math.round(phaseLead(paris, bordeaux) * 100) / 100).toFixed(2),
        note,
      },
      note || undefined,
    );
  };

  /** The segment that just ended: the unit it carried, the sweep, the records. */
  const finishSegment = (seg: Seg, tEnd: Time) => {
    if (line.value > 0) plusTime += tEnd - lineSince;
    lineSince = tEnd;
    // what the unit was: the sign on the line for most of the segment (a key changed in the middle counts by its share)
    const plusMost = plusTime > 0.5 * (tEnd - seg.t0);
    plusTime = 0;
    const v = line.value === 0 ? 0 : plusMost ? 1 : -1;
    const r = roleOf(seg.idx);
    if (r.kind === 'key') {
      units[r.sector][r.unit] = v > 0 ? 1 : 0;
      pendingLineMarks[r.sector].push({ t0: seg.t0, t1: tEnd, text: KEY_NAMES[r.unit] });
      if (r.unit === UNITS - 1) {
        let c = 0;
        for (let u = 0; u < UNITS; u++) if (units[r.sector][u]) c |= 1 << u;
        lastChord[r.sector] = c;
        const marks = pendingLineMarks[r.sector];
        pendingLineMarks[r.sector] = [];
        if (c !== 0) {
          const ch = lineDecoders[r.sector].push(c);
          lastShown[r.sector] = ch;
          const color = SECTOR_COLORS[r.sector];
          for (const m of marks) lineTrack.mark(m.t0, m.t1, m.text, 0, color);
          lineTrack.mark(marks[0]?.t0 ?? seg.t0, tEnd, ch === ' ' ? (c === BAUDOT.ltrs ? 'ltrs' : 'figs') : ch, 1, color);
        }
        forms[r.sector].swept(c);
      }
    } else if (r.kind === 'correct' && recording()) {
      lineTrack.mark(seg.t0, tEnd, r.sign > 0 ? '+' : '−', 0, CORR_COLOR);
    }
    if (seg.idx === SEGMENTS - 1 && recording()) lineTrack.mark(tEnd - paris.turnTime, tEnd, `turn ${seg.turn + 1}`, 2);
    // the row for the segment before this one: by now Bordeaux has read it
    if (pendingRow && recording()) writeRow(pendingRow.seg, pendingRow.v);
    pendingRow = { seg, v };
  };

  const hookOffs: (() => void)[] = [];
  const attachParis = () =>
    hookOffs.push(
    paris.onSegment(
      0,
      (turn, idx) => {
        const now = sim.now;
        if (cur) finishSegment(cur, now);
        const r = roleOf(idx);
        putOnLine(r.kind === 'key' ? (keyboards[r.sector].isDown(r.unit) ? 1 : -1) : r.kind === 'correct' ? r.sign : 0);
        cur = { t0: now, turn, idx };
        parisLog.push(cur);
        if (parisLog.length > 80) parisLog.splice(0, parisLog.length - 60);
        for (let s = 0; s < SECTORS; s++) if (idx === cadenceSegment(s)) keyboards[s].cadence();
        if (idx === 0) {
          governFar();
          for (const k of landing.keys()) if (k < (turn - 2) * SEGMENTS) landing.delete(k);
          considerRest();
        }
        noteActivity();
      },
      { label: 'Paris: the brush reaches a segment' },
    ),
  );
  // a key pressed or let go while the brush is on its segment changes the current at once
  keyboards.forEach((k, s) =>
    offs.push(
      k.changed.on(({ unit, down }) => {
        wake();
        activeUntil = Math.max(activeUntil, sim.now + 2 * paris.turnTime);
        if (!cur) return;
        const r = roleOf(cur.idx);
        if (r.kind === 'key' && r.sector === s && r.unit === unit) putOnLine(down ? 1 : -1);
      }),
    ),
  );

  const parisSlotAt = (t: Time): Seg | null => {
    for (let i = parisLog.length - 1; i >= 0; i--) if (parisLog[i].t0 <= t) return parisLog[i];
    return null;
  };

  // ---- Bordeaux: the receiving contacts, the printers, the movable contact ----------------------------
  const traffic = Array.from({ length: SECTORS * UNITS }, (_, i) => i);
  const winStart: Time[] = Array(SEGMENTS).fill(0);
  const unitSource: (number | null)[][] = Array.from({ length: SECTORS }, () => Array(UNITS).fill(null));
  const pendingRelayMarks: { t0: Time; t1: Time; text: string; right: boolean }[][] = Array.from({ length: SECTORS }, () => []);
  let garbled = 0;
  let garbledSinceDrift = 0;
  let misrouted = 0;
  let worstLead = 0;

  const attachBordeaux = () =>
    hookOffs.push(
    bordeaux.onSegment(
      CONTACT_FROM,
      (_turn, idx) => {
        winStart[idx] = sim.now;
        worked[idx] = false;
        contacts[idx].set(true);
      },
      { only: traffic, label: 'Bordeaux: a receiving contact closes' },
    ),
    bordeaux.onSegment(
      CONTACT_TO,
      (_turn, idx) => {
        contacts[idx].set(false);
        const t0 = winStart[idx];
        const t1 = sim.now;
        const s = Math.floor(idx / UNITS);
        const u = idx % UNITS;
        const src = parisSlotAt((t0 + t1) / 2);
        const serial = src ? src.turn * SEGMENTS + src.idx : null;
        unitSource[s][u] = serial;
        const right = src !== null && src.idx === idx;
        if (serial !== null && !landing.has(serial)) landing.set(serial, `printer ${s + 1} · ${KEY_NAMES[u]}${right ? '' : ' ✗'}`);
        pendingRelayMarks[s].push({ t0, t1, text: KEY_NAMES[u], right });
        // the last unit of a sector: read the levers once the last armature has landed
        if (u === UNITS - 1) later(TAKE_AFTER, () => takeCombination(s, t1), `printer ${s + 1}: the combiner reads the levers`);
      },
      { only: traffic, label: 'Bordeaux: a receiving contact opens' },
    ),
    bordeaux.onSegment(MOVABLE_FROM, () => movable.set(true), { only: [CORR_MINUS], label: 'Bordeaux: brush on the movable contact' }),
    bordeaux.onSegment(
      0,
      () => {
        movable.set(false);
        pushLead();
        const l = phaseLead(paris, bordeaux);
        if (driftFrom !== null && Math.abs(l) > Math.abs(worstLead)) worstLead = l;
      },
      { only: [0], label: 'Bordeaux: off the movable contact' },
    ),
  );

  const takeCombination = (s: number, tTake: Time) => {
    let c = 0;
    for (let u = 0; u < UNITS; u++) {
      const k = s * UNITS + u;
      receivers[s].setMagnet(u, worked[k]);
      if (worked[k]) c |= 1 << u;
      if (worked[k] && unitSource[s][u] !== null && unitSource[s][u]! % SEGMENTS !== k) misrouted++;
    }
    receivers[s].take();
    const src = unitSource[s];
    const first = src[0];
    const ok = first !== null && first % SEGMENTS === s * UNITS && src.every((x, k) => x === first + k);
    const marks = pendingRelayMarks[s];
    pendingRelayMarks[s] = [];
    if (c === 0) return;
    if (recording() || !ok) {
      for (const m of marks) relayTrack.mark(m.t0, m.t1, m.text, 0, m.right ? SECTOR_COLORS[s] : ERROR_COLOR);
      const peek = new FiveUnitDecoder(BAUDOT, { shift: receivers[s].case }).push(c);
      relayTrack.mark(marks[0]?.t0 ?? tTake, tTake, peek === ' ' ? (c === BAUDOT.ltrs ? 'ltrs' : 'figs') : peek, 1, ok ? SECTOR_COLORS[s] : ERROR_COLOR);
    }
    later(PRINT_AFTER_TURNS * bordeaux.turnTime, () => printed(s, receivers[s].print(c, ok), tTake), `printer ${s + 1} prints`);
  };

  // ---- the shared message: your telegram on sector 1 ---------------------------------------------------
  const delivery: Delivery = { phase: 'waiting', printedAt: null, boyDeparts: null, boyArrives: null, deliveredAt: null };
  let printedHere = '';
  const yours = forms[0];
  const yourWho = () => (clerks[0].running ? 'your clerk' : 'you');
  offs.push(
    yours.reset.on(() => {
      printedHere = '';
      Object.assign(delivery, { phase: 'waiting', printedAt: null, boyDeparts: null, boyArrives: null, deliveredAt: null });
    }),
    yours.advanced.on(() => {
      if (delivery.phase === 'waiting') delivery.phase = 'sending';
      courier.record('encode', 'person', yourWho(), yours.codes.slice(-24).join(' '));
      courier.record('send', 'machine', 'your keyboard and the Paris distributor', `5 units a letter in sector 1 of 4, ${Math.round(paris.baud)} units a second on the line`);
      if (waitForYou) startOthers();
    }),
    yours.finished.on(() => {
      delivery.phase = 'printing';
      // the last letter prints within a turn; then the Bordeaux clerk takes the strip
      later(paris.turnTime * (1 + PRINT_AFTER_TURNS) + TAKE_AFTER, () => deliver(), 'the last letter is printed');
    }),
  );

  const inTelegram = (tTake: Time) => {
    const st = yours.startedAt;
    if (st === null) return false;
    const slack = 2 * paris.segmentTime;
    return tTake >= st - slack && (yours.finishedAt === null || tTake <= yours.finishedAt + slack);
  };

  const printed = (s: number, p: PrintedChar, tTake: Time) => {
    if (!p.ok) {
      garbled++;
      if (driftFrom !== null) garbledSinceDrift++;
    }
    if (s !== 0 || !p.ch || !inTelegram(tTake)) return;
    // no space at the very start, and never two
    let text = p.ch;
    const before = courier.message?.received ?? '';
    if (text === ' ' && (before === '' || before.endsWith(' '))) text = '';
    if (!text) return;
    courier.receive(text);
    printedHere += text;
    courier.record('carry', 'machine', 'the line, Paris to Bordeaux', `+ and − currents of ${Math.round(workingMilliamps())} mA, ${Math.round(paris.baud)} baud, sector 1 of 4`);
    courier.record('route', 'machine', 'the Bordeaux distributor', 'the units of sector 1 to the magnets of printer 1');
    courier.record('decode', 'machine', 'printer 1: five magnets, the combiner and the typewheel', printedHere);
    courier.record('hold', 'machine', 'the printed paper strip', `printed on the strip: ${printedHere}`);
  };

  const deliver = () => {
    if (delivery.phase !== 'printing') return;
    delivery.printedAt = sim.now;
    delivery.phase = 'gumming';
    later(
      GUM_TIME,
      () => {
        delivery.phase = 'with the boy';
        delivery.boyDeparts = sim.now;
        delivery.boyArrives = sim.now + travelTime(DELIVER_KM, 'messenger-boy');
        later(
          delivery.boyArrives - sim.now,
          () => {
            delivery.phase = 'delivered';
            delivery.deliveredAt = sim.now;
            courier.record('deliver', 'person', 'a messenger boy', 'the printed strip, gummed onto a telegram form');
            courier.record('understand', 'person', 'your friend', courier.message?.received ?? '');
          },
          'the messenger boy knocks',
        );
      },
      'the clerk has gummed the strip onto a form',
    );
  };

  // ---- the round: all four first telegrams printed --------------------------------------------------------
  let roundAt: Time | null = null;
  /** Each clerk's first telegram: its text, when its first chord and its last went out. */
  const firstRound: ({ text: string; start: Time; end: Time } | null)[] = [null, null, null, null];
  forms.forEach((f, s) =>
    offs.push(
      f.finished.on((t) => {
        if (firstRound[s] || f.startedAt === null) return;
        firstRound[s] = { text: s === 0 ? (courier.message?.text ?? '') : (f.source as LocalText).text, start: f.startedAt, end: t };
      }),
    ),
  );
  const checkRound = () => {
    if (roundAt !== null) return;
    const all = forms.every((f, s) => (s === 0 ? f.finishedAt !== null : finishedCount[s] > 0 || f.finishedAt !== null));
    if (!all) return;
    roundAt = sim.now;
    later(paris.turnTime * (1 + PRINT_AFTER_TURNS) + TAKE_AFTER, () => roundDone.emit(sim.now), 'all four telegrams are printed');
  };
  for (const f of forms) offs.push(f.finished.on(() => checkRound()));

  // ---- resting: with nothing sent for a while and Bordeaux held in step, stop stepping the brushes ----------
  // (they still turn on screen: their angle is a function of time). Anything that sends wakes them, in step.
  let resting = false;
  let idleSince: Time | null = null;
  const mayRest = params.rest !== false;
  const canRest = () =>
    !clerks.some((c) => c.running) &&
    !keyboards.some((k) => k.fingers.some(Boolean) || k.latched.some(Boolean)) &&
    pendingNext === 0 &&
    driftFrom === null &&
    cfg.correction &&
    cfg.farOffset > 0 &&
    cfg.farOffset < 0.9 * cfg.rpm * CORRECTION_STEP &&
    Math.abs(phaseLead(paris, bordeaux)) <= STEP_LIMIT &&
    sim.now > activeUntil;
  function considerRest() {
    if (!canRest()) {
      idleSince = null;
      return;
    }
    idleSince ??= sim.now;
    if (sim.now - idleSince >= REST_AFTER) rest();
  }
  function rest() {
    if (resting || !mayRest) return;
    resting = true;
    for (const off of hookOffs.splice(0)) off();
    // held in step by the corrector, Bordeaux turns on average at Paris's speed
    bordeaux.setPhase(paris.angle() + START_LEAD / SEGMENTS);
    bordeaux.setRpm(cfg.rpm);
    for (const sw of contacts) sw.set(false);
    movable.set(false);
    cur = null;
    pendingRow = null;
    lineTrack.mark(sim.now, sim.now + sec(1), 'nothing sent: the brushes turn, the corrector holds Bordeaux in step', 2);
  }
  function wake() {
    idleSince = null;
    if (!resting) return;
    resting = false;
    // the corrector has held Bordeaux in step all the while; its governor runs a little fast again
    bordeaux.setPhase(paris.angle() + START_LEAD / SEGMENTS);
    governFar();
    attachParis();
    attachBordeaux();
  }
  attachParis();
  attachBordeaux();

  // ---- the adapter (spec 2.2b) -----------------------------------------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'none', // the telegram was written before it came to the counter
    encode: 'person', // the clerk turns each letter into a chord of five keys
    send: 'machine', // the keyboard and the distributor put five units on the line
    carry: 'machine', // the line
    route: 'machine', // the Bordeaux distributor hands each sector's units to its own printer
    hold: 'machine', // the printed paper strip
    deliver: 'person', // a clerk gums the strip on a form; a messenger boy takes it
    decode: 'machine', // the printer's combiner and typewheel
    understand: 'person', // your friend reads it
    reply: 'none', // a reply is a new telegram, sent the same way back
  };
  const adapter: StationAdapter = {
    does,
    code: 'Baudot (five-unit)',
    encode: (text) => encodeBaudot(text),
    decode: (u) => decodeBaudot(u),
    carry: (opts) => {
      if (courier.allSent) return;
      wake();
      clerks[0].start(opts?.maxChars);
      activeUntil = Math.max(activeUntil, sim.now + 2 * paris.turnTime);
    },
  };

  const configure = (patch: Partial<BaudotConfig>) => {
    wake();
    const before = { ...cfg };
    Object.assign(cfg, patch);
    cfg.rpm = Math.min(210, Math.max(120, cfg.rpm));
    cfg.farOffset = Math.min(3, Math.max(-3, cfg.farOffset));
    cfg.others = Math.min(3, Math.max(0, Math.round(cfg.others)));
    cfg.sag = Math.min(10, Math.max(0, cfg.sag));
    if (cfg.rpm !== before.rpm) paris.setRpm(cfg.rpm);
    governFar();
    if (cfg.others !== before.others) {
      for (let s = 1; s < SECTORS; s++) {
        if (s <= cfg.others && othersStarted && !clerks[s].running && !forms[s].done) clerks[s].start();
        if (s > cfg.others && clerks[s].running) clerks[s].stop();
      }
    }
    changed.emit();
  };

  const sectors = (): SectorReport[] =>
    forms.map((f, s) => ({
      sector: s,
      text: s === 0 ? (courier.message?.text ?? '') : (f.source as LocalText).text,
      startedAt: f.startedAt,
      finishedAt: f.finishedAt,
      finished: s === 0 ? (f.finishedAt !== null ? 1 : 0) : finishedCount[s],
      printed: receivers[s].printed,
      wrong: receivers[s].wrong,
    }));

  const state = (): Record<string, unknown> => {
    const l = phaseLead(paris, bordeaux);
    return {
      'Paris distributor': `${round2(paris.rpm)} turns a minute`,
      'Bordeaux distributor': `${round2(bordeaux.rpm)} turns a minute`,
      'Bordeaux ahead of Paris': `${l.toFixed(2)} units`,
      'in step': Math.abs(l) <= STEP_LIMIT,
      corrector: cfg.correction ? 'working' : 'roller loose: not correcting',
      corrections: bordeaux.retards,
      'line rate': `${Math.round(paris.baud)} baud`,
      'line current at Bordeaux': `${(lineCurrent.value * 1000).toFixed(1)} mA`,
      'clerks at work': clerks.filter((c) => c.running).length,
      'your telegram': delivery.phase,
      sent: courier.message?.sent ?? 0,
      'printed wrong': garbled,
    };
  };

  return {
    adapter,
    get config() {
      return cfg;
    },
    configure,
    changed,
    paris,
    bordeaux,
    line,
    lineCurrent,
    lineCircuit,
    localCircuit,
    relay,
    magnets,
    corrector,
    keyboards,
    receivers,
    forms,
    clerks,
    press(unit, down) {
      wake();
      if (clerks[0].running) clerks[0].stop();
      keyboards[0].finger(unit, down);
    },
    sendAll: () => adapter.carry?.(),
    stopAuto: () => clerks[0].stop(),
    get autoRunning() {
      return clerks[0].running;
    },
    lead: () => phaseLead(paris, bordeaux),
    get inStep() {
      return Math.abs(phaseLead(paris, bordeaux)) <= STEP_LIMIT;
    },
    get corrections() {
      return bordeaux.retards;
    },
    get garbled() {
      return garbled;
    },
    get garbledSinceDrift() {
      return garbledSinceDrift;
    },
    get misrouted() {
      return misrouted;
    },
    delivery,
    sectors,
    startOthers,
    othersWaitForYou() {
      waitForYou = true;
    },
    roundDone,
    get roundAt() {
      return roundAt;
    },
    firstRound,
    drift(rate: number) {
      wake();
      cfg.sag = Math.max(0, rate);
      driftFrom = sim.now;
      worstLead = 0;
      changed.emit();
    },
    get driftFrom() {
      return driftFrom;
    },
    get worstLead() {
      return worstLead;
    },
    get resting() {
      return resting;
    },
    state,
    dispose() {
      for (const t of timers) sim.cancel(t);
      timers.clear();
      for (const off of offs) off();
      for (const off of hookOffs) off();
      for (const c of clerks) c.dispose();
      for (const k of keyboards) k.dispose();
      for (const r of receivers) r.dispose();
      for (const m of magnets) m.dispose();
      corrector.dispose();
      relay.dispose();
      paris.dispose();
      bordeaux.dispose();
      changed.clear();
      roundDone.clear();
    },
  };
}

/** The working current at Bordeaux, mA (Hodge: 15). */
function workingMilliamps(): number {
  return (MAIN_VOLTS / (LINE_OHMS + RELAY_OHMS + MAIN_R_INTERNAL)) * 1000;
}

/** A signal times a factor (A → mA for the Wire lens). */
function scaled(sig: Signal<number>, k: number): Signal<number> {
  const out = numSignal(sig.sim, `${sig.name} ×${k}`, sig.value * k);
  sig.on((c) => out.set(c.value * k));
  return out;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
