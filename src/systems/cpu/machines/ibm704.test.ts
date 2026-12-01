/**
 * The IBM 704 and its FORTRAN: orders, floating point, and whole programs
 * compiled from cards, run on the clock at the 704's speed.
 */
import { describe, expect, it } from 'vitest';
import { punchCard } from '../../../codes/card';
import { Emitter } from '../../../core/emitter';
import { Sim } from '../../../core/sim';
import { CpuRunner } from '../runner';
import { bcdFromPunches, bcdOf, packBcd, unpackBcd } from './ibm704-bcd';
import { decode704, fixedValue, fixedWord, floatValue, floatWord, i704, Ibm704, octal12 } from './ibm704';
import { compileFortran, FortranIo, loadObject, parseFormat, writeNumber, type CardSource704 } from './ibm704-fortran';

/** Cards that are always ready (no reader timing). */
function cards(texts: string[]): CardSource704 & { left: number } {
  const queue = [...texts];
  const wake = new Emitter<void>();
  let waiting = false;
  return {
    get ready() {
      return waiting;
    },
    get exhausted() {
      return !waiting && queue.length === 0;
    },
    wake,
    request() {
      if (!waiting && queue.length) {
        waiting = true;
        wake.emit();
      }
    },
    take() {
      if (!waiting) return null;
      waiting = false;
      return punchCard(queue.shift()!, '026-fortran');
    },
    get left() {
      return queue.length;
    },
  };
}

function runProgram(source: string[], data: string[] = []) {
  const sim = new Sim();
  const cpu = new Ibm704();
  const lines: string[] = [];
  const io = new FortranIo(cards(data), { write: (l) => lines.push(l) });
  const prog = compileFortran(source);
  expect(prog.errors).toEqual([]);
  loadObject(cpu, prog, io);
  const runner = new CpuRunner(sim, cpu);
  runner.run();
  sim.runToIdle(2_000_000);
  return { cpu, prog, lines, runner, sim, io };
}

const f = (label: string, text: string) => `${label.padStart(5, ' ')} ${text}`;

describe('IBM 704 orders', () => {
  it('fixed point: CLA, ADD, SUB, STO in sign and magnitude, 2 cycles (24 µs) each', () => {
    const sim = new Sim();
    const cpu = new Ibm704();
    cpu.core.load([i704('CLA', 0o200), i704('ADD', 0o201), i704('SUB', 0o202), i704('STO', 0o203), i704('HPR')], 0o100);
    cpu.core.load([fixedWord(5), fixedWord(-12), fixedWord(3)], 0o200);
    cpu.start(0o100);
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(fixedValue(cpu.core.read(0o203))).toBe(-10);
    expect(sim.now).toBe(5 * 24);
    expect(r.count).toBe(5);
  });

  it('indexing subtracts: CLA 210,1 with index A = 3 loads location 205', () => {
    const cpu = new Ibm704();
    cpu.core.write(0o205, fixedWord(42));
    cpu.core.load([i704('LXD', 0o300, 1), i704('CLA', 0o210, 1), i704('HPR')], 0o100);
    cpu.core.write(0o300, fixedWord(3));
    cpu.start(0o100);
    const sim = new Sim();
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(fixedValue(cpu.acWord)).toBe(42);
    expect(decode704(i704('CLA', 0o210, 1)).text).toBe('CLA 210,1');
  });

  it('TSX leaves the 2’s complement of its location; TRA 1,4 comes back to the next word', () => {
    const cpu = new Ibm704();
    cpu.core.load([i704('TSX', 0o200, 4), i704('HPR', 1)], 0o100);
    cpu.core.load([i704('CLA', 0o300), i704('TRA', 1, 4)], 0o200);
    cpu.core.write(0o300, fixedWord(9));
    cpu.start(0o100);
    const sim = new Sim();
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(cpu.ir[2]).toBe(32768 - 0o100);
    expect(cpu.ilc).toBe(0o102);
    expect(fixedValue(cpu.acWord)).toBe(9);
  });

  it('floating point: FAD, FMP and FDP give 704 normalized numbers; FAD takes 7 cycles, FMP 17, FDP 18', () => {
    const cpu = new Ibm704();
    cpu.core.load([i704('CLA', 0o200), i704('FAD', 0o201), i704('STO', 0o210), i704('LDQ', 0o200), i704('FMP', 0o201), i704('STO', 0o211), i704('CLA', 0o202), i704('FDP', 0o203), i704('STQ', 0o212), i704('HPR')], 0o100);
    cpu.core.load([floatWord(1.5), floatWord(2.25), floatWord(7), floatWord(2)], 0o200);
    cpu.start(0o100);
    const sim = new Sim();
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(floatValue(cpu.core.read(0o210))).toBe(3.75);
    expect(floatValue(cpu.core.read(0o211))).toBe(3.375);
    expect(floatValue(cpu.core.read(0o212))).toBe(3.5);
    expect(octal12(floatWord(1))).toBe('201400000000');
    expect(sim.now).toBe((2 + 7 + 2 + 2 + 17 + 2 + 2 + 18 + 2 + 2) * 12);
  });

  it('the BCD code follows the card: A is 21, J 41, S 62, blank 60, 0 is 00', () => {
    expect(bcdOf('A')).toBe(0o21);
    expect(bcdOf('J')).toBe(0o41);
    expect(bcdOf('S')).toBe(0o62);
    expect(bcdOf(' ')).toBe(0o60);
    expect(bcdOf('0')).toBe(0);
    expect(bcdOf(',')).toBe(0o73);
    expect(bcdFromPunches([12, 4, 8])).toBe(bcdOf(')'));
    expect(unpackBcd(packBcd('HELLO'))).toBe('HELLO ');
  });
});

