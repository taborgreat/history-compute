import { describe, expect, it } from 'vitest';
import { Circuit } from './circuit';
import { Motion } from './motion';
import { FORMATS, charTime, serialLink } from './serial';
import { boolSignal } from './signal';
import { Sim } from './sim';
import { formatDuration, ms, sec } from './time';
import { PaperRecorder } from './paper';
import { WireRecorder } from './wire';

describe('Sim', () => {
  it('runs events in time order, ties in scheduling order', () => {
    const sim = new Sim();
    const out: string[] = [];
    sim.at(20, () => out.push('b'));
    sim.at(10, () => out.push('a'));
    sim.at(20, () => out.push('c'));
    sim.runToIdle();
    expect(out).toEqual(['a', 'b', 'c']);
    expect(sim.now).toBe(20);
  });

  it('step runs exactly one event; runUntil moves the clock', () => {
    const sim = new Sim();
    let n = 0;
    sim.after(5, () => n++);
    sim.after(7, () => n++);
    expect(sim.step()?.t).toBe(5);
    expect(n).toBe(1);
    sim.runUntil(100);
    expect(n).toBe(2);
    expect(sim.now).toBe(100);
  });

  it('cancel and every', () => {
    const sim = new Sim();
    let ticks = 0;
    const stop = sim.every(ms(10), () => ticks++);
    const h = sim.after(ms(5), () => (ticks += 100));
    sim.cancel(h);
    sim.runUntil(ms(35));
    expect(ticks).toBe(3);
    stop();
    sim.runUntil(ms(100));
    expect(ticks).toBe(3);
  });

  it('is deterministic with the same seed', () => {
    const run = () => {
      const sim = new Sim({ seed: 42 });
      const xs: number[] = [];
      for (let i = 0; i < 5; i++) sim.after(sim.rng.int(1000), () => xs.push(sim.now));
      sim.runToIdle();
      return xs;
    };
    expect(run()).toEqual(run());
  });

  it('time of day', () => {
    const sim = new Sim({ clockStart: 16.5 });
    sim.runUntil(sec(3600));
    expect(sim.timeOfDay()).toBeCloseTo(17.5);
  });

  it('formats durations', () => {
    expect(formatDuration(ms(12.5))).toBe('12.5 ms');
    expect(formatDuration(sec(3.2))).toBe('3.20 s');
  });
});

describe('Motion', () => {
  it('interpolates in simulated time', () => {
    const sim = new Sim();
    const m = new Motion(sim, 0);
    m.go(1, ms(10), 'linear');
    sim.runUntil(ms(5));
    expect(m.at()).toBeCloseTo(0.5);
    sim.runUntil(ms(20));
    expect(m.at()).toBe(1);
  });
});

describe('Circuit', () => {
  it('Ohm’s law through a series loop with earth return', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const a = c.node('a');
    const b = c.node('b');
    const bat = c.battery('battery', a, c.gnd, 12, 0.001);
    const key = c.switch('key', a, b, false);
    const coil = c.coil('coil', b, c.gnd, 100);
    expect(coil.current).toBeCloseTo(0, 6);
    key.set(true);
    expect(coil.current).toBeCloseTo(0.12, 3);
    expect(bat.current).toBeCloseTo(0.12, 3);
  });

  it('series and parallel switches are AND and OR', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node();
    const m = c.node();
    const q = c.node();
    c.battery('b', p, c.gnd, 6, 0.01);
    const s1 = c.switch('s1', p, m);
    const s2 = c.switch('s2', m, q);
    const lamp = c.lamp('lamp', q, c.gnd, 30, 1);
    s1.set(true);
    expect(lamp.brightness).toBeLessThan(0.01);
    s2.set(true);
    expect(lamp.brightness).toBeGreaterThan(0.9);
  });

  it('a listener can flip a switch (relay) and the solver settles', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node();
    const k = c.node();
    const l = c.node();
    c.battery('b', p, c.gnd, 10, 0.01);
    const key = c.switch('key', p, k);
    const coil = c.coil('coil', k, c.gnd, 100);
    const contact = c.switch('contact', p, l);
    const lamp = c.lamp('lamp', l, c.gnd, 10, 5);
    coil.changed.on((i) => contact.set(i > 0.05));
    key.set(true);
    expect(contact.closed).toBe(true);
    expect(lamp.brightness).toBeGreaterThan(0.9);
  });
});

