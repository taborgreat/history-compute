/**
 * The universal machine, checked against direct runs: whatever M does to its
 * tape, U does to M's tape written on its own, through U's own rule table on
 * the same simulator.
 */
import { describe, expect, it } from 'vitest';
import { BEAVER_TABLE, INCREMENT_TABLE } from './examples';
import { BLANK, loadTable, parseTable, splitSquares, Tape, TuringMachine, type CompiledTable } from './tm';
import { encodeForUtm, readUtmTape, UTM_SYMBOLS, UTM_TABLE, utmCanRun } from './utm';

/** M run directly: its tape (trimmed), head (from the first non-blank square) and how it stopped. */
function direct(m: CompiledTable, input: string[]) {
  const tm = new TuringMachine(m, input);
  tm.run(100_000);
  const e = tm.tape.extent();
  const lo = e ? e.lo : tm.head;
  return { text: tm.tape.text(), head: tm.head - lo, status: tm.status, steps: tm.steps };
}

const U = loadTable(UTM_TABLE, UTM_SYMBOLS);

function viaU(m: CompiledTable, input: string[]) {
  const enc = encodeForUtm(m, input);
  const u = new TuringMachine(U, enc.squares);
  u.run(50_000_000);
  const r = readUtmTape(u.tape);
  return { ...r, status: u.status, steps: u.steps };
}

function allBinary(maxLen: number): string[] {
  const out: string[] = [];
  for (let n = 1; n <= maxLen; n++) for (let k = 0; k < 1 << n; k++) out.push(k.toString(2).padStart(n, '0'));
  return out;
}

describe('the universal machine', () => {
  it('is a plain table: no shorthand left once loaded, one rule per state and symbol', () => {
    expect(parseTable(UTM_TABLE).errors).toEqual([]);
    expect(U.rules.every((r) => r.read !== '*' && r.write !== '*')).toBe(true);
    const keys = new Set(U.rules.map((r) => `${r.state}|${r.read}`));
    expect(keys.size).toBe(U.rules.length);
  });

  it('runs the increment machine on every binary number up to 7 digits and gives the same answer', () => {
    const inc = loadTable(INCREMENT_TABLE);
    expect(utmCanRun(inc)).toBe(true);
    for (const x of allBinary(7)) {
      const d = direct(inc, splitSquares(x));
      const u = viaU(inc, splitSquares(x));
      expect(d.status).toBe('halted');
      expect(u.status, x).toBe('halted');
      expect(u.text, x).toBe(d.text);
      expect(u.head, x).toBe(d.head);
      expect(u.state).toBe(0);
      expect(parseInt(u.text, 2)).toBe(parseInt(x, 2) + 1);
    }
  });

  it('runs the busy beaver from a blank tape: six 1s', () => {
    const bb = loadTable(BEAVER_TABLE);
    const d = direct(bb, []);
    expect(d).toMatchObject({ text: '111111', status: 'halted', steps: 14 });
    const u = viaU(bb, []);
    expect(u.status).toBe('halted');
    expect(u.text).toBe(d.text);
    expect(u.head).toBe(d.head);
  });

  it('stops when M has no rule (stuck), as M does', () => {
    const m = loadTable('a 0 1 R a\na 1 0 R b\nb 0 0 L a');
    for (const x of ['0', '01', '0110', '111', '00100']) {
      const d = direct(m, splitSquares(x));
      const u = viaU(m, splitSquares(x));
      expect(u.status, x).toBe(d.status);
      expect(u.text, x).toBe(d.text);
      expect(u.head, x).toBe(d.head);
    }
  });

  it('handles a machine that walks off both ends and writes blanks', () => {
    // writes 1 0 1 0 … to the left for three squares, then goes right past the input and blanks a square
    const m = loadTable(`s 1 1 L t
t _ 1 L u
u _ 0 L v
v _ 1 R w
w 1 1 R w
w 0 0 R w
w _ _ R x
x _ 1 R y
y _ _ L z
z 1 _ L z2
z2 _ 1 N halt`);
    const d = direct(m, ['1']);
    const u = viaU(m, ['1']);
    expect(d.status).toBe('halted');
    expect(u).toMatchObject({ text: d.text, head: d.head, status: 'halted' });
  });

  it('reads its tape the way it was written', () => {
    const inc = loadTable(INCREMENT_TABLE);
    const enc = encodeForUtm(inc, splitSquares('1011'));
    const r = readUtmTape(new Tape(enc.squares));
    expect(r).toEqual({ text: '1011', state: 1, head: 0 });
    expect(enc.squares.includes(BLANK)).toBe(false);
  });

  it('reports its size and speed', () => {
    const inc = loadTable(INCREMENT_TABLE);
    const states = new Set(U.rules.map((r) => r.state));
    const rows: string[] = [];
    for (const x of ['0', '1011', '111111']) {
      const d = direct(inc, splitSquares(x));
      const u = viaU(inc, splitSquares(x));
      rows.push(`${x}: M ${d.steps} steps, U ${u.steps} steps`);
    }
    console.info(`U: ${states.size} states, ${parseTable(UTM_TABLE).written.length} lines, ${U.rules.length} rules; ${rows.join('; ')}`);
  });
});
