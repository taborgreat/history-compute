/**
 * D3's Done-when list, headless:
 *  - the 4-bit adder adds every pair from 0 to 15 correctly
 *  - slow motion shows the carry rippling from bit to bit (the carry relays move one after another,
 *    a relay time apart, and the Wire lens records them in that order)
 * plus: the Model K adds one-digit pairs; the day sheet; the adapter; auto-carry from mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D3Model } from './model';

function bench(params: Record<string, unknown> = {}, message = 'COUNT ME') {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as D3Model };
}

describe('D3 · the 4-bit adder adds every pair from 0 to 15 correctly', () => {
  it('all 256 pairs, through the relays, read off the five lamps', () => {
    const b = bench();
    const wrong: string[] = [];
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 16; y++) {
        b.m.setA(x);
        b.m.setB(y);
        b.sim.runUntilTrue(() => b.m.adder.settled, { maxTime: b.sim.now + ms(300) });
        b.sim.runFor(ms(2));
        if (b.m.adder.value() !== x + y) wrong.push(`${x}+${y}=${b.m.adder.value()}`);
      }
    expect(wrong).toEqual([]);
  });

  it('writes a Paper row each time the relays come to rest', () => {
    const b = bench();
    b.m.setA(5);
    b.m.setB(3);
    b.sim.runFor(ms(300));
    const row = b.paper.rows[b.paper.rows.length - 1];
    expect(row.cells.a).toBe('0101');
    expect(row.cells.b).toBe('0011');
    expect(row.cells.s).toBe('01000');
    expect(row.cells.n).toBe('8');
  });
});

describe('D3 · slow motion shows the carry rippling from bit to bit', () => {
  it('15 + 1: C1, C2, C3 and the last carry move one after another, a relay time apart', () => {
    const b = bench();
    b.m.setA(15);
    b.m.setB(1);
    b.sim.runFor(ms(300));
    expect(b.m.adder.value()).toBe(16);
    const last = b.m.last!;
    const times = last.carryMs;
    expect(times.every((t) => t !== null)).toBe(true);
    const t = times as number[];
    for (let i = 1; i < t.length - 1; i++) expect(t[i] - t[i - 1], `C${i} → C${i + 1}`).toBeGreaterThan(6);
    // the last carry lamp lights when C3's contact closes
    expect(t[3]).toBeGreaterThanOrEqual(t[2]);
    // at 1/100 speed, the ripple takes seconds to watch
    expect(((t[3] - 0) / 1000) * 100).toBeGreaterThan(2);
    // the Wire lens has the carry relays pulling in, in order
    const pulled = [1, 2, 3].map((k) => b.wire.tracks.find((x) => x.def.id === `carry-${k}`)!.samples.find((s) => s.v === 1)!.t);
    expect(pulled[0]).toBeLessThan(pulled[1]);
    expect(pulled[1]).toBeLessThan(pulled[2]);
  });

  it('the sum lamps change as the carry passes them: S1 lights, then goes out when the carry reaches column 1', () => {
    const b = bench();
    b.m.setA(15);
    b.m.setB(1);
    const s1 = b.wire.tracks.find((x) => x.def.id === 'lamp-1')!;
    b.sim.runFor(ms(300));
    const changes = s1.samples.map((s) => s.v);
    // dark, lit (1 + 0 with no carry yet), dark again (1 + 0 + carry = 0, carry on)
    expect(changes.slice(0, 3)).toEqual([0, 1, 0]);
  });

  it('a sum with no carry settles in one relay time', () => {
    const b = bench();
    b.m.setA(5);
    b.m.setB(10);
    b.sim.runFor(ms(300));
    expect(b.m.adder.value()).toBe(15);
    expect(b.m.last!.settleMs).toBeLessThan(16);
  });
});

describe('D3 · the Model K', () => {
  it('adds two one-digit binary numbers on two relays: the bulbs show 00, 01, 01, 10', () => {
    const b = bench();
    const k = b.m.modelK;
    const out: number[] = [];
    for (const [x, y] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]) {
      k.press(0, x === 1);
      k.press(1, y === 1);
      b.sim.runFor(ms(100));
      out.push(k.value());
    }
    expect(out).toEqual([0, 1, 1, 2]);
    expect(k.relays.length).toBe(2);
  });
});

describe('D3 · the day sheet and the message', () => {
  it('the clerk counts your telegram on the adder, then the operator sends it on', () => {
    const b = bench({}, 'MEET ME');
    expect(b.m.sheet.running).toBe(14);
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'sent', { maxTime: sec(200) });
    expect(b.m.sheet.running).toBe(15);
    expect(b.m.adder.value()).toBe(15);
    expect(b.m.sheet.lines[4].by).toBe('the clerk');
    expect(b.message.sent).toBe(7);
    expect(b.message.trail.some((t) => t.station === 'd3' && t.step === 'hold' && /message 15 of the day/.test(t.form))).toBe(true);
  });

  it('a fresh sheet: the clerk works every line on the adder, copying each total back onto A', () => {
    const b = bench({ sheet: 'fresh' }, 'X');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'sent', { maxTime: sec(600) });
    expect(b.m.sheet.lines.map((l) => l.total)).toEqual([3, 8, 12, 14, 15]);
  });

  it('the adapter round-trips through International Morse, and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = mountHeadless(station, { thread });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 4 });
    first.sim.runUntilTrue(() => first.message.sent >= 4, { maxTime: sec(200) });
    first.sim.runFor(sec(5));
    expect(first.message.sent).toBe(4);
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe(' ');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(300) });
    expect(second.message.sent).toBe(21);
  });
});

describe('D3 · the mission', () => {
  it('count the day’s messages in binary on the relay adder; the wall has numbers', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('count');
    const m = b.model as D3Model;
    expect(m.sheet.running).toBe(0);
    // a person at the switches: each line's total on A, its count on B, a few seconds apart
    let total = 0;
    for (const n of [3, 5, 4, 2, 1]) {
      m.setA(total);
      b.sim.runFor(sec(4));
      m.setB(n);
      b.sim.runFor(sec(6));
      total += n;
    }
    run.check();
    expect(run.state.goals).toEqual([true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/5 additions/);
    expect(wall).toMatch(/\d+ ms/);
  });
});
