import { describe, expect, it } from 'vitest';
import { asciiBytes, combinationOf, encodeIta2, ITA2_LTRS, tapeRow5 } from '../../codes';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { PaperTape, TapePunch, TapeReader } from './index';

describe('paper tape', () => {
  it('a hole is a mark: five-hole rows read by eye match the code table', () => {
    const t = new PaperTape(5);
    for (const u of encodeIta2('AE', { shift: 'letters' })) t.append(combinationOf(u));
    expect(t.picture()).toEqual([tapeRow5(0x03), tapeRow5(0x01)]);
    expect(t.rowText(0)).toBe('oo·   '); // A = units 1 and 2: two holes left of the feed hole
    expect(t.rowText(1)).toBe('o ·   '); // E = unit 1
    expect(t.holes(0)).toEqual([true, true, false, false, false]);
  });

  it('eight-hole tape for ASCII, the feed holes after the third track', () => {
    const t = new PaperTape(8);
    t.append(asciiBytes('A')[0]);
    expect(t.rowText(0)).toBe('o  ·   o ');
  });

  it('the punch punches one row per cycle and steps the tape', () => {
    const sim = new Sim();
    const t = new PaperTape(5);
    const p = new TapePunch(sim, t, { cycleUs: ms(100) });
    p.feedBlank(3);
    for (const c of [0x03, 0x01, 0x10]) p.punch(c);
    sim.runToIdle();
    expect(t.codes()).toEqual([0, 0, 0, 0x03, 0x01, 0x10]);
    expect(t.dataCodes()).toEqual([0x03, 0x01, 0x10]);
    expect(p.count).toBe(3);
    expect(sim.now).toBe(ms(600));
  });

  it('a wrong row is erased by backing up and punching every hole', () => {
    const sim = new Sim();
    const t = new PaperTape(5);
    const p = new TapePunch(sim, t, { cycleUs: ms(100) });
    p.punch(0x03);
    sim.runToIdle();
    p.backspace();
    p.punch(ITA2_LTRS);
    sim.runToIdle();
    expect(t.codes()).toEqual([0x1f]);
    expect(t.erased.has(0)).toBe(true);
  });

  it('the reader holds each row until it is taken, then steps on; it stops at the end', () => {
    const sim = new Sim();
    const t = new PaperTape(5);
    [0x03, 0x01, 0x10].forEach((c) => t.append(c));
    const r = new TapeReader(sim);
    r.load(t);
    const got: number[] = [];
    let out = false;
    r.tapeOut.on(() => (out = true));
    r.start((code) => {
      got.push(code);
      sim.after(ms(150), () => r.ready()); // a transmitter taking 150 ms a character
    });
    sim.runToIdle();
    expect(got).toEqual([0x03, 0x01, 0x10]);
    expect(out).toBe(true);
    expect(r.running).toBe(false);
  });

  /** A reader feeding a transmitter that takes 150 ms a character; returns what went out. */
  const reading = (senseUs = 0) => {
    const sim = new Sim();
    const t = new PaperTape(5);
    [0x03, 0x01, 0x10, 0x07].forEach((c) => t.append(c));
    const r = new TapeReader(sim, { senseUs, motionUs: ms(12) });
    r.load(t);
    const got: number[] = [];
    const sink = (code: number) => {
      got.push(code);
      sim.after(ms(150), () => r.ready());
    };
    return { sim, r, got, sink };
  };

  it('stopAfterCurrent: the row going out finishes, the tape feeds past it, and a restart never sends it twice', () => {
    const { sim, r, got, sink } = reading();
    r.start(sink);
    sim.runFor(ms(200)); // the second row is going out
    r.stopAfterCurrent();
    expect(r.running).toBe(true);
    expect(r.stopping).toBe(true);
    sim.runFor(ms(200));
    expect(r.running).toBe(false);
    expect(r.position).toBe(2);
    r.start(sink);
    sim.runToIdle();
    expect(got).toEqual([0x03, 0x01, 0x10, 0x07]);
    // where stop() at the same moment leaves the row under the pins, to be read again
    const b = reading();
    b.r.start(b.sink);
    b.sim.runFor(ms(200));
    b.r.stop();
    b.sim.runFor(ms(200));
    b.r.start(b.sink);
    b.sim.runToIdle();
    expect(b.got).toEqual([0x03, 0x01, 0x01, 0x10, 0x07]);
  });

  it('stopAfterCurrent between rows stops at once; on the last row the tape runs out as usual', () => {
    const { sim, r, got, sink } = reading(ms(30));
    r.start(sink);
    sim.runFor(ms(10)); // the pins have not sensed the first row yet
    r.stopAfterCurrent();
    expect(r.running).toBe(false);
    expect(r.position).toBe(0);
    r.start(sink);
    sim.runFor(ms(30 + 150 * 3 + 30 * 3 + 20)); // into the last row
    let out = false;
    r.tapeOut.on(() => (out = true));
    r.stopAfterCurrent();
    sim.runToIdle();
    expect(got).toEqual([0x03, 0x01, 0x10, 0x07]);
    expect(out).toBe(true);
    expect(r.running).toBe(false);
  });
});
