/**
 * Boolean expressions: the logic part's SYMBOL face as algebra. Born at D1
 * (Boole's algebra, written on a chalkboard) and used again at D2 (a relay
 * circuit read back as an expression) and D3. Pure TypeScript: no DOM, no
 * three.js, no sim.
 *
 *   const e = parseExpr("south = (L + M)·C'");      // modern notation
 *   truthTable(e.expr)                               // rows in binary counting order
 *   simplify(e.expr).steps                           // each step names the law it used
 *   formatExpr(e.expr, 'boole')                      // (l + m(1 − l))(1 − c)
 *   formatExpr(e.expr, 'shannon')                    // the dual: Shannon's 1938 hindrance notation
 *   const b = parseBoole('(x + y)(1 − z)');          // Boole's own arithmetic notation
 *   booleTable(b.expr)                               // values may be 2: uninterpretable for Boole
 *
 * Two notations, two algebras:
 *  - MODERN (today's Boolean algebra): + is inclusive OR (x + x = x), · or
 *    juxtaposition is AND, ' or ¬ is NOT, ⊕ is exclusive OR.
 *  - BOOLE (1847, 1854): ordinary algebra on symbols that take only the values
 *    0 and 1, so x² = x and x(1 − x) = 0. xy is "x's that are y's"; 1 − x is
 *    "not x"; x + y has a meaning only when x and y have nothing in common (if
 *    they overlap the sum is 2, which Boole could not interpret). His algebra
 *    writes an inclusive "x or y" as x + y(1 − x). The inclusive + with
 *    x + x = x came later (Jevons 1864, Peirce 1867).
 *
 * Variables are single letters (L for Lyon), kept upper case; Boole's notation
 * prints them lower case, as he wrote x, y, z.
 */

// --- trees -----------------------------------------------------------------------------

export type Expr =
  | { k: 'const'; v: boolean }
  | { k: 'var'; name: string }
  | { k: 'not'; a: Expr }
  | { k: 'and'; xs: Expr[] }
  | { k: 'or'; xs: Expr[] }
  | { k: 'xor'; xs: Expr[] };

/** Boole's arithmetic: numbers, symbols, sums, differences and products. */
export type BooleExpr =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'add'; xs: BooleExpr[] }
  | { k: 'sub'; a: BooleExpr; b: BooleExpr }
  | { k: 'neg'; a: BooleExpr }
  | { k: 'mul'; xs: BooleExpr[] };

export const ZERO: Expr = { k: 'const', v: false };
export const ONE: Expr = { k: 'const', v: true };
export const V = (name: string): Expr => ({ k: 'var', name: name.toUpperCase() });
export const NOT = (a: Expr): Expr => ({ k: 'not', a });
export const AND = (...xs: Expr[]): Expr => (xs.length === 0 ? ONE : xs.length === 1 ? xs[0] : { k: 'and', xs });
export const OR = (...xs: Expr[]): Expr => (xs.length === 0 ? ZERO : xs.length === 1 ? xs[0] : { k: 'or', xs });
export const XOR = (...xs: Expr[]): Expr => (xs.length === 0 ? ZERO : xs.length === 1 ? xs[0] : { k: 'xor', xs });

// --- reading ---------------------------------------------------------------------------

export class ExprError extends Error {
  constructor(
    message: string,
    /** Character position in the source (0-based). */
    readonly at: number,
  ) {
    super(message);
  }
}

export interface Parsed<E> {
  /** The name written before '=' ('south'), if any. */
  label: string | null;
  expr: E;
}

type Tok = { t: string; at: number; v?: string };

const KEYWORDS: Record<string, string> = { AND: '&', OR: '|', NOT: '!', XOR: '^', TRUE: '1', FALSE: '0' };

function tokenize(src: string, boole: boolean): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      const kw = KEYWORDS[word.toUpperCase()];
      // a name before '=' is the output's label: any word
      let k = j;
      while (k < src.length && /\s/.test(src[k])) k++;
      if (out.length === 0 && src[k] === '=' && src[k + 1] !== '=') out.push({ t: 'label', at: i, v: word });
      else if (kw && !boole) out.push({ t: kw, at: i });
      else if (/^[A-Za-z]+$/.test(word) && (word === word.toUpperCase() || word === word.toLowerCase()) && word.length <= 8) {
        // 'LMC' or 'xy': single-letter symbols written side by side
        for (let p = 0; p < word.length; p++) out.push({ t: 'var', at: i + p, v: word[p].toUpperCase() });
      } else throw new ExprError(`"${word}": a variable is one letter (write L for Lyon)`, i);
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      const num = src.slice(i, j);
      if (!boole && num !== '0' && num !== '1') throw new ExprError(`"${num}": only 0 and 1 are values in Boolean algebra`, i);
      out.push({ t: 'num', at: i, v: num });
      i = j;
      continue;
    }
    const map: Record<string, string> = boole
      ? { '+': '+', '-': '-', '−': '-', '–': '-', '·': '*', '*': '*', '×': '*', '.': '*', '(': '(', ')': ')', '[': '(', ']': ')', '=': '=' }
      : {
          '+': '|',
          '|': '|',
          '∨': '|',
          '·': '&',
          '*': '&',
          '&': '&',
          '∧': '&',
          '.': '&',
          '⊕': '^',
          '^': '^',
          '¬': '!',
          '!': '!',
          '~': '!',
          "'": "'",
          '’': "'",
          '′': "'",
          '(': '(',
          ')': ')',
          '[': '(',
          ']': ')',
          '=': '=',
        };
    const t = map[c];
    if (!t) {
      if (!boole && (c === '-' || c === '−')) throw new ExprError(`"${c}" belongs to Boole's notation (1 − x); here write x' or ¬x for NOT`, i);
      throw new ExprError(`"${c}" is not part of the notation`, i);
    }
    out.push({ t, at: i });
    i++;
  }
  return out;
}

class Cursor {
  i = 0;
  constructor(
    readonly toks: Tok[],
    readonly src: string,
  ) {}
  peek(): Tok | undefined {
    return this.toks[this.i];
  }
  next(): Tok | undefined {
    return this.toks[this.i++];
  }
  at(): number {
    return this.toks[this.i]?.at ?? this.src.length;
  }
  expect(t: string, what: string): void {
    const k = this.next();
    if (!k || k.t !== t) throw new ExprError(`expected ${what}`, k?.at ?? this.src.length);
  }
}

