/**
 * The IBM 80-column card code (the Hollerith code as IBM punched it): which
 * holes, in which of a column's 12 rows, stand for each character, for the
 * IBM 026 keypunch (commercial and FORTRAN print sets) and the IBM 029.
 *
 * Sources
 *  - D. W. Jones, "Punched Card Codes" (University of Iowa,
 *    homepage.divms.uiowa.edu/~jones/cards/codes.html): the 026 commercial
 *    and FORTRAN sets and the 029 set, punch by punch, after the IBM 7040/7044
 *    Student Text (C22-6732-1, 1963), the IBM 1401 Reference Manual
 *    (A24-1403-5, 1962) and A. Thomas, System 360 Programming (1977), App. C.
 *  - The card: 80 columns; 12 punching rows, top to bottom 12, 11, 0, 1–9.
 *    Rows 12, 11 and 0 are the zone rows. A digit is one punch in its row; a
 *    letter is a zone punch and a digit punch: A–I = 12 + 1…9, J–R = 11 + 1…9,
 *    S–Z = 0 + 2…9 ('/' is 0-1). Specials add an 8 punch (3-8, 12-3-8, …).
 *  - IBM 026 (introduced July 1949): "at least two common character sets ...
 *    one for commercial applications and one oriented towards the needs of
 *    FORTRAN - the difference was in the keycaps and the characters printed on
 *    the cards, not in the holes punched" (Jones): commercial & # @ ¤ % are
 *    FORTRAN + = ' ) ( on the same punches. Dik Winter's tables call the two
 *    sets BCD-A and BCD-H.
 *  - IBM 029 (about 1964): the System/360 (EBCDIC) card code, with the
 *    specials : # @ ' = " ¢ . < ( + | ! $ * ) ; ¬ , % _ > ?.
 *
 * Choices and simplifications (named)
 *  - 026 commercial 12-4-8 is the lozenge ¤ (later 026s printed < there).
 *  - Keypunches had no lower case: lower-case letters are punched as capitals;
 *    accents are dropped. A blank column is a space.
 *  - A character with no punch combination in the chosen set uses no column
 *    (it is dropped), as a keypunch had no key for it. Multi-punching other
 *    combinations by hand is not modelled.
 *  - Cards hold 80 columns: punchCard keeps the first 80 characters.
 */
import type { Codec, Unit } from './common';
import { stripAccents } from './common';

