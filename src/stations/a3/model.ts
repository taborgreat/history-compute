/**
 * A3 · the printing telegraph and the stock ticker (1850s–1870s): the headless
 * machine. Calahan's three-wire stock printer of 1867, as Prescott describes
 * it, with three offices on the circuit.
 *
 *   central office                      the wires, through every office in turn
 *   battery + ─ letter contact ─── line ── office 1 ── office 2 ── office 3 ── earth   (letter magnets)
 *   battery + ─ figure contact ─── line ── office 1 ── office 2 ── office 3 ── earth   (figure magnets)
 *   battery + ─ print key ──────── line ── office 1 ── office 2 ── office 3 ── earth   (print magnets)
 *
 * "Several receivers are wired in series on one battery" (the patent): every
 * pulse goes through every office's magnet, so every wheel turns together,
 * as long as none of them misses a pulse.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { travelTime } from '../../core/carry';
import { Circuit, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatTimeOfDay, minutes, sec, type Time } from '../../core/time';
import { createBattery, type CellBattery, type CellType } from '../../parts/battery/model';
import { createLine, type LineWire } from '../../parts/wire/model';
import { Ticker, type Impression } from './ticker';
import { Transmitter, CALAHAN_TIMING, type Job, type JobRecord } from './transmitter';
import { FIGURES, LETTERS, decodeUnits, encodeUnits, printables, type WheelId } from './wheels';

/** The ticker circuits' cells: carbon (Bunsen, chromic acid), 2.028 V (Prescott 1888, vol. 1, p. 73); the resistance is assumed. */
export const CARBON_CELL: CellType = { id: 'bunsen-chromic', name: 'carbon cell (Bunsen, chromic acid)', volts: 2.028, ohms: 0.3, source: 'Prescott 1888 vol. 1 p. 73 (EMF); resistance assumed' };

export interface TickerConfig {
  /** Offices on the circuit. */
  offices: number;
  /** Cells in each wire's battery: "two carbon cells" a printer, and enough more for the line (Prescott 1888, p. 678). */
  cells: number;
  /** Length of each wire through the offices, miles. */
  miles: number;
  turnsPerMinute: number;
  /** Edison's unison stop (1871) fitted to every ticker. Calahan's 1867 printers had none. */
  unison: boolean;
}

export const DEFAULTS: TickerConfig = { offices: 3, cells: 8, miles: 1.5, turnsPerMinute: CALAHAN_TIMING.turnsPerMinute, unison: false };

/** The inspector walks from the company's office to a subscriber's (assumed: about a quarter of a mile, near the Exchange). */
export const INSPECTOR_KM = 0.4;
/** An office boy carries the torn-off tape across the street to your friend (assumed). */
export const DELIVER_KM = 0.3;

export interface Wire {
  id: WheelId | 'P';
  name: string;
  circuit: Circuit;
  battery: CellBattery;
  contact: Switch;
  line: LineWire;
}

export interface Office {
  index: number;
  name: string;
  ticker: Ticker;
  /** The inspector's visit, if one is under way. */
  inspector: { departs: Time; arrives: Time; done: Time | null } | null;
  /** Characters this office has printed wrong (not what the transmitter meant). */
  wrong: number;
  /** Printed since the last time its wheels were set. */
  wrongSinceSet: number;
  /** Times its wheels were set by the inspector or the unison. */
  resets: number;
}

export type TickerPhase = 'idle' | 'sending' | 'with the boy' | 'delivered';

