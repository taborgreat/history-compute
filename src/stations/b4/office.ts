/**
 * The B4 office, headless: one 10 × 10 crossbar switch (the shared crossbar
 * part) with a subscriber's line on each vertical and a junctor on each row,
 * two registers and a marker. Every relay and magnet is the shared relay part
 * on a solved circuit; the telephones and dials are the shared parts.
 *
 *   each line:     battery ─ line relay L ─ cut-off relay's break contact ─┬─ the line ─ dial springs ─ telephone ─ earth
 *                  battery ─ register j's pulsing winding ─ register connector ┤
 *                  battery ─ junctor k's winding ─ crosspoint (k, this vertical) ┘
 *   select magnets: battery ─ select magnet r ─ marker's select contact r ─ earth
 *   hold magnets:   battery ─ hold magnet c ─┬─ marker's hold contact c ─ earth
 *                                            └─ crosspoint (k, c), sleeve springs ─ junctor k's hold contact ─ earth
 *   cut-off relays: battery ─ cut-off c ─┬─ register connector (sleeve) ─ earth
 *                                        └─ hold magnet c's off-normal springs ─ earth
 *
 * A call: the caller's line relay pulls in; the register finder bridges an
 * idle register on (its cut-off relay takes the line relay off); the caller
 * dials into the register, whose pulsing relay follows the breaks and whose
 * slow series relay ends each digit; with two digits stored, the register calls
 * the marker. The marker translates the number to a vertical, tests the line,
 * finds a free row, operates its select magnet, then the two hold magnets, lets
 * the select magnet go, and hands the call to that row's junctor, whose hold
 * contact now holds both hold magnets through the crosspoints' sleeve springs.
 * The register and the marker are free again. The junctor rings the called
 * line until it answers, feeds both lines, and lets the hold magnets go when
 * the caller hangs up.
 *
 * Simplifications (named in then.ts): one switch is the whole office (in a
 * real No. 1 crossbar office calls crossed line link and trunk link frames);
 * a register is bridged onto a line by a "register connector" outside the
 * grid; the register's counting chain is a count, its digit relays are shown
 * in the 2-out-of-5 code; the marker's own relays are its timed steps; the
 * lines are single wires with an earth return.
 */
