/**
 * C4's Done-when list, headless:
 *  - a plugboard wired to total columns 20–25 by the group in column 1 prints correct subtotals
 * plus: the IBM card code on the cards; the sorter (one column, 13 pockets, units first, zones);
 * the 402's rules (a counter adds only when told, the larger digit wins, overflow, no board no run);
 * swapping boards changes the job; the adapter; auto-carry from mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes } from '../../core/time';
import { ControlPanel, PULSE } from '../../parts/plugboard';
import { PunchedCard } from '../../parts/punched-card';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { lineText, numberAt } from './accounting';
import { cardText, CODE_SET, columnBits, digitOf, field, keypunchable, readFieldOf, rowBit, STREETS, type Item } from './cards';
import station from './index';
import { LETTER } from './missions';
import type { C4Model } from './model';
import { hub, PANEL_402, wireGrandTotal, wirePlainListing, wireStreetTotals } from './panel';

function bench(opts: { message?: string; thread?: ThreadStore; params?: Record<string, unknown>; mission?: string } = {}) {
  const b = mountHeadless(station, { message: opts.message, thread: opts.thread, params: opts.params, mission: opts.mission });
  return Object.assign(b, { m: b.model as C4Model });
}

/** Wait until the operator and the machines are idle. */
function settle(b: ReturnType<typeof bench>, maxTime = hours(2)) {
  b.sim.runUntilTrue(() => !b.m.busy, { maxTime: b.sim.now + maxTime, maxEvents: 5_000_000 });
}

/** A card with a group in column 1 and an amount in columns 20–25. */
function groupCard(group: number, amount: number): PunchedCard {
  const cols = Array.from({ length: 80 }, () => ' ');
  cols[0] = String(group);
  Array.from(String(amount).padStart(6, '0')).forEach((ch, k) => (cols[19 + k] = ch));
  'GROUP'.split('').forEach((ch, k) => (cols[2 + k] = ch));
  return PunchedCard.ibm(cols.join(''), CODE_SET);
}

