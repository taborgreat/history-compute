/**
 * The TRANSISTOR face of the gates (E3): each gate built from the transistor
 * part's junction transistors (src/parts/transistor) on a real circuit, the
 * currents solved by the Ebers–Moll law. The same kinds and the same rules as
 * the relay and tube faces; a gate switches in about ten nanoseconds and draws
 * about ten milliwatts.
 *
 * The circuit is the NAND gate of Texas Instruments' SN7400 (1964; in plastic
 * for industry in 1966), the gate of transistor-transistor logic (TTL), four
 * of them on one chip:
 *  - Q1, the input transistor, has one emitter per input (on the chip, one
 *    transistor with several emitters; here one transistor per emitter, sharing
 *    the base and the collector). Its base is fed from +5 V through 4 kΩ.
 *    Any input held low draws that current out through its emitter: Q1
 *    saturates and holds Q2's base low.
 *  - Q2, the phase splitter: with every input high, Q1's base current turns
 *    round through its collector junction into Q2's base. Q2 conducts: its
 *    emitter (1 kΩ to ground) lifts Q4's base, its collector (1.6 kΩ from +5 V)
 *    pulls Q3's base down.
 *  - Q3 and Q4, the totem pole: Q4 pulls the output to ground (0), or Q3 and
 *    its diode pull it up from +5 V through 130 Ω (1). The diode keeps Q3 off
 *    while Q4 conducts.
 * So the output is 0 only when every input is 1: NAND. The other gates are
 * made of NAND stages, as a designer with a box of 7400s made them: NOT is a
 * one-input NAND (the SN7404's circuit), AND a NAND and a NOT, OR a NAND of
 * inverted inputs (De Morgan), NOR an OR and a NOT, XOR four NANDs, XNOR five.
 *
 * Logic levels at every input and output: 1 above about 1.4 V (the data sheet
 * guarantees 2 V in and 2.4 V out), 0 below (0.8 V in, 0.4 V out guaranteed).
 *
 *   const s = ttlSupply(circuit);
 *   const a = ttlInput(circuit, s.vcc, 'A');                 // a switch to ground with a pull-up
 *   const g = buildTransistorGate(sim, 'NAND', { circuit, supply: s.vcc, inputs: [a.node, b.node], output });
 *   g.out.value · g.transistors · g.power() · g.delay · g.stages
 *
 * Timing (the data sheet; the solver is direct current): an output falling
 * follows its input 7 ns later, rising 11 ns later (typical tPHL and tPLH,
 * TI SN7400 data sheet); through several stages the delays add along the
 * longest path that changed.
 */
import type { Battery, Circuit, NodeId, Resistor, Switch } from '../../core/circuit';
import { boolSignal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ns, type Time } from '../../core/time';
import { createDiode, createTransistor, TRANSISTOR_TTL, type Diode, type Transistor, type TransistorSpec } from '../transistor/model';
import type { GateInstance } from './face';
import { GATES, type GateKind } from './gates';

/** The SN7400 gate: its resistors, supply and timing (TI's data sheet and its schematic of each gate). */
export const TTL = {
  vcc: 5,
  /** Q1's base resistor, Q2's collector and emitter resistors, Q3's collector resistor, Ω. */
  r1: 4000,
  r2: 1600,
  r3: 1000,
  r4: 130,
  /** Typical propagation delays: output rising, output falling (RL 400 Ω, CL 15 pF). */
  tPLH: ns(11),
  tPHL: ns(7),
  /** Above this an input or output reads 1, V (between the guaranteed 0.8 V and 2 V). */
  threshold: 1.4,
  /** A switched input's pull-up to +5 V, Ω (assumed). */
  pullUp: 1000,
  /** Typical supply current of a whole SN7400 (four gates): outputs high, outputs low, A (at 5.25 V). */
  iccHigh: 0.004,
  iccLow: 0.012,
  /** The 14-pin plastic package (N), mm: length, width, height (TI). */
  package: { lengthMm: 19.3, widthMm: 6.35, heightMm: 4.57 },
};

/** One NAND stage: named points in, a named point out ('out' is the gate's output). */
export interface TtlStage {
  ins: string[];
  out: string;
}

