/**
 * E3's Done-when list, headless:
 *  - one NAND gate shows as relays, tubes and transistors, with matching
 *    behaviour and real differences in speed, size and power
 * plus: the opened transistor (cut off, active, saturated); the three flags
 * hold until pulsed, each at its own speed and power; the telegram by
 * teleprinter; the adapter; auto-carry mid-message; the mission and its wall.
 */
import { describe, expect, it } from 'vitest';
import { gateTable } from '../../parts/logic';
import { hours, minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { E3Model } from './model';
import { TECHS } from './nand';

function bench(params: Record<string, unknown> = {}, message = 'MEET ME') {
  const b = mountHeadless(station, { message, params });
  return { b, m: b.model as E3Model };
}

describe('E3 · one NAND gate as relays, tubes and transistors', () => {
  it('all three match the rule on every row of the truth table', () => {
    const { b, m } = bench();
    for (const row of gateTable('NAND')) {
      m.nand.setInput(0, row.inputs[0]);
      m.nand.setInput(1, row.inputs[1]);
      b.sim.runFor(ms(60));
      for (const t of TECHS) expect(m.nand.outs[t].value, `${t} ${row.inputs.map(Number).join('')}`).toBe(row.out);
      expect(m.nand.outs.symbol.value).toBe(row.out);
    }
  });

  it('real differences in speed: the transistors follow in nanoseconds, the tubes in about a microsecond, the relays in milliseconds', () => {
    const { b, m } = bench();
    m.nand.setInput(0, true);
    b.sim.runFor(ms(60));
    m.nand.setInput(1, true); // the output falls on every face
    b.sim.runFor(ms(60));
    const f = m.nand.followed;
    expect(f.transistor!).toBeGreaterThan(0.001);
    expect(f.transistor!).toBeLessThan(0.02); // 7 ns
    expect(f.tube!).toBeGreaterThan(0.5);
    expect(f.tube!).toBeLessThan(3);
    expect(f.relay!).toBeGreaterThan(ms(2));
    expect(f.relay!).toBeLessThan(ms(20));
    const r = m.nand.ratios()!;
    expect(r.tube).toBeGreaterThan(50);
    expect(r.relay).toBeGreaterThan(100_000);
  });

  it('real differences in power and size: watts in the relays’ coils and the tubes’ heaters, milliwatts in the chip', () => {
    const { b, m } = bench();
    m.nand.setInput(0, true);
    m.nand.setInput(1, true);
    b.sim.runFor(ms(60));
    const w = m.nand.watts();
    expect(w.relay).toBeGreaterThan(2.5); // two coils of about 1.4 W
    expect(w.tube).toBeGreaterThan(7.5); // four heaters of 1.9 W, and the supplies
    expect(w.transistor).toBeGreaterThan(0.01);
    expect(w.transistor).toBeLessThan(0.02);
    // with both inputs 0, the relays draw nothing, the tubes still burn their heaters
    m.nand.setInput(0, false);
    m.nand.setInput(1, false);
    b.sim.runFor(ms(60));
    const w0 = m.nand.watts();
    expect(w0.tube).toBeGreaterThan(7.5);
    expect(w0.transistor).toBeLessThan(0.007);
    const rows = m.nand.compare();
    expect(rows.map((r) => r.tech)).toEqual(['relay', 'tube', 'transistor']);
    expect(rows[0].parts).toMatch(/2 relays/);
    expect(rows[1].parts).toMatch(/4 triodes in 2 glass bottles/);
    expect(rows[2].parts).toMatch(/quarter of a chip/);
    expect(rows[2].size).toMatch(/19\.3 × 6\.35/);
    expect(rows[2].speed).toMatch(/7 ns/);
  });

  it('the Paper lens writes one row a throw, with how long each face took', () => {
    const { b, m } = bench();
    m.nand.setInput(0, true);
    b.sim.runFor(ms(60));
    m.nand.setInput(1, true);
    b.sim.runFor(ms(60));
    const last = b.paper.rows[b.paper.rows.length - 1];
    expect(last.cells.what).toBe('switch B → 1');
    expect(last.cells.relay).toBe('0');
    expect(last.cells.transistor).toBe('0');
    expect(last.cells.took).toMatch(/ms · .*µs · 7 ns/);
  });
});

describe('E3 · the opened transistor', () => {
  it('a small base current controls a larger collector current; at 0 it is cut off, turned right up it is saturated', () => {
    const { m } = bench();
    const t = m.demo.transistor;
    expect(t.region).toBe('cut off');
    expect(m.demo.lamp.brightness).toBeLessThan(0.01);
    m.demo.setDrive(1.2);
    expect(t.region).toBe('active');
    expect(t.ic / t.ib).toBeCloseTo(40, 0);
    expect(t.ib).toBeLessThan(200e-6);
    m.demo.setDrive(5);
    expect(t.region).toBe('saturated');
    expect(t.vce).toBeLessThan(0.2);
    expect(m.demo.lamp.brightness).toBeGreaterThan(0.9);
  });
});

describe('E3 · the message-waiting flag, three ways', () => {
  it('each holds its bit until pulsed: the relay in milliseconds, the tubes in a microsecond, the transistors in a tenth of one', () => {
    const { b, m } = bench();
    for (const t of TECHS) m.pulse(t, 'set');
    b.sim.runFor(ms(60));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(true);
    const r = m.flags.records;
    expect(r.relay.setTook!).toBeGreaterThan(ms(2));
    expect(r.relay.setTook!).toBeLessThan(ms(20));
    expect(r.tube.setTook!).toBeCloseTo(1, 6);
    expect(r.transistor.setTook!).toBeCloseTo(0.115, 6);
    // untouched for three hours: still set
    b.sim.runFor(hours(3));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(true);
    // power to hold it: watts, watts, milliwatts
    const relayW = m.flags.flags.relay.watts().flag;
    const tubeW = m.flags.flags.tube.watts().flag;
    const trW = m.flags.flags.transistor.watts().flag;
    expect(relayW).toBeGreaterThan(1.2);
    expect(relayW).toBeLessThan(1.6);
    expect(tubeW).toBeGreaterThan(3.7);
    expect(trW).toBeLessThan(0.05);
    for (const t of TECHS) m.pulse(t, 'reset');
    b.sim.runFor(ms(60));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(false);
    // and stays reset
    b.sim.runFor(hours(1));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(false);
  });
});

describe('E3 · the telegram, the flags and the adapter', () => {
  it('auto-carry: the telegram comes in by teleprinter, all three lamps light and hold, your friend reads it, READ puts them out', () => {
    const { b, m } = bench({}, 'ARRIVING THURSDAY');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => m.log.arrivedAt !== null, { maxTime: sec(10) });
    b.sim.runFor(ms(60));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(true);
    b.sim.runUntilTrue(() => m.log.printedAt !== null, { maxTime: minutes(2) });
    expect(b.message.received).toBe('ARRIVING THURSDAY');
    b.sim.runFor(minutes(29));
    for (const t of TECHS) expect(m.flags.lit(t), t).toBe(true);
    b.sim.runUntilTrue(() => m.log.readAt !== null, { maxTime: b.sim.now + minutes(5) });
    b.sim.runFor(ms(60));
    for (const t of TECHS) {
      expect(m.flags.lit(t), t).toBe(false);
      expect(m.log.litThroughWait[t], t).toBe(true);
    }
    const steps = b.message.trail.filter((x) => x.station === 'e3').map((x) => x.step);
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
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });
});