describe('C4 · a plugboard wired to total columns 20–25 by the group in column 1 prints correct subtotals', () => {
  it('a board wired by hand, hub to hub, totals each group of a sorted deck exactly', () => {
    const b = bench();
    const machine = b.m.machine;
    // 300 cards: groups 1–9 at random, amounts up to 999,999 cents… kept to 5 digits so a group's total fits 6A
    const cards: PunchedCard[] = [];
    const want = new Map<number, number>();
    for (let i = 0; i < 300; i++) {
      const g = 1 + b.sim.rng.int(9);
      const a = b.sim.rng.int(4000);
      want.set(g, (want.get(g) ?? 0) + a);
      cards.push(groupCard(g, a));
    }
    // sort them on column 1 with the sorter, as the operator would
    b.m.sorter.load(cards);
    b.m.sorter.run();
    b.sim.runToIdle();
    const sorted = b.m.sorter.gather();
    expect(sorted.map((c) => readFieldOf(c, field('street')))).toEqual([...sorted.map((c) => readFieldOf(c, field('street')))].sort());
    // the board: every wire laid one at a time
    const p = new ControlPanel(PANEL_402, 'by group');
    for (let k = 0; k < 6; k++) p.connect(hub.third(20 + k), hub.entry('6A', k + 1)); // columns 20–25 into 6A, units to units
    p.connect(hub.cardCycles(1), hub.plus('6A')); // add on every card
    p.connect(hub.second(1), hub.cmpA(1)); // the next card's group …
    p.connect(hub.third(1), hub.cmpB(1)); // … against this card's
    p.connect(hub.cmpExit(1), hub.pstart('minor')); // a change: minor total
    p.connect(hub.program('minor'), hub.total('6A')); // 6A reads out and resets on the minor total cycle
    for (let k = 0; k < 6; k++) p.connect(hub.exit('6A', k + 1), hub.num(10 + k)); // its exit to typebars 10–15
    p.connect(hub.third(1), hub.alpha(1)); // the group, printed
    p.connect(hub.allCycles(1), hub.list()); // print every cycle
    machine.board.insert(p);
    machine.load(sorted);
    machine.start();
    b.sim.runUntilTrue(() => !machine.running, { maxEvents: 5_000_000 });
    const totals = machine.report.filter((l) => l.kind === 'total');
    const groups = [...want.keys()].sort();
    expect(totals).toHaveLength(groups.length);
    totals.forEach((l, i) => {
      expect(l.level).toBe('minor');
      expect(numberAt(l, 10, 15)).toBe(want.get(groups[i]));
      expect(l.mark).toBe('*');
    });
    // each total line follows its group's last card line
    const lines = machine.report;
    for (const l of totals) {
      const before = lines[lines.indexOf(l) - 1];
      const after = lines[lines.indexOf(l) + 1];
      expect(before.kind).toBe('card');
      if (after) expect(after.text[0]).not.toBe(before.text[0]);
    }
    // card lines print the amount as added (through the counter's exit)
    const first = lines[0];
    expect(first.kind).toBe('card');
    expect(numberAt(first, 10, 15)).toBe(Number(readFieldOf(first.card!, field('charge'))));
    expect(machine.cardsRead).toBe(300);
  });

  it('the bench’s own street board totals the day’s mail by street, and the day’s total at the end', () => {
    const b = bench();
    b.m.sortOn(1);
    settle(b);
    b.m.gather();
    settle(b);
    expect(b.m.sortedByStreet()).toBe(true);
    b.m.runList();
    settle(b);
    const checks = b.m.streetTotals();
    expect(checks).toHaveLength(STREETS.length);
    for (const s of checks) expect(s.got, s.street.name).toBe(s.want);
    const run = b.m.runs[0];
    const final = run.lines[run.lines.length - 1];
    expect(final.level).toBe('final');
    const sum = [...b.m.items.values()].reduce((a, it) => a + it.charge, 0);
    expect(numberAt(final, 6, 13)).toBe(sum);
    expect(lineText(final)).toMatch(/\*\*\*\*$/);
  });
});

describe('C4 · the cards and the sorter', () => {
  it('cards carry their fields in the IBM card code', () => {
    const it: Item = { street: 4, house: 37, charge: 1250, to: 'KELLY', what: 'C.O.D. PARCEL' };
    const c = PunchedCard.ibm(cardText(it), CODE_SET);
    expect(c.ibmColumn(0)).toEqual([4]);
    expect(c.ibmColumn(1)).toEqual([11, 7]); // P = 11-7
    expect(readFieldOf(c, field('charge'))).toBe('001250');
    expect(readFieldOf(c, field('what')).trim()).toBe('C.O.D. PARCEL');
    expect(c.ibmText(CODE_SET).slice(0, 13)).toBe('4PINE ST     ');
  });

  it('the sorter drops each card in the pocket of the first hole the brush meets, 9-edge first; blanks are rejected', () => {
    const b = bench();
    const s = b.m.sorter;
    const mk = (ch: string) => PunchedCard.ibm(ch, CODE_SET);
    s.column = 1;
    s.load([mk('3'), mk('A'), mk(' '), mk('0'), mk('Z')]); // A = 12-1, Z = 0-9
    s.run();
    b.sim.runToIdle();
    expect(s.count('3')).toBe(1);
    expect(s.count('1')).toBe(1); // A: the 1 is met before the 12
    expect(s.count('R')).toBe(1);
    expect(s.count('9')).toBe(1); // Z: the 9 before the 0
    // the zone switch: only 12, 11 and 0 count
    const z = [mk('A'), mk('J'), mk('S')];
    s.gather();
    s.zone = true;
    s.load(z);
    s.run();
    b.sim.runToIdle();
    expect([s.count('12'), s.count('11'), s.count('0')]).toEqual([1, 1, 1]);
  });

  it('a two-column field sorts in two passes, units column first (each pass keeps the last one’s order)', () => {
    const b = bench();
    const s = b.m.sorter;
    const nums = Array.from({ length: 60 }, () => b.sim.rng.int(100));
    let deck = nums.map((n) => PunchedCard.ibm(String(n).padStart(2, '0'), CODE_SET));
    for (const col of [2, 1]) {
      s.column = col;
      s.load(deck);
      s.run();
      b.sim.runToIdle();
      deck = s.gather();
    }
    expect(deck.map((c) => Number(c.ibmText(CODE_SET).slice(0, 2)))).toEqual([...nums].sort((a, c) => a - c));
    // 650 cards a minute
    expect(s.passes).toBe(2);
  });
});

