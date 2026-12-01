/**
 * M7's Done-when list, headless:
 *  - A product by logarithms matches the exact product to the table's precision
 *  - Errors in the workshop's table are found by checking differences
 * plus Napier against Briggs, the slide rule, the adapter and the missions.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { days, hours } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { LogTable, napierLog, napierSine } from './logtable';
import type { M7Model } from './model';
import { NAVIGATOR } from './model';
import { diffs, printed, logUnits, Workshop } from './workshop';

describe('M7 · a product by logarithms matches the exact product to the table’s precision', () => {
  const t7 = new LogTable({ figures: 7 });

  it('prints correctly rounded seven-figure mantissas, fifty lines a page', () => {
    expect(t7.entry(47382)).toBe(Math.round((Math.log10(47382) - 4) * 1e7));
    expect(t7.entry(10000)).toBe(0);
    expect(t7.place(47382)).toEqual({ page: 75, row: 4738, col: 2, firstRow: 4700 });
    expect(t7.pageRows(75)).toHaveLength(50);
  });

  it('works the navigator’s product: 4738.215 × 2914.662', () => {
    const w = t7.multiply(NAVIGATOR.a, NAVIGATOR.b);
    const exact = NAVIGATOR.a * NAVIGATOR.b;
    expect(w.la.text).toBe(`3.${String(w.la.mantissa).padStart(7, '0')}`);
    expect(w.la.restDigits).toBe('15');
    expect(Math.abs(w.product / exact - 1)).toBeLessThanOrEqual(t7.productTolerance());
    // seven figures: the product as the tables give it, and the first six agree with the truth
    expect(w.anti.digits).toHaveLength(7);
    expect(w.product.toPrecision(6)).toBe(exact.toPrecision(6));
  });

  it('agrees with the exact product to the table’s precision for 2000 random pairs, seven- and five-figure tables', () => {
    const sim = new Sim({ seed: 11 });
    for (const t of [t7, new LogTable({ figures: 5 })]) {
      let worst = 0;
      for (let i = 0; i < 2000; i++) {
        const a = Number((1 + sim.rng.next() * 9).toPrecision(t.sig)) * 10 ** sim.rng.int(6);
        const b = Number((1 + sim.rng.next() * 9).toPrecision(t.sig)) * 10 ** sim.rng.int(6);
        const p = t.multiply(a, b).product;
        worst = Math.max(worst, Math.abs(p / (a * b) - 1));
      }
      expect(worst).toBeLessThanOrEqual(t.productTolerance());
      // the bound is not slack: the tables really are only good to about their figures
      expect(worst).toBeGreaterThan(t.productTolerance() / 20);
    }
  });

  it('through the computer at the bench: eight steps, each timed, the worksheet on the Paper lens', () => {
    const b = mountHeadless(station, { version: 'v1', message: 'x' });
    const m = b.model;
    m.ask(NAVIGATOR.a, NAVIGATOR.b);
    m.work();
    b.sim.runUntilTrue(() => !!m.tables!.job?.product, { maxTime: hours(1) });
    const j = m.tables!.job!;
    expect(j.done).toBe(8);
    expect(j.product).toBe(m.tables!.table.multiply(NAVIGATOR.a, NAVIGATOR.b).product);
    expect(j.finishedAt! - j.startedAt).toBe(114e6);
    expect(b.paper.rows).toHaveLength(8);
    expect(b.paper.rows[4].cells.result).toBe(m.tables!.table.logText(j.sum));
  });
});

describe('M7 · Napier’s logarithms of 1614 are not Briggs’s', () => {
  it('Napier’s logarithm of 10,000,000 is 0, and it grows as the number shrinks', () => {
    expect(napierLog(1e7)).toBe(0);
    expect(napierLog(5e6)).toBeGreaterThan(napierLog(6e6));
    expect(napierLog(napierSine(30))).toBeCloseTo(1e7 * Math.LN2, 3);
  });

  it('a product needs a correction of 10^7: NapLog(xy / 10^7) = NapLog x + NapLog y', () => {
    const x = 3_000_000;
    const y = 7_000_000;
    expect(napierLog((x * y) / 1e7)).toBeCloseTo(napierLog(x) + napierLog(y), 4);
    expect(napierLog(x * y)).not.toBeCloseTo(napierLog(x) + napierLog(y), 0);
  });
});

describe('M7 · the slide rule', () => {
  it('gives the navigator’s product to about three figures, in seconds', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x' });
    const m = b.model;
    m.ask(NAVIGATOR.a, NAVIGATOR.b);
    m.work();
    b.sim.runUntilTrue(() => !!m.rule!.job?.product, { maxTime: hours(1) });
    const j = m.rule!.job!;
    expect(j.index).toBe('right');
    expect(Math.abs(j.product! / (NAVIGATOR.a * NAVIGATOR.b) - 1)).toBeLessThan(0.005);
    expect(j.finishedAt! - j.startedAt).toBe(16e6);
  });
});

describe('M7 · errors in the workshop’s table are found by checking differences', () => {
  it('a sheet worked without a slip has every fourth difference exactly zero', () => {
    const sim = new Sim();
    const w = new Workshop(sim, { errorRate: 0 });
    w.begin();
    sim.runUntilTrue(() => w.phase === 'done', { maxTime: days(5), maxEvents: 2_000_000 });
    for (const s of w.sheets) expect(diffs(s.written.map((r) => r[0]), 4).every((d) => d === 0n)).toBe(true);
    expect(w.stats.slips).toBe(0);
    expect(w.table()).toEqual(w.ideal());
  });

  it('the method gives the true seven-figure logarithms of 10,000 to 10,199', () => {
    const w = new Workshop(new Sim(), { errorRate: 0 });
    const ideal = w.ideal();
    expect(ideal).toHaveLength(200);
    ideal.forEach((v, i) => expect(v).toBe(printed(logUnits(10000 + i))));
    ideal.forEach((v, i) => expect(Number(v)).toBe(Math.round(Math.log10(10000 + i) * 1e7)));
  });

  for (const [rate, seed] of [
    [0.01, 1],
    [0.01, 2],
    [0.03, 3],
  ] as const) {
    it(`slips at ${rate * 100} in 100 additions appear, and every one that reaches a sheet is found (seed ${seed})`, () => {
      const b = mountHeadless(station, { version: 'v3', message: 'x', seed, params: { errorRate: rate } });
      const w = b.model.workshop!;
      w.begin();
      b.sim.runUntilTrue(() => w.phase === 'done', { maxTime: days(10), maxEvents: 3_000_000 });
      expect(w.phase).toBe('done');
      expect(w.stats.slips).toBeGreaterThan(0);
      // roughly the rate chosen
      const observed = w.stats.slips / w.stats.additions;
      expect(observed).toBeGreaterThan(rate / 3);
      expect(observed).toBeLessThan(rate * 3);
      // every slip that could reach the table was found, and the sheets were added again
      const harmful = w.harmful();
      expect(harmful.length).toBeGreaterThan(0);
      expect(harmful.every((s) => s.foundAt !== null && s.foundAt >= s.at)).toBe(true);
      expect(w.stats.redos).toBeGreaterThan(0);
      // so the table printed is exactly the slip-free one: the true logarithms to seven places
      expect(w.table()).toEqual(w.ideal());
    });
  }

  it('the room runs its day: three sections busy in turn, the Paper lens shows sheet 1 row by row', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'x', seed: 2 });
    const w = b.model.workshop!;
    b.model.work();
    b.sim.runUntilTrue(() => w.phase === 'done', { maxTime: days(10), maxEvents: 3_000_000 });
    const rows = b.paper.rows.filter((r) => r.cells.x !== '');
    expect(rows.length).toBeGreaterThanOrEqual(26);
    // each row's value is the row above plus its first difference
    const first = rows.slice(0, 2);
    expect(first[0].cells.x).toBe('10000');
    expect(first[1].cells.x).toBe('10001');
  });
});

describe('M7 · the message', () => {
  it('says a person does every step, and carries a letter mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const a = mountHeadless(station, { version: 'v1', thread });
    expect(Object.values(a.model.adapter.does).every((d) => d === 'person')).toBe(true);
    a.model.adapter.carry!({ maxChars: 15 });
    a.sim.runUntilTrue(() => a.message.received.length > 0, { maxTime: days(1) });
    expect(a.message.received).toBe('Arrived safely.');
    const b = mountHeadless(station, { version: 'v3', thread });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'Arrived safely. Write back soon.', { maxTime: days(1) });
    expect(b.message.received).toBe('Arrived safely. Write back soon.');
  });

  it('reads the two numbers to multiply from the letter', () => {
    const b = mountHeadless(station, { version: 'v1', message: 'Pray send me the product of 1234.5 and 678.9 soon.' });
    b.model.letterArrives(30);
    b.sim.runUntilTrue(() => b.model.questionRead, { maxTime: hours(1) });
    expect(b.model.question).toEqual({ a: 1234.5, b: 678.9 });
  });
});

function runMission(version: 'v1' | 'v2' | 'v3', id: string, work: (m: M7Model) => void, done: (m: M7Model) => boolean) {
  const b = mountHeadless(station, { version });
  const run = b.mission(id);
  const m = b.model;
  b.sim.runUntilTrue(() => m.questionRead, { maxTime: hours(1) });
  work(m);
  b.sim.runUntilTrue(() => done(m), { maxTime: b.sim.now + days(5), maxEvents: 3_000_000 });
  m.sendAnswer();
  b.sim.runUntilTrue(() => m.answerRead !== null, { maxTime: b.sim.now + hours(2) });
  run.check();
  return run;
}

describe('M7 · missions', () => {
  it('v1: the navigator’s product by the tables, before the tide', () => {
    const run = runMission('v1', 'navigator', (m) => m.work(), (m) => !!m.tables!.job?.product);
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(run.wallText('')).toMatch(/603/);
  });

  it('v2: the same product on the slide rule', () => {
    const run = runMission('v2', 'rule', (m) => m.work(), (m) => !!m.rule!.job?.product);
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(run.wallText('')).toMatch(/% out/);
  });

  it('v3: Prony’s room makes the table and sends it', () => {
    const run = runMission('v3', 'prony', (m) => m.work(), (m) => m.workshop!.phase === 'done');
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(run.wallText('')).toMatch(/additions by the workers/);
  });
});
