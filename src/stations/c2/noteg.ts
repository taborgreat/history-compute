/**
 * Lovelace's Note G (1843): "Diagram for the computation by the Engine of the
 * Numbers of Bernoulli". The table exactly as printed (A. A. L., in Taylor's
 * Scientific Memoirs, vol. 3, 1843), operation by operation: the operation,
 * the variables acted upon, the variables receiving the result, the columns
 * the "indication of change" column empties (2V5 = 0V5), and the statement of
 * results.
 *
 * Her numbering: the Bernoulli numbers are B1 = 1/6, B3 = −1/30, B5 = 1/42,
 * B7 = −1/30 (today's B2, B4, B6, B8). The table computes B7 from her
 * equation (9), 0 = A0 + A1B1 + A3B3 + A5B5 + B7, with n = 4:
 *   A0 = −½·(2n−1)/(2n+1),  A1 = 2n/2,  A3 = 2n/2·(2n−1)/3·(2n−2)/4,  A5 = A3·(2n−3)/5·(2n−4)/6.
 * Data on the columns: V1 = 1, V2 = 2, V3 = n; B1, B3, B5 on V21, V22, V23
 * (supposed computed before by the engine); B7 comes out on V24.
 *
 * What the printed table gets wrong, and what the Bench does about it:
 *  - Operation 4 is printed 2V5 ÷ 2V4, which is (2n+1)/(2n−1); its own
 *    statement of results says (2n−1)/(2n+1), which needs 2V4 ÷ 2V5. This is
 *    the error modern readers found (Two-Bit History 2018; Wikipedia "Note G").
 *    The Bench runs 2V4 ÷ 2V5 unless you choose "as printed".
 *  - Signs: "In the above table and diagram we are not considering the signs of
 *    any of the B's, merely their numerical magnitude. The engine would bring
 *    out the sign for each of them correctly of course." Operation 24, printed
 *    4V13 + 0V24, puts A0 + A1B1 + A3B3 + A5B5 on V24, which by (9) is −B7.
 *    The Bench brings out the sign the way her Operation 6 does ("a positive
 *    quantity is turned into a negative quantity, by simply subtracting the
 *    quantity from a column which has only zero upon it"): 0V24 − 4V13. Choose
 *    "as printed" to add instead.
 *  - The table prints the first pass of Operations 13–23 and then: "Here
 *    follows a repetition of Operations thirteen to twenty-three." Her text
 *    says how the repetition differs: Operation 21 "will of course need B5
 *    (from V23) instead of B3 (from V22)", and Operation 24 puts each new B
 *    "on the column one in advance". The Bench runs the repetition that way.
 *  - Smaller slips the Bench does not need: Operation 21's receiving variable
 *    is printed 0V12 (its change column says 2V12); the statements of 20 and 21
 *    print (2n−2)/3 for (2n−2)/4; the V11 column shows 0 after Operation 21,
 *    though the change column keeps 5V11, and the repetition needs A3 there.
 */

export type Op = '+' | '−' | '×' | '÷';

export interface Var {
  v: number;
  /** The upper index as printed (0 = the column still at zero). */
  sup: number;
}

export interface NoteGOp {
  n: number;
  op: Op;
  a: Var;
  b: Var;
  /** Variables receiving the result, as printed. */
  recv: Var[];
  /** Columns emptied by this operation (the indication of change: 2V5 = 0V5). */
  zero: number[];
  /** The statement of results, as printed (with the slips noted above). */
  statement: string;
  /** Operations 7, 12 and 23 test their result: zero means this B is complete (go to 24). */
  test?: boolean;
}

const V = (v: number, sup: number): Var => ({ v, sup });