describe('Serial start-stop framing', () => {
  it('sends and receives 7E2 at 110 baud: 11 units, 10 chars a second', () => {
    const sim = new Sim();
    const { tx, rx } = serialLink(sim, FORMATS.model33);
    const got: number[] = [];
    rx.received.on((c) => {
      expect(c.framingError).toBe(false);
      expect(c.parityError).toBe(false);
      got.push(c.code);
    });
    const text = 'HELLO';
    for (const ch of text) tx.send(ch.charCodeAt(0));
    sim.runToIdle();
    expect(String.fromCharCode(...got)).toBe(text);
    expect(charTime(FORMATS.model33)).toBeCloseTo(100_000, -1);
    expect(sim.now).toBeCloseTo(5 * 100_000, -2);
  });

  it('a small clock mismatch is absorbed; a large one garbles', () => {
    const run = (err: number) => {
      const sim = new Sim();
      const { tx, rx } = serialLink(sim, FORMATS.teleprinter60wpm);
      rx.clockError = err;
      const got: number[] = [];
      rx.received.on((c) => got.push(c.code));
      [0b11000, 0b10011, 0b01110].forEach((c) => tx.send(c));
      sim.runToIdle();
      return got;
    };
    expect(run(0.03)).toEqual([0b11000, 0b10011, 0b01110]);
    expect(run(0.2)).not.toEqual([0b11000, 0b10011, 0b01110]);
  });
});

describe('Recorders', () => {
  it('wire tracks follow signals; paper rows format values', () => {
    const sim = new Sim();
    const wire = new WireRecorder(sim);
    const sig = boolSignal(sim, 'line', false);
    const tr = wire.track({ id: 'line', label: 'Line' });
    tr.bind(sig);
    sim.at(10, () => sig.set(true));
    sim.at(30, () => sig.set(false));
    sim.runToIdle();
    expect(tr.samples.map((s) => [s.t, s.v])).toEqual([
      [0, 0],
      [10, 1],
      [30, 0],
    ]);
    expect(tr.valueAt(20)).toBe(1);

    const paper = new PaperRecorder(sim);
    paper.define('Key events', [
      { key: 'key', label: 'Key' },
      { key: 'i', label: 'Current (mA)' },
    ]);
    paper.row({ key: true, i: 12.345678 });
    expect(paper.rows[0].cells).toEqual({ key: '1', i: '12.3457' });
  });
});

describe('travelTime (carrying by hand)', async () => {
  const { travelTime } = await import('./carry');
  const { hours: h } = await import('./time');
  it('a day’s distance arrives the same day; each further day costs a night', () => {
    expect(travelTime(30, 'foot')).toBeCloseTo(h(8));
    expect(travelTime(29, 'foot')).toBeLessThan(h(8));
    expect(travelTime(60, 'foot')).toBeCloseTo(h(24 + 8));
    expect(travelTime(31, 'foot')).toBeGreaterThan(h(24));
    expect(travelTime(0, 'foot')).toBe(0);
  });
  it('round-the-clock modes never rest', () => {
    expect(travelTime(300, 'relay-riders')).toBeCloseTo(h(24));
    expect(travelTime(187, 'coach')).toBeCloseTo(h(14.96), 1); // Bristol to London, 116 miles
  });
});

describe('calendar dates', async () => {
  const { toJDN, fromJDN, addDays, formatDate, weekday } = await import('./calendar');
  it('round-trips Julian Day Numbers in both calendars', () => {
    expect(toJDN({ year: 2000, month: 1, day: 1 })).toBe(2451545); // the J2000 epoch day
    expect(toJDN({ year: 1582, month: 10, day: 15 }) - toJDN({ year: 1582, month: 10, day: 4 })).toBe(1); // the reform
    expect(fromJDN(toJDN({ year: 725, month: 3, day: 25 }), 'julian')).toEqual({ year: 725, month: 3, day: 25, calendar: 'julian' });
  });
  it('moves the date on across months and leap days, Julian-style before 1582', () => {
    expect(formatDate(addDays({ year: 1844, month: 5, day: 24 }, 8))).toBe('1 June 1844');
    expect(formatDate(addDays({ year: 1500, month: 2, day: 28 }, 1))).toBe('29 February 1500'); // Julian leap year
    expect(formatDate(addDays({ year: 1900, month: 2, day: 28 }, 1))).toBe('1 March 1900'); // not a Gregorian leap year
    expect(formatDate({ year: -3199, month: 6, day: 15 })).toBe('15 June 3200 BCE');
  });
  it('knows the day of the week: 24 May 1844 was a Friday', () => {
    expect(weekday({ year: 1844, month: 5, day: 24 })).toBe(5);
  });
  it('the sim shows the date moving on with the days', async () => {
    const { Sim } = await import('./sim');
    const { days: d } = await import('./time');
    const sim = new Sim({ clockStart: 22, calendar: { year: 1844, month: 5, day: 24 } });
    expect(sim.dateLabel()).toBe('24 May 1844');
    sim.runUntil(d(0.25)); // 04:00 the next morning
    expect(sim.dateLabel()).toBe('25 May 1844');
  });
});

