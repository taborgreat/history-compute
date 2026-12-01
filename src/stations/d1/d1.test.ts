/**
 * D1's Done-when list, headless:
 *  - any expression of up to 4 variables shows its correct truth table
 *    (random expressions written on the board in every spelling, checked against an evaluator written here)
 * plus: the clerk's sheet (Paper) matches the table; Boole's notation and his uninterpretable rows; the
 * routing rule applied by the clerk; the adapter; auto-carry from mid-message; the mission and its wall.
 */
import { describe, expect, it } from 'vitest';
import { days, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D1Model } from './model';

function bench(params: Record<string, unknown> = {}, message = 'MEET ME') {
  const b = mountHeadless(station, { message, params });
  return { ...b, m: b.model as D1Model };
}

/** A tiny independent expression maker and evaluator: no code shared with the board. */
type Node = { op: 'var'; v: string } | { op: 'not'; a: Node } | { op: 'and' | 'or' | 'xor'; a: Node; b: Node } | { op: 'const'; c: 0 | 1 };

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
}

function make(r: () => number, vars: string[], d: number): Node {
  if (d === 0 || r() < 0.22) return r() < 0.05 ? { op: 'const', c: r() < 0.5 ? 0 : 1 } : { op: 'var', v: vars[Math.floor(r() * vars.length)] };
  const k = r();
  if (k < 0.2) return { op: 'not', a: make(r, vars, d - 1) };
  return { op: k < 0.5 ? 'and' : k < 0.85 ? 'or' : 'xor', a: make(r, vars, d - 1), b: make(r, vars, d - 1) };
}

function ev(n: Node, env: Record<string, boolean>): boolean {
  switch (n.op) {
    case 'var':
      return env[n.v];
    case 'const':
      return n.c === 1;
    case 'not':
      return !ev(n.a, env);
    case 'and':
      return ev(n.a, env) && ev(n.b, env);
    case 'or':
      return ev(n.a, env) || ev(n.b, env);
    case 'xor':
      return ev(n.a, env) !== ev(n.b, env);
  }
}

/** Three ways a person might write it: fully bracketed symbols, words, and C-like operators. */
function spell(n: Node, style: number): string {
  const ops = [
    { and: '·', or: ' + ', xor: ' ⊕ ', not: (s: string) => `(${s})'` },
    { and: ' AND ', or: ' OR ', xor: ' XOR ', not: (s: string) => `NOT (${s})` },
    { and: ' & ', or: ' | ', xor: ' ^ ', not: (s: string) => `!(${s})` },
  ][style];
  const go = (x: Node): string => {
    switch (x.op) {
      case 'var':
        return x.v;
      case 'const':
        return String(x.c);
      case 'not':
        return ops.not(go(x.a));
      default:
        return `(${go(x.a)}${ops[x.op]}${go(x.b)})`;
    }
  };
  return go(n);
}

function lettersIn(n: Node, out = new Set<string>()): Set<string> {
  if (n.op === 'var') out.add(n.v);
  else if (n.op === 'not') lettersIn(n.a, out);
  else if (n.op !== 'const') {
    lettersIn(n.a, out);
    lettersIn(n.b, out);
  }
  return out;
}

describe('D1 · any expression of up to 4 variables shows its correct truth table', () => {
  it('600 random expressions, in three spellings, against an evaluator written here', () => {
    const b = bench();
    const r = rng(1847);
    for (let i = 0; i < 600; i++) {
      const vars = ['A', 'B', 'C', 'D'].slice(0, 1 + Math.floor(r() * 4));
      const n = make(r, vars, 4);
      const text = spell(n, i % 3);
      b.m.write(text);
      const reading = b.m.reading;
      expect(reading.error, text).toBeNull();
      // the board's letters are the expression's own, in the order they first appear
      const letters = [...lettersIn(n)];
      expect(new Set(reading.vars), text).toEqual(new Set(letters));
      expect(reading.results.length).toBe(1 << reading.vars.length);
      reading.results.forEach((v, row) => {
        const env: Record<string, boolean> = {};
        reading.vars.forEach((x, k) => (env[x] = ((row >> (reading.vars.length - 1 - k)) & 1) === 1));
        expect(v, `${text} row ${row}`).toBe(ev(n, env) ? 1 : 0);
      });
    }
  });

  it('a fifth letter is refused: the board holds sixteen rows', () => {
    const b = bench();
    b.m.write('A + B + C + D + E');
    expect(b.m.reading.error?.message).toMatch(/4 letters/);
  });

  it('the clerk’s sheet: one row per line of the table, every cell as worked by hand', () => {
    const b = bench();
    b.m.write("(L + M)·C'");
    b.m.check();
    b.sim.runUntilTrue(() => b.m.checked, { maxTime: sec(300) });
    const cols = b.paper.columns.map((c) => c.label);
    expect(cols).toEqual(['L', 'M', 'C', 'L + M', "C'", "(L + M)·C'"]);
    expect(b.paper.rows.length).toBe(8);
    const want = [0, 0, 1, 0, 1, 0, 1, 0]; // (L + M)·C' for LMC = 000…111
    b.paper.rows.forEach((row, i) => expect(row.cells.c5, `row ${i}`).toBe(String(want[i])));
    // eight rows at a second and a half plus three columns at two seconds: a minute of the clerk's time
    expect(b.m.checkTime).toBeGreaterThanOrEqual(sec(55));
  });
});

