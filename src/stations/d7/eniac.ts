/**
 * ENIAC's units on the bench, headless, on the sim clock: the cycling unit's
 * pulses, four accumulators of ring counters, two constants of the constant
 * transmitter, two steppers of the master programmer, the initiating unit
 * and the printer with its card punch. The program is the wiring: program
 * pulses and digit pulses go only where the cables (the plugboard part)
 * take them.
 *
 * The cycling unit (Report on the ENIAC, 1946, ch. III; the pulse times as
 * in Zoppke and Rojas's simulation, after drawing PX-9-306): 100,000 pulses a
 * second; a pulse time is 10 µs; an ADDITION TIME is 20 pulse times, 200 µs:
 *   9P   nine digit pulses at pulse times 1–9 (1P at 1, 2P at 2–3, 2′P at 4–5, 4P at 6–9)
 *   10P  ten off-beat pulses, 3 µs after pulse times 0–9
 *   1′P  pulse time 10 · carry clear gate 11–17 · reset pulses 13 and 19 · CPP 17
 *
 * An accumulator (ch. IV): ten decades (ring counters of flip-flops) and the
 * PM counter. RECEIVING, each digit pulse moves its decade's ring on one; a
 * ring passing 9 → 0 sets its decade flip-flop, and at the reset pulse (13)
 * that carry goes into the next decade; a decade standing at 9 that receives
 * a carry while the carry clear gate is on passes it straight on. TRANSMITTING,
 * the 10P go into every decade, so each ring goes once round and back to its
 * digit; the 9P go out on the S lead until the ring passes 9 → 0 and on the A
 * lead after, so A carries d pulses and S 9 − d (the complement), and S's
 * units lead the 1′P that makes it the ten's complement. A program pulse
 * (always at CPP) starts a program control: its operation runs in the next
 * addition time (or the next 1–9, with its repeat switch), and its output
 * pulse goes out at the CPP of the last.
 */
import type { Sim } from '../../core/sim';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import type { Time } from '../../core/time';
import { ms } from '../../core/time';
import { Plugboard, PULSE, type ControlPanel, type Routed } from '../../parts/plugboard';
import { CardPunch, IBM_80, PunchedCard } from '../../parts/punched-card';
import { DecadeRing, SignRing, type RingOptions } from './ring';
import { ACCUMULATORS, CONTROLS, DIGIT_INPUTS, ENIAC_BOARD, HUB, isDigitHub, STEPPERS, constantValue, type DigitInput, type Op, type StepperId, type Switches } from './layout';

export const PULSE_TIME: Time = 10;
export const ADDITION_TIME: Time = 200;
export const T = { tenP: 3, onePrime: 100, ccgOn: 110, rp1: 130, cpp: 170, ccgOff: 180, rp2: 190 };
/** Which 9P pulse times (1–9) carry a digit d, as the 1, 2, 2′ and 4 pulses combine. */
export const DIGIT_TIMES: number[][] = [
  [],
  [1],
  [2, 3],
  [1, 2, 3],
  [6, 7, 8, 9],
  [1, 6, 7, 8, 9],
  [2, 3, 6, 7, 8, 9],
  [1, 2, 3, 6, 7, 8, 9],
  [2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 5, 6, 7, 8, 9],
];
/** The card punch: about 100 cards a minute (assumed for ENIAC's IBM punch). */
export const PUNCH_MS = 600;
export const SIGN_LINE = 10;
/**
 * The decade the bench opens (accumulator 3's units): its flip-flops are solved
 * as circuits, so its Inside view shows the triodes at work; every other ring
 * works its flip-flops by the part's rule (the same timings, event for event).
 */
export const OPENED_DECADE = { acc: 3, decade: 0 } as const;

export function cycleOf(t: Time): number {
  return Math.floor(t / ADDITION_TIME);
}

interface ControlState {
  /** Addition times still to run (0: idle). */
  left: number;
  /** When it was started (cycle), for the paper. */
  from: number;
}

export class Accumulator {
  readonly decades: DecadeRing[];
  readonly sign: SignRing;
  readonly controls: ControlState[] = Array.from({ length: CONTROLS }, () => ({ left: 0, from: 0 }));
  /** What it did in the addition time under way. */
  doing: { transmit: { A: boolean; S: boolean }; receive: DigitInput[]; correct: boolean; clearAfter: boolean } = { transmit: { A: false, S: false }, receive: [], correct: false, clearAfter: false };
  /** Told to transmit and receive at once (a set-up mistake). */
  conflict = false;
  readonly changed = new Emitter<void>();