function readLabel(c: Cursor): string | null {
  const first = c.peek();
  if (first?.t === 'label') {
    c.next();
    c.expect('=', "'='");
    return first.v!;
  }
  return null;
}

/** Read an expression in today's notation: + | ∨ OR, · * & ∧ AND (or side by side), ' ¬ ! ~ NOT, ⊕ ^ XOR, 0 1, ( ). */
export function parseExpr(src: string): Parsed<Expr> {
  const c = new Cursor(tokenize(src, false), src);
  const label = readLabel(c);
  if (!c.peek()) throw new ExprError('write an expression', src.length);
  const expr = parseOr(c);
  const rest = c.peek();
  if (rest) throw new ExprError(rest.t === ')' ? 'a ) with no ( to close' : 'something is missing between these', rest.at);
  return { label, expr };
}

function parseOr(c: Cursor): Expr {
  const xs = [parseXor(c)];
  while (c.peek()?.t === '|') {
    c.next();
    xs.push(parseXor(c));
  }
  return xs.length === 1 ? xs[0] : { k: 'or', xs };
}

function parseXor(c: Cursor): Expr {
  const xs = [parseAnd(c)];
  while (c.peek()?.t === '^') {
    c.next();
    xs.push(parseAnd(c));
  }
  return xs.length === 1 ? xs[0] : { k: 'xor', xs };
}

const STARTS_FACTOR = new Set(['var', 'num', '(', '!', '0', '1']);

function parseAnd(c: Cursor): Expr {
  const xs = [parseUnary(c)];
  for (;;) {
    const p = c.peek();
    if (!p) break;
    if (p.t === '&') {
      c.next();
      xs.push(parseUnary(c));
    } else if (STARTS_FACTOR.has(p.t)) xs.push(parseUnary(c));
    else break;
  }
  return xs.length === 1 ? xs[0] : { k: 'and', xs };
}

function parseUnary(c: Cursor): Expr {
  if (c.peek()?.t === '!') {
    c.next();
    return { k: 'not', a: parseUnary(c) };
  }
  let e = parsePrimary(c);
  while (c.peek()?.t === "'") {
    c.next();
    e = { k: 'not', a: e };
  }
  return e;
}

function parsePrimary(c: Cursor): Expr {
  const k = c.next();
  if (!k) throw new ExprError('the expression stops too soon', c.src.length);
  if (k.t === 'var') return { k: 'var', name: k.v! };
  if (k.t === 'num') return { k: 'const', v: k.v === '1' };
  if (k.t === '1' || k.t === '0') return { k: 'const', v: k.t === '1' };
  if (k.t === '(') {
    const e = parseOr(c);
    c.expect(')', "a ')'");
    return e;
  }
  throw new ExprError(k.t === ')' ? 'a ) with no ( to close' : 'expected a letter, 0, 1 or (', k.at);
}

/** Read an expression in Boole's notation: products xy, sums x + y, differences 1 − x, whole numbers. */
export function parseBoole(src: string): Parsed<BooleExpr> {
  const c = new Cursor(tokenize(src, true), src);
  const label = readLabel(c);
  if (!c.peek()) throw new ExprError('write an expression', src.length);
  const expr = parseSum(c);
  const rest = c.peek();
  if (rest) throw new ExprError(rest.t === ')' ? 'a ) with no ( to close' : 'something is missing between these', rest.at);
  return { label, expr };
}

function parseSum(c: Cursor): BooleExpr {
  let e = parseProduct(c);
  for (;;) {
    const p = c.peek();
    if (p?.t === '+') {
      c.next();
      const r = parseProduct(c);
      e = e.k === 'add' ? { k: 'add', xs: [...e.xs, r] } : { k: 'add', xs: [e, r] };
    } else if (p?.t === '-') {
      c.next();
      e = { k: 'sub', a: e, b: parseProduct(c) };
    } else break;
  }
  return e;
}

function parseProduct(c: Cursor): BooleExpr {
  const xs = [parseSigned(c)];
  for (;;) {
    const p = c.peek();
    if (!p) break;
    if (p.t === '*') {
      c.next();
      xs.push(parseSigned(c));
    } else if (p.t === 'var' || p.t === 'num' || p.t === '(') xs.push(parseSigned(c));
    else break;
  }
  return xs.length === 1 ? xs[0] : { k: 'mul', xs };
}

function parseSigned(c: Cursor): BooleExpr {
  if (c.peek()?.t === '-') {
    c.next();
    return { k: 'neg', a: parseSigned(c) };
  }
  const k = c.next();
  if (!k) throw new ExprError('the expression stops too soon', c.src.length);
  if (k.t === 'var') return { k: 'var', name: k.v! };
  if (k.t === 'num') return { k: 'num', v: Number(k.v) };
  if (k.t === '(') {
    const e = parseSum(c);
    c.expect(')', "a ')'");
    return e;
  }
  throw new ExprError('expected a letter, a number or (', k.at);
}

// --- looking at a tree ----------------------------------------------------------------------

/** The variables in an expression, sorted. */
export function variables(e: Expr | BooleExpr): string[] {
  return variablesInOrder(e).sort();
}

/** The variables in the order they first appear ((L + M)·C' gives L, M, C): the order a person writes a truth table in. */
export function variablesInOrder(e: Expr | BooleExpr): string[] {
  const s = new Set<string>();
  const walk = (x: Expr | BooleExpr): void => {
    switch (x.k) {
      case 'var':
        s.add(x.name);
        return;
      case 'not':
      case 'neg':
        walk(x.a);
        return;
      case 'sub':
        walk(x.a);
        walk(x.b);
        return;
      case 'and':
      case 'or':
      case 'xor':
      case 'add':
      case 'mul':
        for (const y of x.xs as (Expr | BooleExpr)[]) walk(y);
        return;
      default:
        return;
    }
  };
  walk(e);
  return [...s];
}

export type Env = Record<string, boolean>;

export function evaluate(e: Expr, env: Env): boolean {
  switch (e.k) {
    case 'const':
      return e.v;
    case 'var':
      return !!env[e.name];
    case 'not':
      return !evaluate(e.a, env);
    case 'and':
      return e.xs.every((x) => evaluate(x, env));
    case 'or':
      return e.xs.some((x) => evaluate(x, env));
    case 'xor':
      return e.xs.reduce((p, x) => p !== evaluate(x, env), false);
  }
}

