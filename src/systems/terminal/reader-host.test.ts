/**
 * The Model 33's reader under program control (`readerControl: 'host'`,
 * `port.readerAdvance()`), and a new line typed as RETURN alone (`newline:
 * 'cr'` on strokesFor, the Typist and bindModel33Keys), headless. The defaults
 * ('manual', 'crlf') are what every other test of the terminal runs.
 */
import { describe, expect, it } from 'vitest';
import type { KeyHandlers, Stage } from '../../bench/stage';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { PaperTape } from '../../parts/paper-tape';
import { Model33, strokesFor, Typist, type PortChar } from './index';
import { bindModel33Keys } from './view';

/** A tape of the given codes, with the eighth hole punched (as the PDP-8's tapes were). */
function tape(codes: number[]): PaperTape {
  const t = new PaperTape(8, 'test tape');
  for (const c of codes) t.append(c | 0x80);
  return t;
}

function setup(readerControl?: 'manual' | 'auto' | 'host') {
  const sim = new Sim();
  const tty = new Model33(sim, { set: 'ASR', parity: 'mark', readerControl });
  const got: PortChar[] = [];
  tty.port.received.on((c) => got.push(c));
  return { sim, tty, got, port: tty.port };
}

describe('the reader under program control (readerControl: host)', () => {
  it('at START it holds each row until the host lets it go: one row for each readerAdvance()', () => {
    const { sim, tty, got, port } = setup('host');
    tty.loadReader(tape([0x41, 0x42, 0x43]));
    tty.setReaderLever('start');
    sim.runFor(sec(1));
    expect(got.length).toBe(0);
    expect(tty.readerHolding).toBe(true);
    expect(tty.readerRunning).toBe(true);
    expect(tty.state().reader).toBe('START, holding row 1 for the computer');
    port.readerAdvance?.();
    sim.runFor(sec(1));
    expect(got.map((c) => c.code)).toEqual([0x41]);
    expect(tty.readerHolding).toBe(true);
    port.readerAdvance?.(); // B goes at once
    sim.runFor(ms(50));
    port.readerAdvance?.();
    port.readerAdvance?.(); // twice while B goes out: one leave (not counted), used up as C starts
    sim.runFor(sec(1));
    expect(got.map((c) => c.code)).toEqual([0x41, 0x42, 0x43]);
    // C followed B with no gap: the leave came before B's stop units were over
    expect(got[2].t - got[1].t).toBeCloseTo(1e5, 6);
  });

  it('the leave lasts only until the next character starts: a row more needs another', () => {
    const { sim, tty, got, port } = setup('host');
    tty.loadReader(tape([0x41, 0x42, 0x43]));
    tty.setReaderLever('start');
    port.readerAdvance?.(); // A goes at once; the leave is used up as it starts
    sim.runFor(ms(50));
    port.readerAdvance?.();
    port.readerAdvance?.(); // while A goes out: lets B go, once
    sim.runFor(sec(1));
    expect(got.map((c) => c.code)).toEqual([0x41, 0x42]);
    expect(tty.readerHolding).toBe(true);
  });

  it('a host that lets the next row go as each character arrives reads ten rows a second, as the free reader does', () => {
    const run = (mode: 'manual' | 'host') => {
      const { sim, tty, got, port } = setup(mode);
      if (mode === 'host') port.received.on(() => port.readerAdvance?.());
      port.readerAdvance?.(); // the host is waiting before the lever goes to START (the RIM loader's KCC)
      tty.loadReader(tape([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => 0x40 + n)));
      tty.setReaderLever('start');
      sim.runUntilTrue(() => !tty.readerRunning, { within: sec(5) });
      return { t: sim.now, times: got.map((c) => c.t) };
    };
    const free = run('manual');
    const host = run('host');
    expect(host.times.length).toBe(10);
    expect(host.times).toEqual(free.times);
    expect(host.t).toBe(free.t);
    expect(host.times[9] - host.times[0]).toBeCloseTo(9 * 1e5, 6);
  });

  it('the leave is used up as the next character starts on the line: a key typed in between takes it', () => {
    const { sim, tty, got, port } = setup('host');
    tty.loadReader(tape([0x41, 0x42]));
    port.readerAdvance?.();
    new Typist(sim, tty, { cps: 5 }).type('Z');
    sim.runFor(sec(0.5));
    tty.setReaderLever('start');
    sim.runFor(sec(1));
    // the Z went to the host; the reader still waits for a leave of its own
    expect(got.map((c) => String.fromCharCode(c.code))).toEqual(['Z']);
    expect(tty.readerHolding).toBe(true);
    // and a reader holding a row does not lock the keys (it is not sending)
    expect(tty.canType).toBe(true);
    port.readerAdvance?.();
    sim.runFor(sec(0.5));
    expect(got.map((c) => String.fromCharCode(c.code))).toEqual(['Z', 'A']);
  });

  it('STOP on a held row stops at once; START again holds the same row; tape out stops the reader', () => {
    const { sim, tty, got, port } = setup('host');
    tty.loadReader(tape([0x41, 0x42]));
    tty.setReaderLever('start');
    sim.runFor(ms(200));
    tty.setReaderLever('stop');
    expect([tty.readerRunning, tty.readerHolding]).toEqual([false, false]);
    tty.setReaderLever('start');
    sim.runFor(ms(200));
    expect(tty.readerHolding).toBe(true);
    port.received.on(() => port.readerAdvance?.());
    port.readerAdvance?.();
    sim.runFor(sec(1));
    expect(got.map((c) => c.code)).toEqual([0x41, 0x42]);
    expect(tty.readerRunning).toBe(false);
  });

  it('the free reader (the default) ignores readerAdvance and sends the tape at once', () => {
    const { sim, tty, got, port } = setup();
    expect(tty.readerControl).toBe('manual');
    tty.loadReader(tape([0x41, 0x42, 0x43]));
    port.readerAdvance?.();
    tty.setReaderLever('start');
    sim.runFor(sec(1));
    expect(got.map((c) => c.code)).toEqual([0x41, 0x42, 0x43]);
    expect(tty.readerHolding).toBe(false);
  });
});