/** The 25 operations, as printed in 1843. */
export const NOTE_G: NoteGOp[] = [
  { n: 1, op: '×', a: V(2, 1), b: V(3, 1), recv: [V(4, 1), V(5, 1), V(6, 1)], zero: [], statement: '= 2n' },
  { n: 2, op: '−', a: V(4, 1), b: V(1, 1), recv: [V(4, 2)], zero: [], statement: '= 2n − 1' },
  { n: 3, op: '+', a: V(5, 1), b: V(1, 1), recv: [V(5, 2)], zero: [], statement: '= 2n + 1' },
  { n: 4, op: '÷', a: V(5, 2), b: V(4, 2), recv: [V(11, 1)], zero: [5, 4], statement: '= (2n − 1)/(2n + 1)' },
  { n: 5, op: '÷', a: V(11, 1), b: V(2, 1), recv: [V(11, 2)], zero: [], statement: '= ½ · (2n − 1)/(2n + 1)' },
  { n: 6, op: '−', a: V(13, 0), b: V(11, 2), recv: [V(13, 1)], zero: [11], statement: '= −½ · (2n − 1)/(2n + 1) = A0' },
  { n: 7, op: '−', a: V(3, 1), b: V(1, 1), recv: [V(10, 1)], zero: [], statement: '= n − 1 (= 3)', test: true },
  { n: 8, op: '+', a: V(2, 1), b: V(7, 0), recv: [V(7, 1)], zero: [], statement: '= 2 + 0 = 2' },
  { n: 9, op: '÷', a: V(6, 1), b: V(7, 1), recv: [V(11, 3)], zero: [], statement: '= 2n/2 = A1' },
  { n: 10, op: '×', a: V(21, 1), b: V(11, 3), recv: [V(12, 1)], zero: [], statement: '= B1 · 2n/2 = B1A1' },
  { n: 11, op: '+', a: V(12, 1), b: V(13, 1), recv: [V(13, 2)], zero: [12], statement: '= −½ · (2n − 1)/(2n + 1) + B1 · 2n/2' },
  { n: 12, op: '−', a: V(10, 1), b: V(1, 1), recv: [V(10, 2)], zero: [], statement: '= n − 2 (= 2)', test: true },
  { n: 13, op: '−', a: V(6, 1), b: V(1, 1), recv: [V(6, 2)], zero: [], statement: '= 2n − 1' },
  { n: 14, op: '+', a: V(1, 1), b: V(7, 1), recv: [V(7, 2)], zero: [], statement: '= 2 + 1 = 3' },
  { n: 15, op: '÷', a: V(6, 2), b: V(7, 2), recv: [V(8, 1)], zero: [], statement: '= (2n − 1)/3' },
  { n: 16, op: '×', a: V(8, 1), b: V(11, 3), recv: [V(11, 4)], zero: [8], statement: '= 2n/2 · (2n − 1)/3' },
  { n: 17, op: '−', a: V(6, 2), b: V(1, 1), recv: [V(6, 3)], zero: [], statement: '= 2n − 2' },
  { n: 18, op: '+', a: V(1, 1), b: V(7, 2), recv: [V(7, 3)], zero: [], statement: '= 3 + 1 = 4' },
  { n: 19, op: '÷', a: V(6, 3), b: V(7, 3), recv: [V(9, 1)], zero: [], statement: '= (2n − 2)/4' },
  { n: 20, op: '×', a: V(9, 1), b: V(11, 4), recv: [V(11, 5)], zero: [9], statement: '= 2n/2 · (2n − 1)/3 · (2n − 2)/3 = A3' },
  { n: 21, op: '×', a: V(22, 1), b: V(11, 5), recv: [V(12, 0)], zero: [], statement: '= B3 · 2n/2 · (2n − 1)/3 · (2n − 2)/3 = B3A3' },
  { n: 22, op: '+', a: V(12, 2), b: V(13, 2), recv: [V(13, 3)], zero: [12], statement: '= A0 + B1A1 + B3A3' },
  { n: 23, op: '−', a: V(10, 2), b: V(1, 1), recv: [V(10, 3)], zero: [], statement: '= n − 3 (= 1)', test: true },
  { n: 24, op: '+', a: V(13, 4), b: V(24, 0), recv: [V(24, 1)], zero: [13], statement: '= B7' },
  { n: 25, op: '+', a: V(1, 1), b: V(3, 1), recv: [V(3, 1)], zero: [6, 7], statement: '= n + 1 = 4 + 1 = 5 · by a Variable-card · by a Variable-card' },
];

