/**
 * M4's Done-when list, headless:
 *  - the computed Easter date matches the real one for a chosen year
 *    (checked against published tables of Julian Easter dates and Paschal moons)
 *  - the water clock marks the hours and drifts in a way you can see
 * plus: the adapter round-trips text through the written code; auto-carry
 * picks up mid-message; every step is a person's; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { days, hours, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { inEighth } from './clock';
import { computusSteps, easter, meeusJulianEaster, paschalTermByEpact, paschalTermByTable, plainDate, romanDate, PASCHAL_TERMS } from './computus';
import type { M4Model } from './model';
import station from './index';
import { emptyTime, holeArea, holeFor, levelAt, VESSELS } from './waterclock';

const mount = (opts: Parameters<typeof mountHeadless>[1] = {}) => {
  const b = mountHeadless(station, opts);
  // keep the harness object (its message getter follows the thread), add the typed model
  return Object.assign(b, { m: b.model as M4Model });
};

const ymd = (month: number, day: number) => ({ month, day });

/** Julian date → Gregorian, by Julian Day Number. */
function julianToGregorian(y: number, m: number, d: number): { y: number; m: number; d: number } {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  const jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
  // JDN → Gregorian (Fliegel and Van Flandern)
  let l = jdn + 68569;
  const n = Math.floor((4 * l) / 146097);
  l = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l + 1)) / 1461001);
  l = l - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l) / 2447);
  const day = l - Math.floor((2447 * j) / 80);
  l = Math.floor(j / 11);
  return { y: 100 * (n - 49) + i + l, m: j + 2 - 12 * l, d: day };
}

describe('M4 · the computed Easter date matches the real one', () => {
  it('the nineteen Paschal moons match the published Julian table, by the epact and by the table', () => {
    // "Date of Easter", Wikipedia: Julian paschal full moons by golden number 1–19
    const published = [ymd(4, 5), ymd(3, 25), ymd(4, 13), ymd(4, 2), ymd(3, 22), ymd(4, 10), ymd(3, 30), ymd(4, 18), ymd(4, 7), ymd(3, 27), ymd(4, 15), ymd(4, 4), ymd(3, 24), ymd(4, 12), ymd(4, 1), ymd(3, 21), ymd(4, 9), ymd(3, 29), ymd(4, 17)];
    expect(PASCHAL_TERMS).toEqual(published);
    // years 722–740 are golden numbers 1–19
    for (let g = 1; g <= 19; g++) {
      expect(paschalTermByEpact(721 + g), `golden number ${g}`).toEqual(published[g - 1]);
      expect(paschalTermByTable(721 + g)).toEqual(published[g - 1]);
    }
  });

  it('Orthodox (Julian) Easter 2016–2030 as published, given in the Gregorian calendar', () => {
    // "List of dates for Easter", Wikipedia: Eastern Easter in Gregorian dates
    const published: [number, number, number][] = [
      [2016, 5, 1], [2017, 4, 16], [2018, 4, 8], [2019, 4, 28], [2020, 4, 19], [2021, 5, 2], [2022, 4, 24], [2023, 4, 16],
      [2024, 5, 5], [2025, 4, 20], [2026, 4, 12], [2027, 5, 2], [2028, 4, 16], [2029, 4, 8], [2030, 4, 28],
    ];
    for (const [y, m, d] of published) {
      const e = easter(y).easter;
      const g = julianToGregorian(y, e.month, e.day);
      expect(`${g.y}-${g.m}-${g.d}`, `Easter ${y}`).toBe(`${y}-${m}-${d}`);
    }
  });

  it('the Julian dates given in "Date of Easter" (Meeus) and its 1573 example', () => {
    const given: [number, number, number][] = [
      [2008, 4, 14], [2009, 4, 6], [2010, 3, 22], [2011, 4, 11], [2016, 4, 18], [2026, 3, 30], [2027, 4, 19],
      [1573, 3, 22], // the worked example: Easter Sunday 22 March
    ];
    for (const [y, m, d] of given) expect(easter(y).easter, `Easter ${y}`).toEqual(ymd(m, d));
  });

  it('dates fixed by medieval events agree', () => {
    // Bede died on Ascension Day, 26 May 735 (Cuthbert's letter on his death): Easter 39 days before
    expect(easter(735).easter).toEqual(ymd(4, 17));
    // Halley's comet, 1066: seen after Easter, 16 April (Anglo-Saxon Chronicle)
    expect(easter(1066).easter).toEqual(ymd(4, 16));
    // the Sicilian Vespers broke out on Easter Monday, 30 March 1282
    expect(easter(1282).easter).toEqual(ymd(3, 29));
    // Corpus Christi (Easter + 60) fell on 13 June 1381, when the rebels entered London
    expect(easter(1381).easter).toEqual(ymd(4, 14));
  });

  it("Bede's rules agree with Meeus's algorithm for every year of Dionysius's and Bede's tables, 532–1582", () => {
    for (let y = 532; y <= 1582; y++) expect(easter(y).easter, `${y}`).toEqual(meeusJulianEaster(y));
  });

  it('Easter always falls on a Sunday between luna XV and XXI, 22 March to 25 April', () => {
    for (let y = 532; y <= 1595; y++) {
      const r = easter(y);
      expect(r.lunaOnEaster).toBeGreaterThanOrEqual(15);
      expect(r.lunaOnEaster).toBeLessThanOrEqual(21);
      const n = r.easter.month === 3 ? r.easter.day : 31 + r.easter.day;
      expect(n).toBeGreaterThanOrEqual(22);
      expect(n).toBeLessThanOrEqual(56);
    }
  });

  it('the computist works it out step by step on the bench, and the Paper lens is his working', () => {
    const b = mount();
    b.m.configure({ year: 726 });
    b.m.compute();
    b.sim.runFor(minutes(10));
    const r = b.m.computist.result!;
    expect(r.year).toBe(726);
    expect(plainDate(r.easter)).toBe('24 March');
    expect(romanDate(r.easter)).toBe('VIIII kal. Apr.');
    const rows = b.paper.rows.map((x) => x.cells);
    const steps = computusSteps(726);
    for (const s of steps) expect(rows.some((c) => c.what === s.label && c.result === s.result), s.label).toBe(true);
    expect(rows.find((c) => c.what === 'Year of the 19-year cycle')?.result).toBe('5');
    expect(rows.find((c) => c.what.startsWith('Epact'))?.result).toBe('14');
    expect(rows.find((c) => c.what.startsWith('Concurrent'))?.result).toBe('1 (Sunday)');
    // the last number set out on the counting board was the concurrent
    expect(b.m.board.value()).toBe(1);
    expect(b.m.board.reduced).toBe(true);
    b.dispose();
  });

  it('by the table gives the same date as by the rules, faster', () => {
    for (const year of [726, 1066, 1282]) {
      const a = mount({ params: { method: 'rule' } });
      a.m.compute(year);
      a.sim.runFor(minutes(10));
      const t = mount({ params: { method: 'table' } });
      t.m.compute(year);
      t.sim.runFor(minutes(10));
      expect(t.m.computist.result!.easter).toEqual(a.m.computist.result!.easter);
      expect(t.m.computist.done[0].took).toBeLessThan(a.m.computist.done[0].took);
    }
  });
});

