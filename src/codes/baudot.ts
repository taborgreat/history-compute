/**
 * Baudot's five-unit code, as sent on his synchronous multiplex printing
 * telegraph (adopted in France in 1877). It is NOT the Murray code or ITA2,
 * though the 32-combination, letters-and-figures idea carried into both.
 *
 * Sources
 *  - The table: "the allocation of the Baudot code which was employed in the
 *    British Post Office for continental and inland services", Fig. 1 in
 *    A. G. Hobbs, "Five-Unit Codes" (BARTG, 1999; nadcomm.com), the
 *    Continental (left) half; the same table is in Wikipedia's "Baudot code"
 *    (ITA1 section, Continental column) and in E. N. Fischer, "The Evolution
 *    of Character Codes, 1874–1968" (2000), Fig. 4, after H. W. Pendry, The
 *    Baudot Printing Telegraph System (2nd ed., 1919).
 *  - Keys: "Code elements 1, 2 and 3 are transmitted by keys 1, 2 and 3, and
 *    these are operated by the first three fingers of the right hand. Code
 *    elements 4 and 5 are transmitted by keys 4 and 5, and these are operated
 *    by the first two fingers of the left hand" (Hobbs). The keys latched
 *    down until the distributor had sent them, and a "cadence signal" told
 *    the operator when to strike the next chord; usual speed 30 words per
 *    minute (K. G. Beauchamp, History of Telegraphy, 2001, pp. 394–395).
 *  - Letter and figure blanks: Baudot "adopted from Hughes the use of two
 *    special letter space and figure space characters that would cause the
 *    printer to shift between cases at the same time as it advanced the paper
 *    without printing" (Fischer 2000).
 *  - Dates: Baudot's 1874 patent (brevet 103,898) machine probably used a
 *    six-unit code; "in 1876 Baudot redesigned his equipment to use a
 *    five-unit code" (Fischer 2000). This is that five-unit code.
 *
 * A check on the table: read in Baudot's order — the vowels A É E I O U Y,
 * then B C D F G H J, figure blank, erasure, K L M N P Q R S T V W X Z, t,
 * letter blank — the combinations run through the reflected binary (Gray)
 * code 1…31, each differing from the last by one key (BAUDOT_ORDER; tested).
 *
 * Choices and simplifications (named)
 *  - Sources disagree mainly between the Continental and the British inland
 *    versions (the inland one replaces several figures with fractions). We
 *    use the Continental code, the one Baudot designed for France.
 *  - Several figure-case signs are printed in the chart as small underlined
 *    letters (under I, F and H) and a small letter t sits in the letters case
 *    at I+V. Our sources do not explain them; we write them as the raised
 *    letters º ᶠ ʰ ᵗ (U+00BA, U+1DA0, U+02B0, U+1D57). N's figure is N°
 *    (we use №, U+2116; 'N°' in text is accepted).
 *  - Erasure (keys IV+V) printed a mark like an asterisk; we read and write
 *    it as '*'.
 *  - Combination 0 (no key pressed: the operator missed the cadence) prints
 *    nothing.
 *  - The printer had no line control: newlines and tabs are sent as spaces.
 *    Lowercase is sent as capitals; é is É; other accents are dropped.
 *  - Each case change costs a blank, which also prints a space: "A1" arrives
 *    as "A 1". The encoder makes a word space do the shift when it can.
 */
import type { Codec, Unit } from './common';
import { combinationOf, FiveUnitDecoder, FiveUnitEncoder, type Case, type FiveUnitCode, type FiveUnitOptions } from './five-unit';

/** Units in sending order, with the hand that keyed each (Hobbs). */
export const BAUDOT_UNITS = [
  { unit: 'I', hand: 'right' },
  { unit: 'II', hand: 'right' },
  { unit: 'III', hand: 'right' },
  { unit: 'IV', hand: 'left' },
  { unit: 'V', hand: 'left' },
] as const;

export const BAUDOT_LETTER_BLANK = 16; // key V alone
export const BAUDOT_FIGURE_BLANK = 8; // key IV alone
export const BAUDOT_ERASURE = 24; // keys IV and V

