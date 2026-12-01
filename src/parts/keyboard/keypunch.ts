/**
 * The IBM keypunches' keyboards (K-7), registered in the keyboard part's open
 * registry: the 026 Printing Card Punch (1949) and the 029 Card Punch (1964).
 * Pure data, like layouts.ts: every key's legends come from the card code in
 * src/codes/card.ts by the holes the manual says the key punches, never from
 * a second copy of a table.
 *
 *   import { layout } from '../../parts/keyboard';          // this module registers them
 *   layout('ibm-026')          // the 026's combination keyboard, the commercial characters (as IBM's chart)
 *   layout('ibm-026-fortran')  // the same keys with the FORTRAN keytops (+ = ' ( ) for & # @ % ¤)
 *   layout('ibm-029')          // the 029's 64-character keyboard (arrangement EL, System/360)
 *   keypunchLayout('026', '026-fortran') · KEYPUNCH_KEYS · PROGRAM_CARD_CODES · KEYPUNCH_SWITCHES
 * Their looks ('ibm-026', 'ibm-029') are added in keypunch-view.ts: import it where you draw one.
 *
 * The numeric shift (a combination keyboard). "The usual numeric keys on a
 * typewriter have been eliminated; instead, a group of dual-purpose keys at
 * the right serves for digit punching as well as letter punching ... pressing
 * the 4-J key punches a 4 when the keyboard is in numeric shift, but a J when
 * in alphabetic shift" (both manuals). So each key carries its letter (`char`,
 * the alphabetic shift: the big legend) and its figure (`alt`, the numeric
 * shift: the small legend above), and NUM and ALPH are its shift keys (`figs`,
 * `ltrs`). On the 026 the letters Q–N (keys 1–18) punch only in alphabetic
 * shift ("If one of these keys is pressed while the keyboard is in numeric
 * shift, the machine locks"); on the 029 every key but A and Z has a numeric
 * character too (key 5's 0-8-2 has no graphic: its holes are on its keytop).
 *
 * The program-drum controls: the keys that work the program unit (DUP, SKIP,
 * the dash-skip, REL, FEED, REG, the shifts the program card's 1s set, the
 * 026's ALT PROG and AUX DUP, the 029's PROG ONE and PROG TWO), the program
 * card's rows (PROGRAM_CARD_CODES) and the switches (KEYPUNCH_SWITCHES), each
 * as the manuals give them.
 *
 * Sources
 *  - IBM 24 Card Punch, 26 Printing Card Punch Reference Manual, A24-0520-3
 *    (October 1965): Figure 28, "Combination Keyboard Chart", every key
 *    numbered, and the Combination Keyboard Summary (keys 19–29 and 40–43 with
 *    their holes in each shift; the functional keys 30–39, 44 and 45); p. 11:
 *    "the punching keys are gray with blue lettering and the control keys are
 *    blue with white lettering", "The green correction key"; p. 12, the program
 *    card codes; p. 5: skipping and release at 80 columns a second,
 *    duplicating at 18 (the 26); a card "feeds into the column-1 position in
 *    one-fourth of a second". The chart shows the commercial characters; the
 *    FORTRAN keytops put + = ' ( ) where it has & # @ % ¤, the same holes
 *    (D. W. Jones, "Punched Card Codes"; src/codes/card.ts).
 *  - IBM 29 Card Punch Reference Manual, A24-3332-3 (fourth edition): Figure
 *    28, "Keys—Combination Keyboard" (a photograph of the 64-character
 *    keyboard, every key numbered), Figure 29, "Key Graphics and Punched-Hole
 *    Codes" (both shifts of every punching key), the functional keys 30–48,
 *    the keyboard's switches (Figure 5) and the program card's codes for
 *    Program One and Two (pp. 12–13).
 * Key places are measured from the chart (026) and the photograph (029), in
 * key pitches; the pitch (¾ inch), key sizes and the slope are assumed.
 */
import { charFor, type CardCodeSet, type CardRow } from '../../codes/card';
import { defineLayout, type KeyboardLayout, type KeyDef } from './layouts';

/** One key as IBM's manual numbers and describes it. */
export interface KeypunchKey {
  /** IBM's number for the key in the manual's figure. */
  n: number;
  id: string;
  row: number;
  x: number;
  w?: number;
  h?: number;
  /** The holes it punches in alphabetic shift (null: none, the machine locks), and in numeric shift. */
  alpha?: CardRow[] | null;
  numeric?: CardRow[] | null;
  /** A key that works the machine, not a character: its legend and what it does. */
  label?: string;
  fn?: string;
  shift?: 'figs' | 'ltrs';
  /** A key with its own colour (the 026's green correction key). */
  colors?: { top: string; ink: string };
}

