/**
 * Word arithmetic for stored-program machines: fixed-width words kept as
 * plain numbers (up to 53 bits), two's complement views, and the ways the
 * machines' own people wrote binary (the Manchester machines wrote the least
 * significant digit on the LEFT, as the bits stood on the tube).
 *
 * Words wider than 53 bits (EDSAC's 71-bit accumulator, the Ferranti Mark 1's
 * 80-bit one) are BigInt in their machines; `bigMask`/`bigSigned` help there.
 */

/** The word reduced to `bits` bits, as an unsigned number (wraps like the hardware: carries off the top are lost). */
export function mask(v: number, bits: number): number {
  if (bits <= 31) return (v & ((1 << bits) - 1)) >>> 0;
  if (bits === 32) return v >>> 0;
  const m = 2 ** bits;
  const r = v % m;
  return r < 0 ? r + m : r;
}

/** The unsigned word read as two's complement (the top bit is the sign). */
export function signed(v: number, bits: number): number {
  const u = mask(v, bits);
  return u >= 2 ** (bits - 1) ? u - 2 ** bits : u;
}

/** Bit k of a word (k from 0, the least significant). */
export function bit(v: number, k: number): number {
  return k < 31 ? (v >>> k) & 1 : Math.floor(v / 2 ** k) % 2;
}

/** The word with bit k set to `on`. */
export function withBit(v: number, k: number, on: boolean, bits: number): number {
  const cur = bit(v, k) === 1;
  if (cur === on) return mask(v, bits);
  return mask(v + (on ? 1 : -1) * 2 ** k, bits);
}

/** Bits k..k+n-1 of a word as a number. */
export function field(v: number, k: number, n: number): number {
  return Math.floor(v / 2 ** k) % 2 ** n;
}

/** Binary, least significant digit FIRST (left), as the Manchester people wrote it and as the bits stood on the tube. */
export function binaryLsbFirst(v: number, bits: number): string {
  let s = '';
  for (let k = 0; k < bits; k++) s += bit(v, k) ? '1' : '0';
  return s;
}

/** Binary, most significant digit first (the modern way). */
export function binaryMsbFirst(v: number, bits: number): string {
  let s = '';
  for (let k = bits - 1; k >= 0; k--) s += bit(v, k) ? '1' : '0';
  return s;
}

/** Parse binary written least significant digit first ('00011' = 24). Spaces are ignored. */
export function parseLsbFirst(s: string): number {
  let v = 0;
  let k = 0;
  for (const c of s) {
    if (c === ' ' || c === '_') continue;
    if (c === '1') v += 2 ** k;
    else if (c !== '0') throw new Error(`not a binary digit: '${c}'`);
    k++;
  }
  return v;
}

/** Number of 1 bits. */
export function popcount(v: number, bits: number): number {
  let n = 0;
  for (let k = 0; k < bits; k++) n += bit(v, k);
  return n;
}

// --- BigInt helpers for wide registers ----------------------------------------------

export function bigMask(v: bigint, bits: number): bigint {
  const m = 1n << BigInt(bits);
  const r = v % m;
  return r < 0n ? r + m : r;
}

export function bigSigned(v: bigint, bits: number): bigint {
  const u = bigMask(v, bits);
  return u >= 1n << BigInt(bits - 1) ? u - (1n << BigInt(bits)) : u;
}

/** A signed fraction for display: the word's value with the binary point after the sign bit (−1 ≤ x < 1). */
export function fraction(v: number, bits: number): number {
  return signed(v, bits) / 2 ** (bits - 1);
}
