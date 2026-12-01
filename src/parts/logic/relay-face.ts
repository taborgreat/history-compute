/**
 * The RELAY face of the gates: each gate built from A2's relay (the carried
 * part, src/parts/relay), on a real circuit, with the relay's real pull-in,
 * drop-out, coil time constant and armature flight. Nothing here is a second
 * relay: it only says which contacts of which relays go where.
 *
 * Shannon's rules (1937) are the recipes: contacts in SERIES are AND, in
 * PARALLEL are OR, a relay's BACK contact (closed at rest, NC) is NOT. Each
 * input drives one relay; the contacts join the supply to the output when the
 * gate's output is 1.
 *
 *   const g = buildRelayGate(sim, 'AND', { circuit, supply: plus, inputs: [a, b], output: lampTop });
 *   g.out.value          // the network joins + to the output now
 *   g.relays[0].armature // for the view
 *
 * A recipe is data (RELAY_RECIPES), so the same contact network can be laid on
 * relays a station made itself (wireRecipe), or drawn as wires on D2's board.
 */
import type { Circuit, NodeId, Switch } from '../../core/circuit';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import type { ContactKind } from '../relay/contacts';
import { createRelay, fmtAmps, TELEPHONE_RELAY, type Relay, type RelayPreset } from '../relay/model';
import type { GateInstance } from './face';
import { GATES, type GateKind } from './gates';

/**
 * The general-purpose telephone relay of the 1930s (about 8 ms to pull in, 10 ms
 * to let go): a preset of the relay part (src/parts/relay/model.ts), exported
 * here too so every import of it from the logic part keeps working.
 */
export { TELEPHONE_RELAY };

// --- recipes ----------------------------------------------------------------------------------

/** One contact of a recipe: which relay (by input number), front (NO) or back (NC), between two named points. */
export interface ContactSpec {
  relay: number;
  kind: ContactKind;
  from: string;
  to: string;
}

/** A contact network: '+' is the supply; the outputs are named points; others are joints inside it. */
export interface RelayRecipe {
  relays: number;
  contacts: ContactSpec[];
  outputs: string[];
}

const ct = (relay: number, kind: ContactKind, from: string, to: string): ContactSpec => ({ relay, kind, from, to });

/** Series of front contacts (AND) or back contacts (NOR) through relays 0…n−1. */
function series(n: number, kind: ContactKind): ContactSpec[] {
  return Array.from({ length: n }, (_, i) => ct(i, kind, i === 0 ? '+' : `s${i}`, i === n - 1 ? 'out' : `s${i + 1}`));
}
/** Parallel front contacts (OR) or back contacts (NAND). */
function parallel(n: number, kind: ContactKind): ContactSpec[] {
  return Array.from({ length: n }, (_, i) => ct(i, kind, '+', 'out'));
}
/**
 * Exclusive or with two relays' changeover contacts: the staircase switch.
 * Relay 0 sends the supply to w1 when pulled, w0 when at rest; relay 1 takes
 * w0 to the output when pulled, w1 when at rest. Equivalence swaps relay 1's.
 */
function staircase(out: string, same: boolean): ContactSpec[] {
  return [ct(0, 'NC', '+', 'w0'), ct(0, 'NO', '+', 'w1'), ct(1, same ? 'NC' : 'NO', 'w0', out), ct(1, same ? 'NO' : 'NC', 'w1', out)];
}

/** Shannon's recipes for each gate, for `n` inputs (n ≥ 2 where it applies). */
export function relayRecipe(kind: GateKind, n = GATES[kind].arity): RelayRecipe {
  switch (kind) {
    case 'BUF':
      return { relays: 1, outputs: ['out'], contacts: [ct(0, 'NO', '+', 'out')] };
    case 'NOT':
      return { relays: 1, outputs: ['out'], contacts: [ct(0, 'NC', '+', 'out')] };
    case 'AND':
      return { relays: n, outputs: ['out'], contacts: series(n, 'NO') };
    case 'OR':
      return { relays: n, outputs: ['out'], contacts: parallel(n, 'NO') };
    case 'NAND':
      return { relays: n, outputs: ['out'], contacts: parallel(n, 'NC') };
    case 'NOR':
      return { relays: n, outputs: ['out'], contacts: series(n, 'NC') };
    case 'XOR':
      return { relays: 2, outputs: ['out'], contacts: staircase('out', false) };
    case 'XNOR':
      return { relays: 2, outputs: ['out'], contacts: staircase('out', true) };
  }
}

export const RELAY_RECIPES: Record<GateKind, RelayRecipe> = {
  BUF: relayRecipe('BUF'),
  NOT: relayRecipe('NOT'),
  AND: relayRecipe('AND'),
  OR: relayRecipe('OR'),
  NAND: relayRecipe('NAND'),
  NOR: relayRecipe('NOR'),
  XOR: relayRecipe('XOR'),
  XNOR: relayRecipe('XNOR'),
};

