/**
 * Zuse's binary floating point ("semi-logarithmic" numbers), as in the Z1 and
 * the Z3 (Rojas 1997, 2014). Pure functions, no sim.
 *
 * A word: a sign bit; a 7-bit exponent in two's complement (−64 … 63); the
 * significand's fraction bits after the binary point (14 in the Z3, 16 in the
 * Z1's memory). The significand is normalized, 1.xxx, so its leading 1 is not
 * stored. The Z3 took the exponent −64 to mean zero (the Z1 had no zero).
 *
 * Integers up to 2^(fraction bits + 1) are exact: 32,768 in the Z3, more than
 * any day's count of messages.
 */

export interface ZuseFormat {
  /** Fraction bits of the significand stored in memory. */
  fraction: number;
  /** Is −64 in the exponent zero? (Z3 yes; the Z1 had no zero.) */
  zero: boolean;
}

export const Z3_FORMAT: ZuseFormat = { fraction: 14, zero: true };
export const Z1_FORMAT: ZuseFormat = { fraction: 16, zero: false };

export interface ZuseNumber {
  sign: 0 | 1;
  /** −64 … 63; −64 is zero. */
  exp: number;
  /** The fraction bits as an integer, 0 … 2^fraction − 1. */
  frac: number;
}

export const ZERO_EXP = -64;

export function wordBits(f: ZuseFormat): number {
  return 1 + 7 + f.fraction;
}

export function zuseZero(): ZuseNumber {
  return { sign: 0, exp: ZERO_EXP, frac: 0 };
}

export function isZero(n: ZuseNumber): boolean {
  return n.exp === ZERO_EXP;
}

/** A number into the format (truncating any bits that do not fit, as the machine's registers did). */
export function encode(x: number, f: ZuseFormat): ZuseNumber {
  if (x === 0 || !Number.isFinite(x)) return zuseZero();
  const sign: 0 | 1 = x < 0 ? 1 : 0;
  let a = Math.abs(x);
  let exp = Math.floor(Math.log2(a));
  // guard the floating error of log2
  if (Math.pow(2, exp) > a) exp--;
  if (Math.pow(2, exp + 1) <= a) exp++;
  if (exp < -63) return zuseZero();
  if (exp > 62) exp = 63; // the Z3's "infinity"
  a = a / Math.pow(2, exp); // 1 ≤ a < 2
  const frac = Math.floor((a - 1) * Math.pow(2, f.fraction) + 1e-9);
  return { sign, exp, frac };
}

export function decode(n: ZuseNumber, f: ZuseFormat): number {
  if (isZero(n)) return 0;
  const v = (1 + n.frac / Math.pow(2, f.fraction)) * Math.pow(2, n.exp);
  return n.sign ? -v : v;
}

/** The word as bits in the order the machine holds them: the sign, the exponent (a6 … a0), the fraction (b−1 … b−n). */
export function toBits(n: ZuseNumber, f: ZuseFormat): boolean[] {
  const out: boolean[] = [n.sign === 1];
  const e = n.exp & 0x7f; // two's complement in 7 bits
  for (let i = 6; i >= 0; i--) out.push(((e >> i) & 1) === 1);
  for (let i = f.fraction - 1; i >= 0; i--) out.push(((n.frac >> i) & 1) === 1);
  return out;
}

export function fromBits(bits: readonly boolean[], f: ZuseFormat): ZuseNumber {
  const sign: 0 | 1 = bits[0] ? 1 : 0;
  let e = 0;
  for (let i = 0; i < 7; i++) e = (e << 1) | (bits[1 + i] ? 1 : 0);
  if (e & 0x40) e -= 0x80;
  let frac = 0;
  for (let i = 0; i < f.fraction; i++) frac = frac * 2 + (bits[8 + i] ? 1 : 0);
  return { sign, exp: e, frac };
}

/**
 * Add two words as the Z3's arithmetic unit did: line the exponents up (shift the smaller
 * significand right, losing what falls off the end), add or subtract the significands, then
 * normalize (shift and adjust the exponent).
 */