describe('C4 · the 402 does what the board says, and only that', () => {
  it('a counter adds only when its COUNTER CONTROL PLUS gets an impulse; a column with two digits adds the larger', () => {
    const b = bench();
    const m = b.m.machine;
    const p = new ControlPanel(PANEL_402, 'test');
    p.connect(hub.third(1), hub.entry('2A', 2));
    m.board.insert(p);
    m.load([PunchedCard.ibm('5', CODE_SET), PunchedCard.ibm('4', CODE_SET)]);
    m.start();
    b.sim.runToIdle();
    expect(m.value('2A')).toBe(0); // not told to add
    p.connect(hub.cardCycles(3), hub.plus('2A'));
    m.reset();
    const two = PunchedCard.ibm('3', CODE_SET);
    two.punch(9, 0); // a 7 punch too (row index 9 is the 7 row: 12, 11, 0, 1 … 9)
    m.load([PunchedCard.ibm('5', CODE_SET), two]);
    m.start();
    b.sim.runToIdle();
    expect(m.value('2A')).toBe(12); // 5 + 7: the wheel starts at the 7, met before the 3
    expect(digitOf(columnBits(two, 1))).toBe(7);
    expect(columnBits(PunchedCard.ibm('A', CODE_SET), 1)).toBe(rowBit(12) | rowBit(1));
  });

  it('a counter carries from wheel to wheel and loses what runs off the top', () => {
    const b = bench();
    const m = b.m.machine;
    const p = new ControlPanel(PANEL_402, 'test');
    p.field('third', 1, 'entry', m.counter('2B') ? 21 : 0, 2);
    p.connect(hub.cardCycles(1), hub.plus('2B'));
    m.board.insert(p);
    m.load(['95', '07', '01'].map((t) => PunchedCard.ibm(t, CODE_SET)));
    m.start();
    b.sim.runToIdle();
    expect(m.value('2B')).toBe(3); // 95 + 7 = 102 → 02 (one lost), + 1 = 03
    expect(m.counter('2B')!.overflows).toBe(1);
  });

  it('with no board in it the machine will not run; swapping boards changes the job', () => {
    const b = bench();
    const m = b.m.machine;
    const p = b.m.takeOut();
    expect(p?.name).toBe('Delivery list by street');
    expect(b.m.runList()).toBe(false);
    b.m.insert(b.m.boards.plain);
    expect(b.m.runList()).toBe(true);
    settle(b);
    expect(m.report.filter((l) => l.kind === 'total')).toHaveLength(0);
    expect(m.report).toHaveLength(b.m.cardCount());
    b.m.insert(b.m.boards.standard);
    b.m.sortOn(1);
    settle(b);
    b.m.gather();
    settle(b);
    b.m.runList();
    settle(b);
    expect(m.report.filter((l) => l.kind === 'total')).toHaveLength(STREETS.length + 1);
  });

  it('two exits wired to one typebar mix their holes, as a back circuit on a real board would', () => {
    const b = bench();
    const m = b.m.machine;
    const p = new ControlPanel(PANEL_402, 'bad');
    p.connect(hub.third(1), hub.alpha(1));
    p.connect(hub.third(2), hub.alpha(1));
    p.connect(hub.allCycles(1), hub.list());
    m.board.insert(p);
    m.load([PunchedCard.ibm('J1', CODE_SET)]); // J = 11-1, and 1: together 11-1, a J
    m.start();
    b.sim.runToIdle();
    expect(m.report[0].text[0]).toBe('J');
    m.reset();
    m.load([PunchedCard.ibm('B1', CODE_SET)]); // 12-2 and 1 → 12-1-2: no character; the typebar stops at the 2
    m.start();
    b.sim.runToIdle();
    expect(m.report[0].text[0]).toBe('2');
    void PULSE;
  });
});

