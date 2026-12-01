/**
 * The TUBE face of the gates (D5): each gate built from triodes (the tube
 * part, src/parts/tube), on a real circuit, the currents solved by the tube's
 * law. The same kinds and the same rules as the relay face; a gate switches in
 * about a microsecond where a relay takes about ten milliseconds.
 *
 * Tubes compute with two kinds of stage:
 *  - the INVERTER (a common-cathode stage): grid high, the tube conducts and its
 *    plate falls; grid low, it is cut off and its plate rises. Several tubes
 *    on one plate resistor make NOR: the plate rises only when every tube is
 *    cut off at once (Bruno Rossi's coincidence circuit of 1930, the first
 *    electronic AND of pulses, read the other way up). A divider from the plate
 *    to the negative supply brings its output back down to grid levels.
 *  - the CATHODE FOLLOWER: its cathode follows its grid, a few volts above.
 *    Several followers on one cathode resistor make OR: the output follows
 *    whichever grid is highest.
 * The rest are made of these (De Morgan): AND = NOR of the inverted inputs,
 * NAND = OR of the inverted inputs, XOR = NOR(AND, NOR), XNOR = OR(AND, NOR).
 *
 * Logic levels at every input and output: 1 is about 0 V or above, 0 is
 * −20 V or below (−35 V from a divider, −150 V from an open switch). Each
 * input reaches its tube's grid through a 100 kΩ grid resistor.
 *
 *   const s = tubeSupplies(circuit);
 *   const g = buildTubeGate(sim, 'NAND', { circuit, supplies: s, inputs: [a, b], output: out });
 *   g.out.value · g.tubes · g.bottles · g.power() · g.delay
 *
 * Simplification: the circuit is solved as direct current, so a stage's
 * switching (its resistances charging the stray and grid capacitance) is a
 * fixed time: 1 µs for an inverter, 0.1 µs for a follower, added along the
 * gate's longest path; `out` follows the solved output after it.
 */
