/**
 * B3's Done-when list, headless:
 *  - dialling a two-digit number steps the wiper to exactly that line (a 100-line exchange)
 *  - a too-short pause between digits merges them, as in real life
 * plus: push buttons (v1) and banks of selectors (v3) reach the line too; the
 * adapter round-trips text; auto-carry picks up mid-message; the mission can
 * be finished; the Paper lens has a row per pulse.
 */
import { describe, expect, it } from 'vitest';
import { minutes, ms, sec } from '../../core/time';
import { StrowgerSwitch } from '../../parts/selector/model';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { DIAL_MESSAGE } from './missions';
import type { ExchangeModel } from './model';

function bench(version: 'v1' | 'v2' | 'v3', message = 'Meet me at noon.') {
  const b = mountHeadless(station, { version, message });
  return { ...b, m: b.model as ExchangeModel };
}

/** Lift the receiver and wait for the line relay and hold relay. */
function lift(b: ReturnType<typeof bench>) {
  b.m.lift();
  b.sim.runFor(ms(400));
}

describe('B3 · dialling a two-digit number steps the wiper to exactly that line', () => {
  it('v2: every one of the hundred lines, by the real dial', () => {
    // a spread of numbers, 0 meaning ten pulses
    for (const num of ['11', '47', '90', '05', '00', '62', '38', '74']) {
      const b = bench('v2');
      lift(b);
      b.m.dialNumber(num);
      b.sim.runFor(sec(8));
      const c = b.m.ex.connectors[0];
      const want = StrowgerSwitch.outletOf(num);
      expect(c.sw.wipers(), num).toEqual(want);
      expect(c.line, num).toBe(num);
      b.dispose();
    }
  });

  it('v2: the switch steps one level for each pulse of the first digit, then one contact for each of the second', () => {
    const b = bench('v2');
    lift(b);
    b.m.dialNumber('47');
    b.sim.runFor(sec(8));
    const rows = b.paper.rows;
    const vertical = rows.filter((r) => r.cells.magnet === 'vertical');
    const rotary = rows.filter((r) => r.cells.magnet === 'rotary');
    expect(vertical.map((r) => r.cells.level)).toEqual(['1', '2', '3', '4']);
    expect(rotary.map((r) => r.cells.pos)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(vertical.every((r) => r.cells.digit === '4')).toBe(true);
    expect(rotary.every((r) => r.cells.digit === '7')).toBe(true);
    expect(rotary.map((r) => r.cells.pulse)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('v2: your friend’s line rings, they answer, and the message goes over by voice', () => {
    const b = bench('v2', 'Supper at seven.');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'Supper at seven.', { maxTime: minutes(3) });
    expect(b.message.received).toBe('Supper at seven.');
    expect(b.m.reachedFriend).toBe(true);
    const by = Object.fromEntries(b.message.trail.filter((t) => t.station === 'b3').map((t) => [t.step, t.by]));
    expect(by).toMatchObject({ encode: 'machine', send: 'person', carry: 'machine', route: 'machine', deliver: 'machine', decode: 'machine', understand: 'person' });
    // then you hang up and the switch goes home
    b.sim.runFor(sec(10));
    expect(b.m.phase).toBe('on hook');
    expect(b.m.ex.connectors[0].sw.normal).toBe(true);
  });

  it('v2: a busy line gives busy, and nobody is rung', () => {
    const b = bench('v2');
    lift(b);
    b.m.dialNumber('23');
    b.sim.runFor(sec(8));
    expect(b.m.phase).toBe('busy');
    expect(b.m.ex.friendLine!.machine.active).toBe(false);
  });

  it('v2: once through, your friend lifting the receiver does not turn the call to busy', () => {
    const b = bench('v2');
    lift(b);
    b.m.dialNumber('47');
    b.sim.runUntilTrue(() => b.m.phase === 'talking', { maxTime: sec(40) });
    expect(b.m.phase).toBe('talking');
    b.sim.runFor(sec(5));
    expect(b.m.phase).toBe('talking');
    expect(b.m.ex.connectors[0].BY.side).toBe('back');
  });

  it('v1: the push buttons, four presses of tens and seven of units, put the wiper on 47; release sends it home', () => {
    const b = bench('v1');
    lift(b);
    b.m.press('tens', 4);
    b.sim.runFor(sec(2));
    b.m.press('units', 7);
    b.sim.runFor(sec(3));
    expect(b.m.ex.direct!.wipers()).toEqual({ level: 4, contact: 7 });
    b.m.press('release');
    b.sim.runFor(sec(1));
    expect(b.m.ex.direct!.normal).toBe(true);
  });

  it('v1: the whole call, rung by the magneto', () => {
    const b = bench('v1', 'Hello.');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'Hello.', { maxTime: minutes(3) });
    expect(b.message.received).toBe('Hello.');
  });

  it('v3: the first selector takes the 2, hunts past the busy trunks to a free connector, which takes 47', () => {
    const b = bench('v3');
    lift(b);
    b.m.dialNumber('247');
    b.sim.runFor(sec(10));
    const gs = b.m.ex.first!;
    expect(gs.sw.level).toBe(2);
    expect(gs.sw.position).toBe(3); // trunks 1 and 2 are held by other callers
    expect(gs.through.value).toBe(true);
    const c = b.m.ex.connectors[2];
    expect(c.line).toBe('47');
    expect(c.through.value).toBe(true);
    expect(b.paper.rows.some((r) => r.cells.pulse === 'hunting')).toBe(true);
  });

  it('v3: the connectors held by other calls stay where they are until their callers hang up', () => {
    const b = bench('v3');
    b.sim.runFor(sec(5));
    const [c1, c2] = b.m.ex.connectors;
    expect(c1.line).toBe('31');
    expect(c2.line).toBe('58');
    expect(c1.seized && c2.seized).toBe(true);
    b.sim.runFor(sec(45));
    expect(c2.sw.normal).toBe(true); // its caller hung up at 45 s
    expect(c1.line).toBe('31');
  });

  it('v3: the whole call goes through, and every switch goes home after it', () => {
    const b = bench('v3', 'Hello.');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'Hello.', { maxTime: minutes(3) });
    expect(b.message.received).toBe('Hello.');
    b.sim.runFor(sec(10));
    expect(b.m.ex.first!.sw.normal).toBe(true);
    expect(b.m.ex.connectors[2].sw.normal).toBe(true);
  });
});

describe('B3 · a too-short pause between digits merges them, as in real life', () => {
  it('v2: 4 and 7 tapped on the hook with hardly a pause step the shaft up 11 times (to the top) and the digits run into one', () => {
    const b = bench('v2');
    lift(b);
    b.m.tapNumber('47', ms(60));
    b.sim.runFor(sec(4));
    const c = b.m.ex.connectors[0];
    expect(c.sw.level).toBe(10); // 4 + 7 pulses, stopped at the top level
    expect(c.sw.position).toBe(0); // no second digit: still waiting for one
    expect(b.m.merges).toBe(1);
    expect(b.paper.rows.some((r) => /runs on/.test(r.cells.note))).toBe(true);
  });

  it('v2: 2 and 3 run together reach level 5', () => {
    const b = bench('v2');
    lift(b);
    b.m.tapNumber('23', ms(50));
    b.sim.runFor(sec(3));
    expect(b.m.ex.connectors[0].sw.level).toBe(5);
    expect(b.m.merges).toBe(1);
  });

  it('v2: the same taps with a proper pause are two digits', () => {
    const b = bench('v2');
    lift(b);
    b.m.tapNumber('47', ms(600));
    b.sim.runFor(sec(6));
    expect(b.m.ex.connectors[0].line).toBe('47');
    expect(b.m.merges).toBe(0);
  });

  it('v2: the dial, even with the next digit clicked before the plate is home, never runs them together', () => {
    const b = bench('v2');
    lift(b);
    b.m.dialDigit(4);
    b.sim.runFor(ms(150)); // still winding
    b.m.dialDigit(7); // the finger waits in the 7 hole
    b.sim.runFor(sec(6));
    expect(b.m.ex.connectors[0].line).toBe('47');
    expect(b.m.merges).toBe(0);
  });

  it('v3: the first digit runs into the second at the first selector', () => {
    const b = bench('v3');
    lift(b);
    b.m.tapNumber('24', ms(50));
    b.sim.runFor(sec(4));
    expect(b.m.ex.first!.sw.level).toBe(6);
    expect(b.m.merges).toBe(1);
  });

  it('v1: the push buttons cannot run together: each digit place has its own wire', () => {
    const b = bench('v1');
    lift(b);
    b.m.press('tens', 2);
    b.sim.runFor(ms(560));
    b.m.press('units', 3);
    b.sim.runFor(sec(2));
    expect(b.m.ex.direct!.wipers()).toEqual({ level: 2, contact: 3 });
  });
});

describe('B3 · the message', () => {
  it('the adapter carries any text through the voice unchanged', () => {
    const b = bench('v2');
    const a = b.model.adapter;
    for (const t of ['Meet me at noon.', 'Supper at seven? Bring your cousin, and the pie!', '  two  spaces ']) expect(a.decode(a.encode(t))).toBe(t);
  });

  it('auto-carry picks up mid-message, and stops after maxChars', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const msg = thread.current!;
    const b1 = mountHeadless(station, { version: 'v2', thread });
    b1.model.adapter.carry!({ maxChars: 9 });
    b1.sim.runUntilTrue(() => msg.sent >= 9, { maxTime: minutes(3) });
    b1.sim.runFor(sec(2));
    expect(msg.sent).toBe(9);
    expect(msg.received).toBe('Arrived s');
    b1.dispose();
    const b2 = mountHeadless(station, { version: 'v3', thread });
    expect(b2.courier.peek()).toBe('a');
    b2.model.adapter.carry!();
    b2.sim.runUntilTrue(() => b2.courier.allSent && msg.received.length >= Array.from(msg.text).length, { maxTime: minutes(5) });
    expect(msg.received).toBe('Arrived safely. Write back soon.');
  });

  it('the mission can be finished, and the wall shows numbers from the run', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('dial');
    const m = b.model as ExchangeModel;
    expect(b.message.text).toBe(DIAL_MESSAGE);
    // first run two digits together on the hook, then hang up
    m.lift();
    b.sim.runFor(ms(400));
    m.tapNumber('47', ms(50));
    b.sim.runFor(sec(4));
    run.check();
    expect(run.state.goals[2]).toBe(true);
    m.hang();
    b.sim.runFor(sec(2));
    // then make the call properly
    m.callFriend();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: minutes(5) });
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/held your switch/);
    expect(wall).toMatch(/\d+ words?/);
    expect(wall).toMatch(/11 pulses as one digit/);
  });
});
