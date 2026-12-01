/**
 * The Manchester Baby, headless: its seven instructions exactly, Kilburn's
 * programs to the right answer through the runner on the sim clock, the
 * panel's bit-by-bit entry, and the Paper trace.
 */
import { describe, expect, it } from 'vitest';
import { PaperRecorder } from '../../../core/paper';
import { Sim } from '../../../core/sim';
import { CpuRunner } from '../runner';
import { Baby, BabyPanel, babyLine, babyWord, decodeBaby, babyInstructionBits } from './baby';
import { highestFactorAnswer, KILBURN_AMENDED, KILBURN_ORIGINAL, programImage, searchImage, searchResult } from './baby-programs';

function machine(image: number[], digitUs = 10) {
  const sim = new Sim();
  const baby = new Baby({ digitUs });
  baby.loadImage(image);
  const paper = new PaperRecorder(sim);
  const runner = new CpuRunner(sim, baby, { paper });
  return { sim, baby, runner, paper };
}

describe('the Baby’s instructions', () => {
  it('encodes line in digits 0–4 and function in 13–15, written least significant digit first', () => {
    const w = babyWord('LDN', 24);
    expect(w).toBe(24 + 2 * 8192);
    expect(babyInstructionBits(w)).toBe('00011 010');
    expect(decodeBaby(w).original).toBe('-24 to C');
    expect(decodeBaby(babyWord('JRP', 20)).original).toBe('Add 20 to Cl');
    expect(decodeBaby(5 << 13).op).toBe('SUB'); // function 5 obeys as 4
    expect(babyLine('NUM -3')).toBe(0xfffffffd);
  });

  it('increments CI before fetching: the first instruction is in line 1, and a jump stores target − 1', () => {
    const img = new Array(32).fill(0);
    img[1] = babyLine('LDN 10');
    img[2] = babyLine('JMP 11'); // CI ← [11] = 4: next is line 5
    img[5] = babyLine('STO 12');
    img[6] = babyLine('STP');
    img[10] = babyLine('NUM 7');
    img[11] = babyLine('NUM 4');
    const { sim, baby, runner } = machine(img);
    runner.run();
    sim.runToIdle();
    expect(baby.stopFF).toBe(true);
    expect(baby.CI).toBe(6); // the Stop's own line
    expect(baby.store.readSigned(12)).toBe(-7);
    expect(runner.count).toBe(4);
  });

  it('Test skips the next instruction only when A is negative (zero does not skip)', () => {
    const img = new Array(32).fill(0);
    img[1] = babyLine('LDN 20'); // A = -0 = 0
    img[2] = babyLine('CMP');
    img[3] = babyLine('STP'); // reached: 0 is not negative
    img[4] = babyLine('STP');
    const a = machine(img);
    a.runner.run();
    a.sim.runToIdle();
    expect(a.baby.CI).toBe(3);
    img[20] = 1; // A = -1
    const b = machine(img);
    b.runner.run();
    b.sim.runToIdle();
    expect(b.baby.CI).toBe(4); // the Stop on 3 was skipped (S1 added 2)
    expect(b.runner.count).toBe(3);
  });

  it('takes four beats of 36 digit periods an instruction: 1.44 ms at 10 µs', () => {
    const img = new Array(32).fill(0);
    img[1] = babyLine('STP');
    const { sim, runner, baby } = machine(img);
    expect(baby.barUs).toBe(1440);
    runner.run();
    sim.runToIdle();
    expect(sim.now).toBe(1440);
  });
});

describe('Kilburn’s highest factor routine runs to the right answer', () => {
  it('the original (17 instructions): 2¹⁸ → 131072, line 20 holding one less', () => {
    const { sim, baby, runner } = machine(programImage(KILBURN_ORIGINAL));
    runner.trace = false;
    const t = performance.now();
    runner.run();
    sim.runToIdle(5_000_000);
    const wall = performance.now() - t;
    expect(baby.stopFF).toBe(true);
    expect(baby.CI).toBe(17); // "CR no. should be 17"
    expect(baby.A).toBe(0);
    expect(highestFactorAnswer(KILBURN_ORIGINAL, baby.store.words)).toBe(131072);
    expect(baby.store.readSigned(20)).toBe(131071);
    expect(baby.store.readSigned(24)).toBe(0);
    expect(runner.count).toBe(2_097_157);
    // 2,097,157 bars of 1.44 ms: about 50 minutes of the machine's time
    expect(sim.now).toBe(2_097_157 * 1440);
    console.info(`original: ${runner.count} instructions, ${(sim.now / 6e7).toFixed(1)} min simulated, ${wall.toFixed(0)} ms wall`);
  }, 60_000);

  it('the amended (18 July 1948): the answer in line 27', () => {
    const { sim, baby, runner } = machine(programImage(KILBURN_AMENDED));
    runner.trace = false;
    runner.run();
    sim.runToIdle(5_000_000);
    expect(baby.stopFF).toBe(true);
    expect(baby.CI).toBe(13);
    expect(baby.store.readSigned(27)).toBe(131072);
    expect(baby.store.readSigned(26)).toBe(-131072);
    expect(runner.count).toBe(2_097_154);
  }, 60_000);

  it('the June 1948 test numbers: 3141 → 1047, 4537 → 349', () => {
    for (const [a, want] of [
      [3141, 1047],
      [4537, 349],
    ]) {
      const img = programImage(KILBURN_AMENDED);
      img[23] = -a >>> 0;
      img[24] = (a - 1) >>> 0;
      const { sim, baby, runner } = machine(img);
      runner.run();
      sim.runToIdle();
      expect(baby.store.readSigned(27)).toBe(want);
    }
  });
});

