/**
 * B4's Done-when list, headless:
 *  - two calls through the same grid take separate free paths
 *  - the register and marker are free again as soon as a call is set up
 * plus: the call goes through and the message with it; busy lines; release
 * when the caller hangs up; rewiring the translator; rush hour and the mission.
 */
import { describe, expect, it } from 'vitest';
import { minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { FRIEND, YOU } from './common';
import station from './index';
import { RUSH_CALLS, RUSH_MESSAGE } from './missions';
import type { CrossbarModel } from './model';

function bench(message = 'Meet me at noon.', params: Record<string, unknown> = {}) {
  const b = mountHeadless(station, { message, params });
  const m = b.model as CrossbarModel;
  /** Lift a line's receiver, wait for dial tone, dial a number. */
  const call = (v: number, number: string) => {
    m.office.lines[v].set.hook.lift();
    b.sim.runUntilTrue(() => m.lineState(v) === 'dial tone', { maxTime: b.sim.now + sec(5) });
    b.sim.runFor(ms(600));
    m.office.lines[v].dial.dialNumber(number);
  };
  return { ...b, m, call };
}

describe('B4 · two calls through the same grid take separate free paths', () => {
  it('you call your friend and the grocer calls Dr. Hale: two rows, two crosspoints each', () => {
    const b = bench();
    const xb = b.m.office.xb;
    b.call(YOU, '47');
    b.sim.runFor(sec(1));
    b.call(1, '62');
    b.sim.runFor(sec(6));
    const yourRow = xb.heldRow(YOU);
    const theirRow = xb.heldRow(1);
    expect(yourRow).not.toBeNull();
    expect(theirRow).not.toBeNull();
    expect(yourRow).not.toBe(theirRow);
    expect(xb.inRow(yourRow!)).toEqual([YOU, FRIEND].sort((a, b) => a - b));
    expect(xb.inRow(theirRow!)).toEqual([1, 2]);
    expect(xb.closedCount).toBe(4);
    // both called lines are rung (or already answered), each through its own junctor
    const o = b.m.office;
    expect(o.junctorOf(FRIEND)!.row).toBe(yourRow);
    expect(o.junctorOf(2)!.row).toBe(theirRow);
    expect(['ringing', 'talking']).toContain(b.m.lineState(FRIEND));
    expect(['ringing', 'talking']).toContain(b.m.lineState(2));
  });

  it('the marker takes the first free row in its order: the next call skips the rows in use', () => {
    const b = bench();
    b.call(YOU, '47');
    b.sim.runFor(sec(5));
    b.call(1, '62');
    b.sim.runFor(sec(5));
    b.call(3, '90');
    b.sim.runFor(sec(5));
    const jobs = b.m.office.marker.jobs;
    expect(jobs.map((j) => j.row)).toEqual([0, 1, 2]);
    expect(jobs[2].rowsInUse).toEqual([0, 1]);
    expect(b.paper.rows.length).toBe(3);
    expect(b.paper.rows[2].cells.row).toBe('2');
  });
});

describe('B4 · the register and marker are free again as soon as a call is set up', () => {
  it('within a second of the last digit both are free, while the crosspoints and the junctor hold the call', () => {
    const b = bench();
    const o = b.m.office;
    b.call(YOU, '47');
    // the register is bridged on and takes the digits
    expect(o.registers[0].state === 'dial tone' || o.registers[0].state === 'dialling').toBe(true);
    b.sim.runUntilTrue(() => o.marker.busy, { maxTime: b.sim.now + sec(10) });
    const markerStart = b.sim.now;
    b.sim.runUntilTrue(() => !o.marker.busy, { maxTime: b.sim.now + sec(2) });
    expect(b.sim.now - markerStart).toBeLessThan(ms(500)); // "a fraction of a second"
    expect(o.registers.every((r) => r.state === 'idle')).toBe(true);
    expect(o.marker.busy).toBe(false);
    // and the call stands, held by the hold magnets and the junctor alone
    const row = o.xb.heldRow(YOU)!;
    expect(o.xb.closed(row, YOU)).toBe(true);
    expect(o.xb.closed(row, FRIEND)).toBe(true);
    expect(o.xb.select[row].magnet.side).toBe('back'); // "operated but momentarily"
    expect(o.junctors[row].mode).toBe('ringing');
    b.sim.runFor(sec(20));
    expect(o.xb.closed(row, YOU)).toBe(true);
    expect(o.registers.every((r) => r.state === 'idle')).toBe(true);
  });

  it('so one marker and two registers serve call after call while the calls stand', () => {
    const b = bench();
    const o = b.m.office;
    for (const [v, n] of [
      [1, '62'],
      [3, '90'],
      [5, '74'],
      [8, '89'],
    ] as [number, string][]) {
      b.call(v, n);
      b.sim.runFor(sec(4));
    }
    expect(o.rowsInUse).toBe(4);
    expect(o.marker.busy).toBe(false);
    expect(o.registers.every((r) => r.state === 'idle')).toBe(true);
  });
});

describe('B4 · the call', () => {
  it('your friend answers, the message goes by voice, and hanging up opens the crosspoints', () => {
    const b = bench('Running late.');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'Running late.', { maxTime: minutes(2) });
    expect(b.message.received).toBe('Running late.');
    expect(b.m.reachedFriend).toBe(true);
    const by = Object.fromEntries(b.message.trail.filter((t) => t.station === 'b4').map((t) => [t.step, t.by]));
    expect(by).toMatchObject({ encode: 'machine', send: 'person', route: 'machine', carry: 'machine', decode: 'machine', understand: 'person' });
    b.sim.runFor(sec(10));
    expect(b.m.office.xb.closedCount).toBe(0);
    expect(b.m.office.rowsInUse).toBe(0);
    expect(b.m.lineState(FRIEND)).toBe('idle');
  });

  it('a busy line gives busy tone on a row of its own', () => {
    const b = bench();
    b.m.office.lines[FRIEND].set.hook.lift(); // your friend is on the telephone
    b.sim.runFor(sec(1));
    b.call(YOU, '47');
    b.sim.runFor(sec(5));
    expect(b.m.lineState(YOU)).toBe('busy tone');
    const row = b.m.office.xb.heldRow(YOU)!;
    expect(b.m.office.xb.inRow(row)).toEqual([YOU]);
  });

  it('the translator is wiring: rewire 47 to vertical 5 and dialling 47 rings the school', () => {
    const b = bench();
    b.m.rewire('47', 5);
    b.call(YOU, '47');
    b.sim.runFor(sec(5));
    expect(b.m.lineState(5)).toBe('ringing');
    expect(b.m.lineState(FRIEND)).toBe('idle');
  });

  it('with every register busy, the next caller waits for dial tone', () => {
    const b = bench('x', { registers: 1 });
    const o = b.m.office;
    o.lines[1].set.hook.lift();
    b.sim.runFor(ms(300));
    o.lines[3].set.hook.lift();
    b.sim.runFor(ms(300));
    expect(b.m.lineState(1)).toBe('dial tone');
    expect(b.m.lineState(3)).toBe('waiting for dial tone');
    o.lines[1].dial.dialNumber('62');
    b.sim.runFor(sec(5));
    expect(b.m.lineState(3)).toBe('dial tone');
  });

  it('the adapter carries any text unchanged; auto-carry picks up mid-message', () => {
    const b = bench();
    const a = b.model.adapter;
    for (const t of ['Meet me at noon.', 'Running late. Save me a seat on the 6:15.']) expect(a.decode(a.encode(t))).toBe(t);
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const msg = thread.current!;
    const b1 = mountHeadless(station, { thread });
    b1.model.adapter.carry!({ maxChars: 8 });
    b1.sim.runUntilTrue(() => msg.sent >= 8, { maxTime: minutes(2) });
    b1.sim.runFor(sec(2));
    expect(msg.sent).toBe(8);
    b1.dispose();
    const b2 = mountHeadless(station, { thread });
    expect(b2.courier.peek()).toBe('s');
    b2.model.adapter.carry!();
    b2.sim.runUntilTrue(() => msg.received.length >= Array.from(msg.text).length, { maxTime: minutes(3) });
    expect(msg.received).toBe('Arrived safely. Write back soon.');
  });
});

describe('B4 · rush hour on one grid', () => {
  it('the mission: your call goes through, the message, and a dozen calls set up by one marker', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('rush');
    const m = b.model as CrossbarModel;
    expect(b.message.text).toBe(RUSH_MESSAGE);
    expect(m.rushOn).toBe(true);
    b.sim.runFor(sec(20));
    m.callFriend();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: minutes(15) });
    expect(run.state.complete).toBe(true);
    const s = m.stats();
    expect(s.callsSetUp).toBeGreaterThanOrEqual(RUSH_CALLS);
    expect(s.maxRows).toBeGreaterThanOrEqual(3);
    expect(s.markerPerCall).toBeLessThan(ms(500));
    const wall = run.wallText('');
    expect(wall).toMatch(/put through \d+ calls/);
    expect(wall).toMatch(/wanted to be a program/);
  });
});