export function add(a: ZuseNumber, b: ZuseNumber, f: ZuseFormat): ZuseNumber {
  if (isZero(a)) return { ...b };
  if (isZero(b)) return { ...a };
  const one = Math.pow(2, f.fraction);
  let ea = a.exp;
  let eb = b.exp;
  let ma = one + a.frac;
  let mb = one + b.frac;
  // align to the larger exponent
  if (ea < eb) {
    ma = Math.floor(ma / Math.pow(2, eb - ea));
    ea = eb;
  } else if (eb < ea) {
    mb = Math.floor(mb / Math.pow(2, ea - eb));
    eb = ea;
  }
  const sa = a.sign ? -ma : ma;
  const sb = b.sign ? -mb : mb;
  let m = sa + sb;
  if (m === 0) return zuseZero();
  const sign: 0 | 1 = m < 0 ? 1 : 0;
  m = Math.abs(m);
  let e = ea;
  while (m >= 2 * one) {
    m = Math.floor(m / 2);
    e++;
  }
  while (m < one) {
    m *= 2;
    e--;
  }
  if (e < -63) return zuseZero();
  return { sign, exp: Math.min(63, e), frac: m - one };
}

export function negate(n: ZuseNumber): ZuseNumber {
  return isZero(n) ? n : { ...n, sign: n.sign ? 0 : 1 };
}

export function sub(a: ZuseNumber, b: ZuseNumber, f: ZuseFormat): ZuseNumber {
  return add(a, negate(b), f);
}

/** Multiplication and division: the significands' product or quotient, truncated to the fraction bits. */
export function mul(a: ZuseNumber, b: ZuseNumber, f: ZuseFormat): ZuseNumber {
  if (isZero(a) || isZero(b)) return zuseZero();
  return encode(decode(a, f) * decode(b, f), f);
}
export function div(a: ZuseNumber, b: ZuseNumber, f: ZuseFormat): ZuseNumber {
  if (isZero(b)) return { sign: a.sign, exp: 63, frac: 0 };
  if (isZero(a)) return zuseZero();
  return encode(decode(a, f) / decode(b, f), f);
}
export function sqrt(a: ZuseNumber, f: ZuseFormat): ZuseNumber {
  if (isZero(a)) return zuseZero();
  return encode(Math.sqrt(Math.abs(decode(a, f))), f);
}

/** The Z3's keyboard: four decimal digits as a whole number and a decimal exponent from −8 to 8. */
export interface DecimalEntry {
  digits: number;
  exp: number;
}

/** A whole number from the tally sheet as the operator keys it (four digits, the exponent 0 while it fits). */
export function toEntry(x: number): DecimalEntry {
  let digits = Math.round(Math.abs(x));
  let exp = 0;
  while (digits > 9999) {
    digits = Math.round(digits / 10);
    exp++;
  }
  return { digits, exp };
}

/**
 * Cycles the Z3 takes to read a number from its keyboard or show one on its lamps: at least 9,
 * plus 4 for each power of ten the decimal exponent (or, on the lamps, the number's own size)
 * needs: 9 to 41 cycles (Rojas 1997). For the display the steps by powers of ten are the bench's
 * reading of that rule.
 */
export function readCycles(e: DecimalEntry): number {
  return Math.min(41, 9 + 4 * Math.abs(e.exp));
}
export function showCycles(x: number): number {
  const a = Math.abs(x);
  const k = a >= 1 ? Math.floor(Math.log10(a)) : 0;
  return Math.min(41, 9 + 4 * k);
}

/** What the lamp panel shows: five digits (the first only 0 or 1) and the decimal exponent. */
export function lampDigits(x: number): { digits: string; exp: number; sign: '+' | '−' } {
  let a = Math.round(Math.abs(x));
  let exp = 0;
  while (a > 19999) {
    a = Math.round(a / 10);
    exp++;
  }
  return { digits: String(a).padStart(5, '0'), exp, sign: x < 0 ? '−' : '+' };
}