import type { Circuit, NodeId, Resistor } from '../../core/circuit';
import { boolSignal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { us, type Time } from '../../core/time';
import { createTriode, fmtVolts, TUBE_6SN7, type Triode, type TriodeSpec, type TubeSupplies } from '../tube/model';
import type { GateInstance } from './face';
import { GATES, type GateKind } from './gates';

/** Resistances of the tube face's stages (assumed, typical of the period's direct-coupled circuits). */
export const TUBE_STAGE = {
  /** Plate load from B+, Ω. */
  plateLoad: 20_000,
  /** The divider from the plate down to the bias supply: plate to output, output to bias, Ω. */
  divTop: 100_000,
  divBottom: 100_000,
  /** In series with every grid, Ω. */
  gridStopper: 100_000,
  /** A follower's cathode resistor to the bias supply, Ω. */
  cathodeLoad: 100_000,
  /** Inverter and follower switching times. */
  inverterTime: us(1),
  followerTime: us(0.1),
  /** Above this an input or output reads 1, V. */
  threshold: -10,
};

/** One stage of a tube gate: an inverter (NOR of its inputs) or followers (OR of its inputs). */
interface StageSpec {
  kind: 'inv' | 'fol';
  /** Named points: the gate's inputs 'in0'…, internal 'nX', the output 'out'. */
  ins: string[];
  out: string;
}

/** The stages for each gate, for n inputs. */
export function tubeRecipe(kind: GateKind, n = GATES[kind].arity): StageSpec[] {
  const ins = Array.from({ length: n }, (_, i) => `in${i}`);
  const invEach = ins.map((x, i): StageSpec => ({ kind: 'inv', ins: [x], out: `not${i}` }));
  const nots = ins.map((_, i) => `not${i}`);
  switch (kind) {
    case 'BUF':
      return [{ kind: 'fol', ins: [ins[0]], out: 'out' }];
    case 'NOT':
      return [{ kind: 'inv', ins: [ins[0]], out: 'out' }];
    case 'NOR':
      return [{ kind: 'inv', ins, out: 'out' }];
    case 'OR':
      return [{ kind: 'fol', ins, out: 'out' }];
    case 'AND':
      return [...invEach, { kind: 'inv', ins: nots, out: 'out' }];
    case 'NAND':
      return [...invEach, { kind: 'fol', ins: nots, out: 'out' }];
    case 'XOR':
      return [...invEach.slice(0, 2), { kind: 'inv', ins: ['not0', 'not1'], out: 'and' }, { kind: 'inv', ins: [ins[0], ins[1]], out: 'nor' }, { kind: 'inv', ins: ['and', 'nor'], out: 'out' }];
    case 'XNOR':
      return [...invEach.slice(0, 2), { kind: 'inv', ins: ['not0', 'not1'], out: 'and' }, { kind: 'inv', ins: [ins[0], ins[1]], out: 'nor' }, { kind: 'fol', ins: ['and', 'nor'], out: 'out' }];
  }
}

/** How many triodes a gate takes (one per input of every stage). */
export function tubeCount(kind: GateKind, n = GATES[kind].arity): number {
  return tubeRecipe(kind, n).reduce((s, st) => s + st.ins.length, 0);
}

export interface TubeGateOptions {
  circuit: Circuit;
  /** B+ and the bias supply (tubeSupplies(circuit)). */
  supplies: TubeSupplies;
  /** One node per input: 1 at about 0 V or above, 0 at −20 V or below. */
  inputs: NodeId[];
  /** Where the output stands, at the same levels. */
  output: NodeId;
  /** The triode (default one section of a 6SN7). */
  tube?: TriodeSpec;
  name?: string;
}

export interface TubeGate extends GateInstance {
  readonly tubes: Triode[];
  /** Glass bottles: two triodes to a bottle, as twin triodes (6SN7) were used. */
  readonly bottles: number;
  /** From an input changing to the output following, along the longest path. */
  readonly delay: Time;
  /** Watts now: the heaters (always), and what the supplies put into the gate's tubes and resistors. */
  power(): { heaters: number; circuit: number };
}

/** A gate made of triodes, on a real circuit, with microsecond timing. */
export function buildTubeGate(sim: Sim, kind: GateKind, o: TubeGateOptions): TubeGate {
  const def = GATES[kind];
  const c = o.circuit;
  const S = o.supplies;
  const spec = o.tube ?? TUBE_6SN7;
  const name = o.name ?? `${def.name} gate`;
  const recipe = tubeRecipe(kind, o.inputs.length);
  const points: Record<string, NodeId> = { out: o.output };
  o.inputs.forEach((nd, i) => (points[`in${i}`] = nd));
  const node = (p: string) => (points[p] ??= c.node(`${name} ${p}`));
  const tubes: Triode[] = [];
  const resistors: Resistor[] = [];
  const R = (label: string, a: NodeId, b: NodeId, ohms: number) => {
    const r = c.resistor(`${name} ${label}`, a, b, ohms);
    resistors.push(r);
    return r;
  };
  // the longest path, stage by stage
  const depth: Record<string, Time> = {};
  for (const i of Object.keys(points)) if (i.startsWith('in')) depth[i] = 0;
  recipe.forEach((st, k) => {
    const out = node(st.out);
    if (st.kind === 'inv') {
      const plate = c.node(`${name} stage ${k + 1} plate`);
      R(`stage ${k + 1} plate load`, S.plus, plate, TUBE_STAGE.plateLoad);
      st.ins.forEach((inp, j) => {
        const grid = c.node(`${name} stage ${k + 1} grid ${j + 1}`);
        R(`stage ${k + 1} grid resistor ${j + 1}`, node(inp), grid, TUBE_STAGE.gridStopper);
        tubes.push(createTriode(sim, c, { name: `${name} tube ${tubes.length + 1}`, spec, plate, grid, cathode: c.gnd, drive: 'grid' }));
      });
      R(`stage ${k + 1} divider (top)`, plate, out, TUBE_STAGE.divTop);
      R(`stage ${k + 1} divider (bottom)`, out, S.bias, TUBE_STAGE.divBottom);
    } else {
      st.ins.forEach((inp, j) => {
        const grid = c.node(`${name} stage ${k + 1} grid ${j + 1}`);
        R(`stage ${k + 1} grid resistor ${j + 1}`, node(inp), grid, TUBE_STAGE.gridStopper);
        tubes.push(createTriode(sim, c, { name: `${name} tube ${tubes.length + 1}`, spec, plate: S.plus, grid, cathode: out, drive: 'cathode' }));
      });
      R(`stage ${k + 1} cathode load`, out, S.bias, TUBE_STAGE.cathodeLoad);
    }
    depth[st.out] = Math.max(...st.ins.map((x) => depth[x] ?? 0)) + (st.kind === 'inv' ? TUBE_STAGE.inverterTime : TUBE_STAGE.followerTime);
  });
  const delay = depth.out ?? TUBE_STAGE.inverterTime;
  c.solve();

  const level = (nd: NodeId) => c.voltage(nd) > TUBE_STAGE.threshold;
  const read = () => o.inputs.map(level);
  const out = boolSignal(sim, `${name} out`, level(o.output));
  let pending: EventHandle | null = null;
  let heading = out.value;
  const off = c.solved.on(() => {
    if (!tubes.every((t) => t.settled)) return; // still solving
    const v = level(o.output);
    if (v === heading) return;
    heading = v;
    sim.cancel(pending);
    pending = sim.after(delay, () => out.set(heading), `${name}: the tubes change over`);
  });
  const power = () => ({
    heaters: tubes.reduce((s, t) => s + t.heaterWatts, 0),
    circuit: tubes.reduce((s, t) => s + t.plateWatts, 0) + resistors.reduce((s, r) => s + r.current * r.current * r.ohms, 0),
  });
  return {
    kind,
    face: 'tube',
    out,
    tubes,
    bottles: Math.ceil(tubes.length / 2),
    delay,
    inputs: read,
    expected: () => def.rule(read()),
    power,
    state: () => {
      const p = power();
      return {
        gate: `${def.name}, made of ${tubes.length} triode${tubes.length > 1 ? 's' : ''} (${Math.ceil(tubes.length / 2)} twin-triode bottle${tubes.length > 2 ? 's' : ''})`,
        rule: def.says,
        inputs: read().map((x) => (x ? '1' : '0')).join(' '),
        'input volts': o.inputs.map((nd) => fmtVolts(c.voltage(nd))).join(', '),
        tubes: tubes.map((t) => (t.conducting ? 'on' : 'off')).join(' '),
        output: `${out.value ? '1' : '0'} (${fmtVolts(c.voltage(o.output))})`,
        'switches in': `about ${(delay).toFixed(1)} µs`,
        power: `${p.heaters.toFixed(1)} W in the heaters, ${p.circuit.toFixed(1)} W from the supplies`,
      };
    },
    dispose() {
      off();
      sim.cancel(pending);
      for (const t of tubes) t.dispose();
    },
  };
}
