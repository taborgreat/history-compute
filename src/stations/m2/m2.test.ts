/**
 * M2's Done-when list, headless:
 *  - A tablet's signs read back as the message written
 *  - The envelope's outside matches the tokens inside
 * plus: the sign set is real and round-trips; the messenger takes travelTime;
 * auto-carry (also from mid-message); breaking early; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { decodeCuneiform, encodeCuneiform, SIGNS, writeText } from '../../codes/cuneiform';
import { travelTime } from '../../core/carry';
import { days, hours, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { LETTER } from './missions';
import { ROUTE } from './model';

describe('M2 · a tablet’s signs read back as the message written', () => {
  it('"Ten sheep owed": the real signs 10 · UDU · UR5.RA, pressed wedge by wedge, read back at Ur', () => {
    const b = mountHeadless(station, { version: 'v3', message: LETTER });
    const m = b.model;
    expect(m.signPlan.map((s) => s.use.value)).toEqual(['10', 'UDU', 'UR5', 'RA']);
    expect(m.signPlan.map((s) => s.use.sign.glyph).join('')).toBe('\u{1230B}\u{121FB}\u{1212F}\u{1228F}');
    m.adapter.carry!();
    b.sim.runToIdle();
    expect(m.tablet!.translit()).toBe('10 UDU UR5.RA');
    expect(m.tablet!.readBack()).toBe('ten sheep owed');
    expect(m.readAtFarEnd).toBe('ten sheep owed');
    expect(b.message.received).toBe('ten sheep owed');
    expect(b.message.sent).toBe(Array.from(LETTER).length);
  });

  it('pressed by your own hand: one wedge per press, each sign its own wedges', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'ten sheep' });
    const m = b.model;
    const wedges = m.signPlan.reduce((n, s) => n + s.use.sign.wedges, 0);
    expect(wedges).toBe(SIGNS.U.wedges + SIGNS.LU.wedges);
    for (let i = 0; i < wedges; i++) {
      expect(m.work()).toBe(true);
      b.sim.runFor(m.config.wedgeTime + 1);
    }
    expect(m.phase).toBe('encoded');
    expect(m.tablet!.wedgesPressed).toBe(wedges);
    expect(m.tablet!.readBack()).toBe('ten sheep');
  });

  it('any message can be written: word signs where there are some, syllables by sound for the rest', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'Arrived safely. Write back soon.' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.model.tablet!.translit()).toBe('a-ri-wi-id sa-pí-li ri-it ba-ak su-un');
    expect(b.message.received).toBe('ariwid sapili rit bak sun');
    // read back, it re-encodes to the same signs
    const units = encodeCuneiform(b.message.received);
    expect(decodeCuneiform(units)).toBe(b.message.received);
  });

  it('wet clay takes a wedge; six hours later it has stiffened and takes no more', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'ten sheep owed' });
    const m = b.model;
    expect(m.tablet!.state()).toBe('wet');
    b.sim.runFor(hours(6) + sec(1));
    expect(m.tablet!.state()).toBe('leather-hard');
    expect(m.work()).toBe(false);
    b.sim.runFor(days(2));
    expect(m.tablet!.state()).toBe('dry');
  });

  it('numbers: tens and ones, and above 59 the place-value way with no zero', () => {
    const w = (t: string) => writeText(t)[0].word!;
    expect(w('ten').translit).toBe('10');
    expect(w('ten').signs.map((s) => s.sign.name)).toEqual(['U']);
    expect(w('23').signs.map((s) => s.sign.name)).toEqual(['2(U)', '3(DIŠ)']);
    expect(w('75').translit).toBe('1,15');
    expect(w('75').reading).toBe('seventy-five');
    expect(w('60').reading).toBe('one'); // no zero: 60 looks like 1
  });
});

describe('M2 · the envelope’s outside matches the tokens inside', () => {
  it('v2: each token pressed outside before it goes in; broken open at Ur, they match', () => {
    const b = mountHeadless(station, { version: 'v2', message: LETTER });
    const m = b.model;
    expect(m.tokenPlan).toEqual(Array(10).fill('sheep'));
    m.adapter.carry!();
    b.sim.runToIdle();
    const env = m.envelope;
    expect(env.outsideTokens).toEqual(Array(10).fill('sheep'));
    expect(env.tokens).toEqual(Array(10).fill('sheep'));
    expect(env.outsideMatchesInside()).toBe(true);
    expect(m.outsideRead).toBe('ten sheep');
    expect(m.checked).toBe(true);
    expect(m.readAtFarEnd).toBe('ten sheep');
    // tokens say how many of what, but not "owed": that is lost
    expect(b.message.received).toBe('ten sheep');
  });

  it('v2: several goods, pressed and enclosed in order, still match', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'three sheep and two jars of oil and four measures of grain' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.model.envelope.outsideMatchesInside()).toBe(true);
    expect(b.message.received).toBe('three sheep two jars of oil four measures of grain');
  });

  it('v1: the outside is bare (a seal only): the count can only be checked by breaking it', () => {
    const b = mountHeadless(station, { version: 'v1', message: LETTER });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.model.phase === 'on the road', { maxTime: days(1) });
    expect(b.model.envelope.outsideTokens.length).toBe(0);
    expect(b.model.envelope.outside.map((o) => o.kind)).toEqual(['seal']);
    b.sim.runToIdle();
    expect(b.model.readAtFarEnd).toBe('ten sheep');
  });

  it('a message with no goods in it cannot be made into tokens', () => {
    const b = mountHeadless(station, { version: 'v1', message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.model.tokenPlan.length).toBe(0);
    expect(b.message.sent).toBe(Array.from('Meet me at noon.').length);
    expect(b.message.received).toBe('');
    expect(b.message.trail.some((t) => t.station === 'm2' && t.step === 'encode')).toBe(true);
  });
});

describe('M2 · the road', () => {
  it('a messenger on foot takes travelTime(60 km): two days, sleeping on the road; a donkey is slower', () => {
    const b = mountHeadless(station, { version: 'v3', message: LETTER });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const j = b.model.journey!;
    expect(j.km).toBe(ROUTE.km);
    expect(j.arrivesAt - j.departsAt).toBe(travelTime(60, 'foot'));
    expect(j.arrivesAt - j.departsAt).toBeGreaterThan(days(1));
    expect(b.model.arrivedWhole).toBe(true);
    const d = mountHeadless(station, { version: 'v3', message: LETTER, params: { carrier: 'donkey' } });
    d.model.adapter.carry!();
    d.sim.runToIdle();
    expect(d.model.journey!.arrivesAt - d.model.journey!.departsAt).toBe(travelTime(60, 'donkey'));
  });

  it('every step is a person: the trail shows encode, send, carry, route, hold, deliver, decode, understand', () => {
    const b = mountHeadless(station, { version: 'v3', message: LETTER });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    const mine = b.message.trail.filter((t) => t.station === 'm2');
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(mine.map((t) => t.step)).toContain(s);
    expect(mine.every((t) => t.by === 'person')).toBe(true);
    for (const [step, doer] of Object.entries(b.model.adapter.does)) expect(['person', 'none']).toContain(doer), void step;
  });

  it('broken open before it is sent, it cannot go whole', () => {
    const b = mountHeadless(station, { version: 'v2', message: LETTER });
    const m = b.model;
    m.doAll();
    b.sim.runUntilTrue(() => m.phase === 'sealed', { maxTime: hours(1) });
    // stop the people before they hand it over: break it to check
    expect(m.breakHere()).toBe(true);
    expect(m.checked).toBe(true);
    expect(m.send()).toBe(false);
    expect(m.phase).toBe('broken early');
  });
});

describe('M2 · carrying the shared message', () => {
  it('picks up mid-message: a second visit writes only what is left', () => {
    const thread = new ThreadStore(null);
    thread.write('Ten sheep owed. Send them soon.');
    const a = mountHeadless(station, { version: 'v3', thread });
    a.model.adapter.carry!({ maxChars: 16 });
    a.sim.runToIdle();
    expect(thread.current!.sent).toBe(16);
    expect(thread.current!.received).toBe('ten sheep owed');
    const b = mountHeadless(station, { version: 'v3', thread });
    expect(b.courier.peek()).toBe('S');
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(thread.current!.sent).toBe(Array.from('Ten sheep owed. Send them soon.').length);
    expect(thread.current!.received).toBe('ten sheep owed sindi tim sun'); // si-in-di: a closing cluster takes an echo vowel
  });
});

describe('M2 · mission', () => {
  it('the letter: ten sheep owed, sealed, walked to Ur unbroken, read there', () => {
    const b = mountHeadless(station, { version: 'v3' });
    const run = b.mission('letter');
    expect(b.message.text).toBe(LETTER);
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.adapter.carry!();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true, true]);
    const wall = run.wallText('');
    expect(wall).toMatch(/4 signs, \d+ wedges/);
    expect(wall).toMatch(/60 km on foot and took 1 d/);
    expect(wall).toMatch(/only a trained scribe/);
  });
});