describe('FORTRAN on the 704', () => {
  it('compiles assignment, fixed and floating arithmetic and conversion, and PRINTs under a FORMAT', () => {
    const { lines, prog } = runProgram([
      f('', 'I = 7'),
      f('', 'J = I*6 - 2'),
      f('', 'X = 2.5'),
      f('', 'Y = X*X + 1.0'),
      f('', 'K = Y'),
      f('', 'Z = J'),
      f('', 'L = J/3'),
      f('', 'PRINT 10, I, J, X, Y, K, Z, L'),
      f('10', 'FORMAT (3H I=I3, 3H J=I4, 3H X=F6.2, 3H Y=F8.3,'),
      '     1 3H K=I3, 3H Z=F6.1, 3H L=I3)',
      f('', 'STOP'),
      f('', 'END'),
    ]);
    expect(lines).toEqual([' I=  7 J=  40 X=  2.50 Y=   7.250 K=  7 Z=  40.0 L= 13']);
    expect(prog.instructions).toBeGreaterThan(20);
  });

  it('a DO loop on an index register sums 1 to 100; IF branches three ways', () => {
    const { lines } = runProgram([
      f('', 'N = 0'),
      f('', 'DO 5 I = 1, 100'),
      f('5', 'N = N + I'),
      f('', 'M = N - 5050'),
      f('', 'IF (M) 7, 8, 7'),
      f('7', 'PRINT 1'),
      f('', 'STOP'),
      f('8', 'PRINT 2, N'),
      f('', 'STOP'),
      f('1', 'FORMAT (6H WRONG)'),
      f('2', 'FORMAT (5H SUM=I6)'),
      f('', 'END'),
    ]);
    expect(lines).toEqual([' SUM=  5050']);
  });

  it('a DO limit in a variable is stored into the loop’s TXL with STD', () => {
    const { lines, prog } = runProgram([f('', 'N = 3'), f('', 'DO 9 K = 1, N'), f('9', 'PRINT 4, K'), f('4', 'FORMAT (I4)'), f('', 'STOP'), f('', 'END')]);
    expect(lines).toEqual(['   1', '   2', '   3']);
    expect(prog.listing.some((l) => l.text.startsWith('STD'))).toBe(true);
  });

  it('READ under an H field replaces the FORMAT’s text with the card’s, so the name prints back (the 1956 manual’s rule)', () => {
    const { lines, io } = runProgram(
      [f('', 'DO 20 K = 1, 2'), f('', 'READ 1'), f('', 'PRINT 1'), f('20', 'CONTINUE'), f('', 'STOP'), f('1', 'FORMAT (1H ,20H                    )'), f('', 'END')],
      [' MRS. ADA LOVELACE', ' MR. C. BABBAGE'],
    );
    expect(lines).toEqual([' MRS. ADA LOVELACE   ', ' MR. C. BABBAGE      ']);
    expect(io.cardsRead).toBe(2);
  });

  it('READ with I and F fields; a missing point in an F field is placed by d', () => {
    const { lines } = runProgram([f('', 'READ 3, N, A'), f('3', 'FORMAT (I5, F6.2)'), f('', 'B = A*2.0'), f('', 'PRINT 4, N, B'), f('4', 'FORMAT (I6, F8.2)'), f('', 'STOP'), f('', 'END')], ['   42  1234']);
    expect(lines).toEqual(['    42   24.68']);
  });

  it('errors are found card by card: a mispunched keyword, mixed mode, a missing FORMAT, a miscounted H field', () => {
    const prog = compileFortran([f('', 'RAED 1'), f('', 'X = A + 1'), f('', 'PRINT 8'), f('9', 'FORMAT (5HHELLO WORLD)'), f('', 'STOP'), f('', 'END')]);
    expect(prog.ok).toBe(false);
    const msgs = prog.errors.map((e) => `${e.card}: ${e.message}`);
    expect(msgs).toContain('0: UNRECOGNIZABLE STATEMENT');
    expect(msgs).toContain('1: MIXED FIXED AND FLOATING POINT IN ONE EXPRESSION');
    expect(msgs).toContain('2: FORMAT 8 IS MISSING');
    expect(msgs.some((m) => m.startsWith('3: '))).toBe(true);
  });

  it('DO10I = 1.10 is an assignment to DO10I, not a loop (blanks mean nothing)', () => {
    const prog = compileFortran([f('', 'DO 10 I = 1.10'), f('10', 'CONTINUE'), f('', 'STOP'), f('', 'END')]);
    expect(prog.ok).toBe(true);
    expect(prog.vars.has('DO10I')).toBe(true);
  });

  it('fixed point lives in the decrement, so values wrap at 32,768', () => {
    expect(fixedValue(fixedWord(32767))).toBe(32767);
    expect(fixedValue(fixedWord(32768))).toBe(0);
    const prog = compileFortran([f('', 'I = 40000'), f('', 'END')]);
    expect(prog.errors[0].message).toMatch(/TOO LARGE/);
  });

  it('FORMAT fields: E prints as the 1956 manual shows', () => {
    expect(writeNumber(floatWord(-93.21), { k: 'E', w: 12, d: 4 })).toBe(' -0.9321E 02');
    expect(writeNumber(floatWord(-0.01), { k: 'F', w: 6, d: 2 })).toBe(' -0.01');
    expect(parseFormat('(3HXY=F8.3,4H  Z=F6.2)').items.length).toBe(4);
  });
});
