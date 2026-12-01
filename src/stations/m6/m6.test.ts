/**
 * M6's Done-when list, headless:
 *  - every printed copy is identical
 *  - time for 100 copies versus hand copying is shown
 * plus: type set letter by letter, backwards, justified to the measure; two
 * pulls a sheet; the token rate; the adapter; auto-carry from mid-message;
 * the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes, sec } from '../../core/time';
import { COPY_TIME, lineWidth, planLines, settable } from '../../parts/press/model';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { DEADLINE, NOTICE } from './missions';
import { LOCK_UP, mirror, SET_TIME, type M6Model } from './model';

const mount = (opts: Parameters<typeof mountHeadless>[1] = {}) => {
  const b = mountHeadless(station, opts);
  return Object.assign(b, { m: b.model as M6Model });
};

describe('M6 · setting type', () => {
  it('letter by letter at 1,000 ens an hour, every line justified to the measure', () => {
    const b = mount({ message: NOTICE });
    b.m.setAll();
    const chars = Array.from(NOTICE).length;
    b.sim.runFor(SET_TIME * chars + sec(1));
    const f = b.m.forme;
    expect(b.message.sent).toBe(chars);
    expect(f.lines.length).toBe(planLines(NOTICE, b.m.config.measure).length);
    // every line but the last of the paragraph is spread to exactly the measure
    for (const l of f.lines) expect(lineWidth(l)).toBeCloseTo(b.m.config.measure, 6);
    expect(f.text().join(' ')).toBe(settable(NOTICE));
    // the faces read backwards
    expect(mirror('pad')).toBe('bɒq');
  });

  it('one letter at a time with the space bar', () => {
    const b = mount({ message: 'Ink.' });
    b.m.setNext();
    b.sim.runFor(SET_TIME + sec(0.1));
    expect(b.message.sent).toBe(1);
    expect(b.m.stick.line.sorts.map((s) => s.ch)).toEqual(['I']);
  });

  it('what the case has no sort for is set as the nearest letter, or left out', () => {
    const b = mount();
    const a = b.model.adapter;
    expect(a.decode(a.encode('Café ☕ “ok”'))).toBe("Cafe  'ok'");
    expect(a.decode(a.encode(a.decode(a.encode('Café ☕'))))).toBe('Cafe ');
    // the code is the type's face: mirrored
    expect(a.encode('pd').map((u) => u.code).join('')).toBe('qb');
  });
});

describe('M6 · every printed copy is identical', () => {
  it('a hundred copies from one forme, letter for letter the same, two pulls each', () => {
    const b = mount({ message: NOTICE });
    b.model.adapter.carry!();
    b.sim.runFor(hours(3));
    const ps = b.m.press.printed;
    expect(ps.length).toBe(100);
    expect(b.m.identical()).toBe(true);
    for (const s of ps) expect(s.lines).toEqual(ps[0].lines);
    expect(ps[0].lines.join(' ')).toBe(settable(NOTICE));
    expect(b.m.press.pulls).toBe(200);
    // the Paper lens says so, copy by copy
    const copyRows = b.paper.rows.filter((r) => r.cells.step.startsWith('copy '));
    expect(copyRows.length).toBe(100);
    expect(copyRows.every((r) => r.cells.reads === 'the same as copy 1')).toBe(true);
  });

  it('the press runs at the token: 250 impressions an hour', () => {
    expect(COPY_TIME).toBe(sec(14.4));
    const b = mount({ message: 'Short notice.' });
    b.model.adapter.carry!();
    b.sim.runFor(hours(2));
    const j = b.m.job!;
    const perHour = (b.m.press.printed.length / (j.printedAt! - j.printStartedAt!)) * hours(1);
    expect(perHour).toBeCloseTo(250, 0);
  });
});

describe('M6 · time for 100 copies against hand copying', () => {
  it('the press’s time and the scribe’s time for the same notice', () => {
    const b = mount({ message: NOTICE });
    const letters = Array.from(settable(NOTICE)).filter((c) => c.trim()).length;
    // at 750 letters an hour, M3's pace
    expect(b.m.handTime(100)).toBe(minutes((100 * letters) / 12.5));
    expect(b.m.pressTime(100)).toBe(Array.from(NOTICE).length * SET_TIME + LOCK_UP + 100 * COPY_TIME);
    expect(b.m.handTime(100) / b.m.pressTime(100)).toBeGreaterThan(20);
    // and the run's own time agrees with the estimate
    b.model.adapter.carry!();
    b.sim.runFor(hours(3));
    const j = b.m.job!;
    expect(j.printedAt! - j.startedAt).toBeCloseTo(b.m.pressTime(100), -6);
  });
});

describe('M6 · the message', () => {
  it('every step a person does; nobody answers a notice', () => {
    const b = mount();
    const does = b.model.adapter.does;
    for (const s of ['write', 'encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand'] as const) expect(does[s]).toBe('person');
    expect(does.reply).toBe('none');
  });

  it('a boy brings a copy to your friend’s door', () => {
    const b = mount({ message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runFor(hours(4));
    expect(b.message.received).toBe('Meet me at noon.');
    expect(b.m.job!.doors).toBe(100);
    const steps = new Set(b.message.trail.filter((t) => t.station === 'm6').map((t) => t.step));
    for (const s of ['write', 'encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps.has(s as never), s).toBe(true);
  });

  it('auto-carry picks up mid-message on a second visit', () => {
    const thread = new ThreadStore(null);
    thread.write('Meet me at noon.');
    const first = mount({ thread });
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runFor(days(1));
    expect(first.message.sent).toBe(5);
    const second = mount({ thread });
    expect(second.courier.peek()).toBe('m');
    second.model.adapter.carry!();
    second.sim.runFor(days(1));
    expect(second.message.received).toBe('Meet me at noon.');
  });
});

describe('M6 · the mission', () => {
  it('a notice in every house by morning', () => {
    const b = mount();
    const run = b.mission('notice');
    run.check();
    expect(run.state.complete).toBe(false);
    b.m.setAll();
    b.sim.runFor(hours(1));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.printRun();
    b.sim.runFor(hours(1));
    b.m.deliver();
    b.sim.runFor(hours(2));
    run.check();
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(b.m.job!.deliveredAt!).toBeLessThan(DEADLINE);
    const wall = run.wallText('');
    expect(wall).toMatch(/every one the same/);
    expect(wall).toMatch(/100 copies would have taken \d+ d \d+ h|100 copies would have taken \d+ h/);
    expect(wall).toMatch(/cannot add/);
  });
});
