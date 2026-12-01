/** The logic part's algebra: parsing both notations, truth tables, the simplifier's steps and its minimal forms. */
import { describe, expect, it } from 'vitest';
import {
  AND,
  booleTable,
  booleToModern,
  development,
  equivalent,
  evaluate,
  formatBoole,
  formatExpr,
  literalCount,
  minimalSop,
  NOT,
  OR,
  parseBoole,
  parseExpr,
  simplify,
  toBoole,
  truthTable,
  V,
  variables,
  XOR,
  type Expr,
} from './expr';

/** A seeded generator, so a failure can be reproduced. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomExpr(r: () => number, vars: string[], depth: number): Expr {
  if (depth <= 0 || r() < 0.25) {
    const x = r();
    if (x < 0.06) return { k: 'const', v: r() < 0.5 };
    return V(vars[Math.floor(r() * vars.length)]);
  }
  const k = r();
  const kids = () => Array.from({ length: 2 + Math.floor(r() * 2) }, () => randomExpr(r, vars, depth - 1));
  if (k < 0.25) return NOT(randomExpr(r, vars, depth - 1));
  if (k < 0.55) return AND(...kids());
  if (k < 0.85) return OR(...kids());
  return XOR(...kids().slice(0, 2));
}

describe('logic · expressions', () => {
  it('reads the routing rule in every modern spelling', () => {
    const spellings = ["(L + M)·C'", '(L | M) & !C', '(L OR M) AND NOT C', '(L ∨ M) ∧ ¬C', "(L+M)C'", 'south = (L + M)·C’', "[L + M] * C'"];
    const want = AND(OR(V('L'), V('M')), NOT(V('C')));
    for (const s of spellings) expect(equivalent(parseExpr(s).expr, want), s).toBe(true);
    expect(parseExpr('south = (L + M)·C’').label).toBe('south');
  });

  it('binds NOT tightest, then AND, then exclusive or, then OR', () => {
    const e = parseExpr("A + B·C' ⊕ D").expr;
    const t = truthTable(e);
    for (const row of t.rows) {
      const [a, b, c, d] = row.inputs;
      expect(row.out).toBe(a || ((b && !c) !== d));
    }
  });

  it('explains what it cannot read', () => {
    expect(() => parseExpr('Lyon + M')).toThrow(/one letter/);
    expect(() => parseExpr('(A + B')).toThrow(/\)/);
    expect(() => parseExpr('A + 2')).toThrow(/0 and 1/);
    expect(() => parseExpr('1 - A')).toThrow(/Boole/);
    expect(() => parseExpr('A +')).toThrow();
  });

  it('gives the right truth table for random expressions of up to four variables', () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const vars = ['A', 'B', 'C', 'D'].slice(0, 1 + Math.floor(r() * 4));
      const e = randomExpr(r, vars, 4);
      for (const notation of ['modern', 'words'] as const) {
        const text = formatExpr(e, notation);
        const back = parseExpr(text).expr;
        expect(equivalent(back, e), `${text}`).toBe(true);
      }
    }
  });

  it('simplifies step by step, every step an equality, ending in the cheapest sum of products', () => {
    const r = rng(11);
    for (let i = 0; i < 250; i++) {
      const vars = ['A', 'B', 'C', 'D'].slice(0, 1 + Math.floor(r() * 4));
      const e = randomExpr(r, vars, 4);
      const s = simplify(e);
      for (const st of s.steps) expect(equivalent(st.expr, e), `${formatExpr(e)} → ${st.law}: ${formatExpr(st.expr)}`).toBe(true);
      expect(equivalent(s.minimal, e)).toBe(true);
      expect(equivalent(s.best, e)).toBe(true);
      expect(literalCount(s.best)).toBeLessThanOrEqual(literalCount(s.minimal));
      // the cheapest sum of products, by brute force over every sum of products for small cases
      if (variables(e).length <= 3) expect(literalCount(s.minimal)).toBe(bruteMinimum(e));
      const last = s.steps[s.steps.length - 1];
      if (last) expect(literalCount(last.expr)).toBe(literalCount(s.best));
    }
  });

  it('names the laws it uses', () => {
    const laws = (src: string) => simplify(parseExpr(src).expr).steps.map((s) => s.law);
    expect(laws("(A·B)'")).toContain("De Morgan's law");
    expect(laws("A''")).toContain('Double negation');
    expect(laws('A + A·B')).toContain('Absorption');
    expect(laws("A·B + A·B'")).toContain('Combining (distributive and complement laws)');
    expect(laws("A·A'")).toContain('Complement law');
    expect(laws('A ⊕ B')).toContain('Definition of exclusive or');
    expect(laws("L·C' + M·C'")).toContain('Distributive law, backwards (factoring)');
    expect(formatExpr(simplify(parseExpr("L·C' + M·C'").expr).best)).toBe("(L + M)·C'");
    expect(formatExpr(simplify(parseExpr('A + A·B').expr).best)).toBe('A');
  });

  it("writes Boole's notation and Shannon's dual", () => {
    const rule = parseExpr("(L + M)·C'").expr;
    expect(formatExpr(rule, 'boole')).toBe('(l + m(1 − l))(1 − c)');
    expect(formatExpr(rule, 'shannon')).toBe("L·M + C'");
    expect(formatExpr(parseExpr('A ⊕ B').expr, 'boole')).toBe('a(1 − b) + b(1 − a)');
    // converted to Boole's algebra, every row is still 0 or 1
    const r = rng(3);
    for (let i = 0; i < 200; i++) {
      const e = randomExpr(r, ['A', 'B', 'C', 'D'], 3);
      const b = toBoole(e);
      const t = booleTable(b, variables(e));
      const tt = truthTable(e, variables(e));
      t.rows.forEach((row, j) => expect(row.value).toBe(tt.rows[j].out ? 1 : 0));
      expect(equivalent(parseExpr(formatExpr(e)).expr, e)).toBe(true);
      expect(booleTable(parseBoole(formatBoole(b)).expr, variables(e)).rows.map((x) => x.value)).toEqual(t.rows.map((x) => x.value));
    }
  });

  it("finds where Boole's + cannot be read: overlapping classes sum to 2", () => {
    const b = parseBoole('(x + y)(1 − z)').expr;
    const t = booleTable(b);
    expect(t.vars).toEqual(['X', 'Y', 'Z']);
    const row = (x: number, y: number, z: number) => t.rows[x * 4 + y * 2 + z];
    expect(row(1, 1, 0).value).toBe(2);
    expect(row(1, 1, 0).interpretable).toBe(false);
    expect(row(1, 0, 0).value).toBe(1);
    expect(booleToModern(b)).toBeNull();
    // x + y − xy is Boole's inclusive or, and is always 0 or 1
    const inc = parseBoole('x + y - xy').expr;
    expect(booleTable(inc).rows.every((r2) => r2.interpretable)).toBe(true);
    expect(equivalent(booleToModern(inc)!, OR(V('X'), V('Y')))).toBe(true);
    // the index law: x·x = x for 0 and 1
    expect(booleTable(parseBoole('xx - x').expr).rows.every((r2) => r2.value === 0)).toBe(true);
    const dev = development(parseBoole('x(1 − y)').expr);
    expect(dev.map((c) => c.coefficient)).toEqual([0, 0, 1, 0]);
    expect(dev[2].text).toBe('x(1 − y)');
  });

  it('evaluates n-ary exclusive or as parity', () => {
    const e = XOR(V('A'), V('B'), V('C'));
    for (let r = 0; r < 8; r++) {
      const env = { A: !!(r & 4), B: !!(r & 2), C: !!(r & 1) };
      expect(evaluate(e, env)).toBe([env.A, env.B, env.C].filter(Boolean).length % 2 === 1);
    }
    expect(literalCount(minimalSop(e))).toBe(12);
  });
});

/** The fewest literals of any sum of products for e, by trying every set of product terms (three variables at most). */
function bruteMinimum(e: Expr): number {
  const vars = variables(e);
  const n = vars.length;
  const want = truthTable(e, vars).rows.map((r) => r.out);
  if (want.every((x) => !x) || want.every((x) => x)) return 0;
  // every product term: each variable absent, plain or negated
  const terms: { lits: number; rows: boolean[] }[] = [];
  for (let code = 0; code < 3 ** n; code++) {
    let c = code;
    const spec: number[] = [];
    for (let i = 0; i < n; i++) {
      spec.push(c % 3);
      c = Math.floor(c / 3);
    }
    const lits = spec.filter((s) => s !== 0).length;
    if (!lits) continue;
    const rows = want.map((_, r) => spec.every((s, i) => s === 0 || ((r >> (n - 1 - i)) & 1) === (s === 1 ? 1 : 0)));
    // only implicants
    if (rows.some((on, r) => on && !want[r])) continue;
    terms.push({ lits, rows });
  }
  // depth-first: cover the first uncovered 1 with each implicant in turn (every implicant, not only primes)
  let best = Infinity;
  const go = (cov: boolean[], lits: number) => {
    if (lits >= best) return;
    const r = want.findIndex((w, i) => w && !cov[i]);
    if (r < 0) {
      best = lits;
      return;
    }
    for (const t of terms) if (t.rows[r]) go(cov.map((c, i) => c || t.rows[i]), lits + t.lits);
  };
  go(new Array(want.length).fill(false), 0);
  return best;
}
