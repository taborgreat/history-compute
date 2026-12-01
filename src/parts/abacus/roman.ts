/**
 * Roman numerals, as medieval scribes wrote them: additive (IIII, VIIII, XXXX,
 * LXXXX, CCCC: "luna XIIII" in the Easter tables, "M.CCCC.LXXXXVIII" in a
 * printer's colophon), with the subtractive forms (IV, XL, CM) as an option
 * and read back either way. Zero has no numeral: the computists wrote the
 * word, "nulla" (Bede's tables have "nullae" for the first year's epact).
 * Thousands past three are written as a count of thousands, then M (XV·M·CLXXXXVI
 * for 15,196), as accounts did ("xv.m.").
 *
 * The counting board labels its lines with these (I, X, C, M), so they live
 * with the board.
 */

const ADDITIVE: [number, string][] = [
  [1000, 'M'],
  [500, 'D'],
  [100, 'C'],
  [50, 'L'],
  [10, 'X'],
  [5, 'V'],
  [1, 'I'],
];

const SUBTRACTIVE: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

export type RomanStyle = 'additive' | 'subtractive';

export interface RomanOptions {
  style?: RomanStyle;
  /** What to write for 0 (default 'nulla'). */
  zero?: string;
}

/** The thousands mark between a count of thousands and the rest. */
export const THOUSANDS = '·M·';

/** A whole number as a Roman numeral (additive by default, as medieval tables wrote them). */
export function toRoman(n: number, o: RomanOptions = {}): string {
  const v = Math.floor(Math.abs(n));
  if (v === 0) return o.zero ?? 'nulla';
  if (v >= 4000) {
    const k = Math.floor(v / 1000);
    const rest = v % 1000;
    return `${toRoman(k, o)}${THOUSANDS}${rest ? toRoman(rest, o) : ''}`;
  }
  const table = o.style === 'subtractive' ? SUBTRACTIVE : ADDITIVE;
  let s = '';
  let r = v;
  for (const [val, sym] of table) {
    while (r >= val) {
      s += sym;
      r -= val;
    }
  }
  return s;
}

const VALUE: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

/** Read a Roman numeral (either style, any case, with the ·M· thousands mark). Null if it isn't one. */
export function fromRoman(text: string): number | null {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  if (t === 'NULLA' || t === 'NULLAE' || t === 'N') return 0;
  const k = t.indexOf(THOUSANDS);
  if (k >= 0) {
    const hi = fromRoman(t.slice(0, k));
    const lo = t.slice(k + THOUSANDS.length);
    const rest = lo ? fromRoman(lo) : 0;
    return hi === null || rest === null ? null : hi * 1000 + rest;
  }
  let total = 0;
  for (let i = 0; i < t.length; i++) {
    const v = VALUE[t[i]];
    if (v === undefined) return null;
    const next = VALUE[t[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total;
}

/** One written character of a letter: the character meant, and how the hand wrote it. */
export interface WrittenUnit {
  char: string;
  code: string;
  kind: 'char';
}

/**
 * A text as a hand wrote it in Latin letters, numbers in Roman numerals: the
 * first digit of each number carries the whole numeral, the rest of its digits
 * write nothing more. Accents are dropped (the hand had none to write);
 * characters the alphabet has no letter for (pictures, symbols) are left out.
 * `numerals: 'arabic'` keeps the digits as they are (place value, after 1202).
 */
export function writtenUnits(text: string, numerals: 'roman' | 'arabic' = 'roman'): WrittenUnit[] {
  const chars = Array.from(text);
  const out: WrittenUnit[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < chars.length && /[0-9]/.test(chars[j])) j++;
      const run = chars.slice(i, j);
      const numeral = numerals === 'roman' ? toRoman(Number(run.join(''))) : run.join('');
      run.forEach((d, k) => out.push({ char: d, code: numerals === 'roman' ? (k === 0 ? numeral : '') : d, kind: 'char' }));
      i = j - 1;
      continue;
    }
    const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (/^[\p{L}\p{P}\s]$/u.test(plain) && plain.length === 1) out.push({ char: plain, code: plain, kind: 'char' });
    else if (/^[\p{L}]$/u.test(ch)) out.push({ char: ch, code: ch, kind: 'char' });
  }
  return out;
}

/** The written form of a text: letters as they are, numbers as numerals ('anno DCCXXVI'). */
export function writtenForm(text: string, numerals: 'roman' | 'arabic' = 'roman'): string {
  return writtenUnits(text, numerals)
    .map((u) => u.code)
    .join('');
}

/**
 * The Roman form of one decimal digit at one place (0 = units): the pieces a
 * Roman numeral is built from, place by place (1844 = M DCCC XXXX IIII).
 * Places past the thousands write a count of thousands: see `toRoman`.
 */
export function romanDigit(d: number, place: number, style: RomanStyle = 'additive'): string {
  if (d <= 0) return '';
  const sym = ['I', 'X', 'C', 'M'];
  const five = ['V', 'L', 'D', ''];
  if (place >= 3) return 'M'.repeat(d * 10 ** (place - 3));
  const one = sym[place];
  const fiv = five[place];
  const ten = sym[place + 1];
  if (style === 'subtractive') {
    if (d === 9) return one + ten;
    if (d === 4) return one + fiv;
  }
  return (d >= 5 ? fiv : '') + one.repeat(d % 5);
}
