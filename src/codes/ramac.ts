/**
 * The IBM 305 RAMAC's character code, as recorded on the 350's disks: the
 * punched card's code, magnetized. Each character is seven places in a row
 * along the track (IBM 305 RAMAC Manual of Operation, 1957, "Character
 * Coding System"):
 *   the zone section, two places: the 0 place for a 0-zone punch, the X place
 *     for an 11-zone punch, both for a 12-zone punch;
 *   the numerical section, four places worth 1, 2, 4 and 8, for the card's
 *     digit punches;
 *   the check place, magnetized whenever the character would otherwise have
 *     an even number of spots, so every character has an odd number.
 * J (11-zone and 1) is X, 1 and the check; T (0-zone and 3) is 0, 1 and 2.
 *
 * Derived from the IBM 026 commercial card code (src/codes/card.ts), the
 * keypunch the 305 read: specials with an 8 punch (8-3, 12-8-3, …) add 8 to
 * their digit (8 and 3: 8 + 2 + 1). A digit 0 alone is the 0 place; a blank is
 * no spot at all but the check. (The manual's figure of every code was not
 * legible in the scan: this follows its rule.) Lowercase is carried as
 * capitals; a character with no card code is not carried.
 */
import { punchesFor } from './card';
import type { Codec, Unit } from './common';

/** The seven places in recording order: 0, X, 1, 2, 4, 8, check. */
export const RAMAC_PLACES = ['0', 'X', '1', '2', '4', '8', 'C'] as const;

/** A character's seven spots (1 = magnetized), or null if it has no card code. */
export function ramacSpots(ch: string): number[] | null {
  const punches = punchesFor(ch.toUpperCase(), '026-commercial');
  if (!punches) return null;
  const zone12 = punches.includes(12);
  const zone11 = punches.includes(11);
  const digits = punches.filter((p) => p !== 12 && p !== 11 && p !== 0) as number[];
  const zone0 = punches.includes(0);
  const num = digits.reduce((s, d) => s + d, 0);
  const z0 = zone12 || zone0 ? 1 : 0;
  const zx = zone12 || zone11 ? 1 : 0;
  const n = [num & 1, (num >> 1) & 1, (num >> 2) & 1, (num >> 3) & 1];
  const ones = z0 + zx + n.reduce((s, b) => s + b, 0);
  return [z0, zx, ...n, ones % 2 === 0 ? 1 : 0];
}

const BY_SPOTS = new Map<string, string>();
for (const ch of ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ&-/.,#@%$*¤') {
  const s = ramacSpots(ch);
  if (s && !BY_SPOTS.has(s.join(''))) BY_SPOTS.set(s.join(''), ch);
}

/** The character these seven spots stand for, or null (a check error, or a code the bench lacks). */
export function ramacChar(spots: readonly number[]): string | null {
  if (spots.reduce((s, b) => s + b, 0) % 2 !== 1) return null;
  return BY_SPOTS.get(spots.join('')) ?? null;
}

/** '0X 1248 C' with the magnetized places shown: J is '-X 1--- C'. */
export function ramacForm(spots: readonly number[]): string {
  return spots.map((b, i) => (b ? RAMAC_PLACES[i] : '-')).join('').replace(/^(..)(....)(.)$/, '$1 $2 $3');
}

export function encodeRamac(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of Array.from(text)) {
    const spots = ramacSpots(ch);
    if (!spots) continue;
    out.push({ char: ch.toUpperCase(), code: ramacForm(spots), bits: spots, kind: 'char' });
  }
  return out;
}

export function decodeRamac(units: Iterable<Unit>): string {
  let s = '';
  for (const u of units) s += u.bits ? (ramacChar(u.bits) ?? '') : u.char;
  return s;
}

export const ramacCodec: Codec = {
  name: 'IBM 305 RAMAC code',
  encode: encodeRamac,
  decode: decodeRamac,
};
