/**
 * F3's Done-when list, headless:
 *  - a deck compiles, runs and prints
 *  - a one-card typo returns an error printout after the full wait, and the cost shows
 * plus: the adapter round-trips the card code; auto-carry from mid-message;
 * the mission completes with a fix at the keypunch.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { TYPO_CARD } from './deck';
import station from './index';
import { countLetters, type F3Model } from './model';

function bench(message = 'Meet me at noon.', params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { message, params });
  return { b, m: b.model as F3Model };
}

const filed = (m: F3Model) => m.runs.length > 0 && m.runs[m.runs.length - 1].status === 'filed';

describe('F3 · a deck compiles, runs and prints', () => {
  it('the mailing deck goes through the window, the 704 compiles and runs it, the 1403 prints fifty letters, and it comes back to the pigeonhole hours later', () => {
    const { b, m } = bench('Meet me at noon.');
    m.setTrace(false);
    expect(m.handIn()).toBe(true);
    b.sim.runUntilTrue(() => filed(m), { maxTime: days(1), maxEvents: 3_000_000 });
    const job = m.runs[0];
    expect(job.status).toBe('filed');
    expect(job.result).toBe('ok');
    expect(job.errors).toEqual([]);
    // compiled: real 704 code, run order by order
    expect(job.object!.instructions).toBeGreaterThan(30);
    expect(job.instructions!).toBeGreaterThan(2000);
    // printed: fifty letters, each with a name from the cards and the message
    expect(countLetters(job)).toBe(50);
    const pages = b.model.center.printer.lines.filter((l) => l.tag === `job ${job.id}`).map((l) => l.text);
    expect(pages).toContain('MRS. A. LOVELACE');
    expect(pages).toContain('MEET ME AT NOON.');
    expect(pages).toContain('YOUR FRIEND');
    // the waiting: hours, not minutes
    const turn = m.turnaround(job)!;
    expect(turn).toBeGreaterThan(hours(1.5));
    expect(turn).toBeLessThan(hours(6));
    // the 704 itself spent only minutes on it
    expect(job.machineUs).toBeLessThan(minutes(10));
    expect(job.machineUs).toBeGreaterThan(minutes(3));
    // the message came through: the far end got the letter as the 1403 printed it
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(b.message.trail.some((t) => t.station === 'f3' && t.step === 'decode')).toBe(true);
  }, 120_000);
});

describe('F3 · a one-card typo returns an error printout after the full wait, and the cost shows', () => {
  it('READ punched as RAED: the printout comes back hours later with the error under card 7, nothing run; the wall counts the cost', () => {
    const { b, m } = bench('Meet me at noon.');
    m.setTrace(false);
    m.useTypo();
    expect(m.cardTexts()[TYPO_CARD]).toMatch(/RAED 12/);
    m.handIn();
    b.sim.runUntilTrue(() => filed(m), { maxTime: days(1), maxEvents: 3_000_000 });
    const job = m.runs[0];
    expect(job.result).toBe('errors');
    expect(job.errors!.map((e) => e.card)).toEqual([TYPO_CARD]);
    expect(job.printout.join('\n')).toContain(`ERROR IN CARD ${TYPO_CARD + 1}: UNRECOGNIZABLE STATEMENT`);
    // the monitor's control cards are on the deck around the program
    expect(m.cardTexts()[0]).toMatch(/^\* JOB/);
    expect(m.cardTexts()[1]).toMatch(/^\* FORTRAN/);
    expect(m.cardTexts()[m.programCards]).toMatch(/^\* DATA/);
    expect(job.printout.join('\n')).toMatch(/JOB ABANDONED/);
    expect(countLetters(job)).toBe(0);
    expect(job.instructions ?? 0).toBe(0);
    // the full wait, for nothing
    expect(m.turnaround(job)!).toBeGreaterThan(hours(1.5));
    // and the cost: 704 minutes reading and compiling a deck that could not run, in dollars
    expect(job.machineUs).toBeGreaterThan(minutes(2));
    expect(m.cost(job)).toBeGreaterThan(5);
    expect(b.message.received).toBe('');
  }, 120_000);
});

describe('F3 · the control cards', () => {
  it('without its * DATA card the deck is compiled but not run, and that too costs the whole wait', () => {
    const { b, m } = bench('Meet me at noon.');
    m.setTrace(false);
    m.deck.splice(m.programCards, 1);
    m.handIn();
    b.sim.runUntilTrue(() => filed(m), { maxTime: days(1), maxEvents: 3_000_000 });
    const job = m.runs[0];
    expect(job.result).toBe('errors');
    expect(job.printout.join('\n')).toMatch(/NO \* DATA CARD AFTER THE PROGRAM: COMPILED, NOT RUN/);
    expect(job.object!.ok).toBe(true);
    expect(m.turnaround(job)!).toBeGreaterThan(hours(1));
  }, 120_000);
});

describe('F3 · the mission: fix the card at the keypunch and wait again', () => {
  it('runs end to end: error printout, repunch one card, second run prints fifty letters; the wall shows both waits', () => {
    const b = mountHeadless(station, { mission: 'fifty-letters' });
    const m = b.model as F3Model;
    m.setTrace(false);
    const run = b.mission('fifty-letters');
    m.handIn();
    b.sim.runUntilTrue(() => filed(m), { maxTime: days(1), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.goals).toEqual([true, true, false]);
    expect(run.state.wallHit).toBe(true);
    // collect it, read the error, fix card 5 at the keypunch
    m.collect();
    b.sim.runUntilTrue(() => m.deckAt === 'desk' && m.collected !== null, { maxTime: b.sim.now + hours(1) });
    const fixed = m.cardTexts().map((t) => t.replace('RAED', 'READ'));
    expect(m.punchChanged(fixed)).toBe(1);
    b.sim.runUntilTrue(() => m.deckAt === 'desk' && !m.keypunch.busy, { maxTime: b.sim.now + hours(1) });
    m.handIn();
    b.sim.runUntilTrue(() => m.runs.length === 2 && filed(m), { maxTime: b.sim.now + days(1), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/run 1: handed in \d\d:\d\d, back \d\d:\d\d/);
    expect(wall).toMatch(/One wrong card cost \d+ h/);
    expect(wall).toMatch(/\$\d+/);
    expect(b.message.received.length).toBeGreaterThan(10);
  }, 180_000);
});

describe('F3 · the message', () => {
  it('the card code round-trips (capitals only; characters the 026 FORTRAN keys lack are dropped)', () => {
    const { m } = bench();
    const a = m.adapter;
    expect(a.decode(a.encode('Meet me at noon!'))).toBe('MEET ME AT NOON');
  });

  it('auto-carry picks up mid-message: the keypunch operator repunches FORMAT 4 with the next characters, and they go out with the deck', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    msg.sent = 5;
    const b = mountHeadless(station, { thread });
    const m = b.model as F3Model;
    m.setTrace(false);
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => msg.sent >= 9, { maxTime: days(1) });
    expect(msg.sent).toBe(9);
    b.sim.runUntilTrue(() => filed(m), { maxTime: days(2), maxEvents: 3_000_000 });
    expect(msg.received).toBe('HATH');
    expect(msg.trail.filter((t) => t.station === 'f3').map((t) => t.step)).toEqual(expect.arrayContaining(['encode', 'send', 'carry', 'hold', 'route', 'decode', 'deliver']));
  }, 120_000);
});