const L = (letter: string): CardRow[] => {
  const i = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(letter);
  if (i < 9) return [12, (i + 1) as CardRow];
  if (i < 18) return [11, (i - 8) as CardRow];
  return [0, (i - 16) as CardRow];
};
const D = (d: number): CardRow[] => [d as CardRow];

/** The letter keys: [IBM number, letter, row, x]. */
type LetterRow = [number, string, number, number][];
const LETTERS: LetterRow = [
  [1, 'Q', 1, 0],
  [2, 'W', 1, 1],
  [3, 'E', 1, 2],
  [4, 'R', 1, 3],
  [5, 'T', 1, 4],
  [6, 'Y', 1, 5],
  [7, 'A', 2, 0],
  [8, 'S', 2, 1],
  [9, 'D', 2, 2],
  [10, 'F', 2, 3],
  [11, 'G', 2, 4],
  [12, 'H', 2, 5],
  [13, 'Z', 3, 0],
  [14, 'X', 3, 1],
  [15, 'C', 3, 2],
  [16, 'V', 3, 3],
  [17, 'B', 3, 4],
  [18, 'N', 3, 5],
];

/**
 * The 026's combination keyboard (A24-0520-3, Figure 28): rows from the back,
 * x in key pitches (the back row's from Q, the other rows' from their first
 * letter, which stands ROW_OFFSET right of Q), measured from the chart. Keys 1–18 punch letters
 * only; 19–29 a figure in numeric shift and a letter (or /, 8, 9) in
 * alphabetic; 40–43 eight specials, four each shift; 33 the dash (and, in
 * numeric shift, a skip); the rest work the machine. CORR (45), AUX DUP (38)
 * and ALT PROG (39) are special features the chart shows; MULT PCH (44) too.
 */
const ROW_OFFSET_026 = [0, 0, 0.34, 0.72];
const KEYS_026: KeypunchKey[] = [
  // the back row: MULT PCH, the four special-character keys; on the blue plate DUP, the dash-skip and 0 /; CORR, REL, ALT PROG
  { n: 44, id: 'mult-pch', row: 0, x: -0.38, label: 'MULT PCH', fn: 'multiple-punch' },
  { n: 40, id: 'k40', row: 0, x: 0.63, numeric: [3, 8], alpha: [4, 8] },
  { n: 41, id: 'k41', row: 0, x: 1.63, numeric: [0, 3, 8], alpha: [0, 4, 8] },
  { n: 42, id: 'k42', row: 0, x: 2.63, numeric: [11, 3, 8], alpha: [11, 4, 8] },
  { n: 43, id: 'k43', row: 0, x: 3.63, numeric: [12, 3, 8], alpha: [12, 4, 8] },
  { n: 32, id: 'dup', row: 0, x: 5.63, label: 'DUP', fn: 'duplicate' },
  { n: 33, id: 'dash-skip', row: 0, x: 6.63, label: 'SKIP', numeric: [11], alpha: [11], fn: 'dash-skip' },
  { n: 20, id: 'k20', row: 0, x: 7.63, numeric: D(0), alpha: [0, 1] },
  { n: 45, id: 'corr', row: 0, x: 8.63, label: 'CORR', fn: 'card-correction', colors: { top: '#3f7a4c', ink: '#f2f2ee' } },
  { n: 34, id: 'rel', row: 0, x: 9.63, label: 'REL', fn: 'release' },
  { n: 39, id: 'alt-prog', row: 0, x: 10.63, label: 'ALT PROG', fn: 'alternate-program' },
  // the letters' right-hand ends: the dual-purpose keys, figures for the right hand's three fingers
  { n: 21, id: 'U', row: 1, x: 6, numeric: D(1), alpha: L('U') },
  { n: 22, id: 'I', row: 1, x: 7, numeric: D(2), alpha: L('I') },
  { n: 23, id: 'O', row: 1, x: 8, numeric: D(3), alpha: L('O') },
  { n: 19, id: 'P', row: 1, x: 9, numeric: [12], alpha: L('P') },
  { n: 35, id: 'feed', row: 1, x: 10, label: 'FEED', fn: 'feed' },
  { n: 24, id: 'J', row: 2, x: 6, numeric: D(4), alpha: L('J') },
  { n: 25, id: 'K', row: 2, x: 7, numeric: D(5), alpha: L('K') },
  { n: 26, id: 'L', row: 2, x: 8, numeric: D(6), alpha: L('L') },
  { n: 36, id: 'skip', row: 2, x: 9, label: 'SKIP', fn: 'skip' },
  { n: 37, id: 'reg', row: 2, x: 10, label: 'REG', fn: 'register' },
  { n: 30, id: 'num', row: 3, x: -1.1, label: 'NUM', shift: 'figs' },
  { n: 27, id: 'M', row: 3, x: 6, numeric: D(7), alpha: L('M') },
  { n: 28, id: 'k28', row: 3, x: 7, numeric: D(8), alpha: D(8) },
  { n: 29, id: 'k29', row: 3, x: 8, numeric: D(9), alpha: D(9) },
  { n: 38, id: 'aux-dup', row: 3, x: 9, label: 'AUX DUP', fn: 'auxiliary-duplicate' },
  { n: 31, id: 'alph', row: 3, x: 10, label: 'ALPH', shift: 'ltrs' },
];