export type CardRow = 12 | 11 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** The rows top to bottom, as on the card face. */
export const CARD_ROWS: readonly CardRow[] = [12, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
export const CARD_COLUMNS = 80;

export type CardCodeSet = '026-commercial' | '026-fortran' | '029';

/** One column's punches, in card order (12 first). */
export type CardColumn = CardRow[];
/** A card: 80 columns. */
export type Card = CardColumn[];

function base(): Map<string, CardRow[]> {
  const m = new Map<string, CardRow[]>();
  for (let d = 0; d <= 9; d++) m.set(String(d), [d as CardRow]);
  'ABCDEFGHI'.split('').forEach((ch, i) => m.set(ch, [12, (i + 1) as CardRow]));
  'JKLMNOPQR'.split('').forEach((ch, i) => m.set(ch, [11, (i + 1) as CardRow]));
  'STUVWXYZ'.split('').forEach((ch, i) => m.set(ch, [0, (i + 2) as CardRow]));
  m.set('/', [0, 1]);
  m.set('-', [11]);
  m.set(' ', []);
  return m;
}

const SPECIALS: Record<CardCodeSet, [string, CardRow[]][]> = {
  '026-commercial': [
    ['&', [12]],
    ['#', [3, 8]],
    ['@', [4, 8]],
    ['.', [12, 3, 8]],
    ['¤', [12, 4, 8]],
    ['$', [11, 3, 8]],
    ['*', [11, 4, 8]],
    [',', [0, 3, 8]],
    ['%', [0, 4, 8]],
  ],
  '026-fortran': [
    ['+', [12]],
    ['=', [3, 8]],
    ["'", [4, 8]],
    ['.', [12, 3, 8]],
    [')', [12, 4, 8]],
    ['$', [11, 3, 8]],
    ['*', [11, 4, 8]],
    [',', [0, 3, 8]],
    ['(', [0, 4, 8]],
  ],
  '029': [
    ['&', [12]],
    [':', [2, 8]],
    ['#', [3, 8]],
    ['@', [4, 8]],
    ["'", [5, 8]],
    ['=', [6, 8]],
    ['"', [7, 8]],
    ['¢', [12, 2, 8]],
    ['.', [12, 3, 8]],
    ['<', [12, 4, 8]],
    ['(', [12, 5, 8]],
    ['+', [12, 6, 8]],
    ['|', [12, 7, 8]],
    ['!', [11, 2, 8]],
    ['$', [11, 3, 8]],
    ['*', [11, 4, 8]],
    [')', [11, 5, 8]],
    [';', [11, 6, 8]],
    ['¬', [11, 7, 8]],
    [',', [0, 3, 8]],
    ['%', [0, 4, 8]],
    ['_', [0, 5, 8]],
    ['>', [0, 6, 8]],
    ['?', [0, 7, 8]],
  ],
};

const TABLES = new Map<CardCodeSet, { byChar: Map<string, CardRow[]>; byPunch: Map<string, string> }>();
function tables(set: CardCodeSet) {
  let t = TABLES.get(set);
  if (!t) {
    const byChar = base();
    for (const [ch, p] of SPECIALS[set]) byChar.set(ch, p);
    const byPunch = new Map<string, string>();
    for (const [ch, p] of byChar) byPunch.set(punchLabel(p), ch);
    t = { byChar, byPunch };
    TABLES.set(set, t);
  }
  return t;
}

/** Punches in card order (12, 11, 0, 1…9), without repeats. */
export function sortPunches(punches: readonly number[]): CardRow[] {
  return CARD_ROWS.filter((r) => punches.includes(r));
}

/** IBM notation: '12-1', '0-3-8', '11'; '' for a blank column. */
export function punchLabel(punches: readonly number[]): string {
  return sortPunches(punches).join('-');
}

/** The rows punched for a character ([] for a space), or null if the set has no such character. */
export function punchesFor(ch: string, set: CardCodeSet = '029'): CardRow[] | null {
  const { byChar } = tables(set);
  const up = ch.toUpperCase();
  const p = byChar.get(ch) ?? byChar.get(up) ?? byChar.get(stripAccents(up));
  return p ? [...p] : null;
}

/** The character a column's punches stand for (' ' for none), or null for a combination the set doesn't use. */
export function charFor(punches: readonly number[], set: CardCodeSet = '029'): string | null {
  return tables(set).byPunch.get(punchLabel(punches)) ?? null;
}

/** Punch text into a card, one character per column from column 1; the rest are blank. */
export function punchCard(text: string, set: CardCodeSet = '029'): Card {
  const card: Card = [];
  for (const ch of text) {
    if (card.length >= CARD_COLUMNS) break;
    const p = punchesFor(ch, set);
    if (p) card.push(p);
  }
  while (card.length < CARD_COLUMNS) card.push([]);
  return card;
}

/** Read a whole card (80 characters; unknown combinations read as U+FFFD). */
export function readCard(card: readonly (readonly number[])[], set: CardCodeSet = '029'): string {
  return card.map((col) => charFor(col, set) ?? '\uFFFD').join('');
}

/** Read columns `from`…`to` (1-based, inclusive, as IBM numbered them): readField(card, 20, 25). */
export function readField(card: readonly (readonly number[])[], from: number, to: number, set: CardCodeSet = '029'): string {
  return readCard(card.slice(from - 1, to), set);
}

/** The card as a 12 × 80 grid of holes, rows in CARD_ROWS order (row 0 of the grid is the 12 row). */
export function cardHoles(card: readonly (readonly number[])[]): boolean[][] {
  return CARD_ROWS.map((r) => Array.from({ length: CARD_COLUMNS }, (_, c) => (card[c] ?? []).includes(r)));
}

/**
 * Text into card columns as Units: `code` '12-1' ('' for a blank column),
 * `bits` the 12 rows in card order (12, 11, 0, 1…9; 1 = hole). A card reader
 * senses a column's rows together, so this is not a time order.
 */
export function encodeCard(text: string, set: CardCodeSet = '029'): Unit[] {
  const out: Unit[] = [];
  for (const ch of text) {
    const p = punchesFor(ch, set);
    if (!p) continue;
    out.push({ char: ch, code: punchLabel(p), bits: CARD_ROWS.map((r) => (p.includes(r) ? 1 : 0)), kind: 'char' });
  }
  return out;
}

/** Card columns (Units, or punch lists) back to text. */
export function decodeCard(input: Iterable<Unit | readonly number[]>, set: CardCodeSet = '029'): string {
  let s = '';
  for (const u of input) {
    let punches: number[];
    if (Array.isArray(u)) punches = [...u];
    else {
      const unit = u as Unit;
      punches = unit.bits ? CARD_ROWS.filter((_, i) => unit.bits![i]) : unit.code ? unit.code.split('-').map(Number) : [];
    }
    s += charFor(punches, set) ?? '\uFFFD';
  }
  return s;
}

export const card029Codec: Codec = {
  name: 'IBM card code (029)',
  encode: (text) => encodeCard(text, '029'),
  decode: (units) => decodeCard(units, '029'),
};

export const card026Codec: Codec = {
  name: 'IBM card code (026 commercial)',
  encode: (text) => encodeCard(text, '026-commercial'),
  decode: (units) => decodeCard(units, '026-commercial'),
};