  constructor(
    readonly sim: Sim,
    readonly n: number,
    /** How each ring's flip-flops are built: decades 0–9 (units first), and the sign counter as decade SIGN_LINE. */
    rings?: (acc: number, decade: number) => RingOptions,
  ) {
    this.decades = Array.from({ length: 10 }, (_, d) => new DecadeRing(sim, `accumulator ${n}, decade ${d + 1}`, rings?.(n, d)));
    this.sign = new SignRing(sim, `accumulator ${n}`, rings?.(n, SIGN_LINE));
  }

  /** The ten digits as the rings hold them, units first. */
  digits(): number[] {
    return this.decades.map((d) => d.digit);
  }
  /** The signed number (M means a negative number held as its complement). */
  get value(): number {
    const v = this.decades.reduce((s, d, i) => s + d.digit * 10 ** i, 0);
    return this.sign.negative ? v - 1e10 : v;
  }
  /** As the neons show it: 'P 0000000025'. */
  get display(): string {
    return `${this.sign.negative ? 'M' : 'P'} ${this.digits().slice().reverse().join('')}`;
  }
  get active(): boolean {
    return this.controls.some((c) => c.left > 0);
  }

  clear(): void {
    for (const d of this.decades) d.clear(0);
    this.sign.clear();
    this.changed.emit();
  }

  dispose(): void {
    for (const d of this.decades) d.dispose();
    this.sign.dispose();
    this.changed.clear();
  }
}

export interface StepperState {
  stage: number;
  count: number;
  /** Pulses arrived at its inputs, to be dealt with in the next addition time. */
  inputs: number;
  direct: number;
  clear: boolean;
}

export interface CardOut {
  n: number;
  values: number[];
  card: PunchedCard;
  t: Time;
}

export interface CycleRecord {
  cycle: number;
  t: Time;
  what: string[];
  pulses: string[];
}

/** A program pulse or a number moved, for the Wire lens's sequence of units. */
export interface Traffic {
  t0: Time;
  t1: Time;
  from: string;
  to: string;
  label: string;
  kind: 'program' | 'digits';
}

export class Eniac {
  readonly board = new Plugboard(ENIAC_BOARD);
  readonly acc: Accumulator[];
  /** The switches as they stand on the machine. */
  switches: Switches;
  readonly steppers: Record<StepperId, StepperState> = { A: { stage: 1, count: 0, inputs: 0, direct: 0, clear: false }, B: { stage: 1, count: 0, inputs: 0, direct: 0, clear: false } };
  /** The constant transmitter's controls started for the next addition time. */
  private ctStart: { J: boolean; K: boolean } = { J: false, K: false };
  private ctNow: 'J' | 'K' | null = null;
  readonly punch: CardPunch;
  readonly cards: CardOut[] = [];
  /** Program pulses that arrived at a CPP, for the addition time after it. */
  private arrived = new Set<string>();
  /** The initiating pulse goes out at the CPP of this cycle. */
  private ioAt: number | null = null;
  /** The printer: punching (until its card is done), and the cycle whose CPP sends its pulse out. */
  printerBusy = false;
  private printerOutAt: number | null = null;
  private printerStart = false;
  private scheduled = new Set<number>();
  private timers = new Set<EventHandle>();
  /** Addition times in which anything happened, and their record. */
  readonly cycleDone = new Emitter<CycleRecord>();
  readonly traffic = new Emitter<Traffic>();
  readonly cardPunched = new Emitter<CardOut>();
  /** A program pulse came out of a terminal (hub id), for the Inside lens. */
  readonly pulsed = new Emitter<{ hub: string; t: Time }>();
  readonly changed = new Emitter<void>();
  /** The last routing of program pulses and digits, for the Inside lens. */
  lastRouted: Routed | null = null;
  lastRoutedAt: Time = -1;
  /** When the run began (the initiating pulse button) and when the last thing happened. */
  runStart: Time | null = null;
  lastActive: Time | null = null;
  additionTimes = 0;
  private record: CycleRecord | null = null;

