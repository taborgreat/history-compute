/**
 * The chalkboard, headless: what is written on it, read in today's notation or
 * in Boole's own, its truth table with the columns a person works by hand (one
 * for each part of the expression), and its simplification (today's laws) or
 * Boole's development. Pure: no sim, no DOM.
 */
import {
  booleTable,
  booleToModern,
  development,
  ExprError,
  formatBoole,
  formatDevelopment,
  formatExpr,
  parseBoole,
  parseExpr,
  rowEnv,
  simplify,
  evaluate,
  variablesInOrder,
  type BooleExpr,
  type Constituent,
  type Expr,
  type SimplifyStep,
} from '../../parts/logic/expr';

export type BoardNotation = 'modern' | 'boole';

/** The most letters the board has room for: 16 rows. */
export const MAX_VARS = 4;

export interface WorkColumn {
  /** The part of the expression this column works out, as written. */
  label: string;
  /** Its value in each row. Boole: a number; today: 0 or 1. */
  values: number[];
}

export interface BoardReading {
  source: string;
  notation: BoardNotation;
  label: string | null;
  /** Today's expression (for 'boole', the modern equivalent if every row is 0 or 1). */
  expr: Expr | null;
  boole: BooleExpr | null;
  vars: string[];
  /** The columns a person fills in, left to right: the letters, then each part, the whole last. */
  columns: WorkColumn[];
  /** The result in each row (Boole: the number; may be 2 or −1). */
  results: number[];
  /** Rows Boole could not interpret (a value other than 0 or 1). */
  uninterpretable: number[];
  steps: SimplifyStep[];
  best: Expr | null;
  development: Constituent[] | null;
  error: { message: string; at: number } | null;
}

/** Every compound part of a modern expression, innermost first (the order a person works the columns). */
function partsOf(e: Expr): Expr[] {
  const out: Expr[] = [];
  const walk = (x: Expr) => {
    switch (x.k) {
      case 'const':
      case 'var':
        return;
      case 'not':
        walk(x.a);
        break;
      default:
        for (const y of x.xs) walk(y);
    }
    if (!out.some((p) => formatExpr(p) === formatExpr(x))) out.push(x);
  };
  walk(e);
  return out;
}

function partsOfBoole(e: BooleExpr): BooleExpr[] {
  const out: BooleExpr[] = [];
  const walk = (x: BooleExpr) => {
    switch (x.k) {
      case 'num':
      case 'var':
        return;
      case 'neg':
        walk(x.a);
        break;
      case 'sub':
        walk(x.a);
        walk(x.b);
        break;
      default:
        for (const y of x.xs) walk(y);
    }
    if (!out.some((p) => formatBoole(p) === formatBoole(x))) out.push(x);
  };
  walk(e);
  return out;
}

function evalBoole(e: BooleExpr, env: Record<string, number>): number {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'var':
      return env[e.name] ?? 0;
    case 'neg':
      return -evalBoole(e.a, env);
    case 'sub':
      return evalBoole(e.a, env) - evalBoole(e.b, env);
    case 'add':
      return e.xs.reduce((s, x) => s + evalBoole(x, env), 0);
    case 'mul':
      return e.xs.reduce((s, x) => s * evalBoole(x, env), 1);
  }
}

/** Read the board. */
export function readBoard(source: string, notation: BoardNotation): BoardReading {
  const empty: BoardReading = { source, notation, label: null, expr: null, boole: null, vars: [], columns: [], results: [], uninterpretable: [], steps: [], best: null, development: null, error: null };
  if (!source.trim()) return { ...empty, error: { message: 'write an expression on the board', at: 0 } };
  try {
    if (notation === 'modern') {
      const p = parseExpr(source);
      const vars = variablesInOrder(p.expr);
      if (vars.length > MAX_VARS) return { ...empty, label: p.label, error: { message: `the board has room for ${MAX_VARS} letters (16 rows); this has ${vars.length}`, at: 0 } };
      const parts = partsOf(p.expr);
      const n = 1 << vars.length;
      const letters: WorkColumn[] = vars.map((v, i) => ({ label: v, values: Array.from({ length: n }, (_, r) => (r >> (vars.length - 1 - i)) & 1) }));
      const work: WorkColumn[] = parts.map((x) => ({ label: formatExpr(x), values: Array.from({ length: n }, (_, r) => (evaluate(x, rowEnv(vars, r)) ? 1 : 0)) }));
      if (!parts.length) work.push({ label: formatExpr(p.expr), values: Array.from({ length: n }, (_, r) => (evaluate(p.expr, rowEnv(vars, r)) ? 1 : 0)) });
      const results = work[work.length - 1].values;
      const s = simplify(p.expr);
      return { ...empty, label: p.label, expr: p.expr, vars, columns: [...letters, ...work], results, steps: s.steps, best: s.best };
    }
    const p = parseBoole(source);
    const vars = variablesInOrder(p.expr);
    if (vars.length > MAX_VARS) return { ...empty, label: p.label, error: { message: `the board has room for ${MAX_VARS} letters (16 rows); this has ${vars.length}`, at: 0 } };
    const t = booleTable(p.expr, vars);
    const n = t.rows.length;
    const parts = partsOfBoole(p.expr);
    const envOf = (r: number) => Object.fromEntries(vars.map((v, i) => [v, (r >> (vars.length - 1 - i)) & 1]));
    const letters: WorkColumn[] = vars.map((v, i) => ({ label: v.toLowerCase(), values: Array.from({ length: n }, (_, r) => (r >> (vars.length - 1 - i)) & 1) }));
    const work: WorkColumn[] = parts.map((x) => ({ label: formatBoole(x), values: Array.from({ length: n }, (_, r) => evalBoole(x, envOf(r))) }));
    if (!parts.length) work.push({ label: formatBoole(p.expr), values: t.rows.map((r) => r.value) });
    const results = t.rows.map((r) => r.value);
    return {
      ...empty,
      label: p.label,
      boole: p.expr,
      expr: booleToModern(p.expr),
      vars,
      columns: [...letters, ...work],
      results,
      uninterpretable: results.map((v, i) => (v === 0 || v === 1 ? -1 : i)).filter((i) => i >= 0),
      development: development(p.expr, vars),
    };
  } catch (err) {
    if (err instanceof ExprError) return { ...empty, error: { message: err.message, at: err.at } };
    throw err;
  }
}

/** Boole's development written out, for the board. */
export function developmentText(r: BoardReading): string {
  return r.development ? formatDevelopment(r.development) : '';
}

/** The truth (or value) of the board's expression for one row of its letters. */
export function rowFor(r: BoardReading, values: Record<string, boolean>): number | null {
  if (!r.vars.length && !r.results.length) return null;
  let idx = 0;
  for (const v of r.vars) {
    if (!(v in values)) return null;
    idx = idx * 2 + (values[v] ? 1 : 0);
  }
  return r.results[idx] ?? null;
}
