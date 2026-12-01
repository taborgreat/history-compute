/**
 * D1b's Done-when list, headless:
 *  - Binary increment works on any input, and the Paper sheet matches every step
 *  - The universal machine runs the increment machine from its tape and gives the same answer
 * plus: the clerk's pace, table errors by line, the adapter round-trips ITA2,
 * auto-carry copies the message with the real copy table (and picks up
 * mid-message), and the mission can be finished.
 */
import { describe, expect, it } from 'vitest';
import { ita2Codec } from '../../codes';
import { days, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { COPY_TABLE, INCREMENT_TABLE, universalTape } from './examples';
import { MISSION_TEXT } from './missions';
import type { D1bModel } from './model';
import station from './index';
import { loadTable, parseTable, splitSquares, TuringMachine } from './tm';
import { readUtmTape, UTM_TABLE } from './utm';

function bench(params: Record<string, unknown> = {}, opts: { message?: string; thread?: ThreadStore } = {}) {
  const b = mountHeadless(station, { params, ...opts });
  // not spread: b.message is a getter that must stay live
  return Object.assign(b, { m: b.model as D1bModel });
}

/**
 * An independent reference interpreter for the check: its own reading of a
 * five-column table (no `*` needed for these) and its own tape, giving the
 * clerk's sheet it expects, row by row.
 */
function referenceSheet(table: string, input: string, maxSteps = 10_000) {
  const rules = new Map<string, string[]>();
  let start: string | null = null;
  for (const raw of table.split('\n')) {
    const body = raw.split('//')[0].trim();
    if (!body) continue;
    const t = body.split(/\s+/);
    if (t[0] === 'start' && t.length === 2) {
      start = t[1];
      continue;
    }
    rules.set(`${t[0]} ${t[1]}`, t);
    start ??= t[0];
  }
  const tape: Record<number, string> = {};
  Array.from(input).forEach((c, i) => (tape[i] = c));
  let head = 0;
  let state = start!;
  const rows: Record<string, string>[] = [];
  while (state !== 'halt' && rows.length < maxSteps) {
    const read = tape[head] ?? '_';
    const r = rules.get(`${state} ${read}`);
    if (!r) break;
    const [, , write, move, next] = r;
    rows.push({ state, square: String(head), read, write, move, next });
    tape[head] = write;
    head += move === 'R' ? 1 : move === 'L' ? -1 : 0;
    state = next;
  }
  const keys = Object.keys(tape)
    .map(Number)
    .filter((k) => tape[k] !== '_')
    .sort((a, b) => a - b);
  const text = keys.length ? Array.from({ length: keys[keys.length - 1] - keys[0] + 1 }, (_, i) => tape[keys[0] + i] ?? '_').join('') : '';
  return { rows, text };
}

function allBinary(maxLen: number): string[] {
  const out = [''];
  for (let n = 1; n <= maxLen; n++) for (let k = 0; k < 1 << n; k++) out.push(k.toString(2).padStart(n, '0'));
  return out;
}

describe('D1b · Binary increment works on any input, and the Paper sheet matches every step', () => {
  it('every binary number up to 8 digits (and none): the clerk adds one, and his sheet is the reference sheet, row for row', () => {
    for (const x of allBinary(8)) {
      const b = bench({ example: 'increment', input: x });
      b.m.run();
      b.sim.runToIdle();
      const want = (BigInt(`0b${x || '0'}`) + 1n).toString(2);
      expect(b.m.machine.status, x).toBe('halted');
      expect(b.m.machine.tape.text(), x).toBe(want.padStart(x.length, '0'));
      const ref = referenceSheet(INCREMENT_TABLE, x);
      expect(b.paper.rows.length, x).toBe(ref.rows.length);
      b.paper.rows.forEach((row, i) => expect(row.cells, `${x} step ${i + 1}`).toEqual(ref.rows[i]));
      expect(b.paper.rows.map((r) => r.n)).toEqual(ref.rows.map((_, i) => i + 1));
      b.dispose();
    }
  });

  it('long numbers too: forty random numbers of 20 to 60 digits', () => {
    for (let k = 0; k < 40; k++) {
      const b = bench({ example: 'increment' });
      const len = 20 + Math.floor(b.sim.rng.next() * 41);
      const x = Array.from({ length: len }, () => (b.sim.rng.next() < 0.5 ? '0' : '1')).join('');
      b.m.setInput(x);
      b.m.run();
      b.sim.runToIdle();
      const want = (BigInt(`0b${x}`) + 1n).toString(2).padStart(x.length, '0');
      expect(b.m.machine.tape.text()).toBe(want);
      const ref = referenceSheet(INCREMENT_TABLE, x);
      expect(b.paper.rows.map((r) => r.cells)).toEqual(ref.rows);
      b.dispose();
    }
  });

  it('the clerk works at a person’s pace: 5 seconds a step', () => {
    const b = bench({ example: 'increment', input: '1011' });
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.steps).toBe(8);
    expect(b.sim.now).toBe(sec(5) * 8);
    expect(b.paper.rows.map((r) => r.t)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => sec(5) * n));
  });

  it('one step at a time, and the sheet still matches', () => {
    const b = bench({ example: 'increment', input: '0111' });
    const ref = referenceSheet(INCREMENT_TABLE, '0111');
    for (let i = 0; i < ref.rows.length; i++) {
      b.m.step();
      b.sim.runToIdle();
      expect(b.paper.rows.length).toBe(i + 1);
      expect(b.paper.rows[i].cells).toEqual(ref.rows[i]);
    }
    expect(b.m.machine.tape.text()).toBe('1000');
  });
});

