/**
 * The UNIVAC I's character code, as recorded on its tapes: six pulses, two
 * "zone" pulses and four in excess-three (a digit d is d + 3 in binary, so
 * 0 is 0011 and 9 is 1100), and a seventh, the check pulse, present whenever
 * it is needed to make the number of pulses odd. On the tape each character
 * is one line across it: the seven channels of the code and an eighth
 * channel, the sprocket, that has a pulse in every line.
 *
 *   zone 00: the digits 0–9 (0011–1100), space 0001, minus 0010
 *   zone 01: A–I (0100–1100)   zone 10: J–R (0100–1100)   zone 11: S–Z (0101–1100)
 *   (as the card code: A–I are the 12 zone with 1–9, J–R the 11 zone, S–Z the 0 zone with 2–9)
 *
 * Simplification: only these characters are in the bench's table. The UNIVAC
 * had 51 printable characters (13 more for punctuation: # ) $ * : / % ' & ( , . ;)
 * but the scanned code charts are not legible enough to place them, so a
 * character the table lacks is not carried (and lowercase is carried as capitals).
 */
import type { Codec, Unit } from './common';

/** The six-pulse code (zone and excess-three) of each character the bench knows. */
export const UNIVAC_CODE: Record<string, number> = (() => {
  const t: Record<string, number> = { ' ': 0b000001, '-': 0b000010 };
  for (let d = 0; d <= 9; d++) t[String(d)] = d + 3;
  'ABCDEFGHI'.split('').forEach((c, i) => (t[c] = (0b01 << 4) | (i + 4)));
  'JKLMNOPQR'.split('').forEach((c, i) => (t[c] = (0b10 << 4) | (i + 4)));
  'STUVWXYZ'.split('').forEach((c, i) => (t[c] = (0b11 << 4) | (i + 5)));
  return t;
})();

const BY_CODE = new Map<number, string>(Object.entries(UNIVAC_CODE).map(([c, v]) => [v, c]));

/** The check pulse: 1 when the six pulses are an even number. */
export function univacCheck(code6: number): number {
  let n = 0;
  for (let i = 0; i < 6; i++) n += (code6 >> i) & 1;
  return n % 2 === 0 ? 1 : 0;
}

/** The seven pulses of a code, as the manuals write them: check, zone (2), excess-three (4). */
export function univacPulses(code6: number): number[] {
  return [univacCheck(code6), ...Array.from({ length: 6 }, (_, i) => (code6 >> (5 - i)) & 1)];
}

/** '1 01 0100' for A. */
export function univacForm(code6: number): string {
  const p = univacPulses(code6);
  return `${p[0]} ${p[1]}${p[2]} ${p.slice(3).join('')}`;
}

/** A character's code, or null if the bench's table lacks it (lowercase becomes capitals). */
export function univacCodeOf(ch: string): number | null {
  return UNIVAC_CODE[ch.toUpperCase()] ?? null;
}

export function univacChar(code6: number): string | null {
  return BY_CODE.get(code6) ?? null;
}

/** Text into UNIVAC units (one a character; characters without a code are left out). */
export function encodeUnivac(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of Array.from(text)) {
    const code = univacCodeOf(ch);
    if (code === null) continue;
    out.push({ char: ch.toUpperCase(), code: univacForm(code), bits: univacPulses(code), kind: 'char' });
  }
  return out;
}

/** Units (or six-pulse codes) back into text. */
export function decodeUnivac(units: Iterable<Unit | number>): string {
  let s = '';
  for (const u of units) {
    if (typeof u === 'number') s += univacChar(u) ?? '';
    else if (u.bits && u.bits.length === 7) s += univacChar(u.bits.slice(1).reduce((v, b) => v * 2 + b, 0)) ?? '';
    else s += u.char;
  }
  return s;
}

/** Text the code can carry: capitals, digits, spaces and minus signs only. */
export function univacText(text: string): string {
  return decodeUnivac(encodeUnivac(text));
}

export const univacCodec: Codec = {
  name: 'UNIVAC I tape code',
  encode: encodeUnivac,
  decode: decodeUnivac,
};