export interface TickerModel extends StationModel {
  readonly config: Readonly<TickerConfig>;
  readonly transmitter: Transmitter;
  readonly wires: { L: Wire; F: Wire; P: Wire };
  readonly offices: Office[];
  readonly changed: Emitter<void>;
  readonly phase: TickerPhase;
  /** The text sent last (for repeating it). */
  readonly lastSent: string;
  /** Send the rest of the shared message. */
  sendMessage(opts?: { maxChars?: number }): void;
  /** Send any text as line traffic (a repeat, a test): it prints everywhere but does not move the message. */
  sendText(text: string): void;
  /** Press one key on the keyboard. */
  key(ch: string): void;
  /** Lose a pulse: at one office (its pawl slips), or on the line (a bad contact: every office misses it). */
  losePulse(where: number | 'line', wheel?: WheelId): void;
  /** Send the inspector to set an office's wheels. */
  inspect(office: number): void;
  /** Run every wheel round to the unison stop (if fitted). */
  unison(): void;
  configure(patch: Partial<TickerConfig>): void;
  /** Is an office's ticker in step with the transmitter? */
  inStep(office: number): boolean;
  clock(t?: Time): string;
  readonly deliveredAt: Time | null;
  /** The office boy's walk with your friend's tape, once he sets out. */
  readonly boyWalk: { departs: Time; arrives: Time } | null;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // the quotation was written down at the Exchange before it reached the operator
  encode: 'machine', // the transmitter turns each character into a count of pulses
  send: 'machine', // its contacts and the battery
  carry: 'machine', // three wires through every office
  route: 'none', // one circuit: every office prints everything
  hold: 'machine', // the printed tape
  deliver: 'person', // an office boy
  decode: 'machine', // the type wheels print the characters
  understand: 'person',
  reply: 'none',
};

