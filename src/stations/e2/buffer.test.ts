/**
 * E2's core buffer register (K-7; spec 1.3: the flip-flop, born at D5, "shows
 * up again at E2 registers"): Whirlwind's parity register, sixteen flip-flops
 * from the flip-flop part between the sense wires and the inhibit wires. A
 * read clears it and the sense pulses set it; the word out and the
 * write-back come from it; with the power off it holds nothing while the cores
 * keep theirs. Only the core has one: the other memories never touch it.
 */
import { describe, expect, it } from 'vitest';
import { us } from '../../core/time';
import { FlipFlop } from '../../parts/flip-flop/model';
import { CORE_STEPS, type MemoryAccess } from '../../parts/memory';
import { mountHeadless } from '../../testing/harness';
import station from './index';
import { BUFFER_TIMES, OPENED_DIGIT, type E2Model } from './model';

function bench(version: string) {
  const b = mountHeadless(station, { version, message: 'THE SAME WORDS HELD FOUR WAYS' });
  return { b, m: b.model as E2Model };
}

describe('E2 v4 · the sense pulses set a register of flip-flops, and the word is written back from it', () => {
  it('a read: cleared as the read currents go on, set by the sense pulses, the word out from it; inhibit on its 0 digits', () => {
    const { b, m } = bench('v4');
    const addr = 7;
    const word = m.words[addr];
    expect(m.core.buffer).toBe(m.buffer);
    let got: MemoryAccess | null = null;
    const t0 = b.sim.now;
    m.read(addr, undefined, (a) => (got = a));
    expect(m.buffer.lastClear).toBe(t0);
    b.sim.runFor(CORE_STEPS.senseAt + BUFFER_TIMES.flipTime + us(0.05));
    expect(m.buffer.value).toBe(word); // in the register long before the data time (2 µs)
    // the write-back's inhibit is on exactly the planes whose flip-flop holds 0
    const inhibited: number[] = [];
    m.core.step.on((s) => {
      if (s.name === 'writeOn') for (let p = 0; p < 16; p++) if (m.core.inhibit(p)) inhibited.push(p);
    });
    b.sim.runToIdle();
    expect(got!.value).toBe(word);
    expect(m.core.register).toBe(word);
    expect(inhibited).toEqual([...Array(16).keys()].filter((p) => Math.floor(word / 2 ** p) % 2 === 0));
    expect(m.core.peek(addr)).toBe(word);
    // the Paper row shows the register, digit 15 first; the Wire lens its clear and set pulses
    const row = b.paper.rows[b.paper.rows.length - 1];
    expect(row.cells.reg).toBe(word.toString(2).padStart(16, '0'));
    const track = b.wire.tracks.find((t) => t.def.id === 'buffer')!;
    expect(track.marks.map((k) => k.text)).toEqual(['clear', `set ${m.buffer.onesOf(word).join(' ')}`]);
  });

  it('a write: the new word is read into the register, and goes into the cores from it', () => {
    const { b, m } = bench('v4');
    m.write(30, 0b0101_1010_0000_1111);
    b.sim.runToIdle();
    expect(m.buffer.value).toBe(0b0101_1010_0000_1111);
    expect(m.core.peek(30)).toBe(0b0101_1010_0000_1111);
    expect(m.buffer.loads).toBe(1);
  });

  it('digit 0 is two triodes solved on the circuit, the other fifteen by the part’s rule, with Whirlwind’s 0.1 µs pulses', () => {
    const { m } = bench('v4');
    expect(m.buffer.bits).toBe(16);
    expect(m.buffer.circuit(OPENED_DIGIT)).toBeInstanceOf(FlipFlop);
    expect(m.buffer.digits.filter((ff) => ff instanceof FlipFlop)).toHaveLength(1);
    expect(m.buffer.times.pulseWidth).toBe(us(0.1));
  });

  it('a power cut: the flip-flops hold nothing while the cores keep the words; the next read sets the register again', () => {
    const { b, m } = bench('v4');
    m.read(3);
    b.sim.runToIdle();
    expect(m.buffer.value).toBe(m.words[3]);
    m.powerCut(1e6);
    expect(m.buffer.powered).toBe(false);
    expect(m.buffer.value).toBe(0);
    b.sim.runToIdle();
    expect(m.intact('core')).toBe(32);
    let got: MemoryAccess | null = null;
    m.read(11, undefined, (a) => (got = a));
    b.sim.runToIdle();
    expect(got!.value).toBe(m.words[11]);
    expect(m.buffer.value).toBe(m.words[11]);
  });

  it('only the core has one: a read of the delay line, the Williams tube or the drum never touches it', () => {
    const { b, m } = bench('v1');
    for (const k of ['delay-line', 'williams', 'drum'] as const) m.read(5, k);
    b.sim.runToIdle();
    expect(m.buffer.clears).toBe(0);
    expect(m.buffer.lastSet).toBeNull();
    m.read(5, 'core');
    b.sim.runToIdle();
    expect(m.buffer.clears).toBe(1);
  });
});
