/**
 * The merchant's accounts, and adding them up in writing. Pure functions.
 *
 * THE WRITTEN METHOD (place-value addition, as the algorisms set it out from
 * al-Khwarizmi's book, and Fibonacci's Liber Abaci ch. 3 for a column of
 * entries): write the numbers one under another, units under units. Begin with
 * the units column: add its digits one by one, down the column. Write the units
 * digit of the column's total under the column, and carry the rest, the tens,
 * to the next column, where they are added in first. Go on column by column to
 * the left; when the columns run out, write what is still carried. Check by
 * casting out nines (Fibonacci): what the entries leave over nines, added and
 * cast out again, must be what the total leaves.
 */

export interface Entry {
  /** What the entry is for. */
  item: string;
  /** Its amount, in bezants. */
  amount: number;
}

/**
 * Twenty entries of a Pisan merchant trading with Bugia (Béjaïa), where
 * Leonardo of Pisa learned the Hindu figures at his father's customs house:
 * the goods are the trade's, the amounts made up for the bench.
 */
export const ACCOUNTS: Entry[] = [
  { item: 'wax from Bugia', amount: 312 },
  { item: 'hides', amount: 1047 },
  { item: 'alum', amount: 86 },
  { item: 'pepper', amount: 495 },
  { item: 'cotton', amount: 2310 },
  { item: 'ginger', amount: 158 },
  { item: 'wool cloth', amount: 764 },
  { item: 'cinnamon', amount: 39 },
  { item: 'silk', amount: 1205 },
  { item: 'brazilwood', amount: 677 },
  { item: 'lacquer', amount: 248 },
  { item: 'linen', amount: 1590 },
  { item: 'coral', amount: 93 },
  { item: 'indigo', amount: 816 },
  { item: 'olive oil', amount: 450 },
  { item: 'grain', amount: 2075 },
  { item: 'salt', amount: 361 },
  { item: 'copper', amount: 129 },
  { item: 'iron', amount: 908 },
  { item: 'wine', amount: 1433 },
];

/** Twenty entries of exactly `digits` digits each, made up with a seeded hand (for seeing time grow with digits). */
export function entriesOf(digits: number, seed = 7): Entry[] {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  const lo = 10 ** (digits - 1);
  const hi = 10 ** digits - 1;
  return ACCOUNTS.map((e) => ({ item: e.item, amount: digits === 1 ? 1 + Math.floor(rnd() * 9) : lo + Math.floor(rnd() * (hi - lo + 1)) }));
}

export function digitCount(entries: Entry[]): number {
  return entries.reduce((n, e) => n + String(e.amount).length, 0);
}

export function total(entries: Entry[]): number {
  return entries.reduce((n, e) => n + e.amount, 0);
}

export const PLACE_NAMES = ['units', 'tens', 'hundreds', 'thousands', 'ten thousands', 'hundred thousands', 'millions', 'ten millions'];

export type WrittenStepKind = 'carry-in' | 'add' | 'write' | 'write-carry' | 'check';

export interface WrittenStep {
  kind: WrittenStepKind;
  /** The column (0 = units). */
  place: number;
  /** The entry's line (1–20) for an 'add'. */
  line: number | null;
  /** The digit added. */
  digit: number | null;
  /** The column's sum so far. */
  sum: number;
  /** The digit written under the column ('write', 'write-carry'). */
  write: number | null;
  /** What is carried to the next column. */
  carry: number | null;
  note: string;
}

/** How long each kind of step takes the hand and head, µs. Assumed (see then.ts). */
export interface PenPace {
  /** Adding one digit to the column's sum in the head. */
  add: number;
  /** Writing a digit under the column. */
  write: number;
  /** Noting the carry over the next column. */
  carry: number;
  /** Casting out nines, per digit of the entries. */
  check: number;
}

export const PEN_PACE: PenPace = { add: 1_000_000, write: 1_500_000, carry: 1_000_000, check: 400_000 };

/** Every step of adding the entries in writing, units first, carries and all, then the check by nines. */
export function writtenSteps(entries: Entry[]): WrittenStep[] {
  const steps: WrittenStep[] = [];
  const width = Math.max(...entries.map((e) => String(e.amount).length));
  let carry = 0;
  for (let p = 0; p < width || carry > 0; p++) {
    let sum = carry;
    if (carry > 0) steps.push({ kind: 'carry-in', place: p, line: null, digit: null, sum, write: null, carry: null, note: `${carry} carried from the ${PLACE_NAMES[p - 1]}` });
    if (p < width) {
      entries.forEach((e, i) => {
        const s = String(e.amount);
        if (s.length <= p) return; // no figure in this column
        const d = Number(s[s.length - 1 - p]);
        sum += d;
        steps.push({ kind: 'add', place: p, line: i + 1, digit: d, sum, write: null, carry: null, note: `and ${d} make ${sum}` });
      });
      const w = sum % 10;
      carry = Math.floor(sum / 10);
      steps.push({ kind: 'write', place: p, line: null, digit: null, sum, write: w, carry, note: carry ? `write ${w}, carry ${carry}` : `write ${w}` });
    } else {
      // the columns have run out: write what is carried, a digit at a time
      const w = sum % 10;
      carry = Math.floor(sum / 10);
      steps.push({ kind: 'write-carry', place: p, line: null, digit: null, sum, write: w, carry: carry || null, note: `write the ${w} carried` });
    }
  }
  const t = total(entries);
  const excess = (n: number) => n % 9;
  const fromEntries = entries.reduce((n, e) => n + excess(e.amount), 0);
  steps.push({
    kind: 'check',
    place: -1,
    line: null,
    digit: null,
    sum: t,
    write: null,
    carry: null,
    note: `the entries leave ${excess(fromEntries)} over nines; the total ${t} leaves ${excess(t)}: ${excess(fromEntries) === excess(t) ? 'it checks' : 'a mistake!'}`,
  });
  return steps;
}

/** Time for a step at a pace, µs. */
export function stepTime(s: WrittenStep, pace: PenPace = PEN_PACE, digits = 0): number {
  switch (s.kind) {
    case 'carry-in':
      return pace.carry;
    case 'add':
      return pace.add;
    case 'write':
      return pace.write + (s.carry ? pace.carry : 0);
    case 'write-carry':
      return pace.write;
    case 'check':
      return pace.check * digits;
  }
}

/** The total the written steps give: the digits written, read off from the left. */
export function writtenTotal(steps: WrittenStep[]): number {
  let n = 0;
  steps.forEach((s) => {
    if ((s.kind === 'write' || s.kind === 'write-carry') && s.write !== null) n += s.write * 10 ** s.place;
  });
  return n;
}
