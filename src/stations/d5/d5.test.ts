/**
 * D5's Done-when list, headless:
 *  - the flip-flop holds its state until pulsed
 *  - the counter counts 0 to 15 and wraps
 * plus: the opened tube cuts off; one gate in three faces (relays in ms, tubes in µs);
 * the telegram by teleprinter; the flag wiring; the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, ms, sec, us } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D5Model } from './model';

function bench(params: Record<string, unknown> = {}, message = 'MEET ME') {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as D5Model };
}

describe('D5 · the flip-flop holds its state until pulsed', () => {
  it('SET stores 1 and it stays 1 for hours, untouched; RESET stores 0 and it stays 0', () => {
    const b = bench();
    const ff = b.m.flag;
    expect(ff.value).toBe(0);
    b.m.pulse('set');
    b.sim.runFor(us(10));
    expect(ff.value).toBe(1);
    // nothing touches it for three hours
    const pulsesBefore = b.m.log.pulses;
    b.sim.runFor(hours(3));
    expect(ff.value).toBe(1);
    expect(ff.neon(1)).toBe(true);
    expect(b.m.log.pulses).toBe(pulsesBefore);
    // only a pulse changes it
    b.m.pulse('reset');
    b.sim.runFor(us(10));
    expect(ff.value).toBe(0);
    b.sim.runFor(hours(3));
    expect(ff.value).toBe(0);
    // a trigger turns it over
    b.m.pulse('trigger');
    b.sim.runFor(us(10));
    expect(ff.value).toBe(1);
  });

  it('the Paper lens writes a row for each pulse, with the change-over in microseconds', () => {
    const b = bench();
    b.m.pulse('set');
    b.sim.runFor(us(10));
    const row = b.paper.rows[b.paper.rows.length - 1];
    expect(row.cells.what).toMatch(/SET/);
    expect(row.cells.q).toBe('1');
    expect(row.cells.took).toBe('1 µs');
    b.m.pulse('set');
    b.sim.runFor(us(10));
    expect(b.paper.rows[b.paper.rows.length - 1].cells.took).toBe('no change');
  });
});

describe('D5 · the counter counts 0 to 15 and wraps', () => {
  it('sixteen pulses take it from 0 through 15 and back to 0', () => {
    const b = bench();
    const seen: number[] = [b.m.counter.value];
    for (let i = 0; i < 16; i++) {
      b.m.count();
      b.sim.runFor(us(40));
      seen.push(b.m.counter.value);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0]);
    const last = b.paper.rows[b.paper.rows.length - 1];
    expect(last.cells.what).toMatch(/wraps/);
    expect(last.cells.bits).toBe('0 0 0 0');
    expect(last.cells.took).toBe('4.0 µs');
  });
});

describe('D5 · the opened tube', () => {
  it('the grid controls the plate current, and cuts it off', () => {
    const b = bench();
    const d = b.m.demo;
    d.setGrid(0);
    const full = d.tube.plateCurrent;
    d.setGrid(-6);
    const mid = d.tube.plateCurrent;
    d.setGrid(-20);
    expect(full).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(0.001);
    expect(d.tube.plateCurrent).toBeLessThan(1e-6);
    expect(d.tube.conducting).toBe(false);
  });
});

describe('D5 · one gate, three faces', () => {
  it('relays, tubes and the rule agree; the tubes follow in microseconds, the relays in milliseconds', () => {
    const b = bench();
    const f = b.m.faces;
    expect(f.kind).toBe('NAND');
    f.setInput(0, true);
    b.sim.runFor(ms(100));
    f.setInput(1, true);
    b.sim.runFor(ms(100));
    expect(f.outs.relay.value).toBe(false);
    expect(f.outs.tube.value).toBe(false);
    expect(f.outs.symbol.value).toBe(false);
    expect(f.followed.tube!).toBeLessThan(us(3));
    expect(f.followed.relay!).toBeGreaterThan(ms(2));
    expect(f.followed.symbol!).toBe(0);
    // every kind, every row, all three faces agree with the rule
    for (const kind of ['NOT', 'AND', 'OR', 'NOR', 'XOR'] as const) {
      f.setKind(kind);
      for (let r = 0; r < 4; r++) {
        f.setInput(0, (r & 2) !== 0);
        f.setInput(1, (r & 1) !== 0);
        b.sim.runFor(ms(100));
        for (const face of ['relay', 'tube', 'symbol'] as const) expect(f.outs[face].value, `${kind} ${r} ${face}`).toBe(f.expected);
      }
    }
  });
});

describe('D5 · the telegram, the flag and the adapter', () => {
  it('auto-carry: the telegram comes in by teleprinter, the lamp lights, your friend reads it and the lamp goes out', () => {
    const b = bench({}, 'ARRIVING THURSDAY');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.log.arrivedAt !== null, { maxTime: sec(10) });
    b.sim.runFor(ms(5));
    expect(b.m.lampOn).toBe(true);
    expect(b.m.counter.value).toBe(1);
    b.sim.runUntilTrue(() => b.m.log.printedAt !== null, { maxTime: minutes(2) });
    expect(b.message.received).toBe('ARRIVING THURSDAY');
    expect(b.message.sent).toBe(17);
    // half an hour on, untouched, still lit; then your friend reads it and it goes out
    b.sim.runFor(minutes(29));
    expect(b.m.lampOn).toBe(true);
    b.sim.runUntilTrue(() => b.m.log.readAt !== null, { maxTime: b.sim.now + minutes(5) });
    b.sim.runFor(ms(1));
    expect(b.m.lampOn).toBe(false);
    expect(b.m.log.litThroughWait).toBe(true);
    const steps = b.message.trail.filter((t) => t.station === 'd5').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'decode', 'deliver', 'hold', 'understand'] as const) expect(steps).toContain(s);
  });

  it('the adapter round-trips through ITA2 (capitals), and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const first = mountHeadless(station, { thread });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { maxTime: sec(30) });
    first.sim.runFor(sec(2));
    expect(first.message.sent).toBe(5);
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe('h');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(60) });
    second.sim.runFor(sec(2));
    expect(second.message.sent).toBe(21);
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });
});

describe('D5 · the mission', () => {
  it('wired right (SET from the line, RESET from READ, the lamp on tube B), the mission is done; the wall has numbers', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('message-waiting');
    const m = b.model as D5Model;
    expect(m.wiring).toEqual({ set: 'none', reset: 'none', lamp: 0 });
    m.setWiring({ set: 'line', reset: 'read', lamp: 1 });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.log.readAt !== null, { maxTime: hours(1) });
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/one bit/);
    expect(wall).toMatch(/\d+ triodes/);
    expect(wall).toMatch(/30 minutes/);
  });

  it('wired wrong (the lamp on tube A, the conducting one at rest), it fails: lit before the telegram, dark while it waits', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('message-waiting');
    const m = b.model as D5Model;
    m.setWiring({ set: 'line', reset: 'read', lamp: 0 });
    expect(m.lampOn).toBe(true); // tube A conducts at rest: the lamp says a telegram waits when none does
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.log.readAt !== null, { maxTime: hours(1) });
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals[0]).toBe(false);
    expect(run.state.complete).toBe(false);
  });
});
