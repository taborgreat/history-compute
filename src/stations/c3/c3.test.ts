/**
 * C3's Done-when list, headless:
 *  - counters match the true totals of the generated stack
 *  - sorting by a question drops each card in the right box
 * plus: the press's rule (a pin over a hole closes its cup's circuit), relays for combinations,
 * the 9,999 dial, the automatic feed, the 1906 panel, the adapter, auto-carry from mid-message,
 * the mission.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes } from '../../core/time';
import { PunchedCard } from '../../parts/punched-card';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { CENSUS_CARD, CITIES, question } from './card';
import { answerCode, holesFor } from './census';
import station from './index';
import { counterHub, holeHub } from './machine';
import { TELEGRAM_TEXT } from './missions';
import type { C3Model } from './model';

function bench(opts: { version?: string; message?: string; thread?: ThreadStore; params?: Record<string, unknown>; mission?: string } = {}) {
  const b = mountHeadless(station, { version: opts.version ?? 'v1', message: opts.message, thread: opts.thread, params: opts.params, mission: opts.mission });
  return Object.assign(b, { m: b.model as C3Model });
}

function runStack(b: ReturnType<typeof bench>) {
  b.m.run();
  b.sim.runUntilTrue(() => !b.m.running && b.m.phase === 'idle', { maxEvents: 5_000_000 });
}

describe('C3 · counters match the true totals of the generated stack', () => {
  it('500 generated people, punched and pressed one by one: every counter equals the true total', () => {
    const b = bench();
    expect(b.m.stack).toHaveLength(500);
    runStack(b);
    expect(b.m.pressed).toBe(500);
    const want = b.m.trueTotals();
    const got = b.m.tab.counters.map((c) => c.count);
    expect(got).toEqual(want);
    // the totals are not trivial: the counters cover everyone, and the relays' combinations count
    const male = b.m.people.filter((p) => p.sex === 'M').length;
    expect(got[0]).toBe(male);
    expect(got[0] + got[1]).toBe(500);
    const nativeNative = b.m.people.filter((p) => p.born === 'US' && p.father === 'US' && p.mother === 'US').length;
    expect(got[10]).toBe(nativeNative);
    expect(got[10]).toBeGreaterThan(100);
    const maleWorkingAge = b.m.people.filter((p) => p.sex === 'M' && p.age >= 20 && p.age <= 44).length;
    expect(got[23]).toBe(maleWorkingAge);
    // the bell rang once a card
    expect(b.m.tab.bells).toBe(500);
    // 80 cards a minute: 500 cards in 6 minutes 15 seconds
    expect(b.sim.now).toBeCloseTo(minutes(6.25), -4);
  });

  it('the automatic feed (v2) and the 1906 panel (v3) count the same people right too', () => {
    for (const v of ['v2', 'v3']) {
      const b = bench({ version: v });
      expect(b.m.feed).toBe('auto');
      runStack(b);
      expect(b.m.tab.counters.map((c) => c.count), v).toEqual(b.m.trueTotals());
      // 150 cards a minute: 500 cards in 3 minutes 20 seconds
      expect(b.sim.now, v).toBeCloseTo(minutes(500 / 150), -4);
    }
  });
});

describe('C3 · sorting by a question drops each card in the right box', () => {
  for (const qid of ['conjugal', 'age', 'race', 'district', 'tenure']) {
    it(`sorting on ${qid}: every card in the compartment for its answer, the rest on the pile`, () => {
      const b = bench();
      b.m.sortOn(qid);
      runStack(b);
      const q = question('census', qid)!;
      const people = new Map([...b.m.records.values()].filter((r) => r.person).map((r) => [r.card.id, r.person!]));
      let boxed = 0;
      b.m.tab.lids.forEach((lid, k) => {
        for (const c of lid.cards) {
          expect(answerCode(people.get(c.id)!, qid), `compartment ${k + 1}`).toBe(q.answers[k].code);
          boxed++;
        }
      });
      // a card with no answer to the question opened no lid and went on the pile
      for (const c of b.m.done) expect(answerCode(people.get(c.id)!, qid)).toBeNull();
      expect(boxed + b.m.done.length).toBe(500);
      expect(b.m.misfiled()).toHaveLength(0);
      expect(b.m.twoLids).toBe(0);
    });
  }

  it('telegram cards fall into the box for their city', () => {
    const b = bench({ params: { job: 'telegrams', telegrams: 200 } });
    expect(b.m.job).toBe('telegrams');
    runStack(b);
    const s = b.m.telegramStats();
    expect(s).toMatchObject({ total: 200, right: 200, wrong: 0 });
    b.m.tab.lids.slice(0, CITIES.length).forEach((lid, k) => expect(lid.label).toBe(CITIES[k].name));
  });
});

describe('C3 · the machine', () => {
  it('a pin over a hole closes its cup’s circuit; over card it is pressed back; an empty press counts everything', () => {
    const b = bench({ params: { blank: true } });
    const tab = b.m.tab;
    const card = new PunchedCard(CENSUS_CARD, 'test');
    const male = question('census', 'sex')!.answers[0].pos;
    card.punch(male[0], male[1]);
    tab.card = card;
    tab.pressDown(1000);
    b.sim.runFor(50_000);
    expect(tab.counters[0].count).toBe(1); // male
    expect(tab.counters[1].count).toBe(0); // female: the pin was pressed back by the card
    expect(tab.current).toBeGreaterThan(0.1);
    tab.pressUp(1000);
    b.sim.runFor(50_000);
    tab.card = null;
    tab.pressDown(1000);
    b.sim.runFor(50_000);
    expect(tab.counters[1].count).toBe(1);
    tab.pressUp(1000);
  });

  it('a combination needs every one of its holes: the relays’ contacts are in series', () => {
    const b = bench({ params: { blank: true } });
    const tab = b.m.tab;
    const born = question('census', 'born')!.answers[0].pos;
    const father = question('census', 'father')!.answers[0].pos;
    const mother = question('census', 'mother')!.answers[0].pos;
    const press = (holes: (readonly [number, number])[]) => {
      const c = new PunchedCard(CENSUS_CARD);
      for (const [r, cc] of holes) c.punch(r, cc);
      tab.card = c;
      tab.pressDown(1000);
      b.sim.runFor(60_000);
      tab.pressUp(1000);
      b.sim.runFor(60_000);
    };
    press([born, father]);
    expect(tab.counters[10].count).toBe(0); // native, native parents: mother missing
    press([born, father, mother]);
    expect(tab.counters[10].count).toBe(1);
    expect(tab.relays.length).toBeGreaterThan(3);
  });

  it('a dial counts to 9,999 and goes round', () => {
    const b = bench({ params: { blank: true } });
    const c = b.m.tab.counters[0];
    for (let i = 0; i < 10_001; i++) c.step();
    expect(c.count).toBe(1);
    expect(c.steps).toBe(10_001);
  });

  it('the 1906 panel: a wire from a place to a counter makes it count that place, and swapping boards changes the job', () => {
    const b = bench({ version: 'v3', params: { blank: true } });
    const tab = b.m.tab;
    const panel = tab.board.panel!;
    panel.clear();
    const widowed = question('census', 'conjugal')!.answers[2].pos;
    panel.connect(holeHub(widowed), counterHub(7));
    const c = new PunchedCard(CENSUS_CARD);
    c.punch(widowed[0], widowed[1]);
    tab.card = c;
    tab.pressDown(1000);
    b.sim.runFor(50_000);
    tab.pressUp(1000);
    b.sim.runFor(50_000);
    expect(tab.counters[7].count).toBe(1);
    expect(tab.counters[7].label).toBe('Widowed');
    b.m.insertPanel(b.m.panels[1]);
    expect(tab.counters[0].label).toBe(CITIES[0].name);
  });

  it('the punch clerk punches a census at the pantograph, about 500 cards in a working day; then the counters agree', () => {
    const b = bench({ params: { blank: true } });
    b.m.punchCensus(60);
    b.sim.runUntilTrue(() => b.m.stack.length === 60, { maxEvents: 2_000_000 });
    const perCard = b.sim.now / 60;
    expect(perCard / 1e6).toBeGreaterThan(40); // seconds a card
    expect((8 * 3600e6) / perCard).toBeGreaterThan(400); // cards in an 8-hour day
    expect((8 * 3600e6) / perCard).toBeLessThan(700);
    runStack(b);
    expect(b.m.tab.counters.map((c) => c.count)).toEqual(b.m.trueTotals());
  });

  it('a run comes to rest: no endless timetable of trains', () => {
    const b = bench({ message: 'SOS' });
    b.m.adapter.carry!();
    const n = b.sim.runToIdle(200_000);
    expect(n).toBeLessThan(200_000);
    expect(b.message.received).toBe('SOS');
  });

  it('the people’s cards carry exactly their answers', () => {
    const b = bench();
    for (const r of [...b.m.records.values()].slice(0, 50)) {
      const holes = holesFor(r.person!);
      expect(r.card.count).toBe(holes.length);
      for (const [row, col] of holes) expect(r.card.has(row, col)).toBe(true);
    }
  });
});

describe('C3 · the message: a telegram card, its city a hole, a clerk at the box, the mail train', () => {
  it('the code is the writing on the card: it round-trips everything', () => {
    const b = bench();
    const a = b.m.adapter;
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('Meet me at noon.');
  });

  it('auto-carry: written, punched, pressed, dropped in its city’s box, on the train, delivered', () => {
    const b = bench({ message: 'Meet me at noon.' });
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(2), maxEvents: 5_000_000 });
    expect(b.message.received).toBe('Meet me at noon.');
    const steps = b.message.trail.filter((t) => t.station === 'c3').map((t) => t.step);
    expect(steps).toEqual(expect.arrayContaining(['encode', 'hold', 'route', 'carry', 'deliver', 'decode', 'understand']));
    expect(b.message.trail.find((t) => t.step === 'route' && t.station === 'c3')?.by).toBe('person');
    expect(b.m.departures.some((d) => d.city.name === 'Baltimore')).toBe(true);
  });

  it('picks up mid-message on the automatic tabulator (v3) and in 1890 (v1)', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = bench({ thread, version: 'v3' });
    first.m.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.received.length >= 5, { maxTime: days(2), maxEvents: 5_000_000 });
    expect(first.message.received).toBe('WHAT ');
    const second = bench({ thread });
    expect(second.courier.peek()).toBe('H');
    second.m.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.received.length >= 21, { maxTime: days(2), maxEvents: 5_000_000 });
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });
});

describe('C3 · mission: sort 200 telegram cards before the trains leave', () => {
  it('can be finished: wire the box, run the stack; the wall has the numbers', () => {
    const b = bench({ mission: 'telegrams' });
    const run = b.mission();
    expect(b.message.text).toBe(TELEGRAM_TEXT);
    // the clerk writes and punches your telegram first
    b.sim.runUntilTrue(() => b.m.stack.length === 200, { maxTime: minutes(5), maxEvents: 2_000_000 });
    run.check();
    expect(run.state.goals[0]).toBe(false);
    b.m.sortOn('city');
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.run();
    b.sim.runUntilTrue(() => !b.m.running && b.m.phase === 'idle', { maxEvents: 5_000_000 });
    run.check();
    expect(run.state.goals[1]).toBe(true);
    expect(run.state.goals[2]).toBe(true);
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(1), maxEvents: 5_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/200 cards through the press/);
    expect(wall).toMatch(/200 of 200 in the right compartment/);
  });
});