  constructor(
    readonly sim: Sim,
    switches: Switches,
    panel: ControlPanel,
    o: { rings?: (acc: number, decade: number) => RingOptions } = {},
  ) {
    this.switches = switches;
    this.acc = Array.from({ length: ACCUMULATORS }, (_, k) => new Accumulator(sim, k + 1, o.rings));
    this.board.insert(panel);
    this.punch = new CardPunch(sim, { mode: 'card', strokeUs: ms(PUNCH_MS * 0.4), moveUs: ms(PUNCH_MS * 0.1), loadUs: ms(PUNCH_MS * 0.5) });
  }

  /** Something is going on (a program pulse on its way, a control running, the printer punching). */
  get busy(): boolean {
    return this.scheduled.size > 0 || this.printerBusy || this.ioAt !== null;
  }

  /** The initiating pulse button: Io sends a program pulse two addition times later. */
  initiate(): void {
    const n = cycleOf(this.sim.now) + 2;
    this.ioAt = n;
    this.runStart = this.sim.now;
    this.ensure(n);
    this.changed.emit();
  }

  /** The initial clear: every accumulator to zero, the steppers to stage 1, the controls stopped. */
  initialClear(): void {
    for (const a of this.acc) {
      a.clear();
      for (const c of a.controls) c.left = 0;
    }
    for (const s of STEPPERS) Object.assign(this.steppers[s], { stage: 1, count: 0, inputs: 0, direct: 0, clear: false });
    this.arrived.clear();
    this.changed.emit();
  }

  /** Stop everything (a reset of the session's run, not of the wiring). */
  halt(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    this.scheduled.clear();
    this.arrived.clear();
    this.ioAt = null;
    this.printerOutAt = null;
    this.printerStart = false;
    this.punch.cancel();
    this.printerBusy = false;
    for (const a of this.acc) for (const c of a.controls) c.left = 0;
    this.changed.emit();
  }