/**
 * The half adder on two relays (a = 0, b = 1): the sum is the staircase
 * (exclusive or), the carry two front contacts in series (and). Six contacts.
 */
export const HALF_ADDER_RECIPE: RelayRecipe = {
  relays: 2,
  outputs: ['sum', 'carry'],
  contacts: [...staircase('sum', false), ct(0, 'NO', '+', 'k'), ct(1, 'NO', 'k', 'carry')],
};

/**
 * The full adder on three relays (a = 0, b = 1, the carry in c = 2).
 *  - Sum, the odd parity of three: relay a's changeover picks a wire (p1 when
 *    pulled), relay b's two changeovers cross the two wires over when it is
 *    pulled (a reversing pair), and relay c's changeover picks which wire
 *    reaches the lamp. The staircase with an intermediate switch, as on a
 *    landing with three switches. Eight contacts.
 *  - Carry, the majority: if a and b agree, the carry out is a itself; if they
 *    differ, it is the carry in. Six contacts.
 */
export const FULL_ADDER_RECIPE: RelayRecipe = {
  relays: 3,
  outputs: ['sum', 'carry'],
  contacts: [
    // sum
    ct(0, 'NC', '+', 'p0'),
    ct(0, 'NO', '+', 'p1'),
    ct(1, 'NC', 'p0', 'q0'),
    ct(1, 'NO', 'p0', 'q1'),
    ct(1, 'NC', 'p1', 'q1'),
    ct(1, 'NO', 'p1', 'q0'),
    ct(2, 'NC', 'q1', 'sum'),
    ct(2, 'NO', 'q0', 'sum'),
    // carry
    ct(0, 'NO', '+', 'r1'),
    ct(0, 'NC', '+', 'r0'),
    ct(1, 'NO', 'r1', 'carry'),
    ct(1, 'NC', 'r1', 't'),
    ct(1, 'NO', 'r0', 't'),
    ct(2, 'NO', 't', 'carry'),
  ],
};

// --- laying a recipe on real relays ------------------------------------------------------------

export interface WiredContact {
  spec: ContactSpec;
  sw: Switch;
  a: NodeId;
  b: NodeId;
}

export interface WiredNetwork {
  readonly contacts: WiredContact[];
  /** Every named point, given or made. */
  readonly points: Record<string, NodeId>;
  /** Does the network, as its contacts stand now, join the supply ('+') to this point? */
  conducts(point: string): boolean;
  /** The contacts on the way from '+' to the point that are closed now (for drawing the path). */
  path(point: string): WiredContact[];
  /** Stop the relays working these contacts (they stay in the circuit, as they last were). */
  dispose(): void;
}

/** Lay a recipe's contacts on these relays in `circuit`. Points not given become new nodes; '+' must be given. */
export function wireRecipe(recipe: RelayRecipe, relays: Relay[], circuit: Circuit, given: Record<string, NodeId>, name = 'gate'): WiredNetwork {
  if (given['+'] === undefined) throw new Error('wireRecipe: the supply point "+" must be given');
  if (relays.length < recipe.relays) throw new Error(`wireRecipe: needs ${recipe.relays} relays, got ${relays.length}`);
  const points: Record<string, NodeId> = { ...given };
  const node = (p: string) => (points[p] ??= circuit.node(`${name} ${p}`));
  const contacts: WiredContact[] = recipe.contacts.map((spec) => {
    const a = node(spec.from);
    const b = node(spec.to);
    const r = relays[spec.relay];
    const sw = r.contact(circuit, a, b, spec.kind, `${r.name} ${spec.kind === 'NO' ? 'front' : 'back'} contact ${spec.from}–${spec.to}`);
    return { spec, sw, a, b };
  });
  const reach = (point: string): Map<NodeId, WiredContact | null> => {
    const from = points['+'];
    const seen = new Map<NodeId, WiredContact | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const n = queue.shift()!;
      for (const c of contacts) {
        if (!c.sw.closed) continue;
        const other = c.a === n ? c.b : c.b === n ? c.a : null;
        if (other === null || seen.has(other)) continue;
        seen.set(other, c);
        queue.push(other);
      }
    }
    void point;
    return seen;
  };
  return {
    contacts,
    points,
    conducts: (point) => points[point] !== undefined && reach(point).has(points[point]),
    path(point) {
      const seen = reach(point);
      const out: WiredContact[] = [];
      let n = points[point];
      if (n === undefined || !seen.has(n)) return out;
      for (let guard = 0; guard < 64; guard++) {
        const c = seen.get(n);
        if (!c) break;
        out.push(c);
        n = c.a === n ? c.b : c.a;
      }
      return out.reverse();
    },
    dispose() {
      for (const c of contacts) relays[c.spec.relay].contacts.remove(c.sw);
    },
  };
}