describe('M4 · the water clock marks the hours and drifts in a way you can see', () => {
  it('Torricelli: the level falls fastest when the pot is full', () => {
    const v = VESSELS.straight;
    const a = holeArea(holeFor(v, 15 * 3600));
    expect(emptyTime(v, a) / 3600).toBeCloseTo(15, 3);
    const drops = [0, 1, 2, 3, 4, 5].map((k) => levelAt(v, a, v.fill, k * 3600) - levelAt(v, a, v.fill, (k + 1) * 3600));
    for (let i = 1; i < drops.length; i++) expect(drops[i]).toBeLessThan(drops[i - 1]);
  });

  it('even marks: every mark is passed, but the hours drift, short at first and long at the end', () => {
    const b = mount();
    b.sim.runFor(days(1));
    const c = b.m.clock;
    const night0 = c.passings.filter((p) => p.night === 0);
    expect(night0.map((p) => p.k)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const filled = night0[0].t - c.markSeconds(1) * 1e6;
    const spans = night0.map((p, i) => p.t - (i ? night0[i - 1].t : filled));
    // the clock's first "hour" is about half a true night-hour; its last is more than three
    const hour = hours(c.night.hour);
    expect(spans[0] / hour).toBeLessThan(0.55);
    expect(spans[11] / hour).toBeGreaterThan(3);
    for (let i = 2; i < spans.length; i++) expect(spans[i]).toBeGreaterThan(spans[i - 1]);
    // the drift is there to see: the eighth mark comes in the sixth hour of the night
    expect(night0[7].hour).toBeGreaterThan(4.9);
    expect(night0[7].hour).toBeLessThan(5.2);
    // ...on the Paper lens, row by row, and on the Wire lens, mark by mark
    expect(b.paper.rows.filter((r) => r.cells.what.startsWith('Water clock: mark')).length).toBe(12);
    expect(b.paper.rows.find((r) => r.cells.what === 'Water clock: mark 8')?.cells.result).toMatch(/early/);
    const level = b.wire.tracks.find((t) => t.def.id === 'level')!;
    expect(level.marks.filter((m) => m.text.startsWith('mark')).length).toBe(12);
    expect(b.wire.tracks.find((t) => t.def.id === 'hours')!.marks.length).toBe(12);
    b.dispose();
  });

  it('marks set by the sundial keep the hours: each within a few minutes of the true hour', () => {
    const b = mount({ params: { marks: 'sundial' } });
    b.sim.runFor(days(1));
    const night0 = b.m.clock.passings.filter((p) => p.night === 0);
    expect(night0.length).toBe(12);
    for (const p of night0) expect(Math.abs(p.hour - p.k) * b.m.clock.night.hour * 60, `mark ${p.k}`).toBeLessThan(6);
    b.dispose();
  });

  it('a pot wider at the top drifts less than a straight one', () => {
    const s = mount();
    const t = mount({ params: { vessel: 'tapered' } });
    s.sim.runFor(days(1));
    t.sim.runFor(days(1));
    const err = (b: ReturnType<typeof mount>) => b.m.clock.passings.filter((p) => p.night === 0 && p.k < 12).reduce((m, p) => Math.max(m, Math.abs(p.hour - p.k)), 0);
    expect(err(t)).toBeLessThan(err(s) / 2);
  });

  it('the alarm at the even eighth mark wakes the brothers too early; at the tenth, in the eighth hour', () => {
    const early = mount();
    early.sim.runFor(days(1));
    expect(early.m.clock.risings[0].hour).toBeLessThan(6);
    expect(early.m.clock.roseInEighth).toBe(false);
    const right = mount({ params: { alarm: 10 } });
    right.sim.runFor(days(1));
    expect(inEighth(right.m.clock.risings[0].hour)).toBe(true);
    // and the night goes on: the pot is filled again the next evening
    right.sim.runFor(days(1));
    expect(right.m.clock.risings.length).toBe(2);
  });
});

describe('M4 · the message, by hand', () => {
  it('every step is done by a person', () => {
    const b = mount({ message: 'x' });
    for (const s of STEPS) expect(b.model.adapter.does[s]).toBe('person');
  });

  it('the written code round-trips: numbers in Roman numerals, read back as numbers', () => {
    const b = mount();
    const a = b.model.adapter;
    const units = a.encode('Easter 726, at Jarrow.');
    expect(units.map((u) => u.code).join('')).toBe('Easter DCCXXVI, at Jarrow.');
    expect(a.decode(units)).toBe('Easter 726, at Jarrow.');
    expect(a.decode(a.encode('Café ☕ 1066'))).toBe('Cafe  1066');
  });

  it('Bede writes it at a scribe’s pace and a messenger walks it to Lindisfarne', () => {
    const b = mount({ message: 'Easter is the 24th of March.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(10) });
    expect(b.message.received).toBe('Easter is the 24th of March.');
    const L = b.m.letter;
    // 23 letters (the spaces cost nothing) at 750 an hour: under two minutes of writing
    expect((L.finishedAt! - L.startedAt!) / 6e7).toBeCloseTo(23 / 12.5, 2);
    // on foot, 90 km, setting out in the morning: two nights on the road
    expect((L.journey!.arrivesAt - L.journey!.departsAt) / 8.64e10).toBeGreaterThan(2);
    const trail = b.message.trail.filter((t) => t.station === 'm4');
    for (const s of ['write', 'encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(trail.some((t) => t.step === s && t.by === 'person'), s).toBe(true);
  });

  it('auto-carry picks up mid-message on a second visit', () => {
    const thread = new ThreadStore(null);
    thread.write('Meet me at noon.');
    const first = mount({ thread });
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runFor(days(4));
    expect(first.message.sent).toBe(5);
    const second = mount({ thread });
    expect(second.courier.peek()).toBe('m');
    second.model.adapter.carry!();
    second.sim.runFor(days(4));
    expect(second.message.sent).toBe(Array.from('Meet me at noon.').length);
    expect(second.message.received).toBe('Meet me at noon.');
  });
});

describe('M4 · the mission', () => {
  it('the letter from Lindisfarne is answered, and the brothers rise in the eighth hour', () => {
    const b = mount();
    const run = b.mission('easter-letter');
    run.check();
    expect(run.state.complete).toBe(false);
    expect(b.message.text).toMatch(/Easter falls next year/);
    // as the learner would: work it out, answer and send, and move the alarm to the tenth mark
    b.m.compute();
    b.sim.runFor(minutes(8));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.answer();
    b.m.sendLetter();
    b.m.configure({ alarm: 10 });
    b.sim.runFor(days(4));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    expect(b.message.text).toMatch(/24 March/);
    expect(b.message.received).toMatch(/24 March/);
    const wall = run.wallText('');
    expect(wall).toMatch(/24 March/);
    expect(wall).toMatch(/days on foot/);
    expect(wall).toMatch(/first "hour" lasted \d+ minutes/);
  });

  it('auto-carry answers the question the way the house would: work it out, write, send', () => {
    const b = mount();
    b.mission('easter-letter');
    b.model.adapter.carry!();
    b.sim.runFor(days(4));
    expect(b.m.answerDelivered).toBe(true);
    expect(b.m.computist.done[0].year).toBe(726);
  });
});
