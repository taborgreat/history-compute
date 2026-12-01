/**
 * M1's Done-when list, headless:
 *  - The count on the bone matches the days passed
 *  - A second person can continue the count from the bone alone
 * plus: real effort per cut; the moon's synodic month; the adapter's tally
 * code; auto-carry (also from mid-message); the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { decodeTally, encodeTally, MOON_AGE_AT_START, nightfall, SYNODIC_MONTH } from './model';

function bench(params: Record<string, unknown> = {}) {
  return mountHeadless(station, { params });
}

describe('M1 · the count on the bone matches the days passed', () => {
  it('kept each night, the count equals the nightfalls passed, checked every few hours for twelve days', () => {
    const b = bench();
    const m = b.model;
    m.keepCount(true);
    for (let t = hours(1); t < days(12); t += hours(5)) {
      b.sim.runUntil(t);
      // between nightfall and the notch being cut (a few seconds) the count may be one behind
      const sinceNightfall = (t - nightfall(0)) % days(1);
      if (t > nightfall(0) && sinceNightfall < minutes(2)) continue;
      expect(m.bone.count, `at ${t / 3.6e9} h`).toBe(m.nights(t));
      expect(m.countMatches()).toBe(true);
    }
  });

  it('cut by your own hand: each night you press the blade, the count follows the days', () => {
    const b = bench();
    const m = b.model;
    for (let k = 0; k < 6; k++) {
      b.sim.runUntil(nightfall(k) + minutes(10));
      expect(m.countMatches()).toBe(false); // tonight's notch is due
      m.press(true);
      b.sim.runFor(sec(60));
      m.press(false);
      b.sim.runFor(sec(2));
      expect(m.bone.count).toBe(k + 1);
      expect(m.countMatches()).toBe(true);
    }
  });

  it('every notch takes real effort: 20 strokes of half a second; letting go early leaves it half cut', () => {
    const b = bench();
    const m = b.model;
    expect(m.config.strokesPerNotch).toBe(20);
    m.press(true);
    b.sim.runFor(sec(4));
    m.press(false);
    b.sim.runFor(sec(1));
    expect(m.bone.count).toBe(0);
    expect(m.bone.cutting).not.toBeNull();
    expect(m.bone.cutting!.depth).toBeGreaterThan(0.3);
    expect(m.bone.cutting!.depth).toBeLessThan(0.6);
    m.press(true);
    b.sim.runFor(sec(30));
    m.press(false);
    b.sim.runFor(sec(1));
    expect(m.bone.count).toBe(1);
    const n = m.bone.notches[0];
    expect(n.strokes).toBe(20);
    // holding on past a finished notch does not start another
    expect(m.bone.notches.length).toBe(1);
  });

  it('a notch cannot be uncut: one cut too many and the count is ahead for good', () => {
    const b = bench();
    const m = b.model;
    b.sim.runUntil(nightfall(0) + minutes(5));
    m.you.cutNotch(false, () => {});
    b.sim.runFor(minutes(1));
    m.you.cutNotch(false, () => {});
    b.sim.runFor(minutes(1));
    expect(m.bone.count).toBe(2);
    expect(m.nights()).toBe(1);
    expect(m.countMatches()).toBe(false);
  });

  it('the moon follows the synodic month: a thin crescent at the start, full about two weeks later', () => {
    const b = bench();
    const moon = b.model.moon;
    expect(SYNODIC_MONTH).toBeCloseTo(29.530589, 6);
    expect(moon.lit(0)).toBeLessThan(0.07);
    expect(moon.phaseName(0)).toBe('waxing crescent');
    const full = b.model.fullMoonAt;
    expect(full / days(1)).toBeCloseTo(SYNODIC_MONTH / 2 - MOON_AGE_AT_START, 6);
    expect(moon.lit(full)).toBeCloseTo(1, 6);
    expect(moon.phaseName(full)).toBe('full moon');
    expect(moon.lit(full + days(SYNODIC_MONTH / 2))).toBeLessThan(1e-6);
    // the night of the full moon is the 14th nightfall
    expect(b.model.fullMoonNight + 1).toBe(14);
  });
});

describe('M1 · a second person can continue the count from the bone alone', () => {
  it('handed the bone after five nights, they carry it on to the full moon, and it is right', () => {
    const b = bench();
    const m = b.model;
    m.keepCount(true);
    b.sim.runUntil(nightfall(4) + hours(2)); // five nights cut by you
    expect(m.bone.count).toBe(5);
    expect(m.handOver()).toBe(true);
    b.sim.runFor(sec(10));
    expect(m.holder).toBe('second');
    // all they know is what they counted on the bone
    expect(m.secondRead).toBe(5);
    b.sim.runUntil(nightfall(m.fullMoonNight) + hours(1));
    expect(m.secondDone).toBe(true);
    expect(m.bone.count).toBe(m.fullMoonNight + 1);
    expect(m.bone.count).toBe(m.nights());
    const by = m.bone.notches.map((n) => n.by);
    expect(by.filter((x) => x === 'you').length).toBe(5);
    expect(by.filter((x) => x === 'the second person').length).toBe(m.fullMoonNight + 1 - 5);
    // and they stop: nothing more is cut after the full moon
    b.sim.runFor(days(3));
    expect(m.bone.count).toBe(m.fullMoonNight + 1);
  });

  it('the bone is all they have: if tonight’s notch was missed before the hand-over, nobody can tell, and the count ends one short', () => {
    const b = bench();
    const m = b.model;
    m.keepCount(true);
    b.sim.runUntil(nightfall(3) + hours(1));
    m.keepCount(false);
    b.sim.runUntil(nightfall(4) + hours(1)); // night 5 comes, and you cut nothing
    expect(m.bone.count).toBe(4);
    expect(m.nights()).toBe(5);
    m.handOver();
    b.sim.runUntil(nightfall(m.fullMoonNight) + hours(1));
    expect(m.secondRead).toBe(4);
    expect(m.secondDone).toBe(true);
    expect(m.bone.count).toBe(m.fullMoonNight); // one short of the nights passed
    expect(m.countMatches()).toBe(false);
  });

  it('the second person’s notches are cut with their own blade', () => {
    const b = bench();
    const m = b.model;
    m.keepCount(true);
    b.sim.runUntil(nightfall(2) + hours(1));
    m.handOver();
    b.sim.runUntil(nightfall(5) + hours(1));
    expect(m.second.blade.strokes).toBeGreaterThan(0);
    expect(m.second.blade).not.toBe(m.you.blade);
    expect(m.bone.notches[m.bone.notches.length - 1].by).toBe('the second person');
  });
});

describe('M1 · the message, as a count', () => {
  it('the tally code: one mark per letter, a gap between words, nothing else; read back it stays the same', () => {
    const units = encodeTally('Meet me at noon.');
    expect(decodeTally(units)).toBe('|||| || || ||||');
    expect(decodeTally(encodeTally('|||| || || ||||'))).toBe('|||| || || ||||');
    expect(decodeTally(encodeTally('SOS'))).toBe('|||');
  });

  it('auto-carry cuts a notch per letter, hands the bone over, and the far end counts it: how many, never which', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.message.sent).toBe(Array.from('Meet me at noon.').length);
    expect(b.message.received).toBe('|||| || || ||||');
    const steps = b.message.trail.filter((t) => t.station === 'm1').map((t) => t.step);
    for (const s of ['encode', 'hold', 'carry', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    expect(b.message.trail.every((t) => t.station !== 'm1' || t.by === 'person')).toBe(true);
    expect(b.model.bone.notches.every((n) => n.strokes === b.model.config.strokesPerNotch)).toBe(true);
  });

  it('picks up mid-message on a second visit, on a fresh bone', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { thread });
    a.model.adapter.carry!({ maxChars: 3 });
    a.sim.runToIdle();
    expect(thread.current!.sent).toBe(3);
    expect(thread.current!.received).toBe('|||');
    const b = mountHeadless(station, { thread });
    expect(b.courier.peek()).toBe('T');
    b.model.adapter.carry!({ maxChars: 7 });
    b.sim.runToIdle();
    expect(thread.current!.sent).toBe(10);
    expect(thread.current!.received).toBe('||| | ||||'); // a second bone: counted as its own group
  });

  it('carrying the message sets the day count aside on its own bone', () => {
    const b = mountHeadless(station, { message: 'SOS' });
    b.model.keepCount(true);
    b.sim.runUntil(nightfall(1) + hours(1));
    expect(b.model.bone.count).toBe(2);
    b.model.adapter.carry!();
    b.sim.runUntil(nightfall(1) + hours(3));
    expect(b.model.spare?.count).toBe(2);
    expect(b.model.bone.count).toBe(3);
    expect(b.message.received).toBe('|||');
  });
});

describe('M1 · mission', () => {
  it('count to the full moon: three nights by you, handed over right, finished from the bone alone', () => {
    const b = mountHeadless(station);
    const run = b.mission('full-moon');
    run.check();
    expect(run.state.complete).toBe(false);
    const m = b.model;
    for (let k = 0; k < 4; k++) {
      b.sim.runUntil(nightfall(k) + minutes(30));
      m.press(true);
      b.sim.runFor(sec(40));
      m.press(false);
    }
    b.sim.runFor(hours(1));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    m.handOver();
    b.sim.runFor(sec(10));
    run.check();
    expect(run.state.goals[1]).toBe(true);
    b.sim.runUntil(nightfall(m.fullMoonNight) + hours(2));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/14 notches: 4 cut by you, 10 by the second person/);
    expect(wall).toMatch(/how many, never of what/);
  });
});