describe('the panel: entering words bit by bit, and changing them as the program runs', () => {
  it('KSC clears the store; in Man the line switches pick the line; each typewriter button writes one digit', () => {
    const sim = new Sim();
    const baby = new Baby();
    const panel = new BabyPanel(baby, new CpuRunner(sim, baby));
    baby.store.write(3, 99);
    baby.ksc();
    expect(baby.store.read(3)).toBe(0);
    baby.setStat('man');
    baby.setLineNumber(24);
    for (const k of [3, 4, 14]) panel.press(k), panel.release(k); // LDN 24
    expect(baby.store.read(24)).toBe(babyWord('LDN', 24));
    baby.setWriteErase('erase');
    panel.press(14);
    expect(baby.store.read(24)).toBe(24);
    baby.klc();
    expect(baby.store.read(24)).toBe(0);
  });

  it('KCC clears control and accumulator; KC obeys one instruction with CS at Stop', () => {
    const sim = new Sim();
    const baby = new Baby();
    const runner = new CpuRunner(sim, baby);
    const panel = new BabyPanel(baby, runner);
    baby.loadImage(programImage(KILBURN_AMENDED));
    baby.CI = 9;
    baby.A = 5;
    baby.kcc();
    expect([baby.CI, baby.A]).toEqual([0, 0]);
    panel.kc();
    sim.runToIdle();
    expect(runner.count).toBe(1);
    expect(baby.CI).toBe(1);
    expect(baby.store.readSigned(26)).toBe(0); // only line 1 (LDN 24) ran
    expect(baby.A >>> 0).toBe(-262143 >>> 0);
  });

  it('pressing typewriter buttons while it runs writes into every line it touches', () => {
    const img = new Array(32).fill(0);
    img[1] = babyLine('LDN 20');
    img[2] = babyLine('JMP 21'); // back to line 1, forever
    img[21] = 0;
    const sim = new Sim();
    const baby = new Baby();
    baby.loadImage(img);
    const runner = new CpuRunner(sim, baby);
    const panel = new BabyPanel(baby, runner);
    panel.setCS('run');
    sim.runFor(10_000);
    // hold 13, 14 and 15: the next instruction fetched has function 7 (Stop)
    for (const k of [13, 14, 15]) panel.press(k);
    sim.runFor(10_000);
    expect(baby.stopFF).toBe(true);
    expect((baby.store.read(1) >>> 13) & 7).toBe(7);
  });
});

describe('the search: the message’s letters as numbers beside the program', () => {
  it('finds N in TEA AT TEN (teleprinter codes) by changing its own instruction', () => {
    // ITA2: T 16, E 1, A 3, space 4, N 12
    const codes = [16, 1, 3, 4, 3, 16, 4, 16, 1, 12];
    const { sim, baby, runner } = machine(searchImage(codes, 12));
    runner.run();
    sim.runToIdle();
    expect(baby.stopFF).toBe(true);
    const r = searchResult(baby.store.words);
    expect(r).toEqual({ line: 31, code: 12 });
    expect(baby.A >>> 0).toBe(0xffffffff);
  });
});

describe('the Paper trace: one row per cycle', () => {
  it('writes PC, instruction, accumulator and memory changed', () => {
    const { sim, runner, paper } = machine(programImage(KILBURN_AMENDED));
    for (let i = 0; i < 4; i++) {
      runner.step();
      sim.runToIdle();
    }
    expect(paper.rows.length).toBe(4);
    expect(paper.rows[0].cells).toMatchObject({ ci: '1', bits: '00011 010', a: String(-262143) });
    expect(paper.rows[1].cells.mem).toBe(`26 ← ${-262143}`);
    expect(paper.rows[3].cells.mem).toBe('27 ← 262143');
  });

  it('starts a fresh sheet instead of letting the sheet overflow', () => {
    const { sim, runner, paper } = machine(programImage(KILBURN_AMENDED));
    runner.run();
    sim.runFor(1440 * 9000);
    expect(runner.count).toBe(9000);
    expect(paper.rows.length).toBeLessThanOrEqual(4000);
    expect(paper.title).toContain('sheet 3');
  });
});
