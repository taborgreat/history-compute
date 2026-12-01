/**
 * The gates and adders, defined ONCE: what each one does, as a rule on 0 and 1
 * and as an expression. Every face (relays here, a symbol here; tubes at D5,
 * transistors at E3) is checked against these rules. Pure: no sim, no DOM.
 */
import { AND, NOT, OR, V, XOR, type Expr } from './expr';

export type GateKind = 'BUF' | 'NOT' | 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'XNOR';

export interface GateDef {
  kind: GateKind;
  /** 'AND' */
  name: string;
  /** Inputs it takes (AND, OR, NAND and NOR also work with more). */
  arity: number;
  /** The rule: the output for these inputs. */
  rule(ins: readonly boolean[]): boolean;
  /** The same rule as an expression of the input names. */
  expr(names: readonly string[]): Expr;
  /** The rule in words, for the Inside card. */
  says: string;
}

const all = (xs: readonly boolean[]) => xs.every(Boolean);
const any = (xs: readonly boolean[]) => xs.some(Boolean);
const odd = (xs: readonly boolean[]) => xs.filter(Boolean).length % 2 === 1;
const vs = (ns: readonly string[]) => ns.map((n) => V(n));

export const GATES: Record<GateKind, GateDef> = {
  BUF: { kind: 'BUF', name: 'repeater', arity: 1, rule: (x) => x[0], expr: (n) => V(n[0]), says: 'The output follows the input: a relay repeating a signal with fresh current.' },
  NOT: { kind: 'NOT', name: 'NOT', arity: 1, rule: (x) => !x[0], expr: (n) => NOT(V(n[0])), says: 'The output is 1 when the input is 0, and 0 when it is 1.' },
  AND: { kind: 'AND', name: 'AND', arity: 2, rule: all, expr: (n) => AND(...vs(n)), says: 'The output is 1 only when every input is 1.' },
  OR: { kind: 'OR', name: 'OR', arity: 2, rule: any, expr: (n) => OR(...vs(n)), says: 'The output is 1 when any input is 1.' },
  NAND: { kind: 'NAND', name: 'NAND', arity: 2, rule: (x) => !all(x), expr: (n) => NOT(AND(...vs(n))), says: 'NOT AND: the output is 0 only when every input is 1.' },
  NOR: { kind: 'NOR', name: 'NOR', arity: 2, rule: (x) => !any(x), expr: (n) => NOT(OR(...vs(n))), says: 'NOT OR: the output is 1 only when every input is 0.' },
  XOR: { kind: 'XOR', name: 'exclusive OR', arity: 2, rule: odd, expr: (n) => XOR(...vs(n)), says: 'The output is 1 when the inputs differ (an odd number of them are 1).' },
  XNOR: { kind: 'XNOR', name: 'equivalence', arity: 2, rule: (x) => !odd(x), expr: (n) => NOT(XOR(...vs(n))), says: 'The output is 1 when the inputs are the same.' },
};

export const GATE_KINDS = Object.keys(GATES) as GateKind[];

/** Every row of a gate's truth table, inputs in binary counting order. */
export function gateTable(kind: GateKind, arity = GATES[kind].arity): { inputs: boolean[]; out: boolean }[] {
  const rows: { inputs: boolean[]; out: boolean }[] = [];
  for (let r = 0; r < 1 << arity; r++) {
    const inputs = Array.from({ length: arity }, (_, i) => ((r >> (arity - 1 - i)) & 1) === 1);
    rows.push({ inputs, out: GATES[kind].rule(inputs) });
  }
  return rows;
}

// --- adders ----------------------------------------------------------------------------------

/** The half adder: two bits in, their sum bit (exclusive or) and carry (and) out. */
export function halfAdd(a: boolean, b: boolean): { sum: boolean; carry: boolean } {
  return { sum: a !== b, carry: a && b };
}

/** The full adder: two bits and a carry in; the sum is the odd parity of the three, the carry their majority. */
export function fullAdd(a: boolean, b: boolean, c: boolean): { sum: boolean; carry: boolean } {
  return { sum: (a !== b) !== c, carry: (a && b) || (c && (a || b)) };
}

/** Add two numbers bit by bit (least significant first), carrying from each column into the next. */
export function rippleAdd(a: readonly boolean[], b: readonly boolean[]): { sum: boolean[]; carry: boolean; carries: boolean[] } {
  const n = Math.max(a.length, b.length);
  const sum: boolean[] = [];
  const carries: boolean[] = [];
  let c = false;
  for (let i = 0; i < n; i++) {
    const r: { sum: boolean; carry: boolean } = i === 0 ? halfAdd(!!a[i], !!b[i]) : fullAdd(!!a[i], !!b[i], c);
    sum.push(r.sum);
    c = r.carry;
    carries.push(c);
  }
  return { sum, carry: c, carries };
}

/** A number as bits, least significant first. */
export function toBits(n: number, width: number): boolean[] {
  return Array.from({ length: width }, (_, i) => ((n >> i) & 1) === 1);
}

/** Bits (least significant first) as a number. */
export function fromBits(bits: readonly boolean[]): number {
  return bits.reduce((s, b, i) => s + (b ? 1 << i : 0), 0);
}

/** '01101': most significant first, as people write binary. */
export function binaryString(n: number, width: number): string {
  return n.toString(2).padStart(width, '0').slice(-width);
}

export const ADDER_EXPRS = {
  half: { sum: XOR(V('A'), V('B')), carry: AND(V('A'), V('B')) },
  full: { sum: XOR(V('A'), V('B'), V('C')), carry: OR(AND(V('A'), V('B')), AND(V('C'), OR(V('A'), V('B')))) },
};
