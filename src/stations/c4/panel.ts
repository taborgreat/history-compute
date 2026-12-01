/**
 * C4's control panel: the hubs of an IBM 402 accounting machine (1948) that
 * this Bench uses, named as IBM named them, and the boards in the rack.
 *
 * From IBM's Functional Wiring Principles (A24-1007-1, 1966), for the 402-403:
 *  - a card is read at SECOND READING and, a cycle later, at THIRD READING;
 *    "THIRD READING" is wired to "COUNTER ENTRY" to add a field, units to units
 *  - a counter adds only when told to: a CARD CYCLES impulse wired to its
 *    COUNTER CONTROL PLUS; what it adds comes out at COUNTER EXIT, and on a
 *    total cycle its TOTAL hub makes it read out through COUNTER EXIT and reset
 *  - the 402-3 compares the next card (SECOND READING) with this one (THIRD
 *    READING) on its COMPARING ENTRY magnets; when they differ, COMPARING EXIT
 *    gives an impulse, wired to MINOR PROGRAM START; after that card the machine
 *    stops feeding and takes a total cycle, when the MINOR PROGRAM hubs emit
 *  - LIST, impulsed from ALL CYCLES, prints a line on every cycle
 *  - 16 counters: four each of 2, 4, 6 and 8 positions (2A … 8D), 80 in all
 *  - 88 typebars: 43 alphamerical on the left, 45 numerical on the right
 */
import { ControlPanel, PanelLayout, type HubGroupDef, type HubId } from '../../parts/plugboard';
import { field } from './cards';

export const LETTERS = ['A', 'B', 'C', 'D'] as const;
export const SIZES = [2, 4, 6, 8] as const;

export interface CounterDef {
  /** '6A' */
  name: string;
  size: number;
  letter: string;
  /** 1-based index of its first (high-order) hub in COUNTER ENTRY and COUNTER EXIT. */
  first: number;
  /** 1-based index of its first hub in COUNTER CONTROL PLUS and TOTAL (two common hubs each). */
  pair: number;
}

export const COUNTERS: CounterDef[] = [];
{
  let first = 1;
  let pair = 1;
  for (const letter of LETTERS)
    for (const size of SIZES) {
      COUNTERS.push({ name: `${size}${letter}`, size, letter, first, pair });
      first += size;
      pair += 2;
    }
}
export const counterDef = (name: string): CounterDef | undefined => COUNTERS.find((c) => c.name === name);

export const ALPHA_BARS = 43;
export const NUMERIC_BARS = 45;
export const COMPARE_POSITIONS = 20;

/** Program levels: a total cycle for each. */
export type Level = 'minor' | 'inter' | 'major' | 'final';
export const LEVELS: Level[] = ['minor', 'inter', 'major'];
export const LEVEL_LABEL: Record<Level, string> = { minor: 'MINOR', inter: 'INTER', major: 'MAJOR', final: 'FINAL' };

// the counter block: four rows (A … D), each 2X 4X 6X 8X with a pitch between counters
const sizeOffset = (size: number) => ({ 2: 0, 4: 3, 6: 8, 8: 15 })[size] ?? 0;
const counterPlace = (index: number): [number, number] => {
  const c = COUNTERS.find((d) => index >= d.first && index < d.first + d.size)!;
  return [sizeOffset(c.size) + (index - c.first), LETTERS.indexOf(c.letter as (typeof LETTERS)[number])];
};
const pairPlace = (index: number): [number, number] => {
  const c = COUNTERS.find((d) => index === d.pair || index === d.pair + 1)!;
  return [SIZES.indexOf(c.size as (typeof SIZES)[number]) * 3 + (index - c.pair), LETTERS.indexOf(c.letter as (typeof LETTERS)[number])];
};
const counterSpans = COUNTERS.map((c) => ({ from: c.first, to: c.first + c.size - 1, label: c.name }));
const pairSpans = COUNTERS.map((c) => ({ from: c.pair, to: c.pair + 1, label: c.name }));

