/**
 * EDSAC (1949), headless: Initial Orders 1 reading real 1949 tapes through the
 * paper-tape reader, the order code, the one-character teleprinter lag.
 */
import { describe, expect, it } from 'vitest';
import { PaperRecorder } from '../../../core/paper';
import { Sim } from '../../../core/sim';
import { minutes, sec } from '../../../core/time';
import { CpuRunner } from '../runner';
import { Edsac, edsacParse, edsacTape, edsacOrderFields, shiftCount, INITIAL_ORDERS_1 } from './edsac';
import { decodeEdsacCodes, edsacFromHoles, edsacHoles, encodeEdsacText } from './edsac-code';
import { MESSAGE, PRIMES, SQUARES } from './edsac-tapes';

function boot(tapeText: string, extra: number[] = [], trailer = 4) {
  const sim = new Sim();
  const ed = new Edsac(sim);
  const tape = edsacTape(tapeText, extra);
  tape.blank(trailer);
  ed.loadTape(tape);
  const paper = new PaperRecorder(sim);
  const runner = new CpuRunner(sim, ed, { paper });
  ed.start();
  runner.run();
  return { sim, ed, runner, paper, tape };
}

describe('EDSAC’s order code', () => {
  it('an order is function (the letter’s code), spare, 10-digit address, length digit', () => {
    expect(edsacParse('T0S')).toBe(5 << 12);
    expect(edsacParse('H2S')).toBe((21 << 12) | 4);
    expect(edsacParse('T0L')).toBe((5 << 12) | 1);
    expect(edsacParse('P5S')).toBe(10); // P n S is the integer 2n
    // Initial Orders 1, as M. Richards lists the bit patterns
    expect(edsacParse(INITIAL_ORDERS_1[9])).toBe(0b00100_0_0000010000_0); // R16S
    expect(edsacParse(INITIAL_ORDERS_1[16])).toBe(0b11111_0_0000000001_0); // V1S
    expect(edsacParse(INITIAL_ORDERS_1[30])).toBe(0b11011_0_0000000110_0); // G6S
  });

  it('shift counts: R0L 1, R1S 2, R16S 6, R0S 15; L8S 5, L0S 13', () => {
    const c = (s: string) => shiftCount(edsacOrderFields(edsacParse(s)));
    expect([c('R0L'), c('R1S'), c('R16S'), c('R0S'), c('L8S'), c('L0S'), c('L1024S')]).toEqual([1, 2, 6, 15, 5, 13, 12]);
  });

  it('tape holes: the top digit is punched when it is 0, so blank tape reads 16', () => {
    expect(edsacFromHoles(0)).toBe(16);
    expect(edsacFromHoles(31)).toBe(15);
    for (let c = 0; c < 32; c++) expect(edsacFromHoles(edsacHoles(c))).toBe(c);
  });

  it('the teleprinter code round-trips a message, with shifts', () => {
    const u = encodeEdsacText('Meet at 10.');
    expect(decodeEdsacCodes(u.map((x) => Number(x.code)))).toBe('MEET AT 10.');
  });
});

describe('Initial Orders 1 load real 1949 tapes', () => {
  it('the June 1949 squares program prints squares and first differences', () => {
    const { sim, ed, runner } = boot(SQUARES.tape);
    runner.trace = false;
    sim.runUntilTrue(() => ed.halted, { maxTime: minutes(30), maxEvents: 3_000_000 });
    expect(ed.haltReason).toContain('stop');
    sim.runFor(sec(2)); // the last characters finish printing
    const lines = ed.printedText.split('\n').map((l) => l.trim()).filter(Boolean);
    const rows = lines.map((l) => l.split(/\s+/).map(Number));
    // x, x², and the first difference x² − (x−1)² = 2x − 1
    const good = rows.filter((r) => r.length === 3 && r[1] === r[0] * r[0] && r[2] === 2 * r[0] - 1);
    console.info(`squares: ${lines.length} lines; first: ${JSON.stringify(lines.slice(0, 3))}; last: ${JSON.stringify(lines.slice(-2))}; ${(sim.now / 1e6).toFixed(0)} s`);
    expect(good.length).toBe(100);
    expect(good[0]).toEqual([1, 1, 1]);
    expect(good[99]).toEqual([100, 10000, 199]);
  }, 60_000);

  it('Wheeler’s primes program prints primes from 5', () => {
    const { sim, ed, runner } = boot(PRIMES.tape);
    runner.trace = false;
    sim.runFor(minutes(3), 3_000_000);
    const nums = ed.printedText.split(/\s+/).filter(Boolean).map(Number);
    console.info(`primes: ${JSON.stringify(ed.printedText.slice(0, 120))}`);
    expect(nums.slice(0, 8)).toEqual([5, 7, 11, 13, 17, 19, 23, 29]);
  }, 60_000);

  it('the message program prints what follows it on the tape, one character behind, and stops at blank tape', () => {
    const codes = encodeEdsacText('WHAT HATH GOD WROUGHT').map((u) => Number(u.code));
    const { sim, ed, runner, paper } = boot(MESSAGE.tape, codes);
    sim.runUntilTrue(() => ed.halted, { maxTime: minutes(10) });
    sim.runFor(sec(1));
    expect(ed.haltReason).toContain('Z');
    expect(ed.printedText).toBe('WHAT HATH GOD WROUGHT');
    expect(runner.count).toBeGreaterThan(100);
    expect(paper.rows.some((r) => r.cells.order === 'I 50 S')).toBe(true);
    // the reader ran at 6⅔ rows a second: 23 orders' worth of characters, then the message
    expect(sim.now).toBeGreaterThan(sec(15));
  });
});