/** The NAND stages for each gate, for n inputs. */
export function transistorRecipe(kind: GateKind, n = GATES[kind].arity): TtlStage[] {
  const ins = Array.from({ length: n }, (_, i) => `in${i}`);
  const nots = ins.map((x, i): TtlStage => ({ ins: [x], out: `not${i}` }));
  switch (kind) {
    case 'NAND':
      return [{ ins, out: 'out' }];
    case 'NOT':
      return [{ ins: [ins[0]], out: 'out' }];
    case 'BUF':
      return [{ ins: [ins[0]], out: 'n' }, { ins: ['n'], out: 'out' }];
    case 'AND':
      return [{ ins, out: 'nand' }, { ins: ['nand'], out: 'out' }];
    case 'OR':
      return [...nots, { ins: nots.map((s) => s.out), out: 'out' }];
    case 'NOR':
      return [...nots, { ins: nots.map((s) => s.out), out: 'or' }, { ins: ['or'], out: 'out' }];
    case 'XOR':
      return [
        { ins: [ins[0], ins[1]], out: 'm' },
        { ins: [ins[0], 'm'], out: 'p' },
        { ins: [ins[1], 'm'], out: 'q' },
        { ins: ['p', 'q'], out: 'out' },
      ];
    case 'XNOR':
      return [
        { ins: [ins[0], ins[1]], out: 'm' },
        { ins: [ins[0], 'm'], out: 'p' },
        { ins: [ins[1], 'm'], out: 'q' },
        { ins: ['p', 'q'], out: 'x' },
        { ins: ['x'], out: 'out' },
      ];
  }
}

/** Transistors a gate takes: per NAND stage, one input transistor per input and three more. */
export function transistorCount(kind: GateKind, n = GATES[kind].arity): number {
  return transistorRecipe(kind, n).reduce((s, st) => s + st.ins.length + 3, 0);
}

export interface TtlSupply {
  vcc: NodeId;
  battery: Battery;
}

/** The +5 V supply for TTL, from the circuit's ground (a regulated supply behind 0.05 Ω). */
export function ttlSupply(circuit: Circuit, volts = TTL.vcc, name = 'TTL'): TtlSupply {
  const vcc = circuit.node(`${name} +${volts} V`);
  const battery = circuit.battery(`${name} supply`, vcc, circuit.gnd, volts, 0.05);
  return { vcc, battery };
}

/** An input worked by a switch: pulled up to +5 V through 1 kΩ (1); the switch to ground makes it 0. */
export function ttlInput(circuit: Circuit, vcc: NodeId, name: string, initial = false): { node: NodeId; sw: Switch; set(level: boolean): void } {
  const node = circuit.node(`input ${name}`);
  circuit.resistor(`input ${name} pull-up`, vcc, node, TTL.pullUp);
  const sw = circuit.switch(`input ${name} to ground`, node, circuit.gnd, !initial);
  return { node, sw, set: (level) => sw.set(!level) };
}

export interface TransistorGateOptions {
  circuit: Circuit;
  /** The +5 V supply node (ttlSupply(circuit).vcc). */
  supply: NodeId;
  /** One node per input: 1 above about 1.4 V. */
  inputs: NodeId[];
  /** Where the output stands, at the same levels. */
  output: NodeId;
  /** The transistors (default: as on a TTL chip). */
  transistor?: TransistorSpec;
  name?: string;
}

/** One NAND stage as built: its transistors (Q1 per input, then Q2, Q3, Q4), its diode and resistors. */
export interface BuiltTtlStage {
  spec: TtlStage;
  inputs: Transistor[];
  q2: Transistor;
  q3: Transistor;
  q4: Transistor;
  diode: Diode;
  resistors: Resistor[];
  out: NodeId;
}

export interface TransistorGate extends GateInstance {
  readonly transistors: Transistor[];
  readonly diodes: Diode[];
  readonly stages: BuiltTtlStage[];
  /** The typical delay through the gate: the longest path, an output falling at the end. */
  readonly delay: Time;
  /** When the output last followed its inputs, and how long it took. */
  readonly lastDelay: Time | null;
  /** Watts from the supply now (every stage's current from +5 V). */
  power(): number;
  /** The circuit agrees with every junction's law. */
  readonly settled: boolean;
}

