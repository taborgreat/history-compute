/**
 * C4's cards: the mail room's delivery cards, one 80-column IBM card per item
 * to deliver, punched in the IBM card code (the 026 keypunch's commercial
 * set, src/codes/card.ts). Headless.
 *
 *   col  1       street code (1–9): the group the list is printed by
 *   cols 2–13    street name
 *   cols 14–17   house number
 *   cols 20–25   charges to collect, in cents (C.O.D. and postage due)
 *   cols 26–35   addressee
 *   cols 36–54   what it is (LETTER, PARCEL …), or a line of a message
 *
 * The layout is the Bench's own (every office designed its cards; fields in
 * fixed columns, numbers right-aligned with leading zeros, were the rule).
 */
import { CARD_ROWS, charFor, punchesFor, type CardCodeSet } from '../../codes/card';
import type { Rng } from '../../core/rng';
import { PunchedCard } from '../../parts/punched-card';

/** The keypunch of the 402's day: the IBM 026's commercial character set. */
export const CODE_SET: CardCodeSet = '026-commercial';

export interface Field {
  id: 'street' | 'name' | 'house' | 'charge' | 'to' | 'what';
  label: string;
  /** 1-based, inclusive, as IBM numbered card columns. */
  from: number;
  to: number;
  numeric: boolean;
}

export const FIELDS: Field[] = [
  { id: 'street', label: 'Street code', from: 1, to: 1, numeric: true },
  { id: 'name', label: 'Street', from: 2, to: 13, numeric: false },
  { id: 'house', label: 'House no.', from: 14, to: 17, numeric: true },
  { id: 'charge', label: 'Charges to collect (cents)', from: 20, to: 25, numeric: true },
  { id: 'to', label: 'Addressee', from: 26, to: 35, numeric: false },
  { id: 'what', label: 'What it is / message', from: 36, to: 54, numeric: false },
];

export const field = (id: Field['id']): Field => FIELDS.find((f) => f.id === id)!;
export const MESSAGE_WIDTH = field('what').to - field('what').from + 1;

export interface Street {
  code: number;
  name: string;
}

/** The town's streets, one code each (the town and its streets are the Bench's own). */
export const STREETS: Street[] = [
  { code: 1, name: 'ELM ST' },
  { code: 2, name: 'OAK AVE' },
  { code: 3, name: 'MAPLE ST' },
  { code: 4, name: 'PINE ST' },
  { code: 5, name: 'MAIN ST' },
  { code: 6, name: 'CHURCH ST' },
  { code: 7, name: 'MILL RD' },
  { code: 8, name: 'RIVER RD' },
  { code: 9, name: 'HIGH ST' },
];

export const streetByCode = (code: number): Street | undefined => STREETS.find((s) => s.code === code);

/** The street a place names ('Elm Street', 'elm st', '12 Elm St'), or null. */
export function streetForPlace(place: string): Street | null {
  const p = place.toUpperCase().replace(/STREET/g, 'ST').replace(/AVENUE/g, 'AVE').replace(/ROAD/g, 'RD');
  return STREETS.find((s) => p.includes(s.name)) ?? STREETS.find((s) => p.includes(s.name.split(' ')[0])) ?? null;
}

export interface Item {
  street: number;
  house: number;
  /** Cents. */
  charge: number;
  to: string;
  what: string;
  /** A line of the shared message (its place in the message, from 0). */
  messageLine?: number;
}

const SURNAMES = ['ADAMS', 'BAKER', 'CLARK', 'DAVIS', 'EVANS', 'FOSTER', 'GRANT', 'HAYES', 'IRWIN', 'JONES', 'KELLY', 'LEWIS', 'MILLER', 'NOLAN', 'OWENS', 'PARKER', 'QUINN', 'REED', 'SMITH', 'TURNER', 'WALSH', 'YOUNG'];
const KINDS: { what: string; p: number; charge: (rng: Rng) => number }[] = [
  { what: 'LETTERS', p: 0.34, charge: () => 0 },
  { what: 'POSTAGE DUE LETTER', p: 0.12, charge: (rng) => 2 + 2 * rng.int(3) },
  { what: 'PARCEL', p: 0.18, charge: () => 0 },
  { what: 'C.O.D. PARCEL', p: 0.2, charge: (rng) => 75 + 25 * rng.int(60) },
  { what: 'REGISTERED LETTER', p: 0.08, charge: () => 0 },
  { what: 'MAGAZINES', p: 0.08, charge: () => 0 },
];