const GROUPS: HubGroupDef[] = [
  { id: 'second', label: 'SECOND READING', kind: 'exit', count: 80, at: [0, 1], perRow: 40, gapEvery: 10, hint: 'The next card: each hub gives out the holes in its column as the card passes the second brushes' },
  { id: 'third', label: 'THIRD READING', kind: 'exit', count: 80, at: [0, 4], perRow: 40, gapEvery: 10, hint: 'This card: each hub gives out the holes in its column as it passes the third brushes' },
  { id: 'cmp-a', label: 'COMPARING ENTRY', kind: 'entry', count: COMPARE_POSITIONS, at: [44, 1], gapEvery: 10, hint: 'One side of each comparing position: usually the next card, from SECOND READING' },
  { id: 'cmp-exit', label: 'COMPARING EXIT', kind: 'exit', count: COMPARE_POSITIONS, at: [44, 2], gapEvery: 10, hint: 'An impulse when the two sides of this position differ' },
  { id: 'cmp-b', label: 'COMPARING ENTRY', kind: 'entry', count: COMPARE_POSITIONS, at: [44, 3], gapEvery: 10, hint: 'The other side: usually this card, from THIRD READING' },
  {
    id: 'pstart',
    label: 'PROGRAM START',
    kind: 'entry',
    count: 6,
    common: 2,
    at: [44, 5],
    gapEvery: 2,
    spans: [
      { from: 1, to: 2, label: 'MINOR' },
      { from: 3, to: 4, label: 'INTER' },
      { from: 5, to: 6, label: 'MAJOR' },
    ],
    hint: 'An impulse here stops the feed after this card and takes total cycles (a major takes minor, intermediate and major)',
  },
  { id: 'list', label: 'LIST', kind: 'entry', count: 2, common: 2, at: [54, 5], hint: 'An impulse here prints a line on this cycle' },
  { id: 'entry', label: 'COUNTER ENTRY', kind: 'entry', count: 80, at: [0, 7], place: counterPlace, spans: counterSpans, hint: 'Into the counter, high-order position on the left: wire a field units to units' },
  { id: 'exit', label: 'COUNTER EXIT', kind: 'exit', count: 80, at: [25, 7], place: counterPlace, spans: counterSpans, hint: 'Out of the counter: what it adds on a card cycle, its total when it reads out' },
  { id: 'plus', label: 'COUNTER CONTROL PLUS', kind: 'entry', count: 32, common: 2, at: [50, 7], place: pairPlace, spans: pairSpans, hint: 'An impulse here makes the counter add what reaches its entry on this cycle' },
  { id: 'total', label: 'TOTAL', kind: 'entry', count: 32, common: 2, at: [63, 7], place: pairPlace, spans: pairSpans, hint: 'An impulse here on a total cycle reads the counter out through its exit and resets it to 0' },
  { id: 'card-cycles', label: 'CARD CYCLES', kind: 'exit', count: 8, at: [0, 12], hint: 'An impulse on every cycle a card passes THIRD READING' },
  { id: 'all-cycles', label: 'ALL CYCLES', kind: 'exit', count: 4, at: [10, 12], hint: 'An impulse on every cycle, card and total' },
  {
    id: 'program',
    label: 'PROGRAM',
    kind: 'exit',
    count: 12,
    common: 4,
    at: [16, 12],
    gapEvery: 4,
    spans: [
      { from: 1, to: 4, label: 'MINOR' },
      { from: 5, to: 8, label: 'INTER' },
      { from: 9, to: 12, label: 'MAJOR' },
    ],
    hint: 'Impulses on the minor, intermediate or major total cycle',
  },
  { id: 'final', label: 'FINAL TOTAL', kind: 'exit', count: 4, common: 4, at: [32, 12], hint: 'An impulse on the final total cycle, after the last card' },
  { id: 'alpha', label: 'ALPHAMERICAL PRINT ENTRY', kind: 'entry', count: ALPHA_BARS, at: [0, 14], gapEvery: 10, hint: 'Typebars 1–43: letters, digits and signs' },
  { id: 'num', label: 'NUMERICAL PRINT ENTRY', kind: 'entry', count: NUMERIC_BARS, at: [0, 16], gapEvery: 10, hint: 'Typebars 44–88: digits only' },
];

/** The 402's panel as this Bench has it. */
export const PANEL_402 = new PanelLayout('IBM 402 control panel', GROUPS);

// --- hub ids --------------------------------------------------------------------------------------------------
export const hub = {
  second: (col: number): HubId => `second.${col}`,
  third: (col: number): HubId => `third.${col}`,
  cmpA: (p: number): HubId => `cmp-a.${p}`,
  cmpB: (p: number): HubId => `cmp-b.${p}`,
  cmpExit: (p: number): HubId => `cmp-exit.${p}`,
  pstart: (l: Exclude<Level, 'final'>): HubId => `pstart.${LEVELS.indexOf(l) * 2 + 1}`,
  program: (l: Exclude<Level, 'final'>, k = 1): HubId => `program.${LEVELS.indexOf(l) * 4 + k}`,
  final: (k = 1): HubId => `final.${k}`,
  list: (): HubId => 'list.1',
  cardCycles: (k = 1): HubId => `card-cycles.${k}`,
  allCycles: (k = 1): HubId => `all-cycles.${k}`,
  /** Counter position p (1 = high order). */
  entry: (counter: string, p: number): HubId => `entry.${counterDef(counter)!.first + p - 1}`,
  exit: (counter: string, p: number): HubId => `exit.${counterDef(counter)!.first + p - 1}`,
  plus: (counter: string): HubId => `plus.${counterDef(counter)!.pair}`,
  total: (counter: string): HubId => `total.${counterDef(counter)!.pair}`,
  alpha: (k: number): HubId => `alpha.${k}`,
  num: (k: number): HubId => `num.${k}`,
};