/** A gate made of transistors (TTL NAND stages), on a real circuit, with nanosecond timing. */
export function buildTransistorGate(sim: Sim, kind: GateKind, o: TransistorGateOptions): TransistorGate {
  const def = GATES[kind];
  const c = o.circuit;
  const spec = o.transistor ?? TRANSISTOR_TTL;
  const name = o.name ?? `${def.name} gate`;
  const recipe = transistorRecipe(kind, o.inputs.length);
  const points: Record<string, NodeId> = { out: o.output };
  o.inputs.forEach((nd, i) => (points[`in${i}`] = nd));
  const node = (p: string) => (points[p] ??= c.node(`${name} ${p}`));
  const transistors: Transistor[] = [];
  const diodes: Diode[] = [];
  const stages: BuiltTtlStage[] = recipe.map((st, k) => {
    const tag = recipe.length > 1 ? `${name}, NAND ${k + 1}` : name;
    const out = node(st.out);
    const b1 = c.node(`${tag} Q1 base`);
    const b2 = c.node(`${tag} Q2 base`);
    const c2 = c.node(`${tag} Q2 collector`);
    const e2 = c.node(`${tag} Q2 emitter`);
    const c3 = c.node(`${tag} Q3 collector`);
    const e3 = c.node(`${tag} Q3 emitter`);
    const resistors = [
      c.resistor(`${tag} R1 (4 kΩ)`, o.supply, b1, TTL.r1),
      c.resistor(`${tag} R2 (1.6 kΩ)`, o.supply, c2, TTL.r2),
      c.resistor(`${tag} R3 (1 kΩ)`, e2, c.gnd, TTL.r3),
      c.resistor(`${tag} R4 (130 Ω)`, o.supply, c3, TTL.r4),
    ];
    const inputs = st.ins.map((p, j) =>
      createTransistor(c, { name: `${tag} Q1${st.ins.length > 1 ? ` emitter ${j + 1}` : ''}`, spec, collector: b2, base: b1, emitter: node(p) }),
    );
    const q2 = createTransistor(c, { name: `${tag} Q2`, spec, collector: c2, base: b2, emitter: e2 });
    const q3 = createTransistor(c, { name: `${tag} Q3`, spec, collector: c3, base: c2, emitter: e3 });
    const diode = createDiode(c, `${tag} D1`, e3, out);
    const q4 = createTransistor(c, { name: `${tag} Q4`, spec, collector: out, base: e2, emitter: c.gnd });
    transistors.push(...inputs, q2, q3, q4);
    diodes.push(diode);
    return { spec: st, inputs, q2, q3, q4, diode, resistors, out };
  });
  c.solve();

  const level = (nd: NodeId) => c.voltage(nd) > TTL.threshold;
  const settledNow = () => transistors.every((t) => t.settled) && diodes.every((d) => d.settled);
  const read = () => o.inputs.map(level);
  // the typical delay: along the longest chain of stages, the output falling at the end
  // (each stage inverts, so the changes alternate: falling, rising, falling … counted back from the output)
  const depth: Record<string, number> = {};
  for (const st of recipe) depth[st.out] = Math.max(0, ...st.ins.map((p) => depth[p] ?? 0)) + 1;
  const d = depth.out ?? 1;
  const delay = Math.ceil(d / 2) * TTL.tPHL + Math.floor(d / 2) * TTL.tPLH;

  const out = boolSignal(sim, `${name} out`, level(o.output));
  // each stage's output as last solved, to time the changes stage by stage
  const stageLevel = stages.map((st) => level(st.out));
  let pending: EventHandle | null = null;
  let heading = out.value;
  let lastDelay: Time | null = null;
  const off = c.solved.on(() => {
    if (!settledNow()) return; // still solving
    // the time each stage's output changes, along the paths that changed
    const arrival: Record<string, Time> = {};
    stages.forEach((st, k) => {
      const now = level(st.out);
      if (now === stageLevel[k]) return;
      stageLevel[k] = now;
      const from = Math.max(0, ...st.spec.ins.map((p) => arrival[p] ?? 0));
      arrival[st.spec.out] = from + (now ? TTL.tPLH : TTL.tPHL);
    });
    const v = level(o.output);
    if (v === heading) return;
    heading = v;
    const dt = arrival.out ?? (v ? TTL.tPLH : TTL.tPHL);
    sim.cancel(pending);
    pending = sim.after(dt, () => {
      lastDelay = dt;
      out.set(heading);
    }, `${name}: the transistors switch`);
  });
  const power = () => stages.reduce((s, st) => s + st.resistors.filter((r) => r.a === o.supply).reduce((q, r) => q + r.current, 0), 0) * (c.voltage(o.supply) || TTL.vcc);
  const fmtV = (nd: NodeId) => `${c.voltage(nd).toFixed(2)} V`;
  return {
    kind,
    face: 'transistor',
    out,
    transistors,
    diodes,
    stages,
    delay,
    get lastDelay() {
      return lastDelay;
    },
    get settled() {
      return settledNow();
    },
    inputs: read,
    expected: () => def.rule(read()),
    power,
    state: () => {
      const st = stages[stages.length - 1];
      return {
        gate: `${def.name}, made of ${transistors.length} transistors (${stages.length} NAND stage${stages.length > 1 ? 's' : ''} of an SN7400-type chip)`,
        rule: def.says,
        inputs: read().map((x) => (x ? '1' : '0')).join(' '),
        'input volts': o.inputs.map(fmtV).join(', '),
        output: `${out.value ? '1' : '0'} (${fmtV(o.output)})`,
        'output stage': st.q4.conducting ? 'Q4 conducts: the output is pulled to ground' : 'Q3 and the diode pull the output up from +5 V',
        transistors: transistors.map((t) => (t.conducting ? 'on' : 'off')).join(' '),
        'switches in': `${(TTL.tPHL * 1000).toFixed(0)} ns falling, ${(TTL.tPLH * 1000).toFixed(0)} ns rising (typical)`,
        power: `${(power() * 1000).toFixed(1)} mW`,
      };
    },
    dispose() {
      off();
      sim.cancel(pending);
      for (const t of transistors) t.dispose();
      for (const d of diodes) d.dispose();
    },
  };
}
