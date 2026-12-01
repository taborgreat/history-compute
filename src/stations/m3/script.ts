/**
 * The scripts M3's scribes write: how a modern text is written out in each,
 * which letters look alike in it (for misreadings), and the code both ends
 * share (encode/decode for the adapter).
 *
 *  'capitals'   Roman book capitals on papyrus (v1): capital letters only, the
 *               words run together (scriptio continua), no punctuation. The
 *               classical alphabet had no J, U or W: I, V and VV stand for them.
 *               Numbers in Roman numerals.
 *  'minuscule'  Carolingian minuscule in a scriptorium (v2, from the late 700s):
 *               small letters with capitals, spaces between words, a point and
 *               a question mark. No j (i), no w (uu), u and v one letter (u).
 */
import type { Unit } from '../../contracts/thread';

export type Script = 'capitals' | 'minuscule';

/** Letters a tired eye takes for one another (Reynolds & Wilson, Scribes and Scholars, ch. 6). */
export const LOOK_ALIKE: Record<Script, Record<string, string[]>> = {
  capitals: { E: ['F'], F: ['E'], C: ['G', 'O'], G: ['C'], O: ['C', 'Q'], Q: ['O'], P: ['R'], R: ['P'], I: ['T', 'L'], T: ['I'], L: ['I'], M: ['N'], N: ['M'] },
  minuscule: { c: ['t', 'e'], t: ['c'], u: ['n', 'a'], n: ['u', 'r'], a: ['u'], i: ['l'], l: ['i'], f: ['s'], s: ['f'], e: ['c'], r: ['n'], m: ['n'] },
};

/** Roman numerals for a number (1–3999), in the script's case. */
export function roman(n: number, lower: boolean): string {
  if (!(n > 0 && n < 4000)) return '';
  const t: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let s = '';
  for (const [v, r] of t) while (n >= v) {
    s += r;
    n -= v;
  }
  return lower ? s.toLowerCase() : s;
}

/**
 * One character of the source as the scribe writes it: '' for something the
 * script has no sign for. Digit runs are handled by `foldText`.
 */
export function foldChar(ch: string, script: Script): string {
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (script === 'capitals') {
    if (/\s/.test(ch)) return ' ';
    const u = base.toUpperCase();
    if (u === 'J') return 'I';
    if (u === 'U') return 'V';
    if (u === 'W') return 'VV';
    if (/^[A-Z]$/.test(u)) return u;
    return '';
  }
  if (/\s/.test(ch)) return ' ';
  if (base === 'j') return 'i';
  if (base === 'J') return 'I';
  if (base === 'w') return 'uu';
  if (base === 'W') return 'VV';
  if (base === 'v') return 'u';
  if (base === 'U') return 'V';
  if (/^[A-Za-z]$/.test(base)) return base;
  if (ch === '.' || ch === ',' || ch === ';' || ch === ':' || ch === '?') return ch;
  if (ch === '!') return '.';
  return '';
}

/**
 * The source text as the scribe would write it, keeping for every output
 * letter the index of the source character it came from. Spaces collapse to
 * one; digits become Roman numerals.
 */
export function foldText(text: string, script: Script): { out: string; src: number[] } {
  const cs = Array.from(text);
  let out = '';
  const src: number[] = [];
  for (let i = 0; i < cs.length; i++) {
    if (/\d/.test(cs[i])) {
      let j = i;
      while (j < cs.length && /\d/.test(cs[j])) j++;
      const r = roman(Number(cs.slice(i, j).join('')), script === 'minuscule');
      for (const c of r) {
        out += c;
        src.push(i);
      }
      i = j - 1;
      continue;
    }
    const f = foldChar(cs[i], script);
    for (const c of f) {
      if (c === ' ' && (out === '' || out.endsWith(' '))) continue;
      out += c;
      src.push(i);
    }
  }
  return { out, src };
}

/** The code both ends share: one unit per letter written; a word break is a gap (no mark on a continuous page). */
export function encodeScript(text: string, script: Script): Unit[] {
  const { out } = foldText(text, script);
  const units: Unit[] = [];
  for (const c of out) {
    if (c === ' ') units.push({ char: '', code: script === 'capitals' ? '' : ' ', kind: 'gap' });
    else units.push({ char: c, code: c, kind: 'char' });
  }
  return units;
}

/** What a reader makes of the letters: the words, as written (a reader of a continuous page finds the word breaks). */
export function decodeScript(units: readonly Unit[]): string {
  return units
    .map((u) => (u.kind === 'gap' ? ' ' : u.code))
    .join('')
    .replace(/ +/g, ' ')
    .trim();
}
