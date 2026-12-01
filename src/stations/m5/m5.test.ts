/**
 * M5's Done-when list, headless:
 *  - board and paper give the same total
 *  - the Paper lens is the written method itself
 * plus: carries on the board and the bead frame; time grows with the digits;
 * Roman numerals in v1, figures in v2, round-tripping; auto-carry picks up
 * mid-message; the mission completes.
 */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { days, minutes } from '../../core/time';
import { BeadFrame, CountingBoard } from '../../parts/abacus/model';
import { fromRoman, toRoman } from '../../parts/abacus/roman';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { boardTimeFor, paperTimeFor } from './missions';
import type { M5Model } from './model';
import { ACCOUNTS, digitCount, entriesOf, total, writtenSteps, writtenTotal } from './written';

const mount = (opts: Parameters<typeof mountHeadless>[1] = {}) => {
  const b = mountHeadless(station, opts);
  return Object.assign(b, { m: b.model as M5Model });
};

describe('M5 · the counting board and the bead frame carry', () => {
  it('five on a line become one in the space; two in a space carry one to the next line', () => {
    const b = new CountingBoard(5);
    for (const m of b.planAdd(4)) b.apply(m);
    expect(b.lines[0]).toBe(4);
    const moves = b.planAdd(7);
    expect(moves.filter((m) => m.kind === 'reduce').length).toBe(1);
    expect(moves.filter((m) => m.kind === 'carry').length).toBe(1);
    for (const m of moves) b.apply(m);
    expect(b.value()).toBe(11);
    expect(b.reduced).toBe(true);
    expect(b.digits()).toEqual([1, 1, 0, 0, 0]);
  });

  it('a carry ripples up through every line: 9,999 and 1', () => {
    const b = new CountingBoard(6);
    for (const m of b.planAdd(9999)) b.apply(m);
    const moves = b.planAdd(1);
    expect(moves.filter((m) => m.kind === 'carry').length).toBe(4);
    for (const m of moves) b.apply(m);
    expect(b.value()).toBe(10000);
    expect(b.lines).toEqual([0, 0, 0, 0, 1, 0]);
  });

  it('the bead frame adds with complements and carries', () => {
    const f = new BeadFrame(6);
    for (const n of [7, 5, 98, 900]) for (const m of f.planAdd(n)) f.apply(m);
    expect(f.value()).toBe(1010);
    expect(f.carries).toBeGreaterThan(0);
  });

  it('by hand on the bench: five counters put on the units line, then reduced to one in the V space', () => {
    const b = mount({ version: 'v1' });
    for (let i = 0; i < 7; i++) {
      b.m.put(0, 'line');
      b.sim.runFor(minutes(0.1));
    }
    expect(b.m.board.lines[0]).toBe(7);
    expect(b.m.board.reduced).toBe(false);
    b.m.take(0, 'line');
    b.sim.runFor(minutes(0.1));
    b.m.reduce();
    b.sim.runFor(minutes(0.2));
    expect(b.m.board.value()).toBe(6);
    expect(b.m.board.reduced).toBe(true);
    expect(b.m.board.spaces[0]).toBe(1);
  });

  it('Roman numerals as medieval tables wrote them, and back', () => {
    expect(toRoman(726)).toBe('DCCXXVI');
    expect(toRoman(14)).toBe('XIIII');
    expect(toRoman(1498)).toBe('MCCCCLXXXXVIII');
    expect(toRoman(15196)).toBe('XV·M·CLXXXXVI');
    expect(toRoman(0)).toBe('nulla');
    for (const n of [1, 4, 9, 14, 40, 99, 726, 1066, 3999, 15196, 123456]) expect(fromRoman(toRoman(n))).toBe(n);
    expect(fromRoman('MCMXLIV')).toBe(1944);
  });
});

describe('M5 · board and paper give the same total', () => {
  it('the merchant’s twenty entries: the board, the paper and the sum agree', () => {
    const b = mount({ version: 'v2' });
    b.m.totalOnBoard();
    b.sim.runFor(minutes(10));
    b.m.totalOnPaper();
    b.sim.runFor(minutes(10));
    const want = total(ACCOUNTS);
    expect(want).toBe(15196);
    expect(b.m.reckoner.result).toBe(want);
    expect(b.m.pen!.result).toBe(want);
    expect(b.m.board.reduced).toBe(true);
    expect(b.m.board.digits().slice(0, 5)).toEqual([6, 9, 1, 5, 1]);
  });

  it('for entries of every length, on the lines and on the beads', () => {
    for (const digits of [1, 2, 3, 4, 5])
      for (const board of ['lines', 'beads'] as const) {
        const b = mount({ version: 'v2', params: { digits, board } });
        b.m.totalOnBoard();
        b.m.totalOnPaper();
        b.sim.runFor(minutes(40));
        const want = total(entriesOf(digits));
        expect(b.m.reckoner.result, `${digits} digits on the ${board}`).toBe(want);
        expect(b.m.pen!.result).toBe(want);
      }
  });

  it('v1 reads the total off the board and writes it in Roman numerals', () => {
    const b = mount({ version: 'v1' });
    expect(b.m.pen).toBeNull();
    b.m.totalOnBoard();
    b.sim.runFor(minutes(10));
    expect(b.m.reckoner.result).toBe(15196);
    const last = b.paper.rows[b.paper.rows.length - 1].cells;
    expect(last.board).toBe('XV·M·CLXXXXVI');
    expect(b.paper.rows.length).toBe(20);
  });
});

