/**
 * A register of flip-flops (K-7, for E2's core memory): digit i holds bit i;
 * the clear line pulses every digit's 0 input, the set lines the 1 inputs of
 * the digits named; a load clears and then reads a word in; the power going
 * leaves nothing held. Opened digits are solved as circuits and keep the same
 * timings as the rest, which work by their rule.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { us } from '../../core/time';
import { FlipFlop, RuleFlipFlop } from './model';
import { FlipFlopRegister } from './register';

const WHIRLWIND = { flipTime: us(0.2), resolvingTime: us(0.5), pulseWidth: us(0.1) };

describe('a register of flip-flops', () => {
  it('set pulses store 1s, a change-over later; the clear line puts every digit back to 0', () => {
    const sim = new Sim();
    const reg = new FlipFlopRegister(sim, { bits: 16, name: 'PAR', times: WHIRLWIND });
    expect(reg.value).toBe(0);
    reg.setDigits([0, 3, 15]);
    expect(reg.value).toBe(0); // the pairs are still changing over
    sim.runFor(us(0.25));
    expect(reg.value).toBe(1 + 8 + 32768);
    expect(reg.binary()).toBe('1000000000001001');
    // setting a digit that holds 1 already changes nothing; the others stay as they are
    reg.setDigits([3, 4]);
    sim.runFor(us(0.25));
    expect(reg.value).toBe(1 + 8 + 16 + 32768);
    reg.clear();
    expect(reg.lastClear).toBe(sim.now);
    sim.runFor(us(0.25));
    expect(reg.value).toBe(0);
    expect(reg.clears).toBe(1);
  });

  it('load: the clear, then the word read in once the clear is done', () => {
    const sim = new Sim();
    const reg = new FlipFlopRegister(sim, { bits: 16, times: WHIRLWIND });
    reg.setDigits([1, 2]);
    sim.runFor(us(1));
    const changes: string[] = [];
    reg.changed.on((c) => changes.push(`${c.t.toFixed(2)}:${c.digit}=${c.q ? 1 : 0}`));
    const t0 = sim.now;
    reg.load(0b10001);
    expect(reg.readInAfter).toBeCloseTo(us(0.3), 9);
    sim.runToIdle();
    expect(reg.value).toBe(17);
    // digits 1 and 2 cleared a change-over after the clear; 0 and 4 read in after that
    expect(changes).toEqual([
      `${(t0 + 0.2).toFixed(2)}:1=0`,
      `${(t0 + 0.2).toFixed(2)}:2=0`,
      `${(t0 + 0.5).toFixed(2)}:0=1`,
      `${(t0 + 0.5).toFixed(2)}:4=1`,
    ]);
    expect(reg.loads).toBe(1);
  });

  it('opened digits are two triodes solved as a circuit, with the same timings as the digits worked by rule', () => {
    const sim = new Sim();
    const reg = new FlipFlopRegister(sim, { bits: 4, times: WHIRLWIND, opened: [0] });
    expect(reg.circuit(0)).toBeInstanceOf(FlipFlop);
    expect(reg.circuit(1)).toBeNull();
    expect(reg.digits[1]).toBeInstanceOf(RuleFlipFlop);
    const at: Record<number, number> = {};
    reg.changed.on((c) => (at[c.digit] ??= c.t));
    reg.setDigits([0, 1]);
    sim.runToIdle();
    expect(reg.value).toBe(3);
    expect(at[0]).toBe(at[1]);
    // the opened pair's own tubes: B conducts and holds A cut off
    expect(reg.circuit(0)!.conductingSide).toBe(1);
    expect(reg.circuit(0)!.neon(1)).toBe(true);
  });

  it('with the power off nothing is held and pulses do nothing; back on, each digit comes up one way or the other', () => {
    const sim = new Sim();
    const reg = new FlipFlopRegister(sim, { bits: 8, times: WHIRLWIND });
    reg.load(0xa5);
    reg.powerOff();
    sim.runToIdle();
    expect(reg.value).toBe(0);
    expect(reg.digits.map((ff) => ff.value).join('')).toBe('00000000'); // the read-in never came: the tubes were out
    reg.setDigits([0]);
    expect(reg.lastSet).toBeNull();
    expect(reg.state().holds).toMatch(/power is off/);
    reg.powerOn((d) => (d % 2 ? 1 : 0));
    sim.runToIdle();
    expect(reg.value).toBe(0b10101010);
    // by default the sim's seeded random numbers say which way each comes up: the same every run
    const again = () => {
      const s = new Sim();
      const r = new FlipFlopRegister(s, { bits: 16, times: WHIRLWIND });
      r.powerOff();
      r.powerOn();
      s.runToIdle();
      return r.value;
    };
    expect(again()).toBe(again());
  });
});