describe('C4 · the message: punched, sorted, printed, carried', () => {
  it('the code round-trips what the keypunch can punch (capitals, the 026’s signs)', () => {
    const b = bench();
    const a = b.m.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(keypunchable('Ready? Yes!')).toBe('READY YES');
    expect(a.encode('A')[0].code).toBe('12-1');
  });

  it('auto-carry punches the letter, sorts the deck, runs the 402 and the carrier brings it to your friend', () => {
    const b = bench({ message: 'Meet me at noon.' });
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(1), maxEvents: 5_000_000 });
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(b.message.sent).toBe(Array.from('Meet me at noon.').length);
    const steps = b.message.trail.filter((t) => t.station === 'c4').map((t) => t.step);
    expect(steps).toEqual(expect.arrayContaining(['encode', 'hold', 'route', 'decode', 'carry', 'deliver', 'understand']));
    expect(b.message.trail.find((t) => t.step === 'route' && t.station === 'c4')?.by).toBe('machine');
    expect(b.m.streetTotals().every((s) => s.got === s.want)).toBe(true);
  });

  it('picks up mid-message: part of it here, the rest on a second visit', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = bench({ thread });
    first.m.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.received.length >= 4, { maxTime: days(1), maxEvents: 5_000_000 });
    expect(first.message.sent).toBe(5);
    expect(first.message.received).toBe('WHAT');
    const second = bench({ thread });
    expect(second.courier.peek()).toBe('H');
    second.m.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.received.length >= 20, { maxTime: days(1), maxEvents: 5_000_000 });
    expect(thread.current!.received).toBe('WHATHATH GOD WROUGHT');
  });
});

describe('C4 · mission: print the day’s delivery list grouped by street', () => {
  it('can be finished: sort, rewire the board for street totals, run; the wall has the numbers', () => {
    const b = bench({ mission: 'delivery-list' });
    const run = b.mission();
    expect(b.message.text).toBe(LETTER);
    expect(b.m.machine.board.panel?.name).toBe('Delivery cards, listed');
    // wait for the keypunch operator to finish the letter
    b.sim.runUntilTrue(() => b.m.fresh.length === b.m.letter.length && b.m.keypunch.idle, { maxTime: minutes(10), maxEvents: 2_000_000 });
    run.check();
    expect(run.state.goals[0]).toBe(false);
    b.m.sortOn(1);
    settle(b);
    b.m.gather();
    settle(b);
    run.check();
    expect(run.state.goals[0]).toBe(true);
    // the board: out of the machine, onto the table, wired for totals by street, back in
    const p = b.m.takeOut()!;
    b.sim.runFor(minutes(3));
    wireStreetTotals(p);
    b.sim.runFor(minutes(4));
    wireGrandTotal(p);
    b.m.insert(p);
    b.m.runList();
    settle(b);
    run.check();
    expect(run.state.goals[1]).toBe(true);
    expect(run.state.goals[2]).toBe(true);
    b.sim.runFor(hours(2));
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/You laid \d+ wires and pulled 6/);
    expect(wall).toMatch(/cards a minute/);
    expect(b.message.received).toBe(keypunchable(LETTER).trim());
    void wirePlainListing;
  });
});