export function evaluateBoole(e: BooleExpr, env: Record<string, number>): number {
  switch (e.k) {
    case 'num':
      return e.v;
    case 'var':
      return env[e.name] ?? 0;
    case 'neg':
      return -evaluateBoole(e.a, env);
    case 'sub':
      return evaluateBoole(e.a, env) - evaluateBoole(e.b, env);
    case 'add':
      return e.xs.reduce((s, x) => s + evaluateBoole(x, env), 0);
    case 'mul':
      return e.xs.reduce((s, x) => s * evaluateBoole(x, env), 1);
  }
}

/** Count of literal occurrences (a variable or its negation): the contacts a relay circuit would need. */
export function literalCount(e: Expr): number {
  switch (e.k) {
    case 'const':
      return 0;
    case 'var':
      return 1;
    case 'not':
      return literalCount(e.a);
    default:
      return e.xs.reduce((s, x) => s + literalCount(x), 0);
  }
}

export function substitute(e: Expr, map: Record<string, Expr>): Expr {
  switch (e.k) {
    case 'const':
      return e;
    case 'var':
      return map[e.name] ?? e;
    case 'not':
      return { k: 'not', a: substitute(e.a, map) };
    default:
      return { k: e.k, xs: e.xs.map((x) => substitute(x, map)) };
  }
}

/**
 * The laws of 0 and 1 applied everywhere, and nested ANDs and ORs flattened:
 * x·1 = x, x·0 = 0, x + 0 = x, x + 1 = 1, 0′ = 1, 1′ = 0, x″ = x. Nothing else
 * changes, so what is left still reads like the circuit it came from.
 */
export function foldConstants(e: Expr): Expr {
  switch (e.k) {
    case 'const':
    case 'var':
      return e;
    case 'not': {
      const a = foldConstants(e.a);
      if (a.k === 'const') return { k: 'const', v: !a.v };
      if (a.k === 'not') return a.a;
      return { k: 'not', a };
    }
    case 'and':
    case 'or': {
      const zero = e.k === 'and' ? false : true; // the value that decides it
      const xs: Expr[] = [];
      for (const x of e.xs.map(foldConstants)) {
        if (x.k === 'const') {
          if (x.v === zero) return { k: 'const', v: zero };
          continue; // the identity: drop it
        }
        if (x.k === e.k) xs.push(...x.xs);
        else xs.push(x);
      }
      if (!xs.length) return { k: 'const', v: !zero };
      return xs.length === 1 ? xs[0] : { k: e.k, xs };
    }
    case 'xor': {
      let flip = false;
      const xs: Expr[] = [];
      for (const x of e.xs.map(foldConstants)) {
        if (x.k === 'const') flip = flip !== x.v;
        else xs.push(x);
      }
      const core: Expr = xs.length === 0 ? ZERO : xs.length === 1 ? xs[0] : { k: 'xor', xs };
      return flip ? (core.k === 'const' ? { k: 'const', v: !core.v } : { k: 'not', a: core }) : core;
    }
  }
}

export function sameExpr(a: Expr, b: Expr): boolean {
  if (a.k !== b.k) return false;
  switch (a.k) {
    case 'const':
      return a.v === (b as typeof a).v;
    case 'var':
      return a.name === (b as typeof a).name;
    case 'not':
      return sameExpr(a.a, (b as typeof a).a);
    default: {
      const bx = (b as typeof a).xs;
      return a.xs.length === bx.length && a.xs.every((x, i) => sameExpr(x, bx[i]));
    }
  }
}

// --- truth tables ----------------------------------------------------------------------------

export interface TruthRow {
  /** Input values, in the order of `vars`. */
  inputs: boolean[];
  out: boolean;
}

export interface TruthTable {
  vars: string[];
  /** 2^n rows, binary counting order: the first variable is the most significant (0000, 0001, …). */
  rows: TruthRow[];
}

export function rowEnv(vars: string[], r: number): Env {
  const env: Env = {};
  vars.forEach((v, i) => (env[v] = ((r >> (vars.length - 1 - i)) & 1) === 1));
  return env;
}

export function truthTable(e: Expr, vars: string[] = variables(e)): TruthTable {
  const rows: TruthRow[] = [];
  for (let r = 0; r < 1 << vars.length; r++) {
    const env = rowEnv(vars, r);
    rows.push({ inputs: vars.map((v) => env[v]), out: evaluate(e, env) });
  }
  return { vars, rows };
}

export interface BooleRow {
  inputs: number[];
  value: number;
  /** Boole could read the result only as 0 (nothing) or 1 (the universe). */
  interpretable: boolean;
}

export function booleTable(e: BooleExpr, vars: string[] = variables(e)): { vars: string[]; rows: BooleRow[] } {
  const rows: BooleRow[] = [];
  for (let r = 0; r < 1 << vars.length; r++) {
    const env: Record<string, number> = {};
    vars.forEach((v, i) => (env[v] = (r >> (vars.length - 1 - i)) & 1));
    const value = evaluateBoole(e, env);
    rows.push({ inputs: vars.map((v) => env[v]), value, interpretable: value === 0 || value === 1 });
  }
  return { vars, rows };
}

/** The minterms (row numbers) where the expression is 1. */
export function minterms(e: Expr, vars: string[] = variables(e)): number[] {
  return truthTable(e, vars)
    .rows.map((r, i) => (r.out ? i : -1))
    .filter((i) => i >= 0);
}

/** Same truth table over the union of their variables. */
export function equivalent(a: Expr, b: Expr): boolean {
  const vars = [...new Set([...variables(a), ...variables(b)])].sort();
  if (vars.length > 16) throw new Error('too many variables to compare');
  for (let r = 0; r < 1 << vars.length; r++) {
    const env = rowEnv(vars, r);
    if (evaluate(a, env) !== evaluate(b, env)) return false;
  }
  return true;
}

// --- writing ---------------------------------------------------------------------------------

export type Notation = 'modern' | 'words' | 'shannon' | 'boole';

const PREC = { or: 0, xor: 1, and: 2, not: 3, atom: 4 } as const;

function precOf(e: Expr): number {
  switch (e.k) {
    case 'or':
      return PREC.or;
    case 'xor':
      return PREC.xor;
    case 'and':
      return PREC.and;
    case 'not':
      return PREC.not;
    default:
      return PREC.atom;
  }
}