describe('D1b · The universal machine runs the increment machine from its tape and gives the same answer', () => {
  it('U is an ordinary rule table, loaded and worked by the same clerk and simulator', () => {
    const b = bench({ example: 'universal' });
    expect(b.m.source).toBe(UTM_TABLE);
    expect(b.m.machine).toBeInstanceOf(TuringMachine);
    expect(b.m.machine.table.rules.every((r) => r.read !== '*' && r.write !== '*')).toBe(true);
    // the increment machine is on U's tape, not in U's table: U's table is the same for any machine
    expect(b.m.machine.tape.text(' ')).toBe(universalTape());
    expect(b.m.machine.tape.text(' ').startsWith('I $ ; I 0 0 R I')).toBe(true);
  });

  it('1011 + 1: the clerk works U for thousands of steps, and M’s tape on U’s tape reads 1100, as the increment machine’s own does', () => {
    const b = bench({ example: 'universal' });
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.status).toBe('halted');
    const viaU = readUtmTape(b.m.machine.tape);
    const direct = new TuringMachine(loadTable(INCREMENT_TABLE), splitSquares('1011'));
    direct.run();
    expect(viaU.text).toBe(direct.tape.text());
    expect(viaU.text).toBe('1100');
    expect(viaU.state).toBe(0); // M halted
    expect(b.m.machine.steps).toBeGreaterThan(1000);
    expect(b.paper.rows.length).toBe(b.m.machine.steps);
  });

  it('the same answer as the increment machine for every number up to 5 digits', () => {
    for (const x of allBinary(5).slice(1)) {
      const b = bench({ example: 'universal', input: universalTape(INCREMENT_TABLE, x) });
      b.m.run();
      b.sim.runToIdle();
      const viaU = readUtmTape(b.m.machine.tape);
      const direct = new TuringMachine(loadTable(INCREMENT_TABLE), splitSquares(x));
      direct.run();
      expect(viaU.text, x).toBe(direct.tape.text());
      const lo = direct.tape.extent()!.lo;
      expect(viaU.head, x).toBe(direct.head - lo);
      b.dispose();
    }
  });
});

describe('D1b · tables', () => {
  it('reports errors by line, and the clerk keeps his last good table', () => {
    const p = parseTable('// a comment\nright 0 0 R right\nright 1 1 X right\nright 0 1 R right\nright _ _ L');
    expect(p.errors.map((e) => e.line)).toEqual([3, 4, 5]);
    const b = bench({ example: 'increment', input: '11' });
    b.m.setTable('right 0 0 Q right');
    expect(b.m.parsed.errors.length).toBe(1);
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.tape.text()).toBe('100');
  });

  it('a stuck clerk goes on when the missing rule is written', () => {
    const b = bench({ example: 'increment', input: '101' });
    b.m.setTable('right 0 0 R right\nright _ _ L carry\ncarry 1 0 L carry\ncarry 0 1 N halt\ncarry _ 1 N halt');
    b.m.reset();
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.status).toBe('stuck'); // no rule for right reading 1
    b.m.setTable(INCREMENT_TABLE);
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.status).toBe('halted');
    expect(b.m.machine.tape.text()).toBe('110');
  });

  it('the busy beaver writes six 1s in 14 steps', () => {
    const b = bench({ example: 'beaver' });
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.tape.text()).toBe('111111');
    expect(b.m.machine.steps).toBe(14);
  });
});