describe('a new line as RETURN alone (newline: cr)', () => {
  it('strokesFor and the Typist: RETURN then LINE FEED by default, RETURN alone with cr', () => {
    const sim = new Sim();
    const tty = new Model33(sim, { set: 'KSR' });
    expect(strokesFor(tty, '\n')!.map((s) => s.key)).toEqual(['cr', 'lf']);
    expect(strokesFor(tty, '\n', { newline: 'cr' })!.map((s) => s.key)).toEqual(['cr']);
    const sent = (newline?: 'cr' | 'crlf') => {
      const s = new Sim();
      const t = new Model33(s, { set: 'KSR' });
      const codes: number[] = [];
      t.port.received.on((c) => codes.push(c.code));
      new Typist(s, t, { cps: 10, newline }).type('HI\n');
      s.runFor(sec(2));
      return codes;
    };
    expect(sent()).toEqual([0x48, 0x49, 0x0d, 0x0a]);
    expect(sent('cr')).toEqual([0x48, 0x49, 0x0d]);
  });

  it('bindModel33Keys: Enter is RETURN alone with newline cr, RETURN LINE FEED with crlf or by default', () => {
    const enter = (newline?: 'cr' | 'crlf') => {
      const sim = new Sim();
      const tty = new Model33(sim, { set: 'KSR' });
      const handlers = new Map<string, KeyHandlers[]>();
      const stage = {
        keys: {
          on: (key: string, h: KeyHandlers) => {
            handlers.set(key, [...(handlers.get(key) ?? []), h]);
            return () => {};
          },
        },
      } as unknown as Stage;
      bindModel33Keys(stage, sim, tty, new Typist(sim, tty, { cps: 10 }), { newline, ctrl: false });
      const codes: number[] = [];
      tty.port.received.on((c) => codes.push(c.code));
      const e = { key: 'Enter', repeat: false, timeStamp: 0, ctrlKey: false } as unknown as KeyboardEvent;
      for (const h of handlers.get('Enter') ?? []) h.down?.(e);
      sim.runFor(sec(1));
      return codes;
    };
    expect(enter()).toEqual([0x0d, 0x0a]);
    expect(enter('crlf')).toEqual([0x0d, 0x0a]);
    expect(enter('cr')).toEqual([0x0d]);
  });
});