  private at(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.timers.delete(h);
      fn();
    }, label);
    this.timers.add(h);
  }

  private ensure(n: number): void {
    if (this.scheduled.has(n)) return;
    this.scheduled.add(n);
    this.at(n * ADDITION_TIME, () => this.cycle(n), `ENIAC: addition time ${n}`);
  }

  // --- one addition time --------------------------------------------------------------------------------------

  private cycle(n: number): void {
    const t0 = n * ADDITION_TIME;
    const rec: CycleRecord = { cycle: n, t: t0, what: [], pulses: [] };
    this.record = rec;
    const sw = this.switches;
    // program pulses that arrived at the last CPP start their controls now
    for (const hub of this.arrived) this.start(hub);
    this.arrived.clear();
    // what each accumulator does in this addition time
    for (const a of this.acc) {
      const d = { transmit: { A: false, S: false }, receive: [] as DigitInput[], correct: false, clearAfter: false };
      a.controls.forEach((c, i) => {
        if (c.left <= 0) return;
        const s = sw.acc[a.n - 1][i];
        const op: Op = s.op;
        if (op === 'A' || op === 'AS') d.transmit.A = true;
        if (op === 'S' || op === 'AS') d.transmit.S = true;
        if ((DIGIT_INPUTS as readonly string[]).includes(op)) {
          d.receive.push(op as DigitInput);
          if (s.cc === 'C') d.correct = true;
        }
        if ((op === 'A' || op === 'S' || op === 'AS' || op === '0') && s.cc === 'C' && c.left === 1) d.clearAfter = true;
      });
      a.conflict = (d.transmit.A || d.transmit.S) && d.receive.length > 0;
      a.doing = d;
      if (d.transmit.A || d.transmit.S) rec.what.push(`A${a.n} sends ${d.transmit.A && d.transmit.S ? 'A and S' : d.transmit.A ? 'A' : 'S (complement)'}`);
      if (d.receive.length) rec.what.push(`A${a.n} receives on ${d.receive.join(' ')}${d.correct ? ' with 1′P' : ''}`);
      else if (d.correct) rec.what.push(`A${a.n} +1′P`);
    }
    // the constant transmitter
    this.ctNow = this.ctStart.J ? 'J' : this.ctStart.K ? 'K' : null;
    const ctBoth = this.ctStart.J && this.ctStart.K;
    this.ctStart = { J: false, K: false };
    if (this.ctNow) rec.what.push(`constant ${this.ctNow} (${constantValue(sw.ct[this.ctNow])}) sent${ctBoth ? ' (J and K at once: only J)' : ''}`);
    const transmitting = this.acc.some((a) => a.doing.transmit.A || a.doing.transmit.S) || this.ctNow !== null;
    const receiving = this.acc.some((a) => a.doing.receive.length > 0 || a.doing.correct);
    // the numbers on their way, for the Wire lens: each sending terminal to the inputs listening on its trunk
    const outs: [string, string, number][] = [];
    for (const a of this.acc) {
      if (a.doing.transmit.A) outs.push([HUB.accDigitOut(a.n, 'A'), `A${a.n}`, a.value]);
      if (a.doing.transmit.S) outs.push([HUB.accDigitOut(a.n, 'S'), `A${a.n}`, -a.value]);
    }
    if (this.ctNow) outs.push([HUB.ctDigits, 'CT', constantValue(sw.ct[this.ctNow])]);
    for (const [hub, from, v] of outs) {
      const reach = this.board.reaches(hub);
      for (const a of this.acc)
        for (const inp of a.doing.receive)
          if (reach.includes(HUB.accDigitIn(a.n, inp))) {
            this.traffic.emit({ t0: t0 + PULSE_TIME, t1: t0 + T.rp1, from, to: `A${a.n}`, label: `${ENIAC_BOARD.hubName(hub)} → ${ENIAC_BOARD.hubName(HUB.accDigitIn(a.n, inp))}: ${v}`, kind: 'digits' });
            rec.what.push(`${from} → A${a.n}: ${v}`);
          }
    }
    // 10P into the transmitting accumulators' decades
    if (transmitting)
      for (let j = 0; j < 10; j++)
        this.at(t0 + j * PULSE_TIME + T.tenP, () => {
          for (const a of this.acc) if (a.doing.transmit.A || a.doing.transmit.S) for (const dec of a.decades) dec.pulse();
        }, '10P');
    // 9P: the digit pulses, routed through the digit cables
    if (transmitting || receiving)
      for (let j = 1; j <= 9; j++) this.at(t0 + j * PULSE_TIME, () => this.digitPulses(j), `9P (${j})`);
    // 1′P
    if (transmitting || receiving) this.at(t0 + T.onePrime, () => this.digitPulses(10), '1′P');
    // the reset pulse: carries (receiving) and the gates back (transmitting); clears
    this.at(t0 + T.rp1, () => this.resetPulse(1), 'RP (13)');
    this.at(t0 + T.cpp, () => this.cpp(n), 'CPP (17)');
    this.at(t0 + T.rp2, () => this.resetPulse(2), 'RP (19)');
    this.at(t0 + ADDITION_TIME - 1, () => this.endCycle(n), 'the addition time ends');
  }

  /** Start whatever a program pulse arriving at `hub` starts. */
  private start(hub: string): void {
    const m = /^a(\d)-pi\.(\d+)$/.exec(hub);
    if (m) {
      const a = this.acc[Number(m[1]) - 1];
      const i = Number(m[2]) - 1;
      const s = this.switches.acc[a.n - 1][i];
      a.controls[i] = { left: i >= 4 ? Math.max(1, Math.min(9, s.repeat)) : 1, from: cycleOf(this.sim.now) };
      return;
    }
    if (hub === HUB.ctIn('J')) this.ctStart.J = true;
    else if (hub === HUB.ctIn('K')) this.ctStart.K = true;
    else if (hub === HUB.prIn) this.printerStart = true;
    for (const s of STEPPERS) {
      if (hub === HUB.mpIn(s)) this.steppers[s].inputs++;
      if (hub === HUB.mpDi(s)) this.steppers[s].direct++;
      if (hub === HUB.mpClear(s)) this.steppers[s].clear = true;
    }
  }

  /** Digit pulses at 9P time j (1–9), or the 1′P (j = 10). */
  private digitPulses(j: number): void {
    const sources: [string, number][] = [];
    for (const a of this.acc) {
      const d = a.doing;
      if (!d.transmit.A && !d.transmit.S) continue;
      let maskA = 0;
      let maskS = 0;
      if (j <= 9) {
        a.decades.forEach((dec, k) => {
          // the decade flip-flop, set as the ring passed 9 → 0, switches the 9P from S to A
          if (dec.carry) maskA |= 1 << k;
          else maskS |= 1 << k;
        });
        // the sign: a positive number sends nine pulses on S's sign lead, a negative one on A's
        if (a.sign.negative) maskA |= 1 << SIGN_LINE;
        else maskS |= 1 << SIGN_LINE;
      } else maskS = 1; // the 1′P on S's units lead: the ten's complement
      if (d.transmit.A && maskA) sources.push([HUB.accDigitOut(a.n, 'A'), maskA]);
      if (d.transmit.S && maskS) sources.push([HUB.accDigitOut(a.n, 'S'), maskS]);
    }
    if (this.ctNow) {
      const c = this.switches.ct[this.ctNow];
      let mask = 0;
      const neg = c.sign === 'M';
      if (j <= 9) {
        c.digits.forEach((dig, k) => {
          const d = neg ? 9 - dig : dig;
          if (DIGIT_TIMES[d].includes(j)) mask |= 1 << k;
        });
        if (neg) mask |= 1 << SIGN_LINE;
      } else if (neg) mask = 1;
      if (mask) sources.push([HUB.ctDigits, mask]);
    }
    const routed = sources.length ? this.board.route(sources) : null;
    if (routed) {
      this.lastRouted = routed;
      this.lastRoutedAt = this.sim.now;
    }
    for (const a of this.acc) {
      const d = a.doing;
      let mask = 0;
      if (routed) for (const inp of d.receive) mask |= routed.at(HUB.accDigitIn(a.n, inp)) & ((1 << 11) - 1);
      if (j === 10 && d.correct) mask |= 1; // C on a receive: the 1′P in the units decade
      for (let k = 0; k < 10; k++) if (mask & (1 << k)) a.decades[k].pulse();
      if (mask & (1 << SIGN_LINE)) a.sign.pulse();
    }
  }

  private resetPulse(which: 1 | 2): void {
    for (const a of this.acc) {
      const d = a.doing;
      const sends = d.transmit.A || d.transmit.S;
      const gets = d.receive.length > 0 || d.correct;
      if (which === 1) {
        if (sends) for (const dec of a.decades) dec.setCarry(false);
        else if (gets) this.carry(a);
        if (d.clearAfter) a.clear();
      } else if (gets) for (const dec of a.decades) dec.setCarry(false);
    }
  }

  /** The delayed carry at the reset pulse, and the direct carry through decades standing at 9. */
  private carry(a: Accumulator): void {
    const owed = a.decades.map((d) => d.carry);
    const offs: (() => void)[] = [];
    // while the carry clear gate is on, a decade that wraps passes its carry straight on
    a.decades.forEach((dec, k) => {
      offs.push(
        dec.wrapped.on(() => {
          if (k < 9) a.decades[k + 1].pulse();
          else a.sign.pulse();
        }),
      );
    });
    owed.forEach((o, k) => {
      if (!o) return;
      a.decades[k].setCarry(false);
      if (k < 9) a.decades[k + 1].pulse();
      else a.sign.pulse();
    });
    // the gate closes at pulse time 18
    this.at(this.sim.now + (T.ccgOff - T.rp1), () => offs.forEach((f) => f()), 'the carry clear gate closes');
  }

  private cpp(n: number): void {
    const out: string[] = [];
    // accumulators' controls: count down; the last repetition sends the output pulse
    for (const a of this.acc)
      a.controls.forEach((c, i) => {
        if (c.left <= 0) return;
        c.left--;
        if (c.left === 0 && i >= 4) out.push(HUB.accOut(a.n, i + 1));
      });
    if (this.ctNow) {
      out.push(HUB.ctOut(this.ctNow));
      this.ctNow = null;
    }
    // the steppers
    for (const s of STEPPERS) {
      const st = this.steppers[s];
      const sw = this.switches.mp[s];
      if (st.clear) {
        st.stage = 1;
        st.count = 0;
        st.clear = false;
      }
      for (; st.direct > 0; st.direct--) {
        st.stage = st.stage >= sw.stages ? 1 : st.stage + 1;
        st.count = 0;
      }
      for (; st.inputs > 0; st.inputs--) {
        out.push(HUB.mpOut(s, st.stage));
        st.count++;
        if (st.count >= Math.max(1, sw.counts[st.stage - 1])) {
          st.count = 0;
          st.stage = st.stage >= sw.stages ? 1 : st.stage + 1;
        }
      }
    }
    if (this.ioAt === n) {
      out.push(HUB.io);
      this.ioAt = null;
    }
    if (this.printerOutAt === n) {
      out.push(HUB.prOut);
      this.printerOutAt = null;
      this.printerBusy = false;
    }
    if (this.printerStart) {
      this.printerStart = false;
      this.startCard();
    }
    if (!out.length) return;
    const routed = this.board.route(out.map((h) => [h, PULSE] as [string, number]));
    this.lastRouted = routed;
    this.lastRoutedAt = this.sim.now;
    for (const h of out) this.pulsed.emit({ hub: h, t: this.sim.now });
    const got: string[] = [];
    for (const hub of ENIAC_BOARD.list) {
      if (hub.kind !== 'entry' || isDigitHub(hub.id)) continue;
      if (routed.live(hub.id)) {
        this.arrived.add(hub.id);
        got.push(hub.id);
      }
    }
    for (const h of out) {
      const to = this.board.reaches(h).filter((x) => !isDigitHub(x));
      this.traffic.emit({ t0: this.sim.now, t1: this.sim.now + PULSE_TIME, from: unitOf(h), to: to.length ? unitOf(to[0]) : unitOf(h), label: `${ENIAC_BOARD.hubName(h)} → ${to.length ? to.map((x) => ENIAC_BOARD.hubName(x)).join(', ') : '(no cable)'}`, kind: 'program' });
    }
    if (this.record) this.record.pulses.push(...out.map((h) => ENIAC_BOARD.hubName(h)));
    if (got.length) this.ensure(n + 1);
  }

  private startCard(): void {
    const values = this.acc.filter((_, k) => this.switches.printer[k]).map((a) => a.value);
    const card = new PunchedCard(IBM_80, `card ${this.cards.length + 1}`);
    const positions: [number, number][] = [];
    values.forEach((v, i) => {
      const digits = String(Math.abs(v)).padStart(10, '0');
      for (let c = 0; c < 10; c++) positions.push([3 + Number(digits[c]), i * 10 + c]);
      // a negative number: an 11 punch over its last column, as IBM cards marked a credit
      if (v < 0) positions.push([1, i * 10 + 9]);
    });
    this.printerBusy = true;
    this.record?.what.push(`the printer punches a card: ${values.join(', ')}`);
    this.punch.cut(card, positions, () => {
      const out: CardOut = { n: this.cards.length + 1, values, card, t: this.sim.now };
      this.cards.push(out);
      this.cardPunched.emit(out);
      // the printer's program pulse goes out at the next CPP
      const n = cycleOf(this.sim.now - T.cpp) + 1;
      this.printerOutAt = n;
      this.ensure(n);
      this.changed.emit();
    });
  }

  private endCycle(n: number): void {
    this.scheduled.delete(n);
    this.additionTimes++;
    const rec = this.record;
    this.record = null;
    const busy = this.acc.some((a) => a.active) || this.arrived.size > 0 || STEPPERS.some((s) => this.steppers[s].inputs > 0) || this.ctStart.J || this.ctStart.K || this.printerStart;
    if (rec && (rec.what.length || rec.pulses.length)) {
      this.lastActive = this.sim.now;
      this.cycleDone.emit(rec);
    }
    if (busy) this.ensure(n + 1);
    this.changed.emit();
  }

  dispose(): void {
    this.halt();
    for (const a of this.acc) a.dispose();
    this.punch.dispose();
    this.cycleDone.clear();
    this.traffic.clear();
    this.cardPunched.clear();
    this.pulsed.clear();
    this.changed.clear();
  }
}

/** 'A2', 'MP', 'CT', 'Printer', 'Initiating' for a hub. */
export function unitOf(hub: string): string {
  if (hub.startsWith('a')) return `A${hub[1]}`;
  if (hub.startsWith('mp')) return 'MP';
  if (hub.startsWith('ct')) return 'CT';
  if (hub.startsWith('pr')) return 'Printer';
  return 'Initiating';
}
