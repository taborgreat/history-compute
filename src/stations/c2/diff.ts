/**
 * The method of differences, on paper: a polynomial's values, its difference
 * table, and the numbers to set on the engine's columns.
 *
 * A polynomial of degree k has a constant k-th difference, so its whole table
 * can be made by adding alone: each value is the last plus the first
 * difference, each first difference the last plus the second, and so on.
 *
 * Difference Engine No. 2 adds in two half-cycles (Swade 2005): first every
 * odd difference into the column on its left (D1 into the table column, D3
 * into D2, …), then every even difference into the odd column on its left
 * (D2 into D1, D4 into D3, …). "Provided the initial setup values are offset
 * appropriately", that is the same as adding the differences one after
 * another. The offset: when the table column holds f(k), D1 holds Δf(k), D2 and
 * D3 hold Δ²f(k−1) and Δ³f(k−1), D4 and D5 the differences at k−2, D6 and D7 at
 * k−3. For a polynomial of degree two or less the offset changes nothing (the
 * second difference is constant).
 */

/** f(x) for coefficients a0 + a1·x + a2·x² + … (BigInt, exact). */
export function evalPoly(coeffs: readonly (number | bigint)[], x: bigint | number): bigint {
  const X = BigInt(x);
  let v = 0n;
  for (let i = coeffs.length - 1; i >= 0; i--) v = v * X + BigInt(coeffs[i]);
  return v;
}

/** A table's law: f(x) for whole x, exact. */
export type Law = (x: bigint) => bigint;

/** The law of a polynomial a0 + a1·x + a2·x² + …. */
export function polyLaw(coeffs: readonly (number | bigint)[]): Law {
  return (x) => evalPoly(coeffs, x);
}

/** The j-th forward difference of f at x (step 1): Σ (−1)^(j−i) C(j, i) f(x + i). */
export function forwardDiff(f: Law, j: number, x: bigint | number): bigint {
  let s = 0n;
  let c = 1n; // C(j, i)
  for (let i = 0; i <= j; i++) {
    const term = c * f(BigInt(x) + BigInt(i));
    s += (j - i) % 2 === 0 ? term : -term;
    c = (c * BigInt(j - i)) / BigInt(i + 1);
  }
  return s;
}

/** The degree (highest non-zero coefficient), 0 for a constant. */
export function degree(coeffs: readonly (number | bigint)[]): number {
  for (let i = coeffs.length - 1; i > 0; i--) if (BigInt(coeffs[i]) !== 0n) return i;
  return 0;
}

/**
 * The numbers to set on the columns (table, D1, D2, …) so the engine's next
 * result is f(x0), the one after f(x0 + 1), and so on: the state at k = x0 − 1,
 * with DE2's offset (D_j at k − floor(j / 2)).
 */
export function setupValues(f: Law, columns: number, x0: number | bigint): bigint[] {
  const k = BigInt(x0) - 1n;
  return Array.from({ length: columns }, (_, j) => (j === 0 ? f(k) : forwardDiff(f, j, k - BigInt(Math.floor(j / 2)))));
}

/** A value on a column of `digits` decimal wheels: negative numbers as their tens complement. */
export function toWheels(v: bigint, digits: number): bigint {
  const m = 10n ** BigInt(digits);
  return ((v % m) + m) % m;
}

/** A column's wheels read as a signed number (a complement over half the range reads negative). */
export function fromWheels(w: bigint, digits: number): bigint {
  const m = 10n ** BigInt(digits);
  return w >= m / 2n ? w - m : w;
}

/** A polynomial written out: 'x² + x + 41'. */
export function polyText(coeffs: readonly (number | bigint)[]): string {
  const sup = (n: number) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);
  const parts: string[] = [];
  for (let i = coeffs.length - 1; i >= 0; i--) {
    const c = BigInt(coeffs[i]);
    if (c === 0n) continue;
    const a = c < 0n ? -c : c;
    const term = i === 0 ? `${a}` : `${a === 1n ? '' : a}x${i > 1 ? sup(i) : ''}`;
    parts.push((parts.length ? (c < 0n ? ' − ' : ' + ') : c < 0n ? '−' : '') + term);
  }
  return parts.join('') || '0';
}

export interface Preset {
  id: string;
  label: string;
  f: Law;
  /** The polynomial's degree: the engine needs one more column than this. */
  degree: number;
  x0: number;
  note: string;
}

export const PRESETS: Preset[] = [
  { id: 'euler', label: 'x² + x + 41', f: polyLaw([41, 1, 1]), degree: 2, x0: 0, note: 'Euler’s prime-making formula: Babbage’s first small engine tabulated it in 1822 ("thirty numbers of the same table were calculated in two minutes and thirty seconds"). Its first forty values are all prime.' },
  { id: 'squares', label: 'x² (squares)', f: polyLaw([0, 0, 1]), degree: 2, x0: 1, note: 'A table of squares: first difference 2x + 1, second difference 2.' },
  { id: 'triangles', label: 'x(x + 1)/2 (triangular numbers)', f: (x) => (x * (x + 1n)) / 2n, degree: 2, x0: 1, note: 'Triangular numbers: second difference 1.' },
  { id: 'cubes', label: 'x³ (cubes)', f: polyLaw([0, 0, 0, 1]), degree: 3, x0: 1, note: 'Third differences are constant (6). Needs four columns.' },
  { id: 'seventh', label: 'x⁷', f: polyLaw([0, 0, 0, 0, 0, 0, 0, 1]), degree: 7, x0: 1, note: 'The first full calculation of Difference Engine No. 2, on 29 November 1991 (Swade 2005). Needs all eight columns.' },
];