/**
 * Write an expression.
 *  - 'modern': (L + M)·C'
 *  - 'words': (L OR M) AND NOT C
 *  - 'shannon': Shannon's 1938 hindrance notation, the dual: 0 means a closed
 *    circuit, + joins in SERIES and · in PARALLEL, so the same network reads
 *    L·M + C'.
 *  - 'boole': Boole's 1854 algebra: (l + m(1 − l))(1 − c).
 */
export function formatExpr(e: Expr, notation: Notation = 'modern'): string {
  if (notation === 'boole') return formatBoole(booleForm(e));
  if (notation === 'shannon') return formatExpr(dual(e), 'modern');
  const words = notation === 'words';
  // a child is bracketed when it binds less tightly than the operator it sits in
  const go = (x: Expr, parent: number): string => {
    let s: string;
    switch (x.k) {
      case 'const':
        return x.v ? '1' : '0';
      case 'var':
        return x.name;
      case 'not':
        if (words) return `NOT ${go(x.a, PREC.not)}`;
        return x.a.k === 'var' || x.a.k === 'const' ? `${x.a.k === 'var' ? x.a.name : x.a.v ? '1' : '0'}'` : `(${go(x.a, -1)})'`;
      case 'and':
        s = x.xs.map((y) => go(y, PREC.and)).join(words ? ' AND ' : '·');
        break;
      case 'or':
        s = x.xs.map((y) => go(y, PREC.or)).join(words ? ' OR ' : ' + ');
        break;
      case 'xor':
        s = x.xs.map((y) => go(y, PREC.xor + 0.5)).join(words ? ' XOR ' : ' ⊕ ');
        break;
    }
    return precOf(x) < parent ? `(${s})` : s;
  };
  return go(e, -1);
}

/** The dual: AND and OR swapped, 0 and 1 swapped, letters kept. Shannon's hindrance of the same network. */
export function dual(e: Expr): Expr {
  switch (e.k) {
    case 'const':
      return { k: 'const', v: !e.v };
    case 'var':
      return e;
    case 'not':
      return { k: 'not', a: dual(e.a) };
    case 'and':
      return { k: 'or', xs: e.xs.map(dual) };
    case 'or':
      return { k: 'and', xs: e.xs.map(dual) };
    case 'xor':
      // the dual of exclusive or is equivalence: write it out first
      return dual(expandXor(e));
  }
}

function expandXor(e: Expr & { k: 'xor' }): Expr {
  return e.xs.reduce((acc, x) => OR(AND(acc, NOT(x)), AND(NOT(acc), x)));
}

/** 1 − x, with 1 − (1 − x) written back as x. */
function negB(b: BooleExpr): BooleExpr {
  if (b.k === 'sub' && b.a.k === 'num' && b.a.v === 1) return b.b;
  if (b.k === 'num' && (b.v === 0 || b.v === 1)) return { k: 'num', v: 1 - b.v };
  return { k: 'sub', a: { k: 'num', v: 1 }, b };
}

/** Today's expression in Boole's algebra, shape for shape: xy for AND, 1 − x for NOT, x + y(1 − x) for an inclusive OR. */
export function toBoole(e: Expr): BooleExpr {
  switch (e.k) {
    case 'const':
      return { k: 'num', v: e.v ? 1 : 0 };
    case 'var':
      return { k: 'var', name: e.name };
    case 'not':
      return negB(toBoole(e.a));
    case 'and':
      return { k: 'mul', xs: e.xs.map(toBoole) };
    case 'or': {
      // x + y(1 − x) + z(1 − x)(1 − y): each further class only where the earlier ones are not
      const terms: BooleExpr[] = [];
      const nots: BooleExpr[] = [];
      for (const x of e.xs) {
        const b = toBoole(x);
        terms.push(nots.length ? { k: 'mul', xs: [b, ...nots] } : b);
        nots.push(negB(b));
      }
      return { k: 'add', xs: terms };
    }
    case 'xor': {
      // x(1 − y) + y(1 − x): Boole's own "either x or y", the two classes kept apart
      const [first, ...rest] = e.xs;
      let acc = toBoole(first);
      for (const x of rest) {
        const b = toBoole(x);
        acc = {
          k: 'add',
          xs: [
            { k: 'mul', xs: [acc, negB(b)] },
            { k: 'mul', xs: [b, negB(acc)] },
          ],
        };
      }
      return acc;
    }
  }
}

/**
 * The expression in Boole's algebra, as readably as it goes: either shape for
 * shape (toBoole), or as a sum of products that have nothing in common, which
 * is the kind of sum Boole's + was made for. The shorter wins.
 */
export function booleForm(e: Expr): BooleExpr {
  const shaped = toBoole(e);
  const vars = variablesInOrder(e);
  if (vars.length > 8) return shaped;
  const ones = minterms(e, vars);
  if (ones.length === 0) return { k: 'num', v: 0 };
  if (ones.length === 1 << vars.length) return { k: 'num', v: 1 };
  const cover = sortTerms(minimumCover(ones, primeImplicants(ones, vars.length), vars.length), vars.length);
  const n = vars.length;
  const disjoint: Implicant[] = [];
  for (const t of cover) {
    let pieces = [t];
    for (const r of disjoint) pieces = pieces.flatMap((p) => sharp(p, r, n));
    disjoint.push(...pieces);
  }
  const cube = (t: Implicant): BooleExpr => {
    const xs: BooleExpr[] = [];
    vars.forEach((v, i) => {
      const b = bitOf(n, i);
      if (t.care & b) xs.push(t.val & b ? { k: 'var', name: v } : negB({ k: 'var', name: v }));
    });
    return xs.length === 0 ? { k: 'num', v: 1 } : xs.length === 1 ? xs[0] : { k: 'mul', xs };
  };
  const sum: BooleExpr = disjoint.length === 1 ? cube(disjoint[0]) : { k: 'add', xs: disjoint.map(cube) };
  return formatBoole(sum).length < formatBoole(shaped).length ? sum : shaped;
}

/** The part of cube p outside cube r, as cubes that do not overlap (the "sharp" of p by r). */
function sharp(p: Implicant, r: Implicant, n: number): Implicant[] {
  const both = p.care & r.care;
  if ((p.val & both) !== (r.val & both)) return [p]; // they do not meet
  const out: Implicant[] = [];
  let care = p.care;
  let val = p.val;
  for (let i = 0; i < n; i++) {
    const b = bitOf(n, i);
    if (!(r.care & b) || p.care & b) continue;
    // fix this letter against r: that piece lies outside r
    out.push({ care: care | b, val: (val & ~b) | (~r.val & b) });
    // then follow r on it and go on
    care |= b;
    val = (val & ~b) | (r.val & b);
  }
  return out;
}