export interface NoteGOptions {
  /** Operation 4: 'corrected' runs 2V4 ÷ 2V5 (its statement of results); 'printed' runs 2V5 ÷ 2V4. */
  op4: 'corrected' | 'printed';
  /** Operation 24: 'engine' brings out B7's sign (0V24 − 4V13); 'printed' adds (4V13 + 0V24), giving −B7. */
  sign: 'engine' | 'printed';
}

export const LOVELACE_MEANT: NoteGOptions = { op4: 'corrected', sign: 'engine' };
export const AS_PRINTED: NoteGOptions = { op4: 'printed', sign: 'printed' };

/** One operation as the engine will run it: the columns to read and write on this pass. */
export interface RunOp {
  n: number;
  op: Op;
  a: number;
  b: number;
  recv: number[];
  zero: number[];
  test: boolean;
}

/**
 * The operation the engine performs for table line `k` (1–25), on `pass`
 * through the cycle 13–23 (0 the first), computing B_{2n−1}.
 */
export function runOp(k: number, pass: number, n: number, o: NoteGOptions): RunOp {
  const g = NOTE_G[k - 1];
  let op = g.op;
  let a = g.a.v;
  let b = g.b.v;
  let recv = g.recv.map((r) => r.v);
  if (k === 4 && o.op4 === 'corrected') [a, b] = [g.b.v, g.a.v];
  if (k === 21) a = 22 + pass; // B3 from V22, then B5 from V23, … (her text)
  if (k === 24) {
    recv = [20 + n]; // each new B on the column one in advance
    if (o.sign === 'engine') {
      op = '−';
      a = 20 + n; // still zero: subtracting from it turns the sign
      b = 13;
    } else {
      a = 13;
      b = 20 + n;
    }
  }
  return { n: k, op, a, b, recv, zero: g.zero, test: !!g.test };
}

const sup = (v: Var) => `${v.sup}V${v.v}`;

/** The table as text for the Code lens, one line per operation, with the repetition line; and op number → line. */
export function tableText(o: NoteGOptions): { text: string; lineOf: (k: number) => number } {
  const lines: string[] = ['  #  op  variables acted upon  receiving        statement of results'];
  const lineOf = new Map<number, number>();
  for (const g of NOTE_G) {
    let acted = `${sup(g.a)} ${g.op} ${sup(g.b)}`;
    let recv = g.recv.map(sup).join(', ');
    let st = g.statement;
    let note = '';
    let op: string = g.op;
    if (g.n === 4) {
      acted = o.op4 === 'corrected' ? '2V4 ÷ 2V5' : '2V5 ÷ 2V4';
      note = o.op4 === 'corrected' ? '   [printed: 2V5 ÷ 2V4]' : '   [as printed]';
    }
    if (g.n === 21) {
      recv = '2V12';
      note = '   [printed: 0V12]';
    }
    if (g.n === 24) {
      if (o.sign === 'engine') {
        op = '−';
        acted = '0V24 − 4V13';
        note = '   [printed: 4V13 + 0V24]';
      } else note = '   [as printed: the sign left aside]';
      st = '= B7';
    }
    lines.push(`${String(g.n).padStart(3)}  ${op}   ${acted.padEnd(19)} ${recv.padEnd(16)} ${st}${note}`);
    lineOf.set(g.n, lines.length);
    if (g.n === 23) lines.push('          Here follows a repetition of Operations thirteen to twenty-three.');
  }
  return { text: lines.join('\n'), lineOf: (k) => lineOf.get(k) ?? 1 };
}
