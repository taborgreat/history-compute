/**
 * C1's Done-when list, headless:
 *  - a punched card chain weaves exactly the pattern drawn
 *  - reordering cards reorders the rows
 * plus: the Jacquard head's rule (a hole lifts its thread, card holds it down);
 * the woven alphabet round-trips; auto-carry weaves the letters and your friend
 * reads them; it picks up mid-message; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { designFor, PICKS_PER_LETTER, readWoven, THREADS, weavable } from './font';
import station from './index';
import type { C1Model } from './model';

function bench(opts: { message?: string; thread?: ThreadStore; params?: Record<string, unknown> } = {}) {
  const b = mountHeadless(station, { message: opts.message, thread: opts.thread, params: { blank: true, ...opts.params } });
  return Object.assign(b, { m: b.model as C1Model });
}

/** A design of `rows` picks drawn with the sim's seeded random numbers, every pick lifting at least one thread. */
function randomDesign(b: ReturnType<typeof bench>, rows: number): boolean[][] {
  return Array.from({ length: rows }, () => {
    const r = Array.from({ length: THREADS }, () => b.sim.rng.chance(0.4));
    if (!r.some(Boolean)) r[b.sim.rng.int(THREADS)] = true;
    return r;
  });
}

function weaveAll(b: ReturnType<typeof bench>) {
  b.m.rewind();
  b.m.weave();
  b.sim.runUntilTrue(() => !b.m.loom.weaving && b.m.loom.toWeave === 0, { maxEvents: 200_000 });
}

describe('C1 · a punched card chain weaves exactly the pattern drawn', () => {
  it('a random design on the point paper, cut by the card cutter and woven, comes out square for square', () => {
    const b = bench();
    const design = randomDesign(b, 40);
    b.m.design.set(design);
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 500_000 });
    expect(b.m.loom.chain.length).toBe(40);
    // every card carries exactly its row's holes
    b.m.loom.chain.cards.forEach((c, i) => expect(c.pattern()).toEqual(design[i]));
    weaveAll(b);
    expect(b.m.loom.cloth.map((p) => p.lifted)).toEqual(design);
    expect(b.m.cutter.holes).toBe(design.flat().filter(Boolean).length);
  });

  it('letters drawn on the point paper weave into a ribbon that reads them', () => {
    const b = bench();
    b.m.drawText('JACQUARD 1804');
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 2_000_000 });
    expect(b.m.chainText()).toBe('JACQUARD 1804');
    weaveAll(b);
    expect(b.m.loom.cloth).toHaveLength(13 * PICKS_PER_LETTER);
    const r = b.m.loom.cutRibbon()!;
    expect(r.text).toBe('JACQUARD 1804');
    expect(r.picks).toEqual(designFor('JACQUARD 1804', 'satin'));
  });

  it('holes punched by hand, card by card, weave exactly what was punched', () => {
    const b = bench();
    const design = randomDesign(b, 12);
    design.forEach((row) => {
      b.m.addBlankCard();
      const i = b.m.loom.chain.length - 1;
      row.forEach((on, k) => on && b.m.toggleHole(i, k));
    });
    // a wrong hole, patched over, reads as card again
    const extra = design[3].findIndex((x) => !x);
    b.m.toggleHole(3, extra);
    b.m.toggleHole(3, extra);
    weaveAll(b);
    expect(b.m.loom.cloth.map((p) => p.lifted)).toEqual(design);
    expect(b.m.stats().patches).toBe(1);
  });
});

describe('C1 · reordering cards reorders the rows', () => {
  it('moving, swapping and reversing cards in the chain moves the woven rows with them', () => {
    const b = bench();
    const design = randomDesign(b, 10);
    b.m.design.set(design);
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 500_000 });

    // move card 1 to the end, swap the (new) first two, then reverse the chain
    b.m.moveCard(0, 9);
    b.m.loom.chain.swap(0, 1);
    b.m.reverseChain();
    let order = Array.from({ length: 10 }, (_, i) => i);
    order.push(order.shift()!);
    [order[0], order[1]] = [order[1], order[0]];
    order = order.reverse();
    expect(b.m.loom.chain.cards.map((c) => Number(c.label) - 1)).toEqual(order);

    weaveAll(b);
    expect(b.m.loom.cloth.map((p) => p.lifted)).toEqual(order.map((i) => design[i]));
  });

  it('the letters of a word change places when their cards do', () => {
    const b = bench();
    b.m.drawText('ADO');
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 2_000_000 });
    // take the 12 cards of the O and lace them in at the front
    for (let k = 0; k < PICKS_PER_LETTER; k++) b.m.moveCard(2 * PICKS_PER_LETTER + k, k);
    expect(b.m.chainText()).toBe('OAD');
    weaveAll(b);
    expect(readWoven(b.m.loom.uncut())).toBe('OAD');
  });
});