/**
 * The 029's 64-character keyboard (A24-3332-3, Figures 28 and 29): every
 * punching key's holes in each shift from Figure 29; x in key pitches as the
 * 026's (rows 2 and 3 from their first letter), measured from the photograph.
 * ERROR RESET (47) and LEFT ZERO (48) stand two
 * rows high at the ends; the key at 46 is MC (master card), blank on a machine
 * without the master card device, as photographed.
 */
const ROW_OFFSET_029 = [0, 0, 0.36, 0.72];
const NUMERIC_029: Record<string, CardRow[] | null> = {
  Q: [12, 6, 8],
  W: [0, 5, 8],
  E: [11, 5, 8],
  R: [12, 2, 8],
  T: [0, 2, 8],
  Y: [12, 7, 8],
  A: null,
  S: [0, 6, 8],
  D: [2, 8],
  F: [11, 6, 8],
  G: [11, 7, 8],
  H: [5, 8],
  Z: null,
  X: [0, 7, 8],
  C: [7, 8],
  V: [6, 8],
  B: [11, 2, 8],
  N: [12, 5, 8],
};
const KEYS_029: KeypunchKey[] = [
  { n: 44, id: 'mult-pch', row: 0, x: -0.38, label: 'MULT PCH', fn: 'multiple-punch' },
  { n: 40, id: 'k40', row: 0, x: 0.62, numeric: [3, 8], alpha: [4, 8] },
  { n: 41, id: 'k41', row: 0, x: 1.62, numeric: [0, 3, 8], alpha: [0, 4, 8] },
  { n: 42, id: 'k42', row: 0, x: 2.62, numeric: [11, 3, 8], alpha: [11, 4, 8] },
  { n: 43, id: 'k43', row: 0, x: 3.62, numeric: [12, 3, 8], alpha: [12, 4, 8] },
  { n: 46, id: 'mc', row: 0, x: 4.62, label: '', fn: 'master-card' },
  { n: 32, id: 'dup', row: 0, x: 5.62, label: 'DUP', fn: 'duplicate' },
  { n: 33, id: 'k33', row: 0, x: 6.62, numeric: [11], alpha: [11] },
  { n: 20, id: 'k20', row: 0, x: 7.62, numeric: D(0), alpha: [0, 1] },
  { n: 45, id: 'prog-one', row: 0, x: 8.62, label: 'PROG ONE', fn: 'program-one' },
  { n: 34, id: 'rel', row: 0, x: 9.62, label: 'REL', fn: 'release' },
  { n: 39, id: 'prog-two', row: 0, x: 10.62, label: 'PROG TWO', fn: 'program-two' },
  { n: 47, id: 'error-reset', row: 1, x: -0.9, w: 0.9, h: 2, label: 'ERROR RESET', fn: 'error-reset' },
  { n: 21, id: 'U', row: 1, x: 6, numeric: D(1), alpha: L('U') },
  { n: 22, id: 'I', row: 1, x: 7, numeric: D(2), alpha: L('I') },
  { n: 23, id: 'O', row: 1, x: 8, numeric: D(3), alpha: L('O') },
  { n: 19, id: 'P', row: 1, x: 9, numeric: [12], alpha: L('P') },
  { n: 35, id: 'feed', row: 1, x: 10, label: 'FEED', fn: 'feed' },
  { n: 48, id: 'left-zero', row: 1, x: 11.35, w: 1.05, h: 2, label: 'LEFT ZERO', fn: 'left-zero' },
  { n: 24, id: 'J', row: 2, x: 6, numeric: D(4), alpha: L('J') },
  { n: 25, id: 'K', row: 2, x: 7, numeric: D(5), alpha: L('K') },
  { n: 26, id: 'L', row: 2, x: 8, numeric: D(6), alpha: L('L') },
  { n: 36, id: 'skip', row: 2, x: 9, label: 'SKIP', fn: 'skip' },
  { n: 37, id: 'reg', row: 2, x: 10, label: 'REG', fn: 'register' },
  { n: 30, id: 'num', row: 3, x: -1.32, w: 1.5, label: 'NUMERIC', shift: 'figs' },
  { n: 27, id: 'M', row: 3, x: 6, numeric: D(7), alpha: L('M') },
  { n: 28, id: 'k28', row: 3, x: 7, numeric: D(8), alpha: [0, 3, 8] },
  { n: 29, id: 'k29', row: 3, x: 8, numeric: D(9), alpha: [12, 3, 8] },
  { n: 38, id: 'aux-dup', row: 3, x: 9, label: 'AUX DUP', fn: 'auxiliary-duplicate' },
  { n: 31, id: 'alph', row: 3, x: 10.38, w: 1.5, label: 'ALPHA', shift: 'ltrs' },
];