describe('D1 · Boole’s notation', () => {
  it('(l + m)(1 − c) is the rule where it can be read, and 2 where Lyon and Marseille overlap', () => {
    const b = bench({ notation: 'boole', board: 'south = (l + m)(1 − c)' });
    const r = b.m.reading;
    expect(r.vars).toEqual(['L', 'M', 'C']);
    expect(r.results).toEqual([0, 0, 1, 0, 1, 0, 2, 0]);
    expect(r.uninterpretable).toEqual([6]);
    expect(b.m.ruleOnBoard()).toBe(true);
    expect(r.development!.find((c) => c.coefficient === 2)?.text).toBe('lm(1 − c)');
  });

  it('switching the notation re-reads the board', () => {
    const b = bench();
    expect(b.m.reading.expr).not.toBeNull();
    b.m.setNotation('boole');
    expect(b.m.reading.error).not.toBeNull(); // the prime of today's notation is not Boole's
    b.m.write('x(1 − y)');
    expect(b.m.reading.results).toEqual([0, 0, 1, 0]);
  });
});

describe('D1 · the routing rule, applied by a person', () => {
  it('a telegram for Marseille at half past three goes by the south line; the route is the clerk’s', () => {
    const b = bench();
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'sent', { maxTime: sec(200) });
    expect(b.m.office.route).toBe('south');
    expect(b.message.sent).toBe(7);
    const route = b.message.trail.find((t) => t.station === 'd1' && t.step === 'route')!;
    expect(route.by).toBe('person');
    expect(route.form).toMatch(/L=0 M=1 C=0 → 1/);
  });

  it('for Lille: not the south line; after closing for Lyon: held till eight', () => {
    const lille = bench({ destination: 'Lille' });
    lille.model.adapter.carry!();
    lille.sim.runUntilTrue(() => lille.m.office.phase === 'sent', { maxTime: sec(200) });
    expect(lille.m.office.route).toBe('other');
    const late = bench({ destination: 'Lyon' });
    late.sim.clockStart = 22;
    late.model.adapter.carry!();
    late.sim.runUntilTrue(() => late.m.office.phase === 'held', { maxTime: sec(200) });
    late.sim.runUntilTrue(() => late.m.office.phase === 'sent', { maxTime: days(1) });
    expect(late.m.office.route).toBe('south');
    expect(late.sim.timeOfDay()!).toBeGreaterThanOrEqual(8);
  });

  it('a rule about other letters cannot be applied to a telegram', () => {
    const b = bench({ board: 'A·B' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'no rule', { maxTime: sec(60) });
    expect(b.message.sent).toBe(0);
  });

  it('the adapter round-trips through International Morse, and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = mountHeadless(station, { thread });
    expect(first.model.adapter.decode(first.model.adapter.encode('hath'))).toBe('HATH');
    first.model.adapter.carry!({ maxChars: 3 });
    first.sim.runUntilTrue(() => first.message.sent >= 3, { maxTime: sec(200) });
    first.sim.runFor(sec(5));
    expect(first.message.sent).toBe(3);
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe('T');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(300) });
    expect(second.message.sent).toBe(21);
  });
});

describe('D1 · the mission', () => {
  it('write the rule, let the clerk work the table and apply it; the wall has numbers', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('rule');
    const m = b.model as D1Model;
    expect(m.source).toBe('');
    m.write('L + M'); // not yet: it forgets closing time
    run.check();
    expect(run.state.goals[0]).toBe(false);
    m.write("(L + M)·C'");
    m.check();
    b.sim.runUntilTrue(() => m.checked, { maxTime: sec(300) });
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.office.phase === 'sent', { maxTime: sec(300) });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/8 rows/);
    expect(wall).toMatch(/\d+(\.\d+)? s|min/);
  });
});
