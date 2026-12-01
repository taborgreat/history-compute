/**
 * G6's Done-when list, headless:
 *  - three deltas later, any old version rebuilds exactly
 *  - a second user's get -e on a locked file is refused (with SCCS's own words)
 * plus: the message typed into the letter and printed on the other roll,
 * auto-carry from mid-message, the Paper lens's one-pass walk, the mission.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, sec } from '../../core/time';
import { line } from '../../systems/timeshare';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { NOTE_MESSAGE } from './missions';
import { HISTORY, SFILE, type G6Model } from './model';

const mount = (message = 'HELLO', params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { message, params: { cps: 8, ...params } });
  return Object.assign(b, { m: b.model as G6Model });
};
type B = ReturnType<typeof mount>;
/** Until the people have typed everything and both shells are back at their prompts. */
const idle = (b: B, max = minutes(10)) => {
  b.sim.runUntilTrue(() => !b.m.operatorBusy, { maxTime: b.sim.now + max });
  b.sim.runUntilTrue(() => b.m.seats.every((s) => s.line.wantsLine), { maxTime: b.sim.now + max });
};
const paper = (b: B, i: number) => b.m.seats[i].tty.paperText();

describe('G6 · three deltas later, any old version rebuilds exactly', () => {
  it('get -r1.1, -r1.2, -r1.3, -r1.4 -p print each version exactly as it was made', () => {
    const b = mount();
    // today's two deltas on top of yesterday's two: four versions in all
    b.m.annChecksOut();
    idle(b);
    b.m.annDelta();
    idle(b);
    b.m.bobsTurn();
    idle(b);
    const s = b.m.sfile()!;
    expect(s.deltas.map((d) => d.sid)).toEqual(['1.4', '1.3', '1.2', '1.1']);
    for (const sid of ['1.1', '1.2', '1.3', '1.4']) b.m.seats[0].op.run([line(`get -r${sid} -p ../s.note`)]);
    idle(b);
    b.sim.runFor(sec(20));
    const r = b.m.stats().rebuilt;
    for (const sid of ['1.1', '1.2', '1.3', '1.4']) expect(r.find((x) => x.sid === sid)?.exact, sid).toBe(true);
    // yesterday's, as it was: the day was thursday
    expect(b.m.made.get('1.2')).toEqual(HISTORY[1].lines);
    expect(b.m.made.get('1.4')!.join('\n')).toContain('friday, june 10');
    expect(paper(b, 0)).toContain('COULD YOU COME ON THURSDAY, JUNE 9?');
  });
});

describe('G6 · a second user’s get -e on a locked file is refused', () => {
  it('with SCCS’s own error text (ge17), the lock in p.note', () => {
    const b = mount();
    b.m.annChecksOut();
    b.sim.runUntilTrue(() => b.m.pfile().length > 0, { maxTime: minutes(5) });
    b.m.bobTries();
    idle(b);
    b.sim.runFor(sec(10));
    const bob = paper(b, 1);
    expect(bob).toMatch(/GET -E \.\.\/S\.NOTE\n1\.2\nERROR \[\.\.\/S\.NOTE\]: BEING EDITED: \\'1\.2 1\.3 ANN 77\/06\/01 09:\d\d:\d\d' \(GE17\)/);
    expect(b.m.stats().refusal).toMatch(/^ERROR \[\.\.\/s\.note\]: being edited: `1\.2 1\.3 ann 77\/06\/01 09:\d\d:\d\d' \(ge17\)$/);
    // help explains it, in the words of PWB's /usr/lib/help/ge
    expect(bob).toContain("% HELP GE17\n\nGE17:\n\"BEING EDITED: \\'...'\"\nYOU CAN'T DO A GET WITH AN -E ARGUMENT BECAUSE SOMEONE ELSE ALREADY\nDID AND HASN'T MADE A DELTA YET.");
    expect(bob).toContain('THE DATA IN QUOTES IS FROM THE P-FILE.');
    // the lock is still ann's, and bob has no copy
    expect(b.m.pfile()).toEqual([expect.stringMatching(/^1\.2 1\.3 ann /)]);
    expect(b.m.unix.fs.exists('/usr/proj/bob/note')).toBe(false);
  });
});

describe('G6 · the message, typed into the letter and printed on the other roll', () => {
  it('auto-carry: ann types it in, makes her delta; bob prints the letter', () => {
    const b = mount('Bring the slides.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
    b.sim.runUntilTrue(() => b.message.received.length >= 17, { maxTime: minutes(20) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('BRING THE SLIDES.');
    const steps = b.message.trail.filter((t) => t.station === 'g6').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'hold', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    expect(b.m.unix.fs.readFile(SFILE)).toContain('bring the slides.');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('ARRIVED SAFELY');
    thread.current!.sent = 4;
    const b = mountHeadless(station, { thread, params: { cps: 8 } });
    expect(b.courier.peek()).toBe('V');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => (b.message.sent ?? 0) >= 8, { maxTime: minutes(10) });
    expect(b.message.sent).toBe(8);
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('VED');
  });
});

describe('G6 · the Paper lens walks get’s one pass', () => {
  it('rebuilding 1.2: every body line, the open blocks, kept or dropped', () => {
    const b = mount();
    b.m.rebuildYesterday();
    idle(b);
    const rows = b.paper.rows.map((r) => r.cells);
    expect(rows[0].get).toMatch(/^1\.2 \(applies 1\.2, 1\.1\)/);
    expect(rows.some((r) => r.line === '^AI 1')).toBe(true);
    expect(rows.some((r) => r.line === 'could you come on thursday, june 9?' && r.kept === 'yes')).toBe(true);
    // 1.2 replaced "ann" with "ann and bob": the old last line is dropped
    expect(rows.some((r) => r.line === 'ann' && r.kept === 'no')).toBe(true);
    expect(rows.some((r) => r.queue.includes('2 D: drop'))).toBe(true);
  });
});

describe('G6 · the mission', () => {
  it('two people, one letter: the lock, both deltas, yesterday rebuilt', () => {
    const b = mountHeadless(station, { mission: 'two-editors', params: { cps: 8 } });
    const m = b.model as G6Model;
    const run = b.mission('two-editors');
    expect(b.message.text).toBe(NOTE_MESSAGE);
    m.playScene();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: hours(1) });
    expect(run.state.complete).toBe(true);
    expect(m.stats().bobWaited).toBeGreaterThan(0);
    const wall = run.wallText('');
    expect(wall).toMatch(/Bob waited \d+/);
    expect(wall).toContain('locks make people wait their turn');
  });
});