/** Each row's keys stand this far right of the row behind's (pitches; the back row's places are its own). */
const placed = (keys: KeypunchKey[], offsets: number[]): KeypunchKey[] =>
  keys.map((k) => ({ ...k, x: +(k.x + offsets[k.row]).toFixed(3) }));

/** Every key of each keyboard, with IBM's numbers and the holes each shift punches; x in pitches from Q. */
export const KEYPUNCH_KEYS: Readonly<Record<'026' | '029', readonly KeypunchKey[]>> = {
  '026': placed(
    [...LETTERS.map(([n, ch, row, x]): KeypunchKey => ({ n, id: ch, row, x, alpha: L(ch), numeric: null })), ...KEYS_026],
    ROW_OFFSET_026,
  ),
  '029': placed(
    [...LETTERS.map(([n, ch, row, x]): KeypunchKey => ({ n, id: ch, row, x, alpha: L(ch), numeric: NUMERIC_029[ch] })), ...KEYS_029],
    ROW_OFFSET_029,
  ),
};

/** The program card's rows and what a punch in each does (026: A24-0520-3 p. 12; 029: A24-3332-3 pp. 12–13, for Program One and Program Two). */
export const PROGRAM_CARD_CODES: Readonly<Record<'026' | '029', readonly { row: CardRow; does: string; program?: 1 | 2 }[]>> = {
  '026': [
    { row: 12, does: 'field definition' },
    { row: 11, does: 'start automatic skip' },
    { row: 0, does: 'start automatic duplication' },
    { row: 1, does: 'alphabetic shift' },
    { row: 2, does: 'left zero print' },
    { row: 3, does: 'print suppression' },
  ],
  '029': [
    { row: 12, does: 'field definition', program: 1 },
    { row: 11, does: 'start automatic skip', program: 1 },
    { row: 0, does: 'start automatic duplication', program: 1 },
    { row: 1, does: 'alphabetic shift', program: 1 },
    { row: 4, does: 'field definition', program: 2 },
    { row: 5, does: 'start automatic skip', program: 2 },
    { row: 6, does: 'start automatic duplication', program: 2 },
    { row: 7, does: 'alphabetic shift', program: 2 },
  ],
};

/** The function control switches (026: A24-0520-3 p. 11; 029: A24-3332-3 Figure 5, on the keyboard). */
export const KEYPUNCH_SWITCHES: Readonly<Record<'026' | '029', readonly string[]>> = {
  '026': ['AUTO FEED', 'AUTO SKIP AND AUTO DUP', 'PRINT'],
  '029': ['AUTO SKIP/DUP', 'PROG SEL', 'AUTO FEED', 'CLEAR', 'PRINT', 'LZ PRINT'],
};

/** A keypunch's own speeds, from the 026's manual (A24-0520-3 p. 5). */
export const IBM_026_SPEEDS = {
  /** Skipping and card release: columns a second. */
  skipColumnsPerSecond: 80,
  /** Duplicating under program control on the 26 (the 24: 20). */
  duplicateColumnsPerSecond: 18,
  /** After column 80, the next card into the column-1 position, s. */
  feedSeconds: 0.25,
};

/**
 * A keypunch's keyboard as a layout of the keyboard part, its legends from
 * the card code `set` (the 026: '026-commercial' as IBM's chart, or
 * '026-fortran'; the 029: '029').
 */