export function formatBoole(e: BooleExpr): string {
  // precedence: sum/difference 0, product 1, negation 2, atom 3
  const go = (x: BooleExpr, parent: number): string => {
    switch (x.k) {
      case 'num':
        return String(x.v);
      case 'var':
        return x.name.toLowerCase();
      case 'neg':
        return wrap(`−${go(x.a, 2)}`, 0.9, parent);
      case 'sub':
        return wrap(`${go(x.a, 0)} − ${go(x.b, 0.5)}`, 0, parent);
      case 'add':
        return wrap(x.xs.map((y) => go(y, 0)).join(' + '), 0, parent);
      case 'mul': {
        // numbers first, then letters side by side, then brackets: 2x(1 − y); a factor 1 is left out
        const nums = x.xs.filter((y) => y.k === 'num' && y.v !== 1);
        const rest = x.xs.filter((y) => y.k !== 'num');
        const parts = [...nums, ...rest].map((y) => go(y, 1));
        if (!parts.length) return '1';
        if (parts.length === 1) return wrap(parts[0], 1, parent);
        let s = '';
        parts.forEach((p, i) => {
          const prev = s[s.length - 1] ?? '';
          // a number never runs into what comes before it: 2·3, x·2, (1 − x)·2
          const needsDot = i > 0 && /^[0-9]/.test(p) && /[0-9A-Za-z)]/.test(prev);
          s += (needsDot ? '·' : '') + p;
        });
        return wrap(s, 1, parent);
      }
    }
  };
  const wrap = (s: string, p: number, parent: number) => (p < parent ? `(${s})` : s);
  return go(e, -1);
}

// --- sums of products (implicants as bit masks) --------------------------------------------------

/** A product term over `vars`: `care` has a bit for each variable present, `val` its value (1 = the letter, 0 = its NOT). */
export interface Implicant {
  care: number;
  val: number;
}

const bitOf = (n: number, i: number) => 1 << (n - 1 - i);

export function covers(t: Implicant, m: number): boolean {
  return (m & t.care) === t.val;
}

function popcount(x: number): number {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

export function implicantExpr(t: Implicant, vars: string[]): Expr {
  const lits: Expr[] = [];
  vars.forEach((v, i) => {
    const b = bitOf(vars.length, i);
    if (t.care & b) lits.push(t.val & b ? V(v) : NOT(V(v)));
  });
  return AND(...lits);
}

export function sopExpr(terms: Implicant[], vars: string[]): Expr {
  if (!terms.length) return ZERO;
  return OR(...terms.map((t) => implicantExpr(t, vars)));
}

/** All prime implicants of a function given by its minterms (Quine–McCluskey). */
export function primeImplicants(ones: number[], n: number): Implicant[] {
  const full = (1 << n) - 1;
  let level: Implicant[] = ones.map((m) => ({ care: full, val: m }));
  const primes: Implicant[] = [];
  const key = (t: Implicant) => `${t.care}:${t.val}`;
  while (level.length) {
    const used = new Set<string>();
    const next = new Map<string, Implicant>();
    for (let i = 0; i < level.length; i++)
      for (let j = i + 1; j < level.length; j++) {
        const a = level[i];
        const b = level[j];
        if (a.care !== b.care) continue;
        const d = a.val ^ b.val;
        if (popcount(d) !== 1) continue;
        const t = { care: a.care & ~d, val: a.val & ~d };
        next.set(key(t), t);
        used.add(key(a));
        used.add(key(b));
      }
    for (const t of level) if (!used.has(key(t)) && !primes.some((p) => key(p) === key(t))) primes.push(t);
    level = [...next.values()];
  }
  return primes;
}

/** A cheapest set of prime implicants covering every 1: fewest literals, then fewest terms. */
export function minimumCover(ones: number[], primes: Implicant[], n: number): Implicant[] {
  if (!ones.length) return [];
  const cost = (set: Implicant[]) => set.reduce((s, t) => s + popcount(t.care), 0) * 64 + set.length;
  // essential primes first
  const chosen: Implicant[] = [];
  let left = ones.slice();
  for (const m of ones) {
    const cs = primes.filter((p) => covers(p, m));
    if (cs.length === 1 && !chosen.includes(cs[0])) chosen.push(cs[0]);
  }
  left = left.filter((m) => !chosen.some((p) => covers(p, m)));
  if (!left.length) return chosen;
  const rest = primes.filter((p) => !chosen.includes(p) && left.some((m) => covers(p, m)));
  let best: Implicant[] | null = null;
  if (rest.length <= 18) {
    for (let mask = 1; mask < 1 << rest.length; mask++) {
      const set: Implicant[] = [];
      for (let i = 0; i < rest.length; i++) if (mask & (1 << i)) set.push(rest[i]);
      if (!left.every((m) => set.some((p) => covers(p, m)))) continue;
      if (!best || cost(set) < cost(best)) best = set;
    }
  } else {
    // greedy for large problems (not reached with four variables)
    best = [];
    let l = left.slice();
    while (l.length) {
      const pick = rest.reduce((a, b) => (l.filter((m) => covers(b, m)).length / (popcount(b.care) + 1) > l.filter((m) => covers(a, m)).length / (popcount(a.care) + 1) ? b : a));
      best.push(pick);
      l = l.filter((m) => !covers(pick, m));
    }
  }
  void n;
  return [...chosen, ...(best ?? [])];
}

/** The cheapest sum of products (fewest literals), by Quine–McCluskey. */
export function minimalSop(e: Expr, vars: string[] = variables(e)): Expr {
  const ones = minterms(e, vars);
  if (ones.length === 0) return ZERO;
  if (ones.length === 1 << vars.length) return ONE;
  const cover = minimumCover(ones, primeImplicants(ones, vars.length), vars.length);
  return sopExpr(sortTerms(cover, vars.length), vars);
}

function sortTerms(ts: Implicant[], n: number): Implicant[] {
  // terms with the earliest letters first, then fewer letters, then plain letters before NOTs
  const rank = (t: Implicant) => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const b = bitOf(n, i);
      s = s * 3 + (t.care & b ? (t.val & b ? 0 : 1) : 2);
    }
    return s;
  };
  return ts.slice().sort((a, b) => rank(a) - rank(b));
}