describe('D1b · the message: copying is sending', () => {
  it('the adapter round-trips through ITA2', () => {
    const b = bench({}, { message: 'Meet me at noon.' });
    const a = b.model.adapter;
    expect(a.code).toBe('ITA2');
    expect(a.decode(a.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    expect(a.does.encode).toBe('person');
    expect(a.does.send).toBe('person');
  });

  it('auto-carry: the clerk writes SOS in teleprinter code and copies it with the copy table; the copy reads SOS', () => {
    const b = bench({}, { message: 'SOS' });
    b.model.adapter.carry!();
    b.sim.runToIdle();
    expect(b.m.source).toBe(COPY_TABLE);
    expect(b.message.sent).toBe(3);
    expect(b.message.received).toBe('SOS');
    const j = b.m.job!;
    expect(j.copyMatches(b.m.machine.tape)).toBe(true);
    expect(b.m.machine.status).toBe('halted');
    // the tape: the message, the #, and the copy
    expect(b.m.machine.tape.text()).toBe(`${j.squares.join('')}#${j.squares.join('')}`);
    const steps = b.message.trail.filter((t) => t.station === 'd1b').map((t) => `${t.step}:${t.by}`);
    expect(steps).toEqual(expect.arrayContaining(['encode:person', 'send:person', 'carry:person', 'hold:machine', 'decode:person']));
    expect(b.paper.rows.length).toBe(b.m.machine.steps);
  });

  it('the copy is what goes out: a wrong table sends a wrong copy', () => {
    const b = bench({}, { message: 'E' });
    // a 'copier' that writes every square of the copy as 1
    const bad = COPY_TABLE.replace('place0   _   0   L   back', 'place0   _   1   L   back');
    b.m.copyMessage();
    b.m.setTable(bad);
    b.sim.runToIdle();
    expect(b.message.sent).toBe(1);
    expect(b.message.received).not.toBe('E');
  });

  it('auto-carry picks up mid-message, sharing one thread', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const one = bench({}, { thread });
    one.model.adapter.carry!({ maxChars: 4 });
    one.sim.runToIdle();
    expect(thread.current!.sent).toBe(4);
    expect(thread.current!.received).toBe('WHAT');
    one.dispose();
    const two = bench({}, { thread });
    expect(two.courier.peek()).toBe(' ');
    two.model.adapter.carry!({ maxChars: 5 });
    two.sim.runToIdle();
    expect(thread.current!.sent).toBe(9);
    expect(thread.current!.received).toBe('WHAT HATH');
  });

  it('a long share (25 letters) fits in the e2e limits: under 60 days and 5,000,000 events', () => {
    const b = bench({}, { message: 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG' });
    b.model.adapter.carry!({ maxChars: 25 });
    const before = b.sim.eventsRun;
    b.sim.runUntilTrue(() => b.message.sent >= 25, { maxTime: days(60), maxEvents: 5_000_000 });
    expect(b.message.sent).toBe(25);
    expect(b.sim.eventsRun - before).toBeLessThan(5_000_000);
    expect(b.sim.now).toBeLessThan(days(60));
    expect(b.message.received).toBe('THE QUICK BROWN FOX JUMPS');
  });
});

describe('D1b · the mission: write the rule table that copies a message', () => {
  it('stuck at the first 1; finished once the rules for a 1 are written; the wall has numbers', () => {
    const b = bench();
    const run = b.mission('copy');
    expect(b.message.text).toBe(MISSION_TEXT);
    b.sim.runToIdle(); // the clerk writes the message on the tape
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.run();
    b.sim.runToIdle();
    expect(b.m.machine.status).toBe('stuck'); // the first square is a 1 (the letters shift, 11111)
    run.check();
    expect(run.state.complete).toBe(false);
    // the person writes the missing lines: the full copy table
    b.m.setTable(COPY_TABLE);
    b.m.run();
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    expect(b.message.received).toBe(ita2Codec.decode(ita2Codec.encode(MISSION_TEXT)));
    const wall = run.wallText('');
    expect(wall).toMatch(/copied 12 letters, 65 squares/);
    expect(wall).toMatch(/\d[\d,]* steps/);
    expect(wall).toMatch(/hours/);
  });
});
