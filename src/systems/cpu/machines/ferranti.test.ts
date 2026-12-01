/**
 * The Ferranti Mark 1, headless: Turing's base-32 notation, the function
 * codes, B-modification, the 80-digit accumulator, the hoot loop's pitch from
 * its real timing, and drum page transfers.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { CpuRunner } from '../runner';
import { FerrantiMk1, B32, charsLine, ferrantiWord, functionCode, functionName, lineChars, loadFerranti, loadHootLoop, magneticWord, bExceptional, BEAT_US, DRUM_WRITE_BEATS, DRUM_READ_BEATS } from './ferranti';

function mk() {
  const sim = new Sim();
  const m = new FerrantiMk1(sim);
  const runner = new CpuRunner(sim, m);
  return { sim, m, runner };
}

describe('Turing’s base 32', () => {
  it('the digits are ITA2’s codes read with the first unit lowest', () => {
    expect(B32.length).toBe(32);
    expect([B32.indexOf('E'), B32.indexOf('A'), B32.indexOf('T'), B32.indexOf('£')]).toEqual([1, 3, 16, 31]);
    expect(lineChars(1)).toBe('E///');
    expect(charsLine('E///')).toBe(1);
    expect(charsLine(lineChars(0xabcde))).toBe(0xabcde);
  });

  it('functions are named // T/ /E TE …: digit 14 picks / or T, digits 15–19 the character', () => {
    expect([functionName(0), functionName(1), functionName(2), functionName(3), functionName(63)]).toEqual(['//', 'T/', '/E', 'TE', 'T£']);
    expect(functionCode('TC')).toBe(1 + 2 * 14);
    expect(bExceptional(functionCode('TO'))).toBe(true);
    expect(bExceptional(functionCode('TT'))).toBe(false);
  });
});

describe('the order code', () => {
  it('adds 40-digit numbers into the 80-digit accumulator and multiplies', () => {
    const { sim, m, runner } = mk();
    // 40-digit numbers at 10 (= 3) and 12 (= -5): lines 10,11 and 12,13
    m.store.write(10, 3);
    m.store.write(12, 0xffffb);
    m.store.write(13, 0xfffff);
    loadFerranti(m, [
      [0, 'T½', 10],
      [1, 'TC', 12],
      [2, 'TA', 20],
      [3, '/K', 12],
      [4, '/F', 10],
      [5, '/L', 0],
    ]);
    m.startAt(0);
    runner.run();
    sim.runToIdle();
    expect(m.halted).toBe(true);
    expect(BigInt.asIntN(40, m.read40(20))).toBe(-2n);
    expect(m.Asigned).toBe(-15n);
    // T½ TC TA /K: 5 beats each; /F 9; /L 4
    expect(sim.now).toBe((5 * 4 + 9 + 4) * BEAT_US);
  });

  it('B-modification adds a B-line to the instruction before it is obeyed: a loop down a table', () => {
    const { sim, m, runner } = mk();
    // sum lines 40, 42, 44 (40-digit numbers 1, 2, 3) by counting B1 down from 4 to 0 in steps of 2
    m.store.write(40, 1);
    m.store.write(42, 2);
    m.store.write(44, 3);
    m.store.write(30, 4); // B1 starts at 4
    m.store.write(31, 2); // the step
    m.store.write(32, 1); // jump back: control transfer number = line 2 - 1
    loadFerranti(m, [
      [0, 'T:', 0],
      [1, 'TT', 30, 1], // B1 = 4
      [2, 'TC', 40, 1], // A += S[40 + B1]
      [3, 'TG', 31, 1], // B1 -= 2 (TG: not itself B-modified); Q = its sign
      [4, '/T', 32], // B1 ≥ 0: back to line 2
      [5, '/L', 0],
    ]);
    m.startAt(0);
    runner.run();
    sim.runToIdle();
    expect(m.Asigned).toBe(6n);
    expect(m.bTube.read(1)).toBe(0xffffe); // -2
  });

  it('the hoot loop: /V and a jump, 8 beats a pulse, 1.92 ms: 521 cycles a second', () => {
    const { sim, m, runner } = mk();
    loadHootLoop(m, 2);
    const hoots: number[] = [];
    m.hooted.on((t) => hoots.push(t));
    m.startAt(2);
    runner.run();
    sim.runFor(100_000);
    const gaps = hoots.slice(1).map((t, i) => t - hoots[i]);
    expect(new Set(gaps)).toEqual(new Set([8 * BEAT_US]));
    expect(Math.round(1e6 / gaps[0])).toBe(521);
  });

  it('a magnetic instruction writes a tube to a drum page and reads it back, taking the drum’s time', () => {
    const { sim, m, runner } = mk();
    for (let i = 0; i < 64; i++) m.store.write(128 + i, 1000 + i); // tube 2
    m.store.write(10, magneticWord({ track: 7, write: true, tube: 2 }));
    m.store.write(11, magneticWord({ track: 7, tube: 3 }));
    loadFerranti(m, [
      [0, '/:', 10],
      [1, '/:', 11],
      [2, '/L', 0],
    ]);
    m.startAt(0);
    runner.run();
    sim.runToIdle();
    expect(m.store.read(192 + 5)).toBe(1005); // tube 3, line 5
    expect(m.drum.get(14)?.[63]).toBe(1063);
    expect(sim.now).toBe((DRUM_WRITE_BEATS + DRUM_READ_BEATS + 4) * BEAT_US);
  });

  it('writes instruction words in Turing’s characters', () => {
    expect(lineChars(ferrantiWord('TC', 2))).toBe('@/TC'); // address @/, function TC
    expect(lineChars(ferrantiWord('/P', 0)).slice(2)).toBe('/P');
  });
});