export function keypunchLayout(model: '026' | '029', set: CardCodeSet = model === '029' ? '029' : '026-commercial'): KeyboardLayout {
  const legend = (p: CardRow[] | null | undefined) => (p ? (charFor(p, set) ?? keytopCode(p)) : undefined);
  const charOf = (p: CardRow[] | null | undefined) => (p ? (charFor(p, set) ?? undefined) : undefined);
  const keys: KeyDef[] = KEYPUNCH_KEYS[model].map((k): KeyDef => {
    const base = {
      id: k.id,
      row: k.row,
      x: k.x,
      ...(k.w ? { w: k.w } : {}),
      ...(k.h ? { h: k.h } : {}),
      ...(k.colors ? { colors: k.colors } : {}),
    };
    if (k.shift) return { ...base, label: k.label!, kind: 'shift', shift: k.shift };
    if (k.fn && !k.alpha) return { ...base, label: k.label ?? '', kind: 'function', fn: k.fn };
    const a = legend(k.alpha);
    const nm = legend(k.numeric);
    const def: KeyDef = { ...base, label: k.label ?? a ?? nm ?? '', kind: 'char', char: charOf(k.alpha) ?? charOf(k.numeric) };
    // the figure, small above the letter (where the two shifts differ)
    if (nm !== undefined && nm !== a) def.sub = nm;
    else if (k.label && nm !== undefined) def.sub = nm;
    const alt = charOf(k.numeric);
    if (alt !== undefined && alt !== def.char) def.alt = alt;
    if (k.fn) def.fn = k.fn;
    return def;
  });
  keys.push(
    model === '026'
      ? { id: 'space', label: '', row: 4, x: 5.36, w: 6.2, kind: 'space', char: ' ' }
      : { id: 'space', label: '', row: 4, x: 5.27, w: 9.6, kind: 'space', char: ' ' },
  );
  // centred on x = 0, as the part's own layouts are (the middle of the widest row)
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of keys) {
    lo = Math.min(lo, k.x - (k.w ?? 1) / 2);
    hi = Math.max(hi, k.x + (k.w ?? 1) / 2);
  }
  const mid = (lo + hi) / 2;
  for (const k of keys) k.x = +(k.x - mid).toFixed(3);
  const fortran = set === '026-fortran';
  return {
    id: model === '029' ? 'ibm-029' : fortran ? 'ibm-026-fortran' : 'ibm-026',
    name:
      model === '029'
        ? 'IBM 029 Card Punch, 64-character keyboard'
        : `IBM 026 Printing Card Punch, combination keyboard${fortran ? ' (FORTRAN keytops)' : ''}`,
    year: model === '029' ? '1964' : '1949',
    style: model === '029' ? 'ibm-029' : 'ibm-026',
    source:
      model === '029'
        ? 'IBM 29 Card Punch Reference Manual (A24-3332-3), Figures 28 and 29: the keys and both shifts of every one; key places measured from the photograph'
        : `IBM 24/26 Card Punch Reference Manual (A24-0520-3, 1965), Figure 28 and the Combination Keyboard Summary; key places measured from the chart${fortran ? "; the FORTRAN keytops (+ = ' ( ) on the same holes as & # @ % ¤)" : ''}`,
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: model === '029' ? 0.004 : 0.005,
    shape: model === '029' ? 'square' : 'round',
    keySize: model === '029' ? 0.0165 : 0.016,
    cases: 'cases',
    keys,
    codeName: set,
  };
}

/**
 * Holes written as IBM wrote them on a keytop with no graphic: the zone, then
 * the 8, then the digit ("0-8-2", the 029's key 5 in numeric shift).
 */
export function keytopCode(p: readonly CardRow[]): string {
  const zones = ([12, 11, 0] as CardRow[]).filter((r) => p.includes(r));
  const eight = p.includes(8) ? [8] : [];
  const digits = p.filter((r) => r !== 12 && r !== 11 && r !== 0 && r !== 8).sort((a, b) => a - b);
  return [...zones, ...eight, ...digits].join('-');
}

/** The keypunch layouts' ids, registered with the keyboard part. */
export const KEYPUNCH_LAYOUTS = ['ibm-026', 'ibm-026-fortran', 'ibm-029'] as const;

defineLayout('ibm-026', () => keypunchLayout('026', '026-commercial'));
defineLayout('ibm-026-fortran', () => keypunchLayout('026', '026-fortran'));
defineLayout('ibm-029', () => keypunchLayout('029', '029'));