describe('E3 · the mission', () => {
  it('each flag wired by hand (the line SETs it, READ resets it): the mission is done, and the wall has numbers', () => {
    const b = mountHeadless(station, { mission: 'three-flags' });
    const run = b.mission('three-flags');
    const m = b.model as E3Model;
    for (const t of TECHS) expect(m.flags.wiring[t]).toEqual({ set: 'none', reset: 'none' });
    for (const t of TECHS) m.setWiring(t, { set: 'line', reset: 'read' });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.log.readAt !== null, { maxTime: hours(1) });
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/relays \d+\.\d ms/);
    expect(wall).toMatch(/tubes 1\.0 µs/);
    expect(wall).toMatch(/transistors 115 ns/);
    expect(wall).toMatch(/\d+ connections made by hand/);
    expect(wall).toMatch(/chip/);
  });

  it('a flag left unwired: the mission is not done', () => {
    const b = mountHeadless(station, { mission: 'three-flags' });
    const run = b.mission('three-flags');
    const m = b.model as E3Model;
    m.setWiring('relay', { set: 'line', reset: 'read' });
    m.setWiring('tube', { set: 'line', reset: 'read' });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.log.readAt !== null, { maxTime: hours(1) });
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals[0]).toBe(false);
    expect(run.state.complete).toBe(false);
  });
});


