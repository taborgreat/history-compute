/**
 * The four memories, headless: real latency (waiting for the word to come
 * round on the delay line and the drum; the next action beat on the Williams
 * tube; a fixed cycle on core), the core's destructive read and write-back,
 * and what each keeps through a power cut.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import type { MemoryAccess } from './common';
import { CORE_STEPS, CoreStack } from './core';
import { EDSAC_TANK, MercuryDelayLine } from './delay-line';
import { MagneticDrum } from './drum';
import { MagneticTrack } from './magnetic-recording';
import { WilliamsStore } from './williams';

const WORDS = Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 32);

describe('the access queue', () => {
  it('an access asked for from the last one’s callback runs next, in order, on every memory', () => {
    for (const make of [(s: Sim) => new MercuryDelayLine(s), (s: Sim) => new WilliamsStore(s), (s: Sim) => new MagneticDrum(s), (s: Sim) => new CoreStack(s)]) {
      const sim = new Sim();
      const m = make(sim);
      m.fill(WORDS);
      const got: number[] = [];
      const next = (i: number) => m.read(i, (a) => {
        got.push(a.value);
        if (i < 5) next(i + 1);
      });
      next(0);
      m.read(31, (a) => got.push(a.value));
      sim.runToIdle();
      expect(got, m.name).toEqual([WORDS[0], WORDS[31], WORDS[1], WORDS[2], WORDS[3], WORDS[4], WORDS[5]]);
    }
  });
});

describe('mercury delay line (the EDSAC tank)', () => {
  it('is a loop in time: 1.63 m of mercury at 1,450 m/s is 1.124 ms round, 576 places of 1.95 µs', () => {
    const d = new MercuryDelayLine(new Sim());
    expect(d.delay).toBeCloseTo(1124.1, 1);
    expect(d.slots).toBe(576);
    expect(d.digit).toBeCloseTo(1.9516, 3);
  });

  it('a read waits for the word to come round: the wait depends on where it is, up to one trip', () => {
    const sim = new Sim();
    const d = new MercuryDelayLine(sim);
    d.fill(WORDS);
    const waits: number[] = [];
    for (const w of [0, 5, 17, 31]) {
      sim.runFor(ms(0.2) + w * 3); // ask at an arbitrary moment
      const expected = d.waitFor(w);
      let got: MemoryAccess | null = null;
      d.read(w, (a) => (got = a));
      sim.runToIdle();
      expect(got!.value).toBe(WORDS[w]);
      expect(got!.wait).toBeCloseTo(expected, 6);
      // it began exactly when the word's first digit reached the far crystal
      expect(d.slotAtOutput(got!.startedAt + 1e-6)).toBe(w * EDSAC_TANK.slotsPerWord);
      waits.push(got!.wait);
    }
    expect(Math.max(...waits)).toBeLessThan(d.delay);
    expect(new Set(waits.map((x) => Math.round(x))).size).toBeGreaterThan(1);
  });

  it('a pulse’s place along the tube moves at the speed of sound', () => {
    const sim = new Sim();
    const d = new MercuryDelayLine(sim);
    const u0 = d.positionOf(40);
    sim.runFor(d.delay / 4);
    expect((d.positionOf(40) - u0 + 1) % 1).toBeCloseTo(0.25, 6);
  });

  it('loses everything in one trip when the amplifier stops', () => {
    const sim = new Sim();
    const d = new MercuryDelayLine(sim);
    d.fill(WORDS);
    d.powerOff();
    sim.runFor(d.delay / 2);
    const alive = Array.from({ length: d.slots }, (_, k) => d.pulse(k)).filter(Boolean).length;
    expect(alive).toBeGreaterThan(0);
    sim.runFor(d.delay);
    expect(Array.from({ length: d.slots }, (_, k) => d.pulse(k)).some(Boolean)).toBe(false);
    d.powerOn();
    expect(d.peek(5)).toBe(0);
  });
});

describe('Williams tube (the Baby’s store)', () => {
  it('jumps to any line in the next action beat: no waiting for it to come round', () => {
    const sim = new Sim();
    const w = new WilliamsStore(sim);
    w.fill(WORDS);
    let got: MemoryAccess | null = null;
    sim.runFor(100);
    w.read(29, (a) => (got = a));
    sim.runToIdle();
    expect(got!.value).toBe(WORDS[29]);
    expect(got!.wait).toBeLessThanOrEqual(2 * w.beat);
    expect(got!.doneAt - got!.startedAt).toBe(w.beat);
    expect(w.rasterUs).toBe(64 * 360);
  });

  it('keeps its charge only while regenerated: a cut longer than about 0.2 s loses the pattern', () => {
    const sim = new Sim();
    const w = new WilliamsStore(sim);
    w.fill(WORDS);
    expect(w.charge(3)).toBeGreaterThan(0.85);
    w.powerOff();
    sim.runFor(ms(100));
    expect(w.charge(3)).toBeLessThan(0.5);
    sim.runFor(ms(150));
    expect(w.faded).toBe(true);
    w.powerOn();
    expect(w.peek(1)).toBe(0);
  });
});

describe('magnetic drum (the Ferranti Mark 1’s)', () => {
  it('turns once in 30 ms (2,000 rpm); a read waits for the word to come under the head', () => {
    const sim = new Sim();
    const d = new MagneticDrum(sim);
    expect(d.rpm).toBe(2000);
    d.fill(WORDS);
    sim.runFor(ms(7));
    const expected = d.waitFor(20);
    let got: MemoryAccess | null = null;
    d.read(20, (a) => (got = a));
    sim.runToIdle();
    expect(got!.value).toBe(WORDS[20]);
    expect(got!.wait).toBeCloseTo(expected, 6);
    expect(got!.wait).toBeLessThan(30_000);
    expect(d.cellUnderHead(got!.startedAt + 1e-6)).toBe(20 * 40);
  });

  it('keeps its magnetism through a power cut', () => {
    const sim = new Sim();
    const d = new MagneticDrum(sim);
    d.fill(WORDS);
    d.powerOff();
    sim.runFor(sec(10));
    d.powerOn();
    expect(d.peek(11)).toBe(WORDS[11]);
  });

  it('magnetic recording: a read head feels only the changes', () => {
    const t = new MagneticTrack(8);
    t.writeBits(0, 8, 0b00110100);
    expect(t.readBits(0, 8)).toBe(0b00110100);
    expect([2, 3, 4, 5, 6].map((i) => t.fluxChange(i))).toEqual([1, -1, 1, 0, -1]);
  });
});

describe('magnetic core (Whirlwind’s)', () => {
  it('a read destroys the word (half currents flip only the crossing core to 0, with sense pulses) and writes it back', () => {
    const sim = new Sim();
    const c = new CoreStack(sim);
    c.fill(WORDS);
    const addr = 21;
    const { x, y } = c.xy(addr);
    const value = WORDS[addr];
    let got: MemoryAccess | null = null;
    c.read(addr, (a) => (got = a));
    // half currents on X x and Y y only
    expect(c.lineCurrent('x', x)).toBe(-1);
    expect(c.lineCurrent('y', y)).toBe(-1);
    expect(c.lineCurrent('x', (x + 1) % 16)).toBe(0);
    sim.runFor(CORE_STEPS.senseAt + 0.1);
    // destroyed: the word's cores are all 0 now, but a half-selected neighbour kept its bits
    expect(c.peek(addr)).toBe(0);
    expect(c.peek(addr + 1)).toBe(WORDS[addr + 1]);
    for (let p = 0; p < 16; p++) expect(c.sensed(p)).toBe(Math.floor(value / 2 ** p) % 2 === 1);
    sim.runFor(CORE_STEPS.writeOn - CORE_STEPS.senseAt);
    // inhibit on the planes whose bit is 0
    for (let p = 0; p < 16; p++) expect(c.inhibit(p)).toBe(Math.floor(value / 2 ** p) % 2 === 0);
    sim.runToIdle();
    expect(c.peek(addr)).toBe(value);
    expect(got!.value).toBe(value);
    expect(got!.doneAt - got!.startedAt).toBe(9);
    expect(got!.wait).toBe(0);
  });

  it('keeps every word through a power cut (but not one cut between its read and its write-back)', () => {
    const sim = new Sim();
    const c = new CoreStack(sim);
    c.fill(WORDS);
    c.read(9);
    sim.runFor(3); // read, not yet written back
    c.powerOff();
    sim.runFor(sec(60));
    c.powerOn();
    expect(c.peek(8)).toBe(WORDS[8]);
    expect(c.peek(9)).toBe(0);
  });
});