export function createTickerModel(ctx: ModelContext): TickerModel {
  const { sim, courier, wire, paper, params } = ctx;
  if (sim.clockStart === null) sim.clockStart = 10;
  if (sim.dateStart === null) sim.dateStart = '15 November 1867';
  const cfg: TickerConfig = { ...DEFAULTS };
  for (const k of ['offices', 'cells', 'miles', 'turnsPerMinute'] as const) if (typeof params[k] === 'number') cfg[k] = params[k] as number;
  if (typeof params.unison === 'boolean') cfg.unison = params.unison;
  cfg.offices = Math.max(1, Math.min(6, Math.round(cfg.offices)));
  const changed = new Emitter<void>();

  // ---- three circuits, each through every office in series ----------------------------------------------
  const makeWire = (id: WheelId | 'P', name: string): { w: Wire; nodes: { a: number; b: number }[] } => {
    const c = new Circuit(sim, name);
    const top = c.node('battery +');
    const out = c.node('after the contact');
    const far = c.node('line, at the first office');
    const battery = createBattery(c, top, c.gnd, { cells: cfg.cells, cell: CARBON_CELL, name: `${name} battery` });
    const contact = c.switch(`${name} contact`, top, out, false);
    const line = createLine(c, out, far, { miles: cfg.miles, wire: 'iron-no9', name: `${name} line` });
    const nodes: { a: number; b: number }[] = [];
    let at = far;
    for (let k = 0; k < cfg.offices; k++) {
      const next = k === cfg.offices - 1 ? c.gnd : c.node(`after office ${k + 1}`);
      nodes.push({ a: at, b: next });
      at = next;
    }
    return { w: { id, name, circuit: c, battery, contact, line }, nodes };
  };
  const L = makeWire('L', 'letter wire');
  const F = makeWire('F', 'figure wire');
  const P = makeWire('P', 'print wire');
  const wires = { L: L.w, F: F.w, P: P.w };
  const offices: Office[] = Array.from({ length: cfg.offices }, (_, k) => {
    const t = new Ticker(sim, `Office ${k + 1}`, {
      letters: { circuit: L.w.circuit, ...L.nodes[k] },
      figures: { circuit: F.w.circuit, ...F.nodes[k] },
      print: { circuit: P.w.circuit, ...P.nodes[k] },
    });
    t.unisonFitted = cfg.unison;
    return { index: k, name: k === 0 ? 'Office 1 (your friend’s)' : `Office ${k + 1}`, ticker: t, inspector: null, wrong: 0, wrongSinceSet: 0, resets: 0 };
  });
  const tx = new Transmitter(sim, { L: L.w.contact, F: F.w.contact, P: P.w.contact }, { ...CALAHAN_TIMING, turnsPerMinute: cfg.turnsPerMinute });

  // ---- the Wire lens --------------------------------------------------------------------------------------------
  wire.span = sec(12);
  const tracks = {
    L: wire.track({ id: 'L', label: 'Letter wire', kind: 'digital', high: 'pulse', low: 'off', color: '#ffb347' }),
    F: wire.track({ id: 'F', label: 'Figure wire', kind: 'digital', high: 'pulse', low: 'off', color: '#6fd3ff' }),
    P: wire.track({ id: 'P', label: 'Print wire', kind: 'digital', high: 'print', low: 'off', color: '#7ee081' }),
  };
  for (const w of ['L', 'F', 'P'] as const) tracks[w].push(false);
  const stepTracks = offices.map((o) => wire.track({ id: `step${o.index}`, label: `${o.name.replace(' (your friend’s)', '')}: in step`, kind: 'digital', high: 'in step', low: 'out of step', color: '#c9a2ff' }));
  stepTracks.forEach((t) => t.push(true));
  tx.edge.on((e) => tracks[e.wire].push(e.on, e.t));

  // ---- Paper lens: one row per character -------------------------------------------------------------------------------
  const defineSheet = () =>
    paper.define('Characters sent', [
      { key: 'key', label: 'Key', hint: 'the character the operator sent' },
      { key: 'L', label: 'Letter pulses', hint: 'makes and breaks on the letter wire' },
      { key: 'F', label: 'Figure pulses', hint: 'makes and breaks on the figure wire' },
      { key: 'dials', label: 'Dials', hint: 'where the transmitter’s count says the wheels stand: letter wheel, figure wheel' },
      ...offices.map((o) => ({ key: `o${o.index}`, label: `Office ${o.index + 1} prints`, hint: `what ${o.name} printed` })),
    ]);
  defineSheet();

  // ---- the shared message ----------------------------------------------------------------------------------------------
  let phase: TickerPhase = 'idle';
  let deliveredAt: Time | null = null;
  let boyWalk: { departs: Time; arrives: Time } | null = null;
  let lastSent = '';
  const timers: EventHandle[] = [];
  const later = (dt: Time, fn: () => void, label: string) => timers.push(sim.after(dt, fn, label));
  /** Characters of the message in jobs handed to the transmitter but not yet printed, by job. */
  const messageJobs = new Set<Job>();
  let msgStart = 0;
  let advanced = 0;
  let friendCopy = '';
  let lastPrintAt: Record<number, Impression | null> = {};
  const printedThisJob = new Map<number, string>();

  offices.forEach((o) =>
    o.ticker.printed.on((imp) => {
      lastPrintAt[o.index] = imp;
      printedThisJob.set(o.index, imp.text);
      const job = tx.current;
      const meant = job && job.kind === 'print' ? job.p.ch : null;
      if (meant !== null && imp.text !== meant) {
        o.wrong++;
        o.wrongSinceSet++;
      }
      // your friend's office: what it prints of the message is what the far end received
      if (o.index === 0 && job && job.kind === 'print' && messageJobs.has(job)) {
        courier.receive(imp.text);
        friendCopy += imp.text;
        courier.record('decode', 'machine', "the ticker's type wheels at your friend's office", friendCopy);
        courier.record('hold', 'machine', 'the printed tape', `${o.ticker.tape.cell} spaces of tape: ${friendCopy}`);
      }
      changed.emit();
    }),
  );

  tx.started.on(() => printedThisJob.clear());
  tx.done.on((r: JobRecord) => {
    // the Wire lens: what each wire carried for this character, and the character under the print wire
    const label = r.job.kind === 'print' ? (r.job.p.ch === ' ' ? '␣' : r.job.p.ch) : 'unison';
    if (r.L) tracks.L.mark(r.t0, r.t1, `${r.L}`, 0);
    if (r.F) tracks.F.mark(r.t0, r.t1, `${r.F}`, 0);
    tracks.P.mark(r.t0, r.t1, label, 1);
    offices.forEach((o, i) => stepTracks[i].push(inStep(o.index)));
    // the Paper lens
    const row: Record<string, string | number> = { key: label, L: r.L, F: r.F, dials: `${LETTERS.charAt(r.l) || '·'} ${FIGURES.charAt(r.f) || '·'}` };
    for (const o of offices) row[`o${o.index}`] = r.job.kind === 'print' ? (printedThisJob.get(o.index) ?? '—') : o.ticker.heldAtUnison('L') ? 'held at blank' : '';
    paper.row(row);
    // the shared message moves on as each of its characters goes out
    if (r.job.kind === 'print' && messageJobs.has(r.job)) {
      messageJobs.delete(r.job);
      const upTo = r.job.message!.to;
      if (upTo > advanced) {
        courier.advance(upTo - advanced);
        advanced = upTo;
      }
      courier.record('encode', 'machine', 'the transmitter, turning each character into a count of pulses', `${label}: ${r.L} letter, ${r.F} figure pulses`);
      courier.record('send', 'machine', "the transmitter's contacts and the carbon battery", `${tx.pulses.L} letter, ${tx.pulses.F} figure and ${tx.pulses.P} print pulses so far`);
      courier.record('carry', 'machine', `three wires through ${offices.length} offices in turn, earth return`, `${cfg.miles} miles of iron wire each`);
      if (messageJobs.size === 0) finishMessage();
    }
    changed.emit();
  });

  const finishMessage = () => {
    if (!courier.allSent) return;
    // the far end has the whole quotation: an office boy tears off the tape and takes it to your friend
    phase = 'with the boy';
    const takes = travelTime(DELIVER_KM, 'messenger-boy');
    boyWalk = { departs: sim.now, arrives: sim.now + takes };
    later(
      takes,
      () => {
        deliveredAt = sim.now;
        phase = 'delivered';
        courier.record('deliver', 'person', 'an office boy', 'the torn-off tape');
        courier.record('understand', 'person', 'your friend', friendCopy);
        changed.emit();
      },
      'the office boy hands over the tape',
    );
    changed.emit();
  };

  const jobsFor = (text: string, message: boolean, offset: number): Job[] =>
    printables(text).map((p) => ({ kind: 'print' as const, p, message: message ? { from: offset + p.from, to: offset + p.to } : null }));

  const sendMessage = (opts: { maxChars?: number } = {}) => {
    const rest = Array.from(courier.remaining());
    // one part of the message at a time from this desk
    if (!rest.length || messageJobs.size > 0) return;
    const n = Math.min(opts.maxChars ?? Infinity, rest.length);
    const text = rest.slice(0, n).join('');
    const m = courier.message;
    msgStart = 0;
    advanced = 0;
    const all = m ? Array.from(m.text) : [];
    const prev = m && m.sent > 0 ? all[m.sent - 1] : '';
    const jobs = jobsFor(text, true, 0);
    // picking up after a word break on another machine: a space first, so the far end's copy has one
    if (m && m.received.length > 0 && !m.received.endsWith(' ') && (/\s/.test(prev) || /\s/.test(rest[0])) && jobs.length)
      jobs.unshift({ kind: 'print', p: { ch: ' ', wheel: 'space', index: 0, from: 0, to: 0 }, message: { from: 0, to: 0 } });
    if (!jobs.length) {
      courier.advance(n);
      return;
    }
    // characters the code cannot carry at the end still count as sent with the last one
    jobs[jobs.length - 1] = { ...(jobs[jobs.length - 1] as Extract<Job, { kind: 'print' }>), message: { from: (jobs[jobs.length - 1] as Extract<Job, { kind: 'print' }>).message!.from, to: n } };
    for (const j of jobs) messageJobs.add(j);
    lastSent = text;
    phase = 'sending';
    deliveredAt = null;
    boyWalk = null;
    tx.enqueue(jobs);
    changed.emit();
  };
  void msgStart;

  const sendText = (text: string) => {
    const jobs = jobsFor(text, false, 0);
    if (!jobs.length) return;
    tx.enqueue(jobs);
    lastSent = text;
    changed.emit();
  };

  const inStep = (k: number) => {
    const t = offices[k].ticker;
    return t.ratchets.L.tooth === tx.l && t.ratchets.F.tooth === tx.f;
  };

  const inspect = (k: number) => {
    const o = offices[k];
    if (!o || (o.inspector && o.inspector.done === null)) return;
    const departs = sim.now;
    const arrives = departs + travelTime(INSPECTOR_KM, 'foot');
    o.inspector = { departs, arrives, done: null };
    changed.emit();
    const tryToSet = () => {
      // the central office brings its dials to rest; he sets the wheels to match
      if (tx.busy) {
        later(sec(1), tryToSet, 'the inspector waits for the line to be quiet');
        return;
      }
      o.ticker.setWheels(tx.l, tx.f);
      o.resets++;
      o.wrongSinceSet = 0;
      o.inspector!.done = sim.now;
      stepTracks[k].push(inStep(k));
      changed.emit();
    };
    later(arrives - departs, tryToSet, `the inspector reaches ${o.name}`);
  };

  const losePulse = (where: number | 'line', w: WheelId = 'L') => {
    if (where === 'line') tx.shortPulse(w);
    else offices[where]?.ticker.losePulse(w);
    changed.emit();
  };

  const unison = () => {
    if (!cfg.unison) return;
    tx.enqueue([{ kind: 'unison' }]);
    const after = tx.done.on((r) => {
      if (r.job.kind !== 'unison') return;
      after();
      for (const o of offices) {
        o.resets++;
        o.wrongSinceSet = 0;
      }
    });
  };

  const configure = (patch: Partial<TickerConfig>) => {
    Object.assign(cfg, patch);
    cfg.cells = Math.max(1, Math.min(40, Math.round(cfg.cells)));
    cfg.miles = Math.max(0.1, Math.min(50, cfg.miles));
    cfg.turnsPerMinute = Math.max(5, Math.min(60, cfg.turnsPerMinute));
    for (const w of Object.values(wires)) {
      w.battery.setCells(cfg.cells);
      w.line.setMiles(cfg.miles);
    }
    tx.timing = { ...tx.timing, turnsPerMinute: cfg.turnsPerMinute };
    for (const o of offices) o.ticker.unisonFitted = cfg.unison;
    changed.emit();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'pulse counts (step by step: no fixed code)',
    encode: encodeUnits,
    decode: decodeUnits,
    carry: (opts) => sendMessage(opts),
  };

  const clock = (t: Time = sim.now) => formatTimeOfDay(sim.timeOfDay(t) ?? 0);

  return {
    adapter,
    get config() {
      return cfg;
    },
    transmitter: tx,
    wires,
    offices,
    changed,
    get phase() {
      return phase;
    },
    get lastSent() {
      return lastSent;
    },
    get deliveredAt() {
      return deliveredAt;
    },
    get boyWalk() {
      return boyWalk;
    },
    sendMessage,
    sendText,
    key: (ch) => sendText(ch),
    losePulse,
    inspect,
    unison,
    configure,
    inStep,
    clock,
    state: () => ({
      date: sim.dateStart,
      time: clock(),
      offices: offices.length,
      'pulses sent': `${tx.pulses.L} letter, ${tx.pulses.F} figure, ${tx.pulses.P} print`,
      dials: `${LETTERS.charAt(tx.l) || 'blank'} / ${FIGURES.charAt(tx.f) || 'blank'}`,
      ...Object.fromEntries(offices.map((o) => [o.name, `${inStep(o.index) ? 'in step' : 'OUT OF STEP'}: ${o.ticker.reading.slice(-20)}`])),
      'unison stop': cfg.unison ? 'fitted' : 'not fitted (1867)',
      phase,
      'line current (letter wire, mA)': Math.round(wires.L.line.current * 1000),
      sent: courier.message?.sent ?? 0,
    }),
    dispose() {
      for (const t of timers) sim.cancel(t);
      tx.dispose();
      for (const o of offices) o.ticker.dispose();
      changed.clear();
      void lastPrintAt;
      lastPrintAt = {};
    },
  };
}