describe('serial line details', async () => {
  const { Sim } = await import('./sim');
  const { serialLink, FORMATS } = await import('./serial');
  it('the transmitter is idle inside the last `sent` listener, and can be sent to from it', () => {
    const sim = new Sim();
    const { tx, rx } = serialLink(sim, FORMATS.model33);
    const idleAtSent: boolean[] = [];
    let chained = false;
    tx.sent.on(() => {
      idleAtSent.push(tx.idle);
      if (!chained) {
        chained = true;
        tx.send(0x42); // a listener may start the next character
      }
    });
    const got: number[] = [];
    rx.received.on((c) => got.push(c.code));
    tx.send(0x41);
    sim.runToIdle();
    expect(got).toEqual([0x41, 0x42]);
    expect(idleAtSent).toEqual([true, true]);
  });
  it('sampleAt moves the sampling point within each unit', () => {
    const sim = new Sim();
    const { tx, rx } = serialLink(sim, FORMATS.model33);
    rx.sampleAt = 0.8;
    const times: number[] = [];
    rx.sampled.on((s) => times.push(s.t));
    tx.send(0x41);
    sim.runToIdle();
    expect(times[0]).toBeCloseTo((0.8 * 1e6) / 110, 3);
  });
});

describe('circuit.remove', async () => {
  const { Sim } = await import('./sim');
  const { Circuit } = await import('./circuit');
  it('unplugging a wire stops the current and re-solves', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node();
    const q = c.node();
    c.battery('b', p, c.gnd, 6, 0.01);
    const wire = c.resistor('hookup wire', p, q, 0.001);
    const lamp = c.lamp('lamp', q, c.gnd, 30, 1);
    expect(lamp.brightness).toBeGreaterThan(0.9);
    let heard = -1;
    wire.changed.on((i) => (heard = i));
    c.remove(wire);
    expect(lamp.brightness).toBeLessThan(0.01);
    expect(wire.current).toBe(0);
    expect(heard).toBe(0);
    expect(c.components.includes(wire)).toBe(false);
  });
});

describe('wire tracks with linear interpolation', async () => {
  const { Sim } = await import('./sim');
  const { WireRecorder } = await import('./wire');
  it('keep where a flat stretch ends, so a waveform is not drawn as a ramp', () => {
    const sim = new Sim();
    const w = new WireRecorder(sim);
    const lin = w.track({ id: 'v', label: 'Voice', kind: 'analog', interp: 'linear' });
    const step = w.track({ id: 's', label: 'Switched', kind: 'analog' });
    for (const [t, v] of [[0, 0], [10, 0], [20, 0], [30, 5]] as const) {
      lin.push(v, t);
      step.push(v, t);
    }
    expect(lin.samples.map((s) => [s.t, s.v])).toEqual([[0, 0], [20, 0], [30, 5]]);
    expect(step.samples.map((s) => [s.t, s.v])).toEqual([[0, 0], [30, 5]]);
  });
});

describe('recorders stay fast at machine rates', async () => {
  const { Sim } = await import('./sim');
  const { PaperRecorder } = await import('./paper');
  const { WireRecorder } = await import('./wire');
  it('300,000 rows and samples in well under a few seconds', () => {
    const sim = new Sim();
    const paper = new PaperRecorder(sim);
    paper.define('cycles', [{ key: 'pc', label: 'PC' }]);
    const wire = new WireRecorder(sim);
    const tr = wire.track({ id: 'bus', label: 'Bus', kind: 'analog' });
    const t0 = Date.now();
    for (let i = 0; i < 300_000; i++) {
      paper.row({ pc: i });
      tr.push(i % 7, i);
    }
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(paper.rows.length).toBeLessThanOrEqual(25_000);
    expect(paper.last?.cells.pc).toBe('299999');
  });
});
