/**
 * The CPU framework, headless, on the TOY machine: the runner on the sim
 * clock (run, stop, step, breakpoints, real instruction times), one Paper row
 * per cycle, memory changes announced, waiting for a device, and switches.
 */
import { describe, expect, it } from 'vitest';
import { Emitter } from '../../core/emitter';
import { PaperRecorder } from '../../core/paper';
import { Sim } from '../../core/sim';
import { binaryLsbFirst, mask, parseLsbFirst, signed, withBit } from './bits';
import { CpuRunner, SwitchRegister, type MemChange, type Preview } from './index';
import { Toy, toyWord, TOY_ORDER_US } from './machines/toy';

function countdown() {
  const sim = new Sim();
  const toy = new Toy();
  // A = 3; loop: A += -1 (at 21) until negative; then store and halt
  toy.memory.load([toyWord('LOAD', 20), toyWord('ADD', 21), toyWord('JNEG', 4), toyWord('JUMP', 1), toyWord('STORE', 22), toyWord('HALT')]);
  toy.memory.write(20, 3);
  toy.memory.write(21, 0xff);
  const paper = new PaperRecorder(sim);
  const runner = new CpuRunner(sim, toy, { paper });
  return { sim, toy, runner, paper };
}

describe('bits', () => {
  it('masks, signs, and writes binary least significant digit first', () => {
    expect(mask(-1, 32)).toBe(0xffffffff);
    expect(mask(2 ** 40 + 5, 40)).toBe(5);
    expect(signed(0xfffffffd, 32)).toBe(-3);
    expect(binaryLsbFirst(24, 5)).toBe('00011');
    expect(parseLsbFirst('00011')).toBe(24);
    expect(withBit(0, 39, true, 40)).toBe(2 ** 39);
  });
});

describe('the runner', () => {
  it('runs to the halt, one sim event per instruction at its real time', () => {
    const { sim, toy, runner, paper } = countdown();
    runner.run();
    const events = sim.runToIdle();
    expect(toy.halted).toBe(true);
    expect(runner.state).toBe('halted');
    expect(signed(toy.memory.read(22), 8)).toBe(-1);
    // LOAD, then 4 × (ADD JNEG) with 3 JUMPs, STORE, HALT
    expect(runner.count).toBe(1 + 4 * 2 + 3 + 2);
    expect(events).toBe(runner.count);
    expect(sim.now).toBe(runner.count * TOY_ORDER_US);
    expect(paper.rows.length).toBe(runner.count);
    expect(paper.rows[0].cells).toEqual({ pc: '0', order: 'LOAD 20', a: '3', mem: '' });
  });

  it('steps exactly one instruction, and stop() lets the one under way finish', () => {
    const { sim, runner } = countdown();
    runner.step();
    expect(runner.current?.preview.decoded.text).toBe('LOAD 20');
    sim.runToIdle();
    expect(runner.count).toBe(1);
    expect(runner.state).toBe('stopped');
    runner.run();
    sim.runFor(TOY_ORDER_US / 2);
    runner.stop();
    sim.runToIdle();
    expect(runner.count).toBe(2);
    expect(runner.state).toBe('stopped');
  });

  it('stops before a breakpoint, and goes on from it when run again', () => {
    const { sim, runner, toy } = countdown();
    runner.breakpoints.add(4);
    runner.run();
    sim.runToIdle();
    expect(runner.state).toBe('stopped');
    expect(toy.PC).toBe(4);
    runner.run();
    sim.runToIdle();
    expect(toy.halted).toBe(true);
  });

  it('announces memory changes, and the phase under way for the Inside view', () => {
    const { sim, runner, toy } = countdown();
    const seen: MemChange[] = [];
    toy.memory.changed.on((c) => seen.push(c));
    runner.run();
    sim.runFor(5);
    expect(runner.phaseAt().phase?.name).toBe('decode');
    sim.runToIdle();
    expect(seen.map((c) => [c.addr, c.after, c.by])).toEqual([[22, 0xff, 'STORE 22']]);
  });

  it('waits for a device that is not ready, then goes on', () => {
    const sim = new Sim();
    const toy = new Toy();
    toy.memory.load([toyWord('HALT')]);
    const wake = new Emitter<void>();
    let ready = false;
    const preview = toy.preview.bind(toy);
    toy.preview = (): Preview | null => {
      const p = preview();
      return p && !ready ? { ...p, blocked: { reason: 'waiting for the tape', wake } } : p;
    };
    const runner = new CpuRunner(sim, toy);
    runner.run();
    expect(runner.state).toBe('waiting');
    sim.after(500, () => {
      ready = true;
      wake.emit();
    });
    sim.runToIdle();
    expect(toy.halted).toBe(true);
    expect(sim.now).toBe(500 + TOY_ORDER_US);
    expect(runner.last?.t0).toBe(0); // the wait belongs to the instruction that waited
  });
});

describe('switches', () => {
  it('a row of switches deposits a word, announced as a change by the switches', () => {
    const toy = new Toy();
    const sw = new SwitchRegister(8);
    sw.toggle(0);
    sw.toggle(7);
    const seen: string[] = [];
    toy.memory.changed.on((c) => seen.push(c.by));
    sw.deposit(toy.memory, 9);
    expect(toy.memory.read(9)).toBe(0x81);
    expect(seen).toEqual(['switches']);
  });
});
