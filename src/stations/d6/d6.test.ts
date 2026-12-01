/**
 * D6's Done-when list, headless:
 *  - the highest count finds the right wheel setting, and the message decrypts
 * plus: the SZ42 (twelve wheels, the motor, the limitation) deciphers what it
 * enciphers; Colossus's runs take the passes and the time they took; a short
 * message is too short to break; the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { decodeIta2 } from '../../codes';
import { Rng } from '../../core/rng';
import { hours, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { RUNS, runTime, SHORTEST_TAPE } from './colossus';
import station from './index';
import { addKey, keyStreams, makePatterns, makeSettings, TOTAL_CAMS, WHEELS } from './lorenz';
import { INTERCEPT_TEXT, operatorTyping } from './message';
import { CHI_NAMES, PATTERN_SEED, ranked, type D6Model } from './model';

describe('D6 · the Lorenz SZ42', () => {
  it('has the real twelve wheels (501 cams), and deciphers what it enciphers', () => {
    expect(WHEELS.map((w) => w.size)).toEqual([41, 31, 29, 26, 23, 43, 47, 51, 53, 59, 61, 37]);
    expect(TOTAL_CAMS).toBe(501);
    const pats = makePatterns(new Rng(PATTERN_SEED));
    const set = makeSettings(new Rng(7));
    const { codes } = operatorTyping('ATTACK AT 0530 HOURS.');
    const ks = keyStreams(pats, set, codes.length);
    const z = addKey(codes, ks.key);
    expect(Array.from(z)).not.toEqual(codes);
    expect(decodeIta2(Array.from(addKey(z, ks.key)))).toBe('ATTACK AT 0530 HOURS.');
  });

  it('moves its wheels as Bletchley described: χ every character, the ψs only on a total-motor cross', () => {
    const pats = makePatterns(new Rng(PATTERN_SEED));
    const set = makeSettings(new Rng(3));
    const ks = keyStreams(pats, set, 4000);
    let stood = 0;
    for (let t = 0; t + 1 < 4000; t++) {
      // where the total motor is a dot the psis stand still, and ψ′ repeats
      if (ks.tm[t] === 0) {
        stood++;
        expect(ks.psi[t + 1]).toBe(ks.psi[t]);
        expect(ks.bm[t]).toBe(0);
        expect(ks.lim[t]).toBe(1);
      }
      expect(ks.psiSteps[t + 1] - ks.psiSteps[t]).toBe(ks.tm[t]);
    }
    // the psis stand still about a third of the time with the χ2 limitation
    expect(stood / 4000).toBeGreaterThan(0.2);
    expect(stood / 4000).toBeLessThan(0.45);
  });
});

describe('D6 · the highest count finds the right wheel setting, and the message decrypts', () => {
  it('Colossus’s 1+2 run puts the true χ1 χ2 setting first; the short runs set χ3–χ5; Tunny prints the message', () => {
    const b = mountHeadless(station, { mission: 'read-the-intercept' });
    const run = b.mission('read-the-intercept');
    const m = b.model as D6Model;
    m.setAuto(true);
    b.sim.runUntilTrue(() => m.stage === 'read' || m.stage === 'no crib fits' || m.stage === 'too short', { maxTime: hours(8), maxEvents: 3_000_000 });
    expect(m.stage).toBe('read');
    const truth = m.transmission()!.settings;
    // the 1+2 run: every one of the 1,271 settings scored, the highest is the true one, well clear of chance
    const r12 = ranked(m.colossus.scores, '1+2');
    expect(r12).toHaveLength(41 * 31);
    expect(r12[0].setting).toEqual({ chi1: truth[0], chi2: truth[1] });
    expect(m.colossus.sigma(r12[0].count)).toBeGreaterThan(4.5);
    const frac = r12[0].count / m.colossus.places;
    expect(frac).toBeGreaterThan(0.52);
    expect(frac).toBeLessThan(0.56);
    // it was printed (over the set total); the typewriter printed few others
    expect(r12[0].printed).toBe(true);
    expect(m.colossus.printout.filter((p) => p.score.run === '1+2').length).toBeLessThan(40);
    // all five χ wheels set right, then the Testery's ψ and motors, and the plain text
    for (const [i, n] of CHI_NAMES.entries()) expect(m.found[n], n).toBe(truth[i]);
    expect(m.found['μ61']).toBe(truth[10]);
    expect(m.found['μ37']).toBe(truth[11]);
    expect(m.decrypt).toBe(INTERCEPT_TEXT);
    expect(b.message.received).toBe(INTERCEPT_TEXT);
    // the 1+2 run took 255 passes of the loop, about eight minutes, as on a Mark 2
    expect(RUNS['1+2'].passes).toBe(255);
    const r = m.colossus.runsDone.find((x) => x.run === '1+2')!;
    expect(r.t1 - r.t0).toBeCloseTo(runTime(RUNS['1+2'], m.colossus.z.length), -3);
    expect(r.t1 - r.t0).toBeGreaterThan(minutes(5));
    expect(r.t1 - r.t0).toBeLessThan(minutes(10));
    // and the mission: read before 05:30
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/255 times/);
    expect(wall).toMatch(/switches and plugs/);
    expect(wall).toMatch(/standard deviations/);
    // the trail: every step the station does
    const steps = b.message.trail.filter((t) => t.station === 'd6').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'deliver', 'hold', 'decode', 'understand'] as const) expect(steps).toContain(s);
  });
});

describe('D6 · a message too short to break', () => {
  it('is sent, intercepted and put on Colossus, but is never read: the counts need thousands of letters', () => {
    const b = mountHeadless(station, { message: 'MEET ME AT NOON.' });
    const m = b.model as D6Model;
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => m.stage === 'too short', { maxTime: hours(3) });
    expect(m.stage).toBe('too short');
    expect(b.message.sent).toBe(16);
    expect(b.message.received).toBe('');
    expect(m.colossus.z.length).toBeLessThan(SHORTEST_TAPE);
  });
});

describe('D6 · the adapter', () => {
  it('round-trips through ITA2 (capitals), and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const first = mountHeadless(station, { thread });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { maxTime: sec(30) });
    expect(first.message.sent).toBe(5);
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe('h');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(60) });
    expect(second.message.sent).toBe(21);
    const enc = thread.current!.trail.filter((t) => t.station === 'd6' && t.step === 'encode');
    expect(enc.length).toBeGreaterThan(0);
  });
});
