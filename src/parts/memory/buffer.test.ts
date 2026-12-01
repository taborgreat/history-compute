/**
 * The core stack's buffer register (K-7): with a register of flip-flops
 * between the sense wires and the inhibit wires, a read clears it, the
 * strobed sense pulses set it to the word, the word out is what it holds, and
 * the write-back is driven from it; a write reads the new word into it first.
 * Without one, the core stack works as before.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { us } from '../../core/time';
import { FlipFlopRegister } from '../flip-flop/register';
import { CORE_STEPS, CoreStack, type MemoryAccess } from './index';

const TIMES = { flipTime: us(0.2), resolvingTime: us(0.5), pulseWidth: us(0.1) };

function stack() {
  const sim = new Sim();
  const core = new CoreStack(sim);
  const reg = new FlipFlopRegister(sim, { bits: core.bits, name: 'buffer', times: TIMES });
  core.buffer = reg;
  const words = Array.from({ length: 32 }, (_, i) => (i * 2654435761) % 65536);
  core.fill(words);
  return { sim, core, reg, words };
}

describe('the core stack’s buffer register', () => {
  it('a read: cleared as the read currents go on, set by the sense pulses, and the word out is what it holds', () => {
    const { sim, core, reg, words } = stack();
    reg.setDigits([2, 9]); // something left over from before
    sim.runFor(us(1));
    let got: MemoryAccess | null = null;
    const t0 = sim.now;
    core.read(13, (a) => (got = a));
    expect(reg.lastClear).toBe(t0);
    sim.runFor(CORE_STEPS.senseAt + us(0.05));
    expect(reg.lastSet!.digits).toEqual(reg.onesOf(words[13]));
    sim.runFor(us(0.3));
    expect(reg.value).toBe(words[13]); // in the register well before the data time
    sim.runToIdle();
    expect(core.register).toBe(words[13]);
    expect(got!.value).toBe(words[13]);
    expect(core.peek(13)).toBe(words[13]); // written back
  });

  it('the write-back is driven from the register: a digit set in it after the strobe is written into the cores', () => {
    const { sim, core, reg, words } = stack();
    const addr = 5;
    const spare = [...Array(16).keys()].find((p) => Math.floor(words[addr] / 2 ** p) % 2 === 0)!;
    core.read(addr);
    // between the data time and the write currents, a stray pulse sets one more digit
    sim.at(sim.now + CORE_STEPS.readOff, () => reg.setDigits([spare]));
    const inhibits: number[] = [];
    core.step.on((s) => {
      if (s.name === 'writeOn') for (let p = 0; p < 16; p++) if (core.inhibit(p)) inhibits.push(p);
    });
    sim.runToIdle();
    expect(core.peek(addr)).toBe(words[addr] + 2 ** spare);
    expect(inhibits).not.toContain(spare);
  });

  it('a write: the new word is read into the register, the read half clears the cores (no strobe), the write half writes it', () => {
    const { sim, core, reg } = stack();
    core.write(20, 0b1010_0000_0000_0011);
    expect(reg.loads).toBe(1);
    sim.runToIdle();
    expect(reg.value).toBe(0b1010_0000_0000_0011);
    expect(core.peek(20)).toBe(0b1010_0000_0000_0011);
  });

  it('without a buffer the stack works as before', () => {
    const sim = new Sim();
    const core = new CoreStack(sim);
    core.fill([7, 9]);
    let got: MemoryAccess | null = null;
    core.read(1, (a) => (got = a));
    sim.runToIdle();
    expect(got!.value).toBe(9);
    expect(core.register).toBe(9);
    expect(core.peek(1)).toBe(9);
  });
});