/**
 * Factor a sum of products by pulling out common letters (the distributive law
 * backwards): L·C' + M·C' = (L + M)·C'. Fewer letters means fewer contacts.
 */
export function factor(e: Expr): Expr {
  const terms = e.k === 'or' ? e.xs : [e];
  const lits = terms.map((t) => (t.k === 'and' ? t.xs : [t]));
  if (terms.length < 2) return e;
  const keyOf = (x: Expr) => (x.k === 'not' ? `${(x.a as { name: string }).name}'` : (x as { name?: string }).name ?? '?');
  // the literal in most terms
  const counts = new Map<string, { n: number; lit: Expr }>();
  for (const ls of lits)
    for (const l of new Map(ls.map((x) => [keyOf(x), x])).values()) {
      const k = keyOf(l);
      const c = counts.get(k);
      counts.set(k, { n: (c?.n ?? 0) + 1, lit: l });
    }
  let best: { n: number; lit: Expr } | null = null;
  for (const c of counts.values()) if (c.n >= 2 && (!best || c.n > best.n)) best = c;
  if (!best) return e;
  const k = keyOf(best.lit);
  const withIt: Expr[] = [];
  const without: Expr[] = [];
  lits.forEach((ls, i) => {
    if (ls.some((x) => keyOf(x) === k)) {
      const rest = ls.filter((x) => keyOf(x) !== k);
      withIt.push(AND(...rest));
    } else without.push(terms[i]);
  });
  // x·1 + x·y = x
  if (withIt.some((t) => t.k === 'const' && t.v)) return without.length ? OR(best.lit, factor(OR(...without))) : best.lit;
  const inner = factor(OR(...withIt));
  // (L + M)·C' reads like the rule it is: the sum first, the common letter after
  const prod = inner.k === 'or' ? AND(inner, best.lit) : AND(best.lit, ...(inner.k === 'and' ? inner.xs : [inner]));
  const outer = without.length ? factor(OR(...without)) : null;
  const res = outer ? OR(prod, ...(outer.k === 'or' ? outer.xs : [outer])) : prod;
  return literalCount(res) < literalCount(e) ? res : e;
}

// --- simplification, step by step -------------------------------------------------------------

export interface SimplifyStep {
  /** The law used, in words: "De Morgan's law". */
  law: string;
  /** The law written out: "(x·y)' = x' + y'". */
  rule: string;
  /** The whole expression after this step. */
  expr: Expr;
}

export interface Simplified {
  steps: SimplifyStep[];
  /** The cheapest sum of products. */
  minimal: Expr;
  /** The same, with common letters factored out when that needs fewer. */
  factored: Expr;
  /** The best of the two: fewest letters (contacts). */
  best: Expr;
}

type Lit = { name: string; pos: boolean };
type Term = Lit[];

const LAWS = {
  xor: ['Definition of exclusive or', "x ⊕ y = x·y' + x'·y"],
  consts: ['Laws of 0 and 1', 'x·1 = x, x·0 = 0, x + 0 = x, x + 1 = 1'],
  dneg: ['Double negation', "x'' = x"],
  demorgan: ["De Morgan's law", "(x·y)' = x' + y', (x + y)' = x'·y'"],
  dist: ['Distributive law', 'x·(y + z) = x·y + x·z'],
  idemAnd: ['Idempotent law', 'x·x = x'],
  complAnd: ['Complement law', "x·x' = 0"],
  idemOr: ['Idempotent law', 'x + x = x'],
  absorb: ['Absorption', 'x + x·y = x'],
  combine: ['Combining (distributive and complement laws)', "x·y + x·y' = x·(y + y') = x"],
  addCovered: ['Consensus theorem', "x·y + x'·z = x·y + x'·z + y·z: a term already covered by the others can be added"],
  dropCovered: ['Consensus theorem', "x·y + x'·z + y·z = x·y + x'·z: a term covered by the others can be dropped"],
  cover1: ['Complement law', "x + x' = 1: between them the terms cover every case"],
  factor: ['Distributive law, backwards (factoring)', 'x·y + x·z = x·(y + z)'],
} as const;

/**
 * Simplify step by step, naming the law at each step: to a sum of products
 * (exclusive or written out, NOTs pushed in by De Morgan, products multiplied
 * out), then tidied (idempotent, complement, 0 and 1, absorption), terms
 * combined, and the consensus theorem used to reach the cheapest sum of
 * products. Last, common letters are factored out if that saves letters.
 * Every step is an equality: each expression has the same truth table.
 */