/** [letters, figures] for each combination, bit 0 = unit I. */
const PAIRS: readonly (readonly [string | null, string | null])[] = [
  /* 0  ----- */ [null, null],
  /* 1  I     */ ['A', '1'],
  /* 2  II    */ ['E', '2'],
  /* 3  I II  */ ['É', '&'],
  /* 4  III   */ ['Y', '3'],
  /* 5  I III */ ['U', '4'],
  /* 6  II III */ ['I', 'º'],
  /* 7  I II III */ ['O', '5'],
  /* 8  IV    */ [null, null], // figure blank
  /* 9  I IV  */ ['J', '6'],
  /* 10 II IV */ ['G', '7'],
  /* 11 I II IV */ ['H', 'ʰ'],
  /* 12 III IV */ ['B', '8'],
  /* 13 I III IV */ ['C', '9'],
  /* 14 II III IV */ ['F', 'ᶠ'],
  /* 15 I II III IV */ ['D', '0'],
  /* 16 V     */ [null, null], // letter blank
  /* 17 I V   */ ['ᵗ', '.'],
  /* 18 II V  */ ['X', ','],
  /* 19 I II V */ ['Z', ':'],
  /* 20 III V */ ['S', ';'],
  /* 21 I III V */ ['T', '!'],
  /* 22 II III V */ ['W', '?'],
  /* 23 I II III V */ ['V', "'"],
  /* 24 IV V  */ ['*', '*'], // erasure
  /* 25 I IV V */ ['K', '('],
  /* 26 II IV V */ ['M', ')'],
  /* 27 I II IV V */ ['L', '='],
  /* 28 III IV V */ ['R', '-'],
  /* 29 I III IV V */ ['Q', '/'],
  /* 30 II III IV V */ ['N', '№'],
  /* 31 all   */ ['P', '%'],
];

export const BAUDOT: FiveUnitCode = {
  name: 'Baudot (1870s, Continental)',
  letters: PAIRS.map((p) => p[0]),
  figures: PAIRS.map((p) => p[1]),
  ltrs: BAUDOT_LETTER_BLANK,
  figs: BAUDOT_FIGURE_BLANK,
  shiftsSpace: true,
  names: { 0: 'no keys', 8: 'figure blank', 16: 'letter blank', 24: 'erasure' },
  controls: new Set([BAUDOT_ERASURE]),
  aliases: {
    'N°': '№',
    'Nº': '№',
    '°': 'º',
    '–': '-',
    '−': '-',
    '’': "'",
    '‘': "'",
  },
  unitLabels: ['I', 'II', 'III', 'IV', 'V'],
};

/** Baudot's own order of the 31 combinations (vowels first); entry n is Gray code n. */
export const BAUDOT_ORDER: readonly string[] = [
  'A', 'É', 'E', 'I', 'O', 'U', 'Y', 'B', 'C', 'D', 'F', 'G', 'H', 'J', 'figure blank', 'erasure',
  'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'V', 'W', 'X', 'Z', 'ᵗ', 'letter blank',
];

/** Which keys make a character's chord, and in which case: 'A' → I alone, letters. Null if Baudot has no such character. */
export function baudotChord(ch: string): { combination: number; keys: string[]; case: Case | 'both' } | null {
  const units = encodeBaudot(ch, { shift: 'letters' });
  const u = units[units.length - 1];
  if (!u) return null;
  const c = combinationOf(u);
  const keys = BAUDOT_UNITS.filter((_, i) => (c >> i) & 1).map((k) => k.unit);
  const inCase: Case | 'both' =
    c === BAUDOT_LETTER_BLANK
      ? 'letters'
      : BAUDOT.letters[c] === BAUDOT.figures[c]
        ? 'both'
        : units.some((x) => x.kind === 'shift')
          ? 'figures'
          : 'letters';
  return { combination: c, keys, case: inCase };
}

/**
 * Text into Baudot units ('10000' = key I down … key V). Both machines are
 * assumed to start in letters case unless `shift` says otherwise.
 */
export function encodeBaudot(text: string, opts: FiveUnitOptions = {}): Unit[] {
  return new FiveUnitEncoder(BAUDOT, { shift: 'letters', ...opts }).encode(text);
}

/** Units or combinations back to what Baudot's printer types. */
export function decodeBaudot(input: Iterable<number | Unit>, opts: FiveUnitOptions = {}): string {
  return new FiveUnitDecoder(BAUDOT, opts).decode(input);
}

export const baudotCodec: Codec = {
  name: 'Baudot',
  encode: (text) => encodeBaudot(text),
  decode: (units) => decodeBaudot(units),
};