/** The day's mail: `n` items for random streets (seeded: the same every run). */
export function dayOfMail(rng: Rng, n: number): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < n; i++) {
    let u = rng.next();
    let kind = KINDS[KINDS.length - 1];
    for (const k of KINDS) {
      if (u < k.p) {
        kind = k;
        break;
      }
      u -= k.p;
    }
    out.push({
      street: 1 + rng.int(STREETS.length),
      house: 1 + rng.int(240),
      charge: kind.charge(rng),
      to: rng.pick(SURNAMES),
      what: kind.what,
    });
  }
  return out;
}

/** Split a message into lines for the message field (a card each), as a keypunch operator would. */
export function messageLines(text: string, width = MESSAGE_WIDTH): string[] {
  const cs = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < cs.length; i += width) out.push(cs.slice(i, i + width).join(''));
  return out;
}

const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
const zeros = (v: number, n: number) => String(Math.max(0, Math.floor(v)) % 10 ** n).padStart(n, '0');

/** The card's 80 columns as text, field by field. */
export function cardText(it: Item): string {
  const cols = Array.from({ length: 80 }, () => ' ');
  const put = (f: Field, s: string) => {
    const w = f.to - f.from + 1;
    Array.from(pad(s, w)).forEach((ch, k) => (cols[f.from - 1 + k] = ch));
  };
  put(field('street'), String(it.street % 10));
  put(field('name'), streetByCode(it.street)?.name ?? '');
  put(field('house'), zeros(it.house, 4));
  put(field('charge'), zeros(it.charge, 6));
  put(field('to'), it.to.toUpperCase());
  put(field('what'), it.what);
  return cols.join('');
}

/** Punch an item's card (instantly: a card already punched). */
export function punchItem(it: Item, label?: string): PunchedCard {
  return PunchedCard.ibm(cardText(it), CODE_SET, label ?? `${streetByCode(it.street)?.name ?? '?'} ${it.house}`);
}

/** A column's punches (12, 11, 0 … 9). */
export function punchesAt(card: PunchedCard, col: number): number[] {
  return card.ibmColumn(col - 1);
}

/** Read a field back from a card. */
export function readFieldOf(card: PunchedCard, f: Field): string {
  let s = '';
  for (let c = f.from; c <= f.to; c++) s += charFor(punchesAt(card, c), CODE_SET) ?? '?';
  return s;
}

/** The punches a character takes in the 026 set (null: no key for it on the keypunch). */
export function keyFor(ch: string): number[] | null {
  return punchesFor(ch, CODE_SET);
}

/** What the keypunch can put on a card: capitals, digits and the 026's few signs; anything else is dropped. */
export function keypunchable(text: string): string {
  let s = '';
  for (const ch of text) {
    const p = punchesFor(ch, CODE_SET);
    if (!p) continue;
    s += p.length ? (charFor(p, CODE_SET) ?? '') : ' ';
  }
  return s;
}

// --- impulses: a punch row is a moment in the card cycle; each gets its own bit ---------------------------------

/** Bit for a punch row (12, 11, 0 … 9). */
export const rowBit = (row: number): number => 1 << CARD_ROWS.indexOf(row as (typeof CARD_ROWS)[number]);
const DIGIT_BITS = Array.from({ length: 10 }, (_, d) => rowBit(d));
export const ROW_MASK = (1 << 12) - 1;

/** The impulses a column gives out: one bit per hole. */
export function columnBits(card: PunchedCard, col: number): number {
  let v = 0;
  for (const r of punchesAt(card, col)) v |= rowBit(r);
  return v;
}

/** The punch rows in an impulse. */
export function bitsToRows(v: number): number[] {
  return CARD_ROWS.filter((_, i) => v & (1 << i));
}

/**
 * The digit an impulse adds into a counter wheel: the card passes 9-edge
 * first, so the wheel starts at the first digit impulse and turns until
 * 0-time: the largest digit present. Null when no digit row is present.
 */
export function digitOf(v: number): number | null {
  for (let d = 9; d >= 0; d--) if (v & DIGIT_BITS[d]) return d;
  return null;
}

/** What an alphamerical typebar prints for an impulse (blank for none). */
export function alphaChar(v: number): string {
  const rows = bitsToRows(v & ROW_MASK);
  if (!rows.length) return ' ';
  const ch = charFor(rows, CODE_SET);
  if (ch !== null) return ch;
  const d = digitOf(v);
  return d !== null ? String(d) : ' ';
}

/** What a numerical typebar prints: a digit, or nothing. */
export function numericChar(v: number): string {
  const d = digitOf(v);
  return d === null ? ' ' : String(d);
}