export function simplify(e: Expr): Simplified {
  const steps: SimplifyStep[] = [];
  const push = (law: keyof typeof LAWS, expr: Expr) => {
    const last = steps.length ? steps[steps.length - 1].expr : e;
    if (sameExpr(last, expr) && formatExpr(last) === formatExpr(expr)) return;
    steps.push({ law: LAWS[law][0], rule: LAWS[law][1], expr });
  };
  const vars = variablesInOrder(e);
  let cur = flat(e);

  // 1. write out exclusive or
  for (let guard = 0; guard < 20; guard++) {
    const r = rewrite(cur, (x) => (x.k === 'xor' ? expandXor(x) : null));
    if (!r.n) break;
    cur = flat(r.e);
    push('xor', cur);
  }
  // 2. NOTs inward (De Morgan, double negation), and constants
  for (let guard = 0; guard < 50; guard++) {
    const c = rewrite(cur, constRule);
    if (c.n) {
      cur = flat(c.e);
      push('consts', cur);
      continue;
    }
    const d = rewrite(cur, (x) => (x.k === 'not' && x.a.k === 'not' ? x.a.a : null));
    if (d.n) {
      cur = flat(d.e);
      push('dneg', cur);
      continue;
    }
    const m = rewrite(
      cur,
      (x) => (x.k === 'not' && x.a.k === 'and' ? OR(...x.a.xs.map(NOT)) : x.k === 'not' && x.a.k === 'or' ? AND(...x.a.xs.map(NOT)) : null),
      true,
    );
    if (m.n) {
      cur = flat(m.e);
      push('demorgan', cur);
      continue;
    }
    break;
  }
  // 3. multiply out
  for (let guard = 0; guard < 60; guard++) {
    const r = rewrite(cur, distRule, true);
    if (!r.n) break;
    cur = flat(r.e);
    push('dist', cur);
  }

  // now a sum of products of letters (or a constant)
  let terms = toTerms(cur);
  if (terms === null) {
    // should not happen; fall back to the minimal form
    const min = minimalSop(e, vars);
    return finish(e, steps, min, vars);
  }
  const show = (ts: Term[]) => termsExpr(ts);

  // 4. inside each product: x·x = x, x·x' = 0
  {
    const dedup = terms.map((t) => uniqLits(t));
    if (dedup.some((t, i) => t.length !== terms![i].length)) {
      terms = dedup;
      push('idemAnd', show(terms));
    }
    const nonzero = terms.filter((t) => !contradicts(t));
    if (nonzero.length !== terms.length) {
      push('complAnd', show(terms.map((t) => (contradicts(t) ? ZERO_TERM : t))));
      terms = nonzero;
      push('consts', show(terms));
    }
  }
  // 5. tidy the sum: x + x = x, absorption, then combine neighbours, repeatedly
  const tidy = () => {
    const u = uniqTerms(terms!);
    if (u.length !== terms!.length) {
      terms = u;
      push('idemOr', show(terms));
    }
    const a = absorbTerms(terms!);
    if (a.length !== terms!.length) {
      terms = a;
      push('absorb', show(terms));
    }
  };
  tidy();
  if (terms.some((t) => t.length === 0)) {
    terms = [[]];
    push('consts', ONE);
  }
  for (let guard = 0; guard < 40; guard++) {
    const merged = combineOnce(terms);
    if (!merged) break;
    terms = merged;
    push('combine', show(terms));
    tidy();
    if (terms.some((t) => t.length === 0)) {
      terms = [[]];
      push('consts', ONE);
      break;
    }
  }

  // 6. the consensus theorem: add the cheapest cover's terms, drop what they cover
  const min = minimalSop(e, vars);
  const minTerms = toTerms(min) ?? [];
  const has = (ts: Term[], t: Term) => ts.some((x) => sameTerm(x, t));
  if (min.k === 'const') {
    // the terms cover every case (1) or none (0)
    if (min.v && !(terms.length === 1 && terms[0].length === 0)) push('cover1', ONE);
    if (!min.v && terms.length) push('consts', ZERO);
    return finish(e, steps, min, vars);
  }
  const missing = minTerms.filter((t) => !has(terms!, t));
  const extra = terms.filter((t) => !has(minTerms, t));
  for (const t of missing) {
    terms = [...terms!, t];
    push('addCovered', show(terms));
  }
  for (const t of extra) {
    terms = terms!.filter((x) => !sameTerm(x, t));
    push('dropCovered', show(terms));
  }
  return finish(e, steps, min, vars);
}

function finish(e: Expr, steps: SimplifyStep[], min: Expr, _vars: string[]): Simplified {
  // already as simple as it gets (and written with AND, OR and NOT only): nothing to do
  const plain = !hasXor(e) && !hasDoubleNot(e) && notsOnLetters(e);
  const fe = factor(min);
  if (plain && literalCount(e) <= Math.min(literalCount(min), literalCount(fe))) {
    const minimal = literalCount(e) === literalCount(min) && isSop(e) ? e : min;
    return { steps: [], minimal, factored: e, best: e };
  }
  // where the steps already reached a cheapest form, keep it as written (the person's own order)
  const reached = steps.length ? steps[steps.length - 1].expr : flat(e);
  const minimal = literalCount(reached) === literalCount(min) && isSop(reached) && equivalent(reached, min) ? reached : min;
  const factored = factor(minimal);
  if (literalCount(factored) < literalCount(minimal)) steps.push({ law: LAWS.factor[0], rule: LAWS.factor[1], expr: factored });
  const best = literalCount(factored) < literalCount(minimal) ? factored : minimal;
  return { steps, minimal, factored, best };
}

/** NOT is written only on single letters (no (x·y)'). */
function notsOnLetters(e: Expr): boolean {
  if (e.k === 'not') return e.a.k === 'var';
  if (e.k === 'and' || e.k === 'or' || e.k === 'xor') return e.xs.every(notsOnLetters);
  return true;
}

function hasXor(e: Expr): boolean {
  return e.k === 'xor' || (e.k === 'not' ? hasXor(e.a) : e.k === 'and' || e.k === 'or' ? e.xs.some(hasXor) : false);
}

function hasDoubleNot(e: Expr): boolean {
  if (e.k === 'not') return e.a.k === 'not' || e.a.k === 'const' || hasDoubleNot(e.a);
  if (e.k === 'and' || e.k === 'or' || e.k === 'xor') return e.xs.some(hasDoubleNot) || e.xs.some((x) => x.k === 'const');
  return false;
}

/** A sum of products of letters (or a constant)? */
function isSop(e: Expr): boolean {
  return toTerms(e) !== null && (e.k !== 'xor' && !(e.k === 'and' && e.xs.some((x) => x.k === 'or')));
}

const ZERO_TERM: Term = [{ name: '0', pos: true }];

function termsExpr(ts: Term[]): Expr {
  if (!ts.length) return ZERO;
  return OR(
    ...ts.map((t) => {
      if (t === ZERO_TERM || (t.length === 1 && t[0].name === '0')) return ZERO;
      return AND(...t.map((l) => (l.pos ? V(l.name) : NOT(V(l.name)))));
    }),
  );
}

function flat(e: Expr): Expr {
  switch (e.k) {
    case 'const':
    case 'var':
      return e;
    case 'not':
      return { k: 'not', a: flat(e.a) };
    default: {
      const xs: Expr[] = [];
      for (const x of e.xs.map(flat)) {
        if (x.k === e.k) xs.push(...(x as { xs: Expr[] }).xs);
        else xs.push(x);
      }
      return xs.length === 1 ? xs[0] : { k: e.k, xs };
    }
  }
}

/** Apply `rule` wherever it matches (top-down; with `once`, not again inside what it produced). */
function rewrite(e: Expr, rule: (x: Expr) => Expr | null, once = false): { e: Expr; n: number } {
  let n = 0;
  const go = (x: Expr): Expr => {
    const r = rule(x);
    if (r) {
      n++;
      return once ? r : go(r);
    }
    switch (x.k) {
      case 'const':
      case 'var':
        return x;
      case 'not':
        return { k: 'not', a: go(x.a) };
      default:
        return { k: x.k, xs: x.xs.map(go) };
    }
  };
  return { e: go(e), n };
}