describe('M5 · the Paper lens is the written method itself', () => {
  it('one row per step: each digit added down the column, the digit written, the carry', () => {
    const b = mount({ version: 'v2' });
    b.m.totalOnPaper();
    b.sim.runFor(minutes(10));
    const rows = b.paper.rows.map((r) => r.cells);
    const steps = writtenSteps(ACCOUNTS);
    expect(rows.length).toBe(steps.length);
    // one 'add' row for every figure of every entry
    expect(rows.filter((r) => r.digit !== '').length).toBe(digitCount(ACCOUNTS));
    // the units column: the first figures added are the entries' last digits, 2, 7, 6, 5…
    const units = rows.filter((r) => r.column === 'units' && r.digit !== '');
    expect(units.slice(0, 4).map((r) => [r.digit, r.sum])).toEqual([
      ['2', '2'],
      ['7', '9'],
      ['6', '15'],
      ['5', '20'],
    ]);
    // the end of each column: write the units of its sum, carry the tens
    const ends = rows.filter((r) => r.write !== '');
    expect(ends.map((r) => [r.column, r.sum, r.write, r.carry])).toEqual([
      ['units', '96', '6', '9'],
      ['tens', '99', '9', '9'],
      ['hundreds', '71', '1', '7'],
      ['thousands', '15', '5', '1'],
      ['ten thousands', '1', '1', '0'],
    ]);
    // the carry goes in first at the next column
    expect(rows.filter((r) => r.line === 'carried').map((r) => r.sum)).toEqual(['9', '9', '7', '1']);
    // and the check by nines closes it
    expect(rows[rows.length - 1].column).toBe('check');
    expect(b.paper.rows[b.paper.rows.length - 1].note).toMatch(/it checks/);
    expect(writtenTotal(steps)).toBe(15196);
  });

  it('the desk-check columns are the ones a learner predicts: the sum, the digit written, the carry', () => {
    const b = mount({ version: 'v2' });
    const predicted = b.paper.columns.filter((c) => c.predict !== false).map((c) => c.key);
    expect(predicted).toEqual(['sum', 'write', 'carry']);
  });
});

describe('M5 · time grows with the digits', () => {
  it('more figures, more time, on the board and on paper', () => {
    const board = [1, 2, 3, 4, 5].map((d) => boardTimeFor(entriesOf(d)));
    const paper = [1, 2, 3, 4, 5].map((d) => paperTimeFor(entriesOf(d)));
    for (let i = 1; i < 5; i++) {
      expect(board[i]).toBeGreaterThan(board[i - 1]);
      expect(paper[i]).toBeGreaterThan(paper[i - 1]);
    }
    // roughly in step with the number of figures
    expect(paper[4] / paper[0]).toBeGreaterThan(3);
  });

  it('the bench’s own run takes the time the planner says', () => {
    const b = mount({ version: 'v2' });
    b.m.totalOnBoard();
    b.sim.runFor(minutes(10));
    b.m.totalOnPaper();
    b.sim.runFor(minutes(10));
    expect(b.m.reckoner.took! / 1e6).toBeCloseTo((boardTimeFor(ACCOUNTS) + 5 * 2 * 300_000) / 1e6, 0);
    expect(b.m.pen!.took! / 1e6).toBeCloseTo(paperTimeFor(ACCOUNTS) / 1e6, 0);
  });
});

describe('M5 · the message', () => {
  it('every step is done by a person', () => {
    const b = mount({ version: 'v1' });
    for (const s of STEPS) expect(b.model.adapter.does[s]).toBe('person');
  });

  it('v1 writes numbers in Roman numerals, v2 in figures; both read back the same', () => {
    const v1 = mount({ version: 'v1' }).model.adapter;
    const v2 = mount({ version: 'v2' }).model.adapter;
    expect(v1.encode('Total 15196').map((u) => u.code).join('')).toBe('Total XV·M·CLXXXXVI');
    expect(v2.encode('Total 15196').map((u) => u.code).join('')).toBe('Total 15196');
    expect(v1.decode(v1.encode('Total 15196'))).toBe('Total 15196');
    expect(v2.decode(v2.encode('Total 15196'))).toBe('Total 15196');
  });

  it('auto-carry picks up mid-message on a second visit', () => {
    const thread = new ThreadStore(null);
    thread.write('Twenty bales.');
    const first = mount({ version: 'v2', thread });
    first.model.adapter.carry!({ maxChars: 6 });
    first.sim.runFor(days(8));
    expect(first.message.sent).toBe(6);
    const second = mount({ version: 'v1', thread });
    expect(second.courier.peek()).toBe(' ');
    second.model.adapter.carry!();
    second.sim.runFor(days(8));
    expect(second.message.received).toBe('Twenty bales.');
  });
});

describe('M5 · the mission', () => {
  it('total on the board, again on paper, send the total to Bugia', () => {
    const b = mount({ version: 'v2' });
    const run = b.mission('accounts');
    run.check();
    expect(run.state.complete).toBe(false);
    b.m.totalOnBoard();
    b.sim.runFor(minutes(5));
    b.m.totalOnPaper();
    b.sim.runFor(minutes(5));
    run.check();
    expect(run.state.goals.slice(0, 3)).toEqual([true, true, true]);
    b.m.answer();
    b.m.sendLetter();
    b.sim.runFor(days(9));
    run.check();
    expect(run.state.complete).toBe(true);
    expect(b.message.received).toMatch(/15196 bezants/);
    const wall = run.wallText('');
    expect(wall).toMatch(/15196/);
    expect(wall).toMatch(/six figures/);
    expect(wall).toMatch(/days at sea/);
  });

  it('auto-carry does it all the way the house would', () => {
    const b = mount({ version: 'v2' });
    b.mission('accounts');
    b.model.adapter.carry!();
    b.sim.runFor(days(9));
    expect(b.m.answerDelivered).toBe(true);
  });
});