// --- a whole gate on relays --------------------------------------------------------------------------

export interface RelayGateOptions {
  circuit: Circuit;
  /** The supply the contacts switch from (the battery's +). */
  supply: NodeId;
  /** One wire per input; each drives one relay's coil, from that wire to the circuit's ground. */
  inputs: NodeId[];
  /** Where the contacts deliver the supply when the gate's output is 1 (a lamp, or the next gate's input). */
  output: NodeId;
  preset?: RelayPreset;
  name?: string;
}

export interface RelayGate extends GateInstance {
  readonly relays: Relay[];
  readonly network: WiredNetwork;
}

/** A gate made of relays (Shannon's recipe), with real relay timing. */
export function buildRelayGate(sim: Sim, kind: GateKind, o: RelayGateOptions): RelayGate {
  const def = GATES[kind];
  const preset = o.preset ?? TELEPHONE_RELAY;
  const name = o.name ?? `${def.name} gate`;
  const recipe = relayRecipe(kind, o.inputs.length);
  const relays = o.inputs.map((n, i) =>
    createRelay(sim, { ...preset, name: o.inputs.length > 1 ? `${name}, relay ${i + 1}` : `${name} relay`, windings: [{ circuit: o.circuit, a: n, b: o.circuit.gnd }] }),
  );
  const network = wireRecipe(recipe, relays, o.circuit, { '+': o.supply, out: o.output }, name);
  const out = boolSignal(sim, `${name} out`, network.conducts('out'));
  const off = o.circuit.solved.on(() => out.set(network.conducts('out')));
  const inputs = () => relays.map((r) => Math.abs(r.magnet.steady) >= r.magnet.pullIn);
  return {
    kind,
    face: 'relay',
    out,
    relays,
    network,
    inputs,
    expected: () => def.rule(inputs()),
    state: () => ({
      gate: `${def.name}, made of ${relays.length} relay${relays.length > 1 ? 's' : ''}`,
      rule: def.says,
      inputs: relays.map((r) => (r.operated.value ? '1' : '0')).join(' '),
      'coil currents': relays.map((r) => fmtAmps(r.drive())).join(', '),
      output: out.value ? '1: the contacts join the supply to the output' : '0: no path through the contacts',
    }),
    dispose() {
      off();
      network.dispose();
      for (const r of relays) r.dispose();
    },
  };
}

// --- adders on relays ---------------------------------------------------------------------------------

export interface RelayAdderOptions {
  /** The circuit the contacts go in. */
  circuit: Circuit;
  supply: NodeId;
  /** The relays worked by the two bits (made by the station, coils wherever their inputs are). */
  a: Relay;
  b: Relay;
  /** The carry-in relay; none for a half adder. */
  carryIn?: Relay | null;
  /** Where the sum and the carry are delivered (a lamp; the next stage's carry relay). */
  sum: NodeId;
  carry: NodeId;
  name?: string;
}

export interface RelayAdder {
  readonly network: WiredNetwork;
  readonly half: boolean;
  /** The supply reaches the sum (carry) point through the contacts now. */
  readonly sum: Signal<boolean>;
  readonly carry: Signal<boolean>;
  state(): Record<string, string | number | boolean>;
  dispose(): void;
}

/** A half adder (no carry in) or full adder, laid on the given relays' contacts. */
export function buildRelayAdder(sim: Sim, o: RelayAdderOptions): RelayAdder {
  const half = !o.carryIn;
  const name = o.name ?? (half ? 'half adder' : 'full adder');
  const relays = half ? [o.a, o.b] : [o.a, o.b, o.carryIn!];
  const network = wireRecipe(half ? HALF_ADDER_RECIPE : FULL_ADDER_RECIPE, relays, o.circuit, { '+': o.supply, sum: o.sum, carry: o.carry }, name);
  const sum = boolSignal(sim, `${name} sum`, network.conducts('sum'));
  const carry = boolSignal(sim, `${name} carry`, network.conducts('carry'));
  const off = o.circuit.solved.on(() => {
    sum.set(network.conducts('sum'));
    carry.set(network.conducts('carry'));
  });
  return {
    network,
    half,
    sum,
    carry,
    state: () => ({
      adder: half ? 'half adder: sum = A ⊕ B, carry = A·B' : 'full adder: sum = A ⊕ B ⊕ C, carry = A·B + C·(A + B)',
      relays: relays.map((r) => `${r.name} ${r.operated.value ? 'pulled' : 'at rest'}`).join('; '),
      contacts: network.contacts.length,
      sum: sum.value ? 1 : 0,
      carry: carry.value ? 1 : 0,
    }),
    dispose() {
      off();
      network.dispose();
    },
  };
}
