import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { partSpec } from '../registry';
import { CardDeck, CardPunch, CardReader, HOLLERITH_1890, hollerithFormat, IBM_80, IBM_NINE_EDGE_FIRST, jacquardFormat, PunchedCard } from './index';

const INCH = 25.4;

describe('punched card: formats', () => {
  it('a loom card has rows of eight, one position per hook, with peg and lacing holes', () => {
    const f = jacquardFormat({ hooks: 16 });
    expect(f.rows).toBe(8);
    expect(f.cols).toBe(2);
    expect(f.widthMm).toBeCloseTo(58.74, 1);
    expect(f.extraHoles.filter((e) => e.what === 'peg')).toHaveLength(2);
    const f400 = jacquardFormat({ hooks: 400 });
    expect(f400.cols).toBe(50);
  });

  it('the IBM card is 7 3/8 × 3 1/4 in with 80 columns at 0.087 in and twelve rows at 0.25 in', () => {
    expect(IBM_80.lengthMm).toBeCloseTo(187.325, 3);
    expect(IBM_80.widthMm).toBeCloseTo(82.55, 3);
    const a = IBM_80.holeAt(0, 0);
    const b = IBM_80.holeAt(0, 79);
    expect((b.x - a.x) / 79).toBeCloseTo(0.087 * 25.4, 4);
    expect(IBM_80.holeAt(11, 0).y - a.y).toBeCloseTo(11 * 6.35, 4);
    expect(IBM_80.rowLabels).toEqual(['12', '11', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(HOLLERITH_1890.hole.shape).toBe('round');
  });

  it("the 1890 census card is Hollerith's own (1894): 3 1/4 × 6 5/8 in, 288 places 1/4 in square, 12 rows of 24", () => {
    const f = HOLLERITH_1890;
    expect(f.lengthMm).toBeCloseTo(6.625 * INCH, 6);
    expect(f.widthMm).toBeCloseTo(3.25 * INCH, 6);
    expect(f.rows * f.cols).toBe(288);
    expect([f.rows, f.cols]).toEqual([12, 24]);
    // a quarter inch from place to place, both ways
    expect(f.holeAt(0, 1).x - f.holeAt(0, 0).x).toBeCloseTo(0.25 * INCH, 9);
    expect(f.holeAt(1, 0).y - f.holeAt(0, 0).y).toBeCloseTo(0.25 * INCH, 9);
    // the 6 × 3 in field centred: 5/16 in from each end and 1/8 in from top and bottom to the first places' edges
    expect(f.holeAt(0, 0).x).toBeCloseTo((5 / 16 + 1 / 8) * INCH, 9);
    expect(f.holeAt(0, 0).y).toBeCloseTo((1 / 8 + 1 / 8) * INCH, 9);
    expect(f.lengthMm - f.holeAt(0, 23).x).toBeCloseTo((5 / 16 + 1 / 8) * INCH, 9);
    expect(f.widthMm - f.holeAt(11, 0).y).toBeCloseTo((1 / 8 + 1 / 8) * INCH, 9);
    // every hole inside its own place
    expect(f.hole.alongMm).toBeLessThan(0.25 * INCH);
    expect(f.source).toMatch(/Hollerith.*1894.*288/);
  });

  it('hollerithFormat takes the places’ pitch and margins, and shrinks a pitch the card cannot hold', () => {
    const f = hollerithFormat({ rows: 10, cols: 20, pitchMm: 5, marginMm: { left: 10, top: 4 } });
    expect(f.holeAt(0, 0)).toEqual({ x: 12.5, y: 6.5 });
    expect(f.holeAt(9, 19)).toEqual({ x: 12.5 + 19 * 5, y: 6.5 + 9 * 5 });
    const tight = hollerithFormat({ cols: 40 }); // 40 quarter-inch places will not fit along 6 5/8 in
    const pitch = tight.holeAt(0, 1).x - tight.holeAt(0, 0).x;
    expect(pitch).toBeCloseTo(tight.lengthMm / 40, 9);
    expect(tight.holeAt(0, 0).x - pitch / 2).toBeCloseTo(0, 9);
  });

  it('the punch, reader and card are in the parts registry, born at C1', () => {
    expect(partSpec('punched-card')?.bornAt).toBe('c1');
    expect(partSpec('card-punch')?.bornAt).toBe('c1');
    expect(partSpec('card-reader')?.showsUpAt).toContain('c3');
  });
});

describe('punched card: the card', () => {
  it('holes are punched once; a patch covers one and it reads as card again', () => {
    const c = new PunchedCard(jacquardFormat({ hooks: 16 }));
    expect(c.punch(2, 1)).toBe(true);
    expect(c.punch(2, 1)).toBe(false);
    expect(c.hasAt(1 * 8 + 2)).toBe(true);
    expect(c.patch(2, 1)).toBe(true);
    expect(c.has(2, 1)).toBe(false);
    expect(c.punchedCount).toBe(1);
    expect(c.patches).toBe(1);
  });

  it('an IBM card carries text in the card code, one column a character', () => {
    const c = PunchedCard.ibm('HELLO, 1890');
    expect(c.ibmColumn(0)).toEqual([12, 8]); // H = 12-8
    expect(c.ibmColumn(5)).toEqual([0, 3, 8]); // , = 0-3-8
    expect(c.ibmText().trimEnd()).toBe('HELLO, 1890');
  });
});

describe('punched card: the deck and the chain', () => {
  it('reorders, and a laced loop wraps round', () => {
    const f = jacquardFormat({ hooks: 16 });
    const cards = [0, 1, 2, 3].map((i) => new PunchedCard(f, `card ${i + 1}`));
    const d = new CardDeck({ laced: true, cards });
    d.move(0, 3);
    expect(d.cards.map((c) => c.label)).toEqual(['card 2', 'card 3', 'card 4', 'card 1']);
    d.swap(0, 1);
    d.reverse();
    expect(d.cards.map((c) => c.label)).toEqual(['card 1', 'card 4', 'card 2', 'card 3']);
    expect(d.at(4)).toBeUndefined();
    d.setLoop(true);
    expect(d.at(4)?.label).toBe('card 1');
    expect(d.at(-1)?.label).toBe('card 3');
  });
});

describe('punched card: the punch', () => {
  it("punches one hole a stroke ('hole'), in time, and hands the card over", () => {
    const sim = new Sim();
    const p = new CardPunch(sim, { mode: 'hole', strokeUs: ms(1000), moveUs: ms(500), loadUs: sec(4) });
    const card = new PunchedCard(jacquardFormat({ hooks: 16 }));
    let doneAt = -1;
    p.cut(card, [[0, 0], [3, 1], [7, 0]], () => (doneAt = sim.now));
    sim.runToIdle();
    expect(card.count).toBe(3);
    expect(p.strokes).toBe(3);
    expect(doneAt).toBe(sec(4) + 3 * (ms(500) + ms(1000)));
  });

  it("punches a column a stroke ('line'), as a keypunch does", () => {
    const sim = new Sim();
    const p = new CardPunch(sim, { mode: 'line', strokeUs: ms(100), moveUs: ms(50), loadUs: ms(400) });
    const card = new PunchedCard(IBM_80);
    p.cut(card, [[0, 0], [11, 0], [1, 1]]);
    sim.runToIdle();
    expect(p.strokes).toBe(2);
    expect(card.ibmColumn(0)).toEqual([12, 9]);
    expect(card.ibmColumn(1)).toEqual([11]);
  });
});

describe('punched card: the reader', () => {
  it('feels a whole card at once', () => {
    const sim = new Sim();
    const r = new CardReader(sim, { mode: 'all-at-once', senseUs: ms(120), cycleUs: sec(1) });
    const card = new PunchedCard(jacquardFormat({ hooks: 16 }));
    card.punch(1, 0);
    card.punch(6, 1);
    let got: boolean[] = [];
    r.read(card, (s) => (got = s.holes));
    sim.runToIdle();
    expect(got.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)).toEqual([1, 14]);
  });

  it('passes an IBM card under the brushes nine edge first, each row at its own moment', () => {
    const sim = new Sim();
    const r = new CardReader(sim, { mode: 'row-by-row', senseUs: ms(240), cycleUs: ms(400), rowOrder: IBM_NINE_EDGE_FIRST });
    const rows: { label: string; cols: number[]; t: number }[] = [];
    r.rowSensed.on((s) => rows.push({ label: s.label, cols: s.cols, t: s.t }));
    r.read(PunchedCard.ibm('A1'));
    sim.runToIdle();
    expect(rows.map((x) => x.label)).toEqual(['9', '8', '7', '6', '5', '4', '3', '2', '1', '0', '11', '12']);
    expect(rows.find((x) => x.label === '1')!.cols).toEqual([0, 1]); // A = 12-1, 1 = 1
    expect(rows.find((x) => x.label === '12')!.cols).toEqual([0]);
    expect(rows[1].t - rows[0].t).toBeCloseTo(ms(20), 6);
  });

  it('feeds a deck at its speed, card after card', () => {
    const sim = new Sim();
    const r = new CardReader(sim, { mode: 'all-at-once', senseUs: ms(50), cycleUs: ms(400) }); // 150 cards a minute
    const deck = new CardDeck({ cards: ['A', 'B', 'C'].map((t) => PunchedCard.ibm(t)) });
    const read: string[] = [];
    let ended = -1;
    r.run(deck, { onCard: (s) => read.push(s.card.ibmText().trim()), onEnd: () => (ended = sim.now) });
    sim.runToIdle();
    expect(read).toEqual(['A', 'B', 'C']);
    expect(ended).toBeCloseTo(3 * ms(400), 0);
  });

  it('read() brings each card on one place itself (travel + 1, over travelUs), and never a card already fed', () => {
    const sim = new Sim();
    const r = new CardReader(sim, { mode: 'row-by-row', senseUs: ms(240), cycleUs: ms(240), rowOrder: IBM_NINE_EDGE_FIRST });
    r.read(PunchedCard.ibm('A'));
    expect(r.travel.target).toBe(1);
    expect(r.travel.endsAt).toBe(0.4 * ms(240)); // default: early in the sensing
    sim.runToIdle();
    expect(r.travel.at()).toBe(1);
    r.read(PunchedCard.ibm('B'));
    sim.runToIdle();
    expect(r.travel.at()).toBe(2);
    // a station that still moves the card on itself is not moved twice
    r.travel.go(r.travel.target + 1, ms(15), 'inOut');
    r.read(PunchedCard.ibm('C'));
    expect(r.travel.target).toBe(3);
    sim.runToIdle();
    // its own time, when the spec gives one
    const q = new CardReader(sim, { mode: 'all-at-once', senseUs: ms(100), cycleUs: ms(400), travelUs: ms(30) });
    const t0 = sim.now;
    q.read(PunchedCard.ibm('D'));
    expect(q.travel.endsAt - t0).toBe(ms(30));
    // run() feeds its own cards: one place a card, not two
    const d = new CardDeck({ cards: ['E', 'F', 'G'].map((t) => PunchedCard.ibm(t)) });
    q.run(d);
    sim.runToIdle();
    expect(q.travel.at()).toBe(4);
  });

  it('counts the cards of a run still to read: down one as each is read, kept when stopped, 0 at the end', () => {
    const sim = new Sim();
    const r = new CardReader(sim, { mode: 'all-at-once', senseUs: ms(50), cycleUs: ms(400) });
    expect(r.remaining).toBe(0);
    const deck = new CardDeck({ cards: ['A', 'B', 'C', 'D'].map((t) => PunchedCard.ibm(t)) });
    const seen: number[] = [];
    r.sensed.on(() => seen.push(r.remaining));
    r.run(deck, { onCard: () => seen.push(r.remaining) });
    expect(r.remaining).toBe(4);
    sim.runFor(ms(700)); // two cards read
    expect(r.remaining).toBe(2);
    r.stop();
    sim.runFor(sec(2));
    expect(r.remaining).toBe(2); // still in the hopper
    r.run(deck, { from: 2 });
    expect(r.remaining).toBe(2);
    sim.runToIdle();
    expect(r.remaining).toBe(0);
    expect(seen.slice(0, 4)).toEqual([3, 3, 2, 2]); // the count is down by the time the card is reported
    // a chain laced end to end never runs out; `count` limits a run
    deck.setLoop(true);
    r.run(deck);
    expect(r.remaining).toBe(Infinity);
    r.stop();
    r.run(new CardDeck({ cards: deck.cards.slice() }), { count: 2 });
    expect(r.remaining).toBe(2);
    sim.runToIdle();
    expect(r.remaining).toBe(0);
  });
});