// --- the boards in the rack ----------------------------------------------------------------------------------------

/** Where the delivery list puts each field on the line (typebar numbers). */
export const LIST_FORMAT = {
  street: { alpha: 1 },
  to: { alpha: 15 },
  what: { alpha: 25 },
  house: { num: 1 },
  charge: { num: 8 },
};

/**
 * A plain listing of the delivery cards: one line per card, no totals. Its
 * wires: street, addressee, what it is (alphamerical), house number and
 * charges (numerical), and ALL CYCLES to LIST.
 */
export function wirePlainListing(p: ControlPanel): void {
  const f = (id: Parameters<typeof field>[0]) => field(id);
  p.field('third', f('name').from, 'alpha', LIST_FORMAT.street.alpha, f('name').to - f('name').from + 1);
  p.field('third', f('to').from, 'alpha', LIST_FORMAT.to.alpha, f('to').to - f('to').from + 1);
  p.field('third', f('what').from, 'alpha', LIST_FORMAT.what.alpha, f('what').to - f('what').from + 1);
  p.field('third', f('house').from, 'num', LIST_FORMAT.house.num, f('house').to - f('house').from + 1);
  p.field('third', f('charge').from, 'num', LIST_FORMAT.charge.num, f('charge').to - f('charge').from + 1);
  p.connect(hub.allCycles(1), hub.list());
}

/**
 * The extra wires that make a listing total by street: the charges into
 * counter 6A on every card, the street code compared card to card, a minor
 * total when it changes, and 6A read out onto the charges' typebars.
 * The charges then print through the counter (as IBM wired a listed amount
 * that is also added), so the direct THIRD READING wires to those typebars go.
 */
export function wireStreetTotals(p: ControlPanel, counter = '6A'): void {
  const f = field('charge');
  const n = f.to - f.from + 1;
  for (let k = 0; k < n; k++) p.unplug(hub.num(LIST_FORMAT.charge.num + k));
  for (let k = 0; k < n; k++) p.connect(hub.third(f.from + k), hub.entry(counter, k + 1));
  p.connect(hub.cardCycles(1), hub.plus(counter));
  for (let k = 0; k < n; k++) p.connect(hub.exit(counter, k + 1), hub.num(LIST_FORMAT.charge.num + k));
  const s = field('street').from;
  p.connect(hub.second(s), hub.cmpA(1));
  p.connect(hub.third(s), hub.cmpB(1));
  p.connect(hub.cmpExit(1), hub.pstart('minor'));
  p.connect(hub.program('minor', 1), hub.total(counter));
}

/** The whole day's total of charges too: counter 8A adds every card and reads out on the final total. */
export function wireGrandTotal(p: ControlPanel, counter = '8A'): void {
  const f = field('charge');
  const n = f.to - f.from + 1;
  for (let k = 0; k < n; k++) p.connect(hub.third(f.from + k), hub.entry(counter, 8 - n + k + 1));
  p.connect(hub.cardCycles(2), hub.plus(counter));
  for (let k = 0; k < 8; k++) p.connect(hub.exit(counter, k + 1), hub.num(LIST_FORMAT.charge.num - 2 + k));
  p.connect(hub.final(1), hub.total(counter));
}

export function plainListingPanel(): ControlPanel {
  const p = new ControlPanel(PANEL_402, 'Delivery cards, listed', 'One line for every card, in the order they come: no totals.');
  wirePlainListing(p);
  p.laid = 0;
  return p;
}

export function deliveryListPanel(): ControlPanel {
  const p = new ControlPanel(PANEL_402, 'Delivery list by street', 'Every card listed; after each street, the charges to collect on it; at the end, the day’s total.');
  wirePlainListing(p);
  wireStreetTotals(p);
  wireGrandTotal(p);
  p.laid = 0;
  p.pulled = 0;
  return p;
}

export function blankPanel(name = 'A blank board'): ControlPanel {
  return new ControlPanel(PANEL_402, name, 'No wires yet.');
}