function constRule(x: Expr): Expr | null {
  if (x.k === 'not' && x.a.k === 'const') return { k: 'const', v: !x.a.v };
  if (x.k === 'and') {
    if (x.xs.some((y) => y.k === 'const' && !y.v)) return ZERO;
    if (x.xs.some((y) => y.k === 'const' && y.v)) return AND(...x.xs.filter((y) => !(y.k === 'const' && y.v)));
  }
  if (x.k === 'or') {
    if (x.xs.some((y) => y.k === 'const' && y.v)) return ONE;
    if (x.xs.some((y) => y.k === 'const' && !y.v)) return OR(...x.xs.filter((y) => !(y.k === 'const' && !y.v)));
  }
  return null;
}

function distRule(x: Expr): Expr | null {
  if (x.k !== 'and') return null;
  const i = x.xs.findIndex((y) => y.k === 'or');
  if (i < 0) return null;
  const or = x.xs[i] as Expr & { k: 'or' };
  const others = x.xs.filter((_, j) => j !== i);
  return OR(...or.xs.map((o) => flat(AND(...others.slice(0, i), o, ...others.slice(i)))));
}

function toTerms(e: Expr): Term[] | null {
  if (e.k === 'const') return e.v ? [[]] : [];
  const terms = e.k === 'or' ? e.xs : [e];
  const out: Term[] = [];
  for (const t of terms) {
    const lits = t.k === 'and' ? t.xs : [t];
    const term: Term = [];
    for (const l of lits) {
      if (l.k === 'var') term.push({ name: l.name, pos: true });
      else if (l.k === 'not' && l.a.k === 'var') term.push({ name: l.a.name, pos: false });
      else if (l.k === 'const') {
        if (!l.v) {
          term.length = 0;
          term.push({ name: '0', pos: true });
          break;
        }
      } else return null;
    }
    if (term.length === 1 && term[0].name === '0') continue;
    out.push(term);
  }
  return out;
}

function uniqLits(t: Term): Term {
  const out: Term = [];
  for (const l of t) if (!out.some((m) => m.name === l.name && m.pos === l.pos)) out.push(l);
  return out;
}

function contradicts(t: Term): boolean {
  return t.some((l) => t.some((m) => m.name === l.name && m.pos !== l.pos));
}

function sameTerm(a: Term, b: Term): boolean {
  return a.length === b.length && a.every((l) => b.some((m) => m.name === l.name && m.pos === l.pos));
}

function subsetOf(a: Term, b: Term): boolean {
  return a.every((l) => b.some((m) => m.name === l.name && m.pos === l.pos));
}

function uniqTerms(ts: Term[]): Term[] {
  const out: Term[] = [];
  for (const t of ts) if (!out.some((u) => sameTerm(u, t))) out.push(t);
  return out;
}

function absorbTerms(ts: Term[]): Term[] {
  return ts.filter((t, i) => !ts.some((s, j) => j !== i && s.length < t.length && subsetOf(s, t)));
}

/** One round of x·y + x·y' = x over disjoint pairs. Null if no pair combines. */
function combineOnce(ts: Term[]): Term[] | null {
  const used = new Set<number>();
  const out: Term[] = [];
  let any = false;
  for (let i = 0; i < ts.length; i++) {
    if (used.has(i)) continue;
    let done = false;
    for (let j = i + 1; j < ts.length && !done; j++) {
      if (used.has(j)) continue;
      const a = ts[i];
      const b = ts[j];
      if (a.length !== b.length) continue;
      const diff = a.filter((l) => !b.some((m) => m.name === l.name && m.pos === l.pos));
      if (diff.length !== 1) continue;
      const d = diff[0];
      if (!b.some((m) => m.name === d.name && m.pos !== d.pos)) continue;
      out.push(a.filter((l) => l.name !== d.name));
      used.add(i);
      used.add(j);
      any = true;
      done = true;
    }
    if (!done) out.push(ts[i]);
  }
  return any ? out : null;
}

// --- Boole's development --------------------------------------------------------------------------

export interface Constituent {
  /** The values of the letters for this constituent (xy, x(1 − y), …). */
  inputs: number[];
  /** The coefficient Boole found for it: f at those values. */
  coefficient: number;
  /** The constituent written in Boole's notation: xy(1 − z). */
  text: string;
}

/**
 * Boole's development (Laws of Thought, 1854, ch. V): any function of x, y, …
 * expanded over its constituents, f(x) = f(1)x + f(0)(1 − x), each multiplied
 * by the value of f there. A coefficient 1 keeps that constituent, 0 drops it;
 * any other value (2, −1) is a class Boole could not interpret.
 */
export function development(e: BooleExpr, vars: string[] = variables(e)): Constituent[] {
  const t = booleTable(e, vars);
  return t.rows.map((r) => ({
    inputs: r.inputs,
    coefficient: r.value,
    text: r.inputs.map((v, i) => (v ? vars[i].toLowerCase() : `(1 − ${vars[i].toLowerCase()})`)).join('') || '1',
  }));
}

/** Boole's development written out: the constituents with coefficient 1, and any he could not interpret. */
export function formatDevelopment(cs: Constituent[]): string {
  const kept = cs.filter((c) => c.coefficient !== 0);
  if (!kept.length) return '0';
  return kept.map((c) => (c.coefficient === 1 ? c.text : `${c.coefficient < 0 ? '(' + c.coefficient + ')' : c.coefficient}·${c.text}`)).join(' + ');
}

/** A Boole-notation expression as today's, if every row is 0 or 1. */
export function booleToModern(e: BooleExpr): Expr | null {
  const vars = variables(e);
  const t = booleTable(e, vars);
  if (!t.rows.every((r) => r.interpretable)) return null;
  const ones = t.rows.map((r, i) => (r.value === 1 ? i : -1)).filter((i) => i >= 0);
  if (ones.length === 0) return ZERO;
  if (ones.length === 1 << vars.length) return ONE;
  const cover = minimumCover(ones, primeImplicants(ones, vars.length), vars.length);
  return factorIfBetter(sopExpr(sortTerms(cover, vars.length), vars));
}

function factorIfBetter(e: Expr): Expr {
  const f = factor(e);
  return literalCount(f) < literalCount(e) ? f : e;
}