describe('C1 · the Jacquard head', () => {
  it('a needle at a hole stays and its hook is lifted; a needle meeting card is pushed back and its thread stays down', () => {
    const b = bench();
    b.m.addBlankCard();
    for (const k of [0, 5, 9, 15]) b.m.toggleHole(0, k);
    b.m.pick();
    // mid-pick, the griffe up: exactly the threads at the holes are lifted
    b.sim.runFor(b.m.loom.pickUs * 0.31);
    expect(b.m.loom.felt).not.toBeNull();
    const lifted = Array.from({ length: THREADS }, (_, k) => b.m.loom.lift(k) > 0.99);
    expect(lifted.map((x, k) => (x ? k : -1)).filter((k) => k >= 0)).toEqual([0, 5, 9, 15]);
    expect(b.m.loom.needles.count).toBe(1);
  });

  it('the cylinder turns a quarter at every pick, and a chain laced in a loop goes round again', () => {
    const b = bench();
    b.m.design.set(randomDesign(b, 4));
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 200_000 });
    b.m.setLoop(true);
    b.m.weave(10);
    b.sim.runUntilTrue(() => !b.m.loom.weaving && b.m.loom.toWeave === 0, { maxEvents: 200_000 });
    expect(b.m.loom.turn.target).toBe(10);
    expect(b.m.loom.cloth.map((p) => p.cardIndex)).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1]);
    expect(b.m.loom.passes).toBe(2);
  });
});

describe('C1 · the message: letters woven, the ribbon carried by hand', () => {
  it('the code round-trips what the loom can weave (capitals, no accents, nothing it has no letter for)', () => {
    const b = bench();
    const a = b.m.adapter;
    expect(a.decode(a.encode('Café au lait, 1806!'))).toBe('CAFE AU LAIT, 1806!');
    expect(a.decode(a.encode('Tab→here'))).toBe('TABHERE');
    expect(a.encode('A')[0].code).toBe('7E 09 09 09 7E');
  });

  it('auto-carry cuts the cards, weaves them, and your friend reads the ribbon', () => {
    const b = bench({ message: 'Meet me at noon.' });
    expect(b.m.adapter.decode(b.m.adapter.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(2), maxEvents: 5_000_000 });
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(b.message.sent).toBe(Array.from('Meet me at noon.').length);
    const steps = b.message.trail.filter((t) => t.station === 'c1').map((t) => t.step);
    expect(steps).toEqual(expect.arrayContaining(['encode', 'hold', 'carry', 'deliver', 'decode', 'understand']));
    expect(b.message.trail.find((t) => t.step === 'hold' && t.station === 'c1')?.by).toBe('machine');
    expect(b.m.adapter.does.send).toBe('none');
  });

  it('picks up mid-message: a few letters here, the rest later', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = bench({ thread });
    first.m.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.received.length >= 5, { maxTime: days(1), maxEvents: 5_000_000 });
    expect(first.message.sent).toBe(5);
    const second = bench({ thread });
    expect(second.courier.peek()).toBe('H');
    second.m.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.received.length >= 21, { maxTime: days(1), maxEvents: 5_000_000 });
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
    expect(weavable('Ça va?')).toBe('CA VA?');
  });
});

describe('C1 · mission: weave your friend’s name', () => {
  it('can be finished: cut the cards, weave, give the ribbon, weave again; the wall has the numbers', () => {
    const b = bench({ params: {} });
    const run = b.mission('ribbon');
    const name = b.message.text;
    expect(name).toBe('ADA');
    run.check();
    expect(run.state.complete).toBe(false);
    b.m.drawText(name);
    let laced = false;
    b.m.cutFromPaper(() => (laced = true));
    b.sim.runUntilTrue(() => laced, { maxEvents: 2_000_000 });
    run.check();
    expect(run.state.goals[0]).toBe(true);
    weaveAll(b);
    b.m.giveRibbon();
    b.sim.runFor(minutes(45));
    run.check();
    expect(run.state.goals[1]).toBe(true);
    weaveAll(b);
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/\d+ holes/);
    expect(wall).toMatch(/«ADA» 2 times/);
    expect(b.message.received).toBe('ADA');
  });
});