import { Circuit, type NodeId, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { CrossbarSwitch } from '../../parts/crossbar/model';
import { createDial, type RotaryDial } from '../../parts/dial/model';
import { createRelay, type Relay } from '../../parts/relay/model';
import { EXCHANGE_VOLTS, SWITCH_RELAYS } from '../../parts/selector/circuits';
import { createTelephoneSet, SOLID_BACK_CB, type TelephoneSet } from '../../parts/telephone/model';
import { RingingMachine } from '../../parts/telephone/ringing';
import { FIND_REGISTER, LINE_OHMS, MARKER_STEPS, REGISTERS, SUBSCRIBERS, type MarkerStep } from './common';

/** The 2-out-of-5 code of Bell's crossbar registers: each digit on two of five relays, weighted 0, 1, 2, 4, 7 (0 is 4 + 7). */
export const TWO_OF_FIVE = [0, 1, 2, 4, 7] as const;
export function twoOfFive(digit: number): [number, number] {
  if (digit === 0) return [4, 7];
  for (const a of TWO_OF_FIVE) for (const b of TWO_OF_FIVE) if (a < b && a + b === digit) return [a, b];
  return [0, digit];
}

// --- the parts of the office ----------------------------------------------------------------------------------

export interface Line {
  vertical: number;
  number: string;
  who: string;
  set: TelephoneSet;
  dial: RotaryDial;
  circuit: Circuit;
  /** The line relay: pulls in when the receiver comes off with nothing else on the line. */
  L: Relay;
  /** The cut-off relay: takes the line relay off when a register or a junctor has the line. */
  CO: Relay;
  /** The line at the office, where registers and junctors join it. */
  tip: NodeId;
  made: Signal<boolean>;
  ringSwitch: Switch;
}

export type RegisterState = 'idle' | 'dial tone' | 'dialling' | 'waiting for the marker' | 'with the marker';

export interface Register {
  index: number;
  /** The pulsing relay: one winding on each line (only the line it is bridged onto carries current). */
  P: Relay;
  /** Held while the caller's loop is closed; slow to release (about 0.3 s). */
  HR: Relay;
  /** Up through each train of pulses, back in the pause: ends each digit (about 0.15 s). */
  SR: Relay;
  circuit: Circuit;
  state: RegisterState;
  line: number | null;
  digits: number[];
  /** Pulses counted in the digit now coming in. */
  count: number;
  /** The register connector's contacts onto each line: tip (in the line's circuit) and sleeve (in the cut-off circuit). */
  connect: { tip: Switch; sleeve: Switch }[];
  since: Time;
  /** Total time it was in use this run, µs. */
  busyFor: Time;
  busy: Signal<boolean>;
}

export type JunctorMode = 'idle' | 'ringing' | 'talking' | 'busy tone';

export interface Junctor {
  row: number;
  /** Its supervisory relays, one winding on each line (slow to release, like a hold relay). */
  sup: Relay[];
  /** Its hold contact: earth on the row's sleeve lead, holding the hold magnets through the crosspoints. */
  hold: Switch;
  mode: JunctorMode;
  calling: number | null;
  called: number | null;
  since: Time;
  callerSeen: boolean;
  calls: number;
}

export interface MarkerJob {
  n: number;
  register: number;
  from: number;
  dialled: string;
  to: number | null;
  test: 'idle' | 'busy' | 'vacant' | null;
  rowsInUse: number[];
  row: number | null;
  t0: Time;
  t1: Time | null;
  /** When the register was first bridged on, for its time. */
  registerSince: Time;
}

export interface OfficeOptions {
  registers?: number;
  /** The marker's translator: directory number → vertical. */
  translator?: Map<string, number>;
}

/** The whole office. */
export class Office {
  readonly lines: Line[];
  readonly registers: Register[];
  readonly junctors: Junctor[];
  readonly xb: CrossbarSwitch;
  readonly selectCircuit: Circuit;
  readonly holdCircuit: Circuit;
  readonly cutoffCircuit: Circuit;
  readonly ringCircuit: Circuit;
  readonly machine: RingingMachine;
  /** The marker's own contacts on the select and hold magnets. */
  readonly markerSelect: Switch[];
  readonly markerHold: Switch[];
  /** The translator: number → vertical. "Rewiring" it is changing these cross-connections. */
  readonly translator: Map<string, number>;
  /** The marker's state. */
  marker: { busy: boolean; step: MarkerStep | null; job: MarkerJob | null; queue: number[]; busyFor: Time; jobs: MarkerJob[] } = { busy: false, step: null, job: null, queue: [], busyFor: 0, jobs: [] };
  readonly markerBusy: Signal<boolean>;
  /** Lines waiting for a register (dial tone delay), first come first served. */
  readonly waiting: number[] = [];
  readonly changed = new Emitter<void>();
  /** Every call the marker set up (connected or busy). */
  readonly setUp = new Emitter<MarkerJob>();
  /** Most rows in use at once this run. */
  maxRows = 0;
  private readonly handles = new Set<EventHandle>();
  private jobNo = 0;

  constructor(
    private readonly sim: Sim,
    o: OfficeOptions = {},
  ) {
    this.translator = o.translator ?? new Map(SUBSCRIBERS.map((s) => [s.number, s.vertical]));
    const nReg = Math.max(1, Math.min(3, o.registers ?? REGISTERS));
    // ---- the crossbar switch, its select and hold circuits -------------------------------------------------
    this.selectCircuit = battery(sim, 'select magnets');
    this.holdCircuit = battery(sim, 'hold magnets and sleeves');
    this.cutoffCircuit = battery(sim, 'cut-off relays');
    const sc = this.selectCircuit;
    const hc = this.holdCircuit;
    const markerSelect: Switch[] = [];
    const markerHold: Switch[] = [];
    const holdNodes: NodeId[] = [];
    this.xb = new CrossbarSwitch(sim, {
      name: 'the crossbar switch',
      select: (r) => {
        const n = sc.node(`select magnet ${r}`);
        markerSelect.push(sc.switch(`marker: select contact ${r}`, n, sc.gnd, false));
        return { circuit: sc, a: bus(sc), b: n };
      },
      hold: (c) => {
        const n = hc.node(`hold magnet ${c}: sleeve`);
        holdNodes.push(n);
        markerHold.push(hc.switch(`marker: hold contact ${c}`, n, hc.gnd, false));
        return { circuit: hc, a: bus(hc), b: n };
      },
    });
    this.markerSelect = markerSelect;
    this.markerHold = markerHold;
    this.markerBusy = boolSignal(sim, 'marker busy', false);

    // ---- the lines -------------------------------------------------------------------------------------------
    this.ringCircuit = new Circuit(sim, 'ringing');
    const rs = this.ringCircuit.node('ringing machine');
    this.machine = new RingingMachine(sim, this.ringCircuit, rs);
    this.lines = SUBSCRIBERS.map((s) => this.buildLine(s.vertical, s.number, s.who, rs));

    // ---- the registers ---------------------------------------------------------------------------------------
    this.registers = Array.from({ length: nReg }, (_, j) => this.buildRegister(j));

    // ---- the junctors, one on each row, and the sleeves -------------------------------------------------------------
    this.junctors = Array.from({ length: this.xb.rows }, (_, k) => {
      const jk = hc.node(`junctor ${k}: sleeve lead`);
      const hold = hc.switch(`junctor ${k}: hold contact`, jk, hc.gnd, false);
      for (let c = 0; c < this.xb.cols; c++) this.xb.crosspointContact(k, c, hc, holdNodes[c], jk, `crosspoint ${k},${c} (sleeve)`);
      const sup = this.lines.map((line) => {
        const jx = line.circuit.node(`junctor ${k}`);
        const r = createRelay(sim, { name: `junctor ${k}: supervisory relay on ${line.number}`, ...SWITCH_RELAYS.hold, ohms: 400, windings: [{ circuit: line.circuit, a: bus(line.circuit), b: jx }] });
        this.xb.crosspointContact(k, line.vertical, line.circuit, jx, line.tip, `crosspoint ${k},${line.vertical}`);
        return r;
      });
      const j: Junctor = { row: k, sup, hold, mode: 'idle', calling: null, called: null, since: 0, callerSeen: false, calls: 0 };
      sup.forEach((r, i) => r.operated.on(() => this.supervise(j, i)));
      return j;
    });
    // the cut-off relays: held through a register connector, or through the line's hold magnet's off-normal springs
    this.lines.forEach((line, c) => {
      const cc = this.cutoffCircuit;
      const ci = line.CO.coils[0].b;
      this.xb.magnetContact('hold', c, cc, ci, cc.gnd, 'NO', `hold magnet ${c} off-normal springs (cut-off)`);
      for (const r of this.registers) {
        const sleeve = cc.switch(`register ${r.index + 1} connector: sleeve on ${line.number}`, ci, cc.gnd, false);
        r.connect[c].sleeve = sleeve;
      }
    });
    this.xb.changed.on(() => {
      const busy = this.junctors.filter((j) => j.mode !== 'idle').length;
      this.maxRows = Math.max(this.maxRows, busy);
      this.changed.emit();
    });
  }

  // ---- building ------------------------------------------------------------------------------------------------

  private buildLine(vertical: number, number: string, who: string, ringBus: NodeId): Line {
    const sim = this.sim;
    const c = battery(sim, `line ${number}`);
    const tip = c.node(`line ${number} at the office`);
    const x = c.node(`line ${number}: line relay`);
    const house = c.node(`line ${number} at the telephone`);
    const afterDial = c.node(`line ${number}: after the dial`);
    const L = createRelay(sim, { name: `line relay ${number}`, ...SWITCH_RELAYS.line, ohms: 400, windings: [{ circuit: c, a: bus(c), b: x }] });
    const coNode = this.cutoffCircuit.node(`cut-off relay ${number}`);
    const CO = createRelay(sim, { name: `cut-off relay ${number}`, ...SWITCH_RELAYS.switching, windings: [{ circuit: this.cutoffCircuit, a: bus(this.cutoffCircuit), b: coNode }] });
    CO.contact(c, x, tip, 'NC', `cut-off relay ${number}: break contact`);
    const wire = c.resistor(`line ${number}`, tip, house, LINE_OHMS);
    const springs = c.switch(`line ${number}: dial impulse springs`, house, afterDial, true);
    const rc = this.ringCircuit;
    const rl = rc.node(`line ${number} (ringing)`);
    const rb = rc.node(`line ${number}: bell`);
    const ringSwitch = rc.switch(`ringing onto line ${number}`, ringBus, rl, false);
    rc.resistor(`line ${number} (ringing)`, rl, rb, LINE_OHMS);
    const set = createTelephoneSet(sim, { name: `${who === 'you' ? 'your' : who === 'your friend' ? 'your friend’s' : `${who}’s`} telephone`, talk: { circuit: c, a: afterDial, b: c.gnd }, ring: { circuit: rc, a: rb, b: rc.gnd }, transmitter: SOLID_BACK_CB });
    const shunt = c.switch(`line ${number}: dial off-normal springs`, set.receiver.coil.a, set.receiver.coil.b, false);
    const dial = createDial(sim);
    dial.contact.on((ch) => springs.set(ch.value));
    dial.offNormal.on((ch) => shunt.set(ch.value));
    const made = boolSignal(sim, `line ${number} made`, false);
    c.solved.on(() => made.set(Math.abs(wire.current) > 0.004));
    const line: Line = { vertical, number, who, set, dial, circuit: c, L, CO, tip, made, ringSwitch };
    // the line relay calls for a register
    L.operated.on((ch) => {
      if (ch.value) this.requestRegister(vertical);
      else this.cancelRequest(vertical);
    });
    return line;
  }

  private buildRegister(j: number): Register {
    const sim = this.sim;
    const c = battery(sim, `register ${j + 1}`);
    const connect = this.lines.map((line) => {
      const rx = line.circuit.node(`register ${j + 1}`);
      const tip = line.circuit.switch(`register ${j + 1} connector: tip on ${line.number}`, rx, line.tip, false);
      return { tip, sleeve: null as unknown as Switch, rx };
    });
    const P = createRelay(sim, {
      name: `register ${j + 1}: pulsing relay`,
      ...SWITCH_RELAYS.line,
      ohms: 400,
      windings: this.lines.map((line, i) => ({ circuit: line.circuit, a: bus(line.circuit), b: connect[i].rx, name: `register ${j + 1}: pulsing relay (on ${line.number})` })),
    });
    const hr = c.node('hold relay');
    P.contact(c, bus(c), hr, 'NO', `register ${j + 1}: P make`);
    const HR = createRelay(sim, { name: `register ${j + 1}: hold relay`, ...SWITCH_RELAYS.hold, windings: [{ circuit: c, a: hr, b: c.gnd }] });
    const y = c.node('after HR');
    const s = c.node('series relay');
    HR.contact(c, bus(c), y, 'NO', `register ${j + 1}: HR make`);
    P.contact(c, y, s, 'NC', `register ${j + 1}: P break`);
    const SR = createRelay(sim, { name: `register ${j + 1}: series relay`, ...SWITCH_RELAYS.rotarySeries, windings: [{ circuit: c, a: s, b: c.gnd }] });
    const reg: Register = {
      index: j,
      P,
      HR,
      SR,
      circuit: c,
      state: 'idle',
      line: null,
      digits: [],
      count: 0,
      connect: connect.map((x) => ({ tip: x.tip, sleeve: x.sleeve })),
      since: 0,
      busyFor: 0,
      busy: boolSignal(sim, `register ${j + 1} busy`, false),
    };
    // a pulse: the pulsing relay falls back at a break of the line (while the register is taking digits)
    P.magnet.struck.on((side) => {
      if (side !== 'back' || (reg.state !== 'dial tone' && reg.state !== 'dialling')) return;
      if (HR.side !== 'front') return;
      reg.count++;
      if (reg.state === 'dial tone') reg.state = 'dialling';
      this.changed.emit();
    });
    // the end of a digit: the series relay falls back in the pause
    SR.operated.on((ch) => {
      if (ch.value || reg.state !== 'dialling' || reg.count === 0) return;
      reg.digits.push(reg.count >= 10 ? 0 : reg.count);
      reg.count = 0;
      if (reg.digits.length >= 2) {
        reg.state = 'waiting for the marker';
        this.marker.queue.push(j);
        this.runMarker();
      }
      this.changed.emit();
    });
    // the caller hangs up while the register has the line: it lets go
    HR.operated.on((ch) => {
      if (ch.value || reg.state === 'idle' || reg.state === 'with the marker') return;
      if (reg.state === 'waiting for the marker') this.marker.queue = this.marker.queue.filter((q) => q !== j);
      this.freeRegister(reg);
    });
    return reg;
  }

  // ---- the register finder ---------------------------------------------------------------------------------------

  private requestRegister(vertical: number): void {
    if (this.waiting.includes(vertical)) return;
    this.waiting.push(vertical);
    this.later(FIND_REGISTER, () => this.serveWaiting(), 'the register finder');
  }

  private cancelRequest(vertical: number): void {
    const i = this.waiting.indexOf(vertical);
    if (i >= 0) this.waiting.splice(i, 1);
  }

  private serveWaiting(): void {
    while (this.waiting.length) {
      const reg = this.registers.find((r) => r.state === 'idle');
      if (!reg) return;
      const v = this.waiting.shift()!;
      const line = this.lines[v];
      if (line.L.side !== 'front') continue;
      reg.state = 'dial tone';
      reg.line = v;
      reg.digits = [];
      reg.count = 0;
      reg.since = this.sim.now;
      reg.busy.set(true);
      reg.connect[v].tip.set(true);
      reg.connect[v].sleeve.set(true);
      this.changed.emit();
    }
  }

  private freeRegister(reg: Register): void {
    if (reg.line !== null) {
      reg.connect[reg.line].tip.set(false);
      reg.connect[reg.line].sleeve.set(false);
    }
    if (reg.state !== 'idle') reg.busyFor += this.sim.now - reg.since;
    reg.state = 'idle';
    reg.line = null;
    reg.count = 0;
    reg.busy.set(false);
    this.changed.emit();
    this.later(0, () => this.serveWaiting(), 'a register is free');
  }

  // ---- the marker ---------------------------------------------------------------------------------------------------

  /** A line's state as the marker tests it: in use if its cut-off relay is up or its receiver is off (its line relay up). */
  lineBusy(v: number): boolean {
    const line = this.lines[v];
    return line.CO.side === 'front' || line.L.side === 'front' || line.CO.magnet.flying;
  }

  rowFree(row: number): boolean {
    return this.junctors[row].mode === 'idle' && this.xb.inRow(row).length === 0 && this.xb.select[row].magnet.side === 'back';
  }

  private runMarker(): void {
    if (this.marker.busy) return;
    const j = this.marker.queue.shift();
    if (j === undefined) return;
    const reg = this.registers[j];
    if (reg.state !== 'waiting for the marker' || reg.line === null) return this.runMarker();
    reg.state = 'with the marker';
    const job: MarkerJob = { n: ++this.jobNo, register: j, from: reg.line, dialled: reg.digits.join(''), to: null, test: null, rowsInUse: [], row: null, t0: this.sim.now, t1: null, registerSince: reg.since };
    this.marker.busy = true;
    this.marker.job = job;
    this.markerBusy.set(true);
    const steps = [...MARKER_STEPS];
    const next = () => {
      const st = steps.shift();
      if (!st) return;
      this.marker.step = st.id;
      this.changed.emit();
      this.later(st.time, () => this.markerStep(st.id, job, reg, next), `the marker ${st.label}`);
    };
    next();
  }

  private markerStep(step: MarkerStep, job: MarkerJob, reg: Register, next: () => void): void {
    switch (step) {
      case 'translate':
        job.to = this.translator.get(job.dialled) ?? null;
        return next();
      case 'test':
        job.test = job.to === null ? 'vacant' : job.to === job.from || this.lineBusy(job.to) ? 'busy' : 'idle';
        return next();
      case 'path': {
        job.rowsInUse = this.junctors.filter((x) => !this.rowFree(x.row)).map((x) => x.row);
        // the rows are tested in a fixed order; the first free one is the path
        for (let r = 0; r < this.xb.rows; r++) if (this.rowFree(r)) return ((job.row = r), next());
        // no free row: all paths busy (cannot happen with ten rows and ten lines, but the marker checks)
        job.row = null;
        job.test = 'busy';
        return this.finishJob(job, reg);
      }
      case 'select':
        this.markerSelect[job.row!].set(true);
        return this.waitFor(() => this.xb.select[job.row!].magnet.side === 'front', next);
      case 'hold':
        this.markerHold[job.from].set(true);
        if (job.test === 'idle') this.markerHold[job.to!].set(true);
        return this.waitFor(() => this.xb.closed(job.row!, job.from) && (job.test !== 'idle' || this.xb.closed(job.row!, job.to!)), next);
      case 'unselect':
        this.markerSelect[job.row!].set(false);
        return next();
      case 'handover': {
        const jn = this.junctors[job.row!];
        jn.mode = job.test === 'idle' ? 'ringing' : 'busy tone';
        jn.calling = job.from;
        jn.called = job.test === 'idle' ? job.to : null;
        jn.since = this.sim.now;
        jn.callerSeen = jn.sup[job.from].side === 'front';
        jn.calls++;
        jn.hold.set(true);
        this.markerHold[job.from].set(false);
        if (job.to !== null) this.markerHold[job.to].set(false);
        if (jn.mode === 'ringing') this.ring(jn.called!, true);
        this.freeRegister(reg);
        this.maxRows = Math.max(this.maxRows, this.junctors.filter((x) => x.mode !== 'idle').length);
        return next();
      }
      case 'release':
        return this.finishJob(job, reg);
      default:
        return next();
    }
  }

  private finishJob(job: MarkerJob, reg: Register): void {
    if (reg.state === 'with the marker') this.freeRegister(reg);
    job.t1 = this.sim.now;
    this.marker.busyFor += job.t1 - job.t0;
    this.marker.jobs.push(job);
    if (this.marker.jobs.length > 500) this.marker.jobs.splice(0, this.marker.jobs.length - 500);
    this.marker.busy = false;
    this.marker.step = null;
    this.marker.job = null;
    this.markerBusy.set(false);
    this.setUp.emit(job);
    this.changed.emit();
    this.later(0, () => this.runMarker(), 'the marker takes the next register');
  }

  /** Wait (in sim time) for a magnet the marker has operated; the marker's relays watch the magnets' off-normal springs. */
  private waitFor(done: () => boolean, then: () => void, tries = 0): void {
    if (done() || tries > 40) return then();
    this.later(2_000, () => this.waitFor(done, then, tries + 1), 'the marker waits for the magnets');
  }

  // ---- the junctors ------------------------------------------------------------------------------------------------------

  private supervise(j: Junctor, line: number): void {
    if (j.mode === 'idle') return;
    const up = j.sup[line].side === 'front';
    if (line === j.calling) {
      if (up) j.callerSeen = true;
      // the caller has hung up (the slow supervisory relay has let go): the junctor lets the hold magnets go
      else if (j.callerSeen) this.releaseJunctor(j);
    } else if (line === j.called && up && j.mode === 'ringing') {
      // the called line answered: ring trip
      this.ring(line, false);
      j.mode = 'talking';
    }
    this.changed.emit();
  }

  private releaseJunctor(j: Junctor): void {
    if (j.called !== null) this.ring(j.called, false);
    j.hold.set(false);
    j.mode = 'idle';
    j.calling = null;
    j.called = null;
    j.callerSeen = false;
    this.changed.emit();
  }

  private ring(line: number, on: boolean): void {
    this.lines[line].ringSwitch.set(on);
    this.machine.set(this.lines.some((l) => l.ringSwitch.closed));
  }

  /** The junctor a line is on now, if any. */
  junctorOf(v: number): Junctor | null {
    return this.junctors.find((j) => j.mode !== 'idle' && (j.calling === v || j.called === v)) ?? null;
  }

  registerOf(v: number): Register | null {
    return this.registers.find((r) => r.line === v) ?? null;
  }

  /** Rows in use now. */
  get rowsInUse(): number {
    return this.junctors.filter((j) => j.mode !== 'idle').length;
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(
      dt,
      () => {
        this.handles.delete(h);
        fn();
      },
      label,
    );
    this.handles.add(h);
  }

  dispose(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.machine.dispose();
    for (const l of this.lines) {
      l.dial.dispose();
      l.set.dispose();
      l.L.dispose();
      l.CO.dispose();
    }
    for (const r of this.registers) {
      r.P.dispose();
      r.HR.dispose();
      r.SR.dispose();
    }
    for (const j of this.junctors) for (const s of j.sup) s.dispose();
    this.xb.dispose();
    this.changed.clear();
    this.setUp.clear();
  }
}

// --- helpers ---------------------------------------------------------------------------------------------------------

const BUS = new WeakMap<Circuit, NodeId>();

/** A circuit with the office battery, and its battery bus. */
function battery(sim: Sim, name: string): Circuit {
  const c = new Circuit(sim, name);
  const b = c.node('office battery');
  c.battery('office battery', b, c.gnd, EXCHANGE_VOLTS, 0.05);
  BUS.set(c, b);
  return c;
}

function bus(c: Circuit): NodeId {
  return BUS.get(c)!;
}
