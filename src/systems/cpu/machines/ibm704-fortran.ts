/**
 * FORTRAN for the IBM 704: a compiler for a subset of the 1957 language, to
 * real 704 code (machines/ibm704.ts), and the input-output library its object
 * programs call.
 *
 * THE LANGUAGE (after the Programmer's Reference Manual, 15 October 1956)
 *  - Fixed form, one statement to a card: columns 1–5 the statement number,
 *    6 continuation (any character but blank or zero), 7–72 the statement,
 *    73–80 ignored (the 704's card reader read only 72 columns). C in column 1
 *    is a comment. Blanks are ignored everywhere except in Hollerith fields.
 *  - Names of 1 to 6 letters and digits; a name beginning I, J, K, L, M or N
 *    is fixed point (an integer whose magnitude is less than 32,768), any other
 *    floating point. Fixed constants have 1 to 5 digits; floating constants
 *    have a decimal point (and may have an exponent: 5.0E3).
 *  - An expression is all fixed or all floating ("it must not be a mixed
 *    expression"); an assignment may convert between them.
 *  - Statements: a = e;  GO TO n;  IF (e) n1, n2, n3 (negative, zero,
 *    positive);  DO n i = m1, m2 [, m3];  CONTINUE;  STOP [octal];  END;
 *    READ n [, list];  PRINT n [, list];  FORMAT (...) with I, F, E and H
 *    fields and / for a new record. On input an H field is REPLACED by what
 *    the card has in those columns, so text read can be printed again.
 *
 * NOT IN THIS SUBSET (named in the station's Then panel): arrays (DIMENSION,
 * subscripts), functions, computed and assigned GO TO, PAUSE, sense
 * switches and lights, tape and drum statements, EQUIVALENCE, FREQUENCY,
 * nested parentheses and scale factors in FORMAT, variable exponents.
 *
 * THE CODE. Fixed-point values live as FORTRAN I kept them: the sign, and the
 * magnitude in the decrement field (bits 3–17), so LXD and SXD move them
 * straight to and from index registers. DO loops run on index registers A
 * and B (TXI and TXL; a variable limit is stored into the TXL's decrement
 * with STD before the loop, as 704 programs modified their own
 * instructions). Floating point uses FAD, FSB, FMP and FDP; conversions use
 * the 704 manual's "fixer" (UFA with an empty floating number) and floater
 * (ORA and FAD). The compiler is the Bench's own and much simpler than IBM's
 * (whose optimizing six-section compiler took 18 person-years): no common
 * subexpressions, no index-register analysis, one temporary per pending
 * operand.
 *
 * THE LIBRARY. READ and PRINT call (RDF) or (WRF) with the FORMAT's address,
 * (IOL) once per list item (the value comes back in, or goes out of, the AC)
 * and (IOE) at the end, by TSX ...,4 as the real library's (STH), (TSH) and
 * (RTN) were called. The FORMAT is kept in core as BCD text and read at run
 * time, as it was. The library runs natively (see Native704): its time is an
 * estimate of the real routines' (about 25 orders a call, 5 a character, 170
 * a number converted), plus the card reader's own time and 10.8 ms of tape
 * start and stop and 1/15,000 s a character for each line written to the
 * output tape.
 */
import { Emitter } from '../../../core/emitter';
import type { Time } from '../../../core/time';
import { bcdChar, bcdFromPunches, bcdOf, BCD_BLANK, bcdAt, packBcd, withBcdAt } from './ibm704-bcd';
import { addrOf, decode704, fixedValue, fixedWord, floatValue, floatWord, i704, Ibm704, type Native704 } from './ibm704';

// --- the program in core ----------------------------------------------------------------------------------

/** Where the object program starts (octal 100). */
export const ORIGIN_704 = 0o100;
/** Library entries, from the top of core down. */
export const LIB_NAMES = ['(RDF)', '(WRF)', '(IOL)', '(IOE)'] as const;
export type LibName = (typeof LIB_NAMES)[number];
export function libAddress(coreWords: number, name: LibName): number {
  return coreWords - 16 + LIB_NAMES.indexOf(name);
}

const C145 = 0o221 * 2 ** 27; // an empty floating number with characteristic 145: units in bit 25
const C155 = 0o233 * 2 ** 27; // characteristic 155: units in bit 35

// --- cards into statements ------------------------------------------------------------------------------------

export interface FortranStatement {
  /** Statement number (columns 1–5), or null. */
  label: number | null;
  /** The text from columns 7–72, continuation cards joined (blanks kept). */
  raw: string;
  /** Deck index of its first card (0-based), and of every card it used. */
  card: number;
  cards: number[];
}

export interface FortranError {
  /** Deck index of the card (0-based). */
  card: number;
  message: string;
}

/** A card's 80 columns (padded with blanks). */
export function col80(text: string): string {
  return text.length >= 80 ? text.slice(0, 80) : text + ' '.repeat(80 - text.length);
}

/** Split a deck into the source program (to the END card) and the data behind it. */
export function splitDeck(cards: readonly string[]): { source: string[]; data: string[]; endCard: number | null } {
  for (let i = 0; i < cards.length; i++) {
    const c = col80(cards[i]);
    if (c[0] === 'C') continue;
    if (c.slice(6, 72).replace(/ /g, '') === 'END' && c[5] === ' ') return { source: cards.slice(0, i + 1), data: cards.slice(i + 1), endCard: i };
  }
  return { source: [...cards], data: [], endCard: null };
}

export function statementsOf(cards: readonly string[], errors: FortranError[]): FortranStatement[] {
  const out: FortranStatement[] = [];
  cards.forEach((text, i) => {
    const c = col80(text);
    if (c[0] === 'C') return;
    const body = c.slice(6, 72);
    const labelText = c.slice(0, 5).replace(/ /g, '');
    const cont = c[5] !== ' ' && c[5] !== '0';
    if (cont) {
      const last = out[out.length - 1];
      if (!last) errors.push({ card: i, message: 'A CONTINUATION CARD WITH NOTHING TO CONTINUE' });
      else {
        last.raw += body;
        last.cards.push(i);
      }
      if (labelText) errors.push({ card: i, message: 'A CONTINUATION CARD MAY NOT HAVE A STATEMENT NUMBER' });
      return;
    }
    if (!body.trim() && !labelText) return;
    let label: number | null = null;
    if (labelText) {
      if (!/^\d+$/.test(labelText)) errors.push({ card: i, message: `STATEMENT NUMBER ${labelText} IS NOT A NUMBER` });
      else label = Number(labelText);
      if (label === 0) errors.push({ card: i, message: 'STATEMENT NUMBER 0 IS NOT ALLOWED' });
    }
    out.push({ label, raw: body, card: i, cards: [i] });
  });
  return out;
}

// --- FORMAT ---------------------------------------------------------------------------------------------------

export type FmtItem = { k: 'I'; w: number } | { k: 'F' | 'E'; w: number; d: number } | { k: 'H'; n: number; at: number } | { k: '/' };

/**
 * A FORMAT statement's text in its stored form: blanks dropped except inside
 * H fields, from '(' to the matching ')'. `raw` is everything after the word
 * FORMAT. Returns null text (with an error) if it can't find its end.
 */
export function canonicalFormat(raw: string): { text: string | null; error?: string } {
  let s = '';
  let i = 0;
  while (i < raw.length && raw[i] === ' ') i++;
  if (raw[i] !== '(') return { text: null, error: 'FORMAT MUST BEGIN WITH (' };
  let digits = '';
  for (; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === ' ') continue;
    if (/\d/.test(ch)) {
      digits += ch;
      s += ch;
      continue;
    }
    if (ch === 'H' && digits) {
      const n = Number(digits);
      const chars = raw.slice(i + 1, i + 1 + n);
      if (chars.length < n) return { text: null, error: `THE ${n}H FIELD RUNS PAST THE END OF THE CARD` };
      s += 'H' + chars;
      i += n;
      digits = '';
      continue;
    }
    digits = '';
    s += ch;
    if (ch === ')') {
      const rest = raw.slice(i + 1).trim();
      if (rest) return { text: null, error: `CHARACTERS AFTER THE END OF THE FORMAT: ${rest.slice(0, 12)}` };
      return { text: s };
    }
  }
  return { text: null, error: 'THE FORMAT NEVER ENDS (NO CLOSING PARENTHESIS: AN H FIELD COUNTED WRONG?)' };
}

/** Parse a stored FORMAT text '(...)' into its fields. */
export function parseFormat(text: string): { items: FmtItem[]; error?: string } {
  const items: FmtItem[] = [];
  if (text[0] !== '(' || text[text.length - 1] !== ')') return { items, error: 'FORMAT MUST BE IN PARENTHESES' };
  let i = 1;
  const end = text.length - 1;
  const num = () => {
    let d = '';
    while (i < end && /\d/.test(text[i])) d += text[i++];
    return d ? Number(d) : null;
  };
  while (i < end) {
    const ch = text[i];
    if (ch === ',') {
      i++;
      continue;
    }
    if (ch === '/') {
      items.push({ k: '/' });
      i++;
      continue;
    }
    if (ch === '(') return { items, error: 'PARENTHESES INSIDE A FORMAT ARE NOT IN THIS SUBSET' };
    const n = num();
    const c = text[i];
    if (c === 'H') {
      if (n === null || n === 0) return { items, error: 'AN H FIELD NEEDS ITS COUNT' };
      if (i + 1 + n > end) return { items, error: `THE ${n}H FIELD RUNS PAST THE END OF THE FORMAT` };
      items.push({ k: 'H', n, at: i + 1 });
      i += 1 + n;
      continue;
    }
    if (c === 'I' || c === 'F' || c === 'E') {
      i++;
      const w = num();
      if (w === null || w === 0) return { items, error: `${c} FIELD NEEDS A WIDTH` };
      let d = 0;
      if (c !== 'I') {
        if (text[i] !== '.') return { items, error: `${c}${w} NEEDS .d (DIGITS AFTER THE POINT)` };
        i++;
        const dd = num();
        if (dd === null) return { items, error: `${c}${w}. NEEDS ITS DIGITS` };
        d = dd;
      }
      for (let r = 0; r < (n ?? 1); r++) items.push(c === 'I' ? { k: 'I', w } : { k: c, w, d });
      continue;
    }
    if (c === 'X' || c === 'A') return { items, error: `${c} FIELDS ARE NOT IN THE 1957 LANGUAGE` };
    return { items, error: `UNKNOWN CHARACTER IN FORMAT: ${c ?? ''}` };
  }
  return { items };
}

/** A FORMAT as core words: a count word, then the text six BCD characters to a word. */
export function formatWords(text: string): number[] {
  const words = [text.length];
  for (let i = 0; i < text.length; i += 6) words.push(packBcd(text.slice(i, i + 6)));
  return words;
}

/** Read a FORMAT's text back out of core (it may have been changed by input). */
export function formatFromCore(read: (addr: number) => number, addr: number): string {
  const n = addrOf(read(addr)) % 400;
  let s = '';
  for (let i = 0; i < n; i++) s += bcdChar(bcdAt(read(addr + 1 + Math.floor(i / 6)), i % 6));
  return s;
}

// --- expressions ----------------------------------------------------------------------------------------------

export type Mode = 'I' | 'F';
type Expr =
  | { k: 'num'; mode: Mode; v: number }
  | { k: 'var'; mode: Mode; name: string }
  | { k: 'neg'; mode: Mode; e: Expr }
  | { k: 'bin'; mode: Mode; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr }
  | { k: 'pow'; mode: Mode; a: Expr; n: number };

export function modeOf(name: string): Mode {
  return /^[I-N]/.test(name) ? 'I' : 'F';
}

class SyntaxError704 extends Error {}

type Tok = { t: 'name'; v: string } | { t: 'int'; v: number; text: string } | { t: 'real'; v: number } | { t: 'op'; v: string };

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/[A-Z]/.test(ch)) {
      let n = '';
      while (i < s.length && /[A-Z0-9]/.test(s[i])) n += s[i++];
      out.push({ t: 'name', v: n });
      continue;
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] ?? ''))) {
      let n = '';
      while (i < s.length && /\d/.test(s[i])) n += s[i++];
      let real = false;
      if (s[i] === '.') {
        real = true;
        n += s[i++];
        while (i < s.length && /\d/.test(s[i])) n += s[i++];
      }
      if (s[i] === 'E' && /[+\-\d]/.test(s[i + 1] ?? '') && (real || /\d/.test(s[i + 1]))) {
        real = true;
        n += s[i++];
        if (s[i] === '+' || s[i] === '-') n += s[i++];
        if (!/\d/.test(s[i] ?? '')) throw new SyntaxError704('AN EXPONENT NEEDS DIGITS');
        while (i < s.length && /\d/.test(s[i])) n += s[i++];
      }
      out.push(real ? { t: 'real', v: Number(n.replace(/E\+?/, 'e')) } : { t: 'int', v: Number(n), text: n });
      continue;
    }
    if (ch === '*' && s[i + 1] === '*') {
      out.push({ t: 'op', v: '**' });
      i += 2;
      continue;
    }
    if ('+-*/(),='.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    throw new SyntaxError704(`A CHARACTER FORTRAN DOES NOT USE HERE: ${ch}`);
  }
  return out;
}

function parseExpr(text: string): Expr {
  const toks = lex(text);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expr = (start: boolean): Expr => {
    let neg = false;
    if (start && (isOp('-') || isOp('+'))) {
      neg = (toks[p++] as { v: string }).v === '-';
    }
    let e = term();
    if (neg) e = { k: 'neg', mode: e.mode, e };
    while (isOp('+') || isOp('-')) {
      const op = (toks[p++] as { v: string }).v as '+' | '-';
      const b = term();
      e = bin(op, e, b);
    }
    return e;
  };
  const term = (): Expr => {
    let e = factor();
    while (isOp('*') || isOp('/')) {
      const op = (toks[p++] as { v: string }).v as '*' | '/';
      e = bin(op, e, factor());
    }
    return e;
  };
  const factor = (): Expr => {
    const a = primary();
    if (isOp('**')) {
      p++;
      const t = peek();
      if (t?.t === 'op' && (t.v === '+' || t.v === '-' || t.v === '*' || t.v === '/')) throw new SyntaxError704('TWO OPERATORS SIDE BY SIDE');
      const b = primary();
      if (isOp('**')) throw new SyntaxError704('A**B**C NEEDS PARENTHESES');
      if (b.k !== 'num' || b.mode !== 'I') throw new SyntaxError704('ONLY A FIXED POINT CONSTANT EXPONENT IS IN THIS SUBSET');
      if (b.v > 64) throw new SyntaxError704('EXPONENT TOO LARGE FOR THIS SUBSET');
      return { k: 'pow', mode: a.mode, a, n: b.v };
    }
    return a;
  };
  const primary = (): Expr => {
    const t = toks[p++];
    if (!t) throw new SyntaxError704('THE EXPRESSION ENDS TOO SOON');
    if (t.t === 'int') {
      if (t.text.length > 5 || t.v >= 32768) throw new SyntaxError704(`FIXED POINT CONSTANT ${t.text} IS TOO LARGE (LESS THAN 32768)`);
      return { k: 'num', mode: 'I', v: t.v };
    }
    if (t.t === 'real') return { k: 'num', mode: 'F', v: t.v };
    if (t.t === 'name') {
      if (t.v.length > 6) throw new SyntaxError704(`THE NAME ${t.v} IS LONGER THAN SIX CHARACTERS`);
      if (isOp('(')) throw new SyntaxError704(`ARRAYS AND FUNCTIONS (${t.v}(...)) ARE NOT IN THIS SUBSET`);
      return { k: 'var', mode: modeOf(t.v), name: t.v };
    }
    if (t.v === '(') {
      const e = expr(true);
      if (!isOp(')')) throw new SyntaxError704('UNBALANCED PARENTHESES');
      p++;
      return e;
    }
    if (t.v === '+' || t.v === '-' || t.v === '*' || t.v === '/' || t.v === '**') throw new SyntaxError704('TWO OPERATORS SIDE BY SIDE');
    throw new SyntaxError704(`UNEXPECTED ${t.v}`);
  };
  const bin = (op: '+' | '-' | '*' | '/', a: Expr, b: Expr): Expr => {
    if (a.mode !== b.mode) throw new SyntaxError704('MIXED FIXED AND FLOATING POINT IN ONE EXPRESSION');
    return { k: 'bin', mode: a.mode, op, a, b };
  };
  if (!toks.length) throw new SyntaxError704('NO EXPRESSION');
  const e = expr(true);
  if (p < toks.length) {
    const t = toks[p];
    throw new SyntaxError704(t.t === 'op' && t.v === ')' ? 'UNBALANCED PARENTHESES' : `UNEXPECTED ${t.t === 'op' ? t.v : 'name or number'} IN THE EXPRESSION`);
  }
  return e;
}

/** Split at commas not inside parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function topLevelEquals(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') depth--;
    else if (s[i] === '=' && depth === 0) return i;
  }
  return -1;
}

// --- the object program --------------------------------------------------------------------------------------

export interface ListingLine {
  addr: number;
  word: number;
  /** 'CLA 143' or 'PZE 2104' or 'FORMAT' or a constant's value. */
  text: string;
  /** Deck index of the card it came from, or -1. */
  card: number;
  kind: 'code' | 'const' | 'var' | 'format' | 'temp';
  note?: string;
}

export interface ObjectProgram704 {
  ok: boolean;
  errors: FortranError[];
  origin: number;
  entry: number;
  /** Core image from `origin`. */
  words: number[];
  listing: ListingLine[];
  /** Statement number → address. */
  labels: Map<number, number>;
  /** Variables: name → address and mode. */
  vars: Map<string, { addr: number; mode: Mode }>;
  /** Executable statements and FORMATs compiled (what the compile time is reckoned from). */
  statements: number;
  /** Code words (instructions). */
  instructions: number;
  /** Address → deck index of the card, for following the program as it runs. */
  cardAt: Map<number, number>;
  /** Cards that made up the source program (to the END card). */
  sourceCards: number;
}

interface Fixup {
  at: number;
  label: number;
  card: number;
  kind: 'addr' | 'format';
}

interface DoFrame {
  label: number;
  tag: number;
  top: number;
  m2: { const: number } | { var: string };
  m3: { const: number } | { var: string };
  card: number;
  /** Where the loop's TXI and TXL will be (filled in when the loop closes), for STD before the loop. */
  txiPatch: number[];
  txlPatch: number[];
}

/** Compile a deck's source cards (to the END card). `coreWords` sets where the library sits. */
export function compileFortran(cards: readonly string[], opts: { coreWords?: number } = {}): ObjectProgram704 {
  const coreWords = opts.coreWords ?? 8192;
  const errors: FortranError[] = [];
  const { source, endCard } = splitDeck(cards);
  const stmts = statementsOf(source, errors);
  if (endCard === null) errors.push({ card: Math.max(0, cards.length - 1), message: 'NO END CARD: THE COMPILER READ PAST THE LAST CARD' });

  const code: { word: number; text: string; card: number; note?: string }[] = [];
  const fixups: Fixup[] = [];
  const labels = new Map<number, number>();
  const labelCard = new Map<number, number>();
  const formatLabels = new Map<number, { text: string; card: number }>();
  const varNames = new Map<string, Mode>();
  const consts = new Map<number, string>();
  const tempsUsed = { n: 0 };
  const doStack: DoFrame[] = [];
  let statements = 0;

  const here = () => ORIGIN_704 + code.length;
  const emit = (w: number, card: number, note?: string) => {
    code.push({ word: w, text: decode704(w).text, card, note });
    return here() - 1;
  };
  // symbolic operands are resolved after the code is laid out: encode them as negative placeholders
  type Sym = { kind: 'var'; name: string } | { kind: 'const'; word: number; text: string } | { kind: 'temp'; n: number };
  const symRefs: { at: number; sym: Sym }[] = [];
  const emitSym = (name: string, sym: Sym, card: number, tag = 0) => {
    const at = emit(i704(name, 0, tag), card);
    symRefs.push({ at, sym });
    return at;
  };
  const varSym = (name: string): Sym => {
    varNames.set(name, modeOf(name));
    return { kind: 'var', name };
  };
  const constSym = (mode: Mode, v: number): Sym => {
    const w = mode === 'I' ? fixedWord(v) : floatWord(v);
    consts.set(w, mode === 'I' ? String(v) : String(v));
    return { kind: 'const', word: w, text: mode === 'I' ? String(v) : String(v) };
  };
  const rawConst = (w: number, text: string): Sym => {
    consts.set(w, text);
    return { kind: 'const', word: w, text };
  };
  const ZERO = () => rawConst(0, '+0');

  // --- expressions into the AC ---
  const leaf = (e: Expr): Sym | null => (e.k === 'num' ? constSym(e.mode, e.v) : e.k === 'var' ? varSym(e.name) : null);
  let depth = 0;
  const temp = (): Sym => {
    const n = depth++;
    tempsUsed.n = Math.max(tempsUsed.n, depth);
    return { kind: 'temp', n };
  };
  const release = () => {
    depth--;
  };
  const gen = (e: Expr, card: number): void => {
    const lf = leaf(e);
    if (lf) {
      emitSym('CLA', lf, card);
      return;
    }
    if (e.k === 'neg') {
      gen(e.e, card);
      emit(i704('CHS'), card);
      return;
    }
    if (e.k === 'pow') {
      if (e.n === 0) {
        emitSym('CLA', constSym(e.mode, 1), card);
        return;
      }
      gen(e.a, card);
      if (e.n === 1) return;
      // repeated multiplication: the base kept in one temporary, the power so far in another
      const base = temp();
      const acc = temp();
      emitSym('STO', base, card);
      for (let k = 1; k < e.n; k++) {
        emitSym('STO', acc, card);
        emitSym('LDQ', acc, card);
        emitSym(e.mode === 'I' ? 'MPY' : 'FMP', base, card);
        if (e.mode === 'I') emit(i704('ALS', 17), card, 'the product of two decrement numbers is twice the answer in the AC');
      }
      release();
      release();
      return;
    }
    if (e.k !== 'bin') return;
    const I = e.mode === 'I';
    const bLeaf = leaf(e.b);
    let bSym: Sym;
    let tb: Sym | null = null;
    if (bLeaf) bSym = bLeaf;
    else {
      gen(e.b, card);
      tb = temp();
      emitSym('STO', tb, card);
      bSym = tb;
    }
    switch (e.op) {
      case '+':
      case '-':
        gen(e.a, card);
        emitSym(e.op === '+' ? (I ? 'ADD' : 'FAD') : I ? 'SUB' : 'FSB', bSym, card);
        break;
      case '*': {
        const aLeaf = leaf(e.a);
        if (aLeaf) emitSym('LDQ', aLeaf, card);
        else {
          gen(e.a, card);
          const ta = temp();
          emitSym('STO', ta, card);
          emitSym('LDQ', ta, card);
          release();
        }
        emitSym(I ? 'MPY' : 'FMP', bSym, card);
        if (I) emit(i704('ALS', 17), card, 'the product of two decrement numbers is twice the answer in the AC');
        break;
      }
      case '/': {
        gen(e.a, card);
        const tq = temp();
        if (I) {
          emit(i704('LRS', 35), card, 'the dividend into the MQ');
          emitSym('DVP', bSym, card);
          emitSym('STQ', tq, card);
          emitSym('CLA', tq, card);
          emit(i704('ALS', 18), card, 'the whole quotient back into the decrement');
        } else {
          emitSym('FDP', bSym, card);
          emitSym('STQ', tq, card);
          emitSym('CLA', tq, card);
        }
        release();
        break;
      }
    }
    if (tb) release();
  };
  const convert = (from: Mode, to: Mode, card: number) => {
    if (from === to) return;
    if (from === 'I') {
      emit(i704('ARS', 8), card, 'float: the integer into bits 11–25');
      emitSym('ORA', rawConst(C145, 'O221000000000'), card);
      emitSym('FAD', rawConst(C145, 'O221000000000'), card);
    } else {
      emitSym('UFA', rawConst(C155, 'O233000000000'), card);
      emit(i704('SSP'), card, 'fix: the whole part is in bits 9–35');
      emitSym('SUB', rawConst(C155, 'O233000000000'), card);
      emit(i704('ALS', 18), card);
      emit(i704('LLS', 0), card, 'the sign back from the MQ');
    }
  };

  // --- statements ---
  const ref = (at: number, label: number, card: number, kind: Fixup['kind'] = 'addr') => fixups.push({ at, label, card, kind });

  stmts.forEach((st) => {
    const card = st.card;
    const stripped = st.raw.replace(/ /g, '');
    const err = (m: string) => errors.push({ card, message: m });
    if (st.label !== null) {
      if (labels.has(st.label) || formatLabels.has(st.label)) err(`STATEMENT NUMBER ${st.label} IS USED TWICE`);
      labelCard.set(st.label, card);
    }
    // FORMAT is not executable: it goes into the data area
    if (/^FORMAT\(/.test(stripped)) {
      const c = canonicalFormat(afterLetters(st.raw, 6));
      if (!c.text) err(c.error ?? 'BAD FORMAT');
      else {
        const p = parseFormat(c.text);
        if (p.error) err(p.error);
        if (st.label === null) err('A FORMAT STATEMENT NEEDS A STATEMENT NUMBER');
        else formatLabels.set(st.label, { text: c.text, card });
      }
      statements++;
      return;
    }
    if (st.label !== null) labels.set(st.label, here());
    statements++;
    let transfer = false;
    try {
      const eq = topLevelEquals(stripped);
      const doM = /^DO(\d+)([A-Z][A-Z0-9]*)=(.*)$/.exec(stripped);
      if (doM && splitTop(doM[3]).length >= 2) {
        const [, lab, v, rest] = doM;
        const parts = splitTop(rest);
        if (parts.length > 3) throw new SyntaxError704('A DO HAS AT MOST THREE NUMBERS: m1, m2, m3');
        if (v.length > 6) throw new SyntaxError704(`THE NAME ${v} IS LONGER THAN SIX CHARACTERS`);
        if (modeOf(v) !== 'I') throw new SyntaxError704(`THE DO INDEX ${v} MUST BE FIXED POINT (I TO N)`);
        if (doStack.length >= 2) throw new SyntaxError704('DOs NESTED MORE THAN TWO DEEP ARE NOT IN THIS SUBSET');
        const bound = (s: string): { const: number } | { var: string } => {
          if (/^\d+$/.test(s)) {
            if (s.length > 5 || Number(s) >= 32768) throw new SyntaxError704(`FIXED POINT CONSTANT ${s} IS TOO LARGE (LESS THAN 32768)`);
            if (Number(s) === 0) throw new SyntaxError704('DO NUMBERS MUST BE GREATER THAN ZERO');
            return { const: Number(s) };
          }
          if (/^[A-Z][A-Z0-9]{0,5}$/.test(s) && modeOf(s) === 'I') return { var: s };
          throw new SyntaxError704(`DO NUMBERS MUST BE FIXED POINT CONSTANTS OR VARIABLES, NOT ${s}`);
        };
        const m1 = bound(parts[0]);
        const m2 = bound(parts[1]);
        const m3 = parts[2] !== undefined ? bound(parts[2]) : { const: 1 };
        const tag = doStack.length === 0 ? 1 : 2;
        const frame: DoFrame = { label: Number(lab), tag, top: 0, m2, m3, card, txiPatch: [], txlPatch: [] };
        if ('var' in m1) emitSym('LXD', varSym(m1.var), card, tag);
        else emitSym('LXD', constSym('I', m1.const), card, tag);
        if ('var' in m2) {
          emitSym('CLA', varSym(m2.var), card);
          frame.txlPatch.push(emitSym('STD', { kind: 'var', name: '' }, card));
        }
        if ('var' in m3) {
          emitSym('CLA', varSym(m3.var), card);
          frame.txiPatch.push(emitSym('STD', { kind: 'var', name: '' }, card));
        }
        emitSym('CLA', ZERO(), card);
        emitSym('STO', varSym(v), card);
        frame.top = emitSym('SXD', varSym(v), card, tag);
        doStack.push(frame);
      } else if (eq > 0) {
        const lhs = stripped.slice(0, eq);
        if (!/^[A-Z][A-Z0-9]*$/.test(lhs)) {
          if (/\(/.test(lhs)) throw new SyntaxError704(`ARRAYS (${lhs}) ARE NOT IN THIS SUBSET`);
          throw new SyntaxError704(`CANNOT STORE INTO ${lhs}`);
        }
        if (lhs.length > 6) throw new SyntaxError704(`THE NAME ${lhs} IS LONGER THAN SIX CHARACTERS`);
        const e = parseExpr(stripped.slice(eq + 1));
        gen(e, card);
        convert(e.mode, modeOf(lhs), card);
        emitSym('STO', varSym(lhs), card);
      } else if (/^GOTO\d+$/.test(stripped)) {
        ref(emit(i704('TRA'), card), Number(stripped.slice(4)), card);
        transfer = true;
      } else if (/^GOTO/.test(stripped)) {
        throw new SyntaxError704('ONLY GO TO n IS IN THIS SUBSET');
      } else if (/^IF\(/.test(stripped)) {
        let d = 0;
        let close = -1;
        for (let i = 2; i < stripped.length; i++) {
          if (stripped[i] === '(') d++;
          else if (stripped[i] === ')') {
            d--;
            if (d === 0) {
              close = i;
              break;
            }
          }
        }
        if (close < 0) throw new SyntaxError704('UNBALANCED PARENTHESES');
        const cond = stripped.slice(3, close);
        const targets = stripped.slice(close + 1).split(',');
        if (/^SENSE|^ACCUMULATOR|^QUOTIENT|^DIVIDE/.test(cond)) throw new SyntaxError704('THIS KIND OF IF IS NOT IN THIS SUBSET');
        if (targets.length !== 3 || targets.some((t) => !/^\d+$/.test(t))) throw new SyntaxError704('IF (e) NEEDS THREE STATEMENT NUMBERS: n1, n2, n3');
        gen(parseExpr(cond), card);
        ref(emit(i704('TZE'), card), Number(targets[1]), card);
        ref(emit(i704('TMI'), card), Number(targets[0]), card);
        ref(emit(i704('TRA'), card), Number(targets[2]), card);
        transfer = true;
      } else if (stripped === 'CONTINUE') {
        // no code
      } else if (/^STOP([0-7]*)$/.test(stripped)) {
        const n = stripped.slice(4);
        emit(i704('HPR', n ? parseInt(n, 8) : 0), card, 'STOP: the machine halts');
        transfer = true;
      } else if (/^STOP/.test(stripped)) {
        throw new SyntaxError704('STOP n TAKES AN OCTAL NUMBER');
      } else if (stripped === 'END') {
        emit(i704('HPR', 0), card, 'END: past the last statement the machine halts');
        transfer = true;
      } else if (/^(READ|PRINT)\d+(,.*)?$/.test(stripped)) {
        const read = stripped.startsWith('READ');
        const m = /^(READ|PRINT)(\d+)(,(.*))?$/.exec(stripped)!;
        const fmt = Number(m[2]);
        const list = m[4] !== undefined ? splitTop(m[4]) : [];
        for (const it of list) {
          if (!/^[A-Z][A-Z0-9]*$/.test(it)) {
            if (it.includes('(')) throw new SyntaxError704(`ARRAYS AND DO-IMPLIED LISTS (${it}) ARE NOT IN THIS SUBSET`);
            throw new SyntaxError704(`${it} CANNOT BE IN AN INPUT-OUTPUT LIST`);
          }
          if (it.length > 6) throw new SyntaxError704(`THE NAME ${it} IS LONGER THAN SIX CHARACTERS`);
        }
        emit(i704('TSX', libAddress(coreWords, read ? '(RDF)' : '(WRF)'), 4), card, read ? 'READ: the library reads a card' : 'PRINT: the library starts a line');
        ref(emit(0, card, `the FORMAT's address`), fmt, card, 'format');
        for (const it of list) {
          if (read) {
            emit(i704('TSX', libAddress(coreWords, '(IOL)'), 4), card, `the next field into the AC`);
            emitSym('STO', varSym(it), card);
          } else {
            emitSym('CLA', varSym(it), card);
            emit(i704('TSX', libAddress(coreWords, '(IOL)'), 4), card, `the AC into the next field`);
          }
        }
        emit(i704('TSX', libAddress(coreWords, '(IOE)'), 4), card, read ? 'the rest of the FORMAT' : 'the rest of the FORMAT; the line goes out');
      } else if (/^(READ|PRINT|PUNCH|WRITE|DIMENSION|EQUIVALENCE|FREQUENCY|PAUSE|ASSIGN|SENSELIGHT|ENDFILE|REWIND|BACKSPACE)/.test(stripped)) {
        throw new SyntaxError704(`${stripped.match(/^[A-Z]+/)![0]} IS NOT IN THIS SUBSET (OR IS MISPUNCHED)`);
      } else {
        throw new SyntaxError704('UNRECOGNIZABLE STATEMENT');
      }
    } catch (e) {
      if (e instanceof SyntaxError704) err(e.message);
      else throw e;
      depth = 0;
    }
    // close every DO whose range ends here (inner first)
    if (st.label !== null) {
      while (doStack.length && doStack[doStack.length - 1].label === st.label) {
        const f = doStack.pop()!;
        if (transfer) err(`THE RANGE OF DO ${f.label} MUST NOT END WITH A TRANSFER (GO TO, IF, STOP)`);
        const m3 = 'const' in f.m3 ? f.m3.const : 0;
        const txi = emit(i704('TXI', here() + 1, f.tag, m3), card, `DO ${f.label}: index + ${'const' in f.m3 ? f.m3.const : f.m3.var}`);
        const m2 = 'const' in f.m2 ? f.m2.const : 0;
        const txl = emit(i704('TXL', f.top, f.tag, m2), card, `DO ${f.label}: again while the index ≤ ${'const' in f.m2 ? f.m2.const : f.m2.var}`);
        // the STDs before the loop store a variable limit into these instructions
        for (const at of f.txiPatch) symRefs.find((r) => r.at === at)!.sym = { kind: 'var', name: `@${txi}` };
        for (const at of f.txlPatch) symRefs.find((r) => r.at === at)!.sym = { kind: 'var', name: `@${txl}` };
      }
      if (doStack.some((f) => f.label === st.label)) err(`DO ${st.label}: AN INNER DO MUST END BEFORE (OR WITH) THE OUTER ONE`);
    }
  });
  for (const f of doStack) errors.push({ card: f.card, message: `DO ${f.label}: STATEMENT ${f.label} NEVER COMES AFTER THE DO` });

  // --- lay out the data: constants, variables, temporaries, FORMATs ---
  const listing: ListingLine[] = code.map((c, i) => ({ addr: ORIGIN_704 + i, word: c.word, text: c.text, card: c.card, kind: 'code', note: c.note }));
  const words = code.map((c) => c.word);
  const constAddr = new Map<number, number>();
  for (const [w, text] of consts) {
    constAddr.set(w, ORIGIN_704 + words.length);
    listing.push({ addr: ORIGIN_704 + words.length, word: w, text: `constant ${text}`, card: -1, kind: 'const' });
    words.push(w);
  }
  const vars = new Map<string, { addr: number; mode: Mode }>();
  for (const [name, mode] of [...varNames.entries()].filter(([n]) => n).sort((a, b) => a[0].localeCompare(b[0]))) {
    vars.set(name, { addr: ORIGIN_704 + words.length, mode });
    listing.push({ addr: ORIGIN_704 + words.length, word: 0, text: `${name} (${mode === 'I' ? 'fixed' : 'floating'})`, card: -1, kind: 'var' });
    words.push(0);
  }
  const tempBase = ORIGIN_704 + words.length;
  for (let t = 0; t < tempsUsed.n; t++) {
    listing.push({ addr: tempBase + t, word: 0, text: `temporary ${t + 1}`, card: -1, kind: 'temp' });
    words.push(0);
  }
  const formatAddr = new Map<number, number>();
  for (const [lab, f] of formatLabels) {
    formatAddr.set(lab, ORIGIN_704 + words.length);
    const fw = formatWords(f.text);
    fw.forEach((w, k) =>
      listing.push({ addr: ORIGIN_704 + words.length + k, word: w, text: k === 0 ? `FORMAT ${lab}: ${f.text.length} characters` : `'${f.text.slice((k - 1) * 6, k * 6)}'`, card: f.card, kind: 'format' }),
    );
    words.push(...fw);
  }
  // resolve symbolic operands
  for (const r of symRefs) {
    let a = 0;
    if (r.sym.kind === 'const') a = constAddr.get(r.sym.word)!;
    else if (r.sym.kind === 'temp') a = tempBase + r.sym.n;
    else if (r.sym.name.startsWith('@')) a = Number(r.sym.name.slice(1));
    else a = vars.get(r.sym.name)?.addr ?? 0;
    const k = r.at - ORIGIN_704;
    words[k] += a;
    listing[k].word = words[k];
    listing[k].text = decode704(words[k]).text;
  }
  // resolve statement numbers
  for (const f of fixups) {
    const k = f.at - ORIGIN_704;
    let a: number | undefined;
    if (f.kind === 'format') {
      a = formatAddr.get(f.label);
      if (a === undefined) errors.push({ card: f.card, message: labels.has(f.label) ? `STATEMENT ${f.label} IS NOT A FORMAT` : `FORMAT ${f.label} IS MISSING` });
    } else {
      a = labels.get(f.label);
      if (a === undefined) errors.push({ card: f.card, message: formatLabels.has(f.label) ? `STATEMENT ${f.label} IS A FORMAT: IT CANNOT BE JUMPED TO` : `STATEMENT ${f.label} IS NOT IN THE PROGRAM` });
    }
    words[k] += a ?? 0;
    listing[k].word = words[k];
    listing[k].text = f.kind === 'format' ? `PZE ${(a ?? 0).toString(8)}` : decode704(words[k]).text;
  }
  if (ORIGIN_704 + words.length > libAddress(coreWords, '(RDF)')) errors.push({ card: 0, message: 'THE OBJECT PROGRAM IS TOO BIG FOR CORE' });
  const cardAt = new Map<number, number>();
  for (const l of listing) if (l.kind === 'code') cardAt.set(l.addr, l.card);
  errors.sort((a, b) => a.card - b.card);
  return {
    ok: errors.length === 0,
    errors,
    origin: ORIGIN_704,
    entry: ORIGIN_704,
    words,
    listing,
    labels,
    vars,
    statements,
    instructions: code.length,
    cardAt,
    sourceCards: source.length,
  };
}

/** Load an object program into a 704's core and attach the library. */
export function loadObject(cpu: Ibm704, prog: ObjectProgram704, io: FortranIo): void {
  cpu.core.clear('clear');
  cpu.core.load(prog.words, prog.origin, 'loader');
  io.attach(cpu);
  for (const name of LIB_NAMES) cpu.core.write(libAddress(cpu.core.size, name), i704('HPR', 0o777), 'library');
  cpu.start(prog.entry);
}

// --- the input-output library ---------------------------------------------------------------------------------

/** A card reader as the library sees it: one card at a time, on request (RDS), with its own timing. */
export interface CardSource704 {
  /** A card has been sensed and is waiting under the brushes. */
  readonly ready: boolean;
  /** No more cards for this job. */
  readonly exhausted: boolean;
  /** Fires when a card has been sensed (or the deck ran out). */
  readonly wake: Emitter<void>;
  /** Start the next card (does nothing if one is coming or waiting). */
  request(): void;
  /** Take the waiting card: its columns' punches (rows by name: 12, 11, 0, 1…9). */
  take(): (readonly number[])[] | null;
}

/** Where printed lines go: a BCD record each (first character the carriage control), on the output tape. */
export interface LineSink704 {
  write(line: string): void;
}

/** The library's times (µs), estimates of the real routines' (see the file header). */
export const LIB_TIME = {
  call: 600,
  perChar: 120,
  perNumber: 4000,
  /** Tape start and stop for one record. */
  record: 10_800,
  /** One character onto tape at 15,000 a second. */
  tapeChar: 1e6 / 15000,
};

interface IoState {
  kind: 'read' | 'write';
  fmtAddr: number;
  items: FmtItem[];
  idx: number;
  /** The card being read (72 characters), or the line being built. */
  record: string;
  col: number;
  needRecord: boolean;
  /** Numbers converted since the call began (for the time). */
  done: boolean;
}

interface StepCount {
  chars: number;
  numbers: number;
  lines: string[];
  cards: number;
  needCard: boolean;
  halt?: string;
  memWrites: [number, number][];
  value?: number;
  note?: string;
}

export class FortranIo {
  /** Every line written (with its carriage-control character first). */
  readonly lines: string[] = [];
  /** Cards read by the object program. */
  cardsRead = 0;
  state: IoState | null = null;
  private cpu: Ibm704 | null = null;

  constructor(
    readonly reader: CardSource704,
    readonly out: LineSink704,
  ) {}

  /** Put the four entries at the top of the 704's core. */
  attach(cpu: Ibm704): void {
    this.cpu = cpu;
    this.state = null;
    const lib = (name: LibName, what: string, params: number, goal: 'numeric' | 'item' | 'end', start?: 'read' | 'write'): Native704 => ({
      name,
      what,
      params,
      blocked: () => {
        // after it asked for a card (RDS), the routine waits for the card to come under the brushes
        const s = this.state;
        if (s && s.kind === 'read' && s.needRecord && !this.reader.ready && !this.reader.exhausted) return { reason: 'waiting for the card reader', wake: this.reader.wake };
        return null;
      },
      time: (c, args) => {
        const sim = this.dry(c, args, goal, start);
        return LIB_TIME.call + sim.chars * LIB_TIME.perChar + sim.numbers * LIB_TIME.perNumber + sim.lines.reduce((t, l) => t + LIB_TIME.record + l.length * LIB_TIME.tapeChar, 0);
      },
      run: (c, args) => this.run(c, args, goal, start),
    });
    cpu.natives.set(libAddress(cpu.core.size, '(RDF)'), lib('(RDF)', 'start a READ under the FORMAT whose address follows', 1, 'numeric', 'read'));
    cpu.natives.set(libAddress(cpu.core.size, '(WRF)'), lib('(WRF)', 'start a PRINT under the FORMAT whose address follows', 1, 'numeric', 'write'));
    cpu.natives.set(libAddress(cpu.core.size, '(IOL)'), lib('(IOL)', 'one list item: the next field into or out of the AC', 0, 'item'));
    cpu.natives.set(libAddress(cpu.core.size, '(IOE)'), lib('(IOE)', 'the end of the list: the rest of the FORMAT', 0, 'end'));
  }

  // The library as a state machine: each call goes as far as it can; if it needs a card that has not
  // been read yet it starts the reader and runs again (the machine waits for the card meanwhile).
  private run(c: Ibm704, args: number[], goal: 'numeric' | 'item' | 'end', start?: 'read' | 'write'): { note?: string; halt?: string; again?: boolean } {
    const r = this.step(c, args, goal, start, false);
    for (const [addr, w] of r.memWrites) c.core.write(addr, w, 'H field read');
    for (const l of r.lines) {
      this.lines.push(l);
      this.out.write(l);
    }
    if (r.value !== undefined) c.setAc(r.value);
    if (r.halt) return { halt: r.halt, note: r.halt };
    if (r.needCard) {
      // RDS: start the reader, and stay at this entry until the card is under the brushes
      this.reader.request();
      return { note: r.note ? `${r.note}; the reader feeds the next card` : 'the card reader feeds a card', again: true };
    }
    return { note: r.note };
  }

  private dry(c: Ibm704, args: number[], goal: 'numeric' | 'item' | 'end', start?: 'read' | 'write'): StepCount {
    return this.step(c, args, goal, start, true);
  }

  /** One call's work. With `dry`, nothing changes (for the time estimate). */
  private step(c: Ibm704, args: number[], goal: 'numeric' | 'item' | 'end', start: 'read' | 'write' | undefined, dry: boolean): StepCount {
    const res: StepCount = { chars: 0, numbers: 0, lines: [], cards: 0, needCard: false, memWrites: [] };
    let s = this.state;
    const fresh = start && (!s || s.done || s.fmtAddr !== addrOf(args[0]) || s.kind !== start);
    if (fresh) {
      const fmtAddr = addrOf(args[0]);
      const text = formatFromCore((a) => c.core.read(a), fmtAddr);
      const p = parseFormat(text);
      if (p.error) {
        res.halt = `FORMAT error at run time: ${p.error}`;
        return res;
      }
      s = { kind: start!, fmtAddr, items: p.items, idx: 0, record: '', col: 0, needRecord: start === 'read', done: false };
    } else if (s) s = { ...s };
    if (!s) {
      res.halt = 'an input-output call with no READ or PRINT under way';
      return res;
    }
    const mem = new Map<number, number>();
    const read = (a: number) => mem.get(a) ?? c.core.read(a);
    let value: number | undefined;
    const ac = c.acWord;
    let usedItem = false;
    for (let guard = 0; guard < 10_000; guard++) {
      if (s.needRecord) {
        if (s.kind === 'read') {
          if (!this.reader.ready) {
            if (this.reader.exhausted) {
              res.halt = 'END OF FILE: the program asked for a card after the last one';
              break;
            }
            res.needCard = true;
            break;
          }
          if (!dry) {
            const cols = this.reader.take();
            if (!cols) {
              res.halt = 'END OF FILE: the program asked for a card after the last one';
              break;
            }
            s.record = cols
              .slice(0, 72)
              .map((p) => bcdChar(bcdFromPunches(p) ?? BCD_BLANK))
              .join('')
              .padEnd(72, ' ');
            this.cardsRead++;
          } else s.record = ' '.repeat(72);
          res.cards++;
          s.col = 0;
          s.needRecord = false;
        } else {
          s.needRecord = false;
        }
      }
      if (s.idx >= s.items.length) {
        if (goal === 'end') {
          if (s.kind === 'write') res.lines.push(s.record);
          s.done = true;
          break;
        }
        if (goal === 'item' && !usedItem) {
          // more list items than fields: the format starts again, on a new record
          if (!s.items.some((i) => i.k === 'I' || i.k === 'F' || i.k === 'E')) {
            res.halt = 'a list item with no number field in its FORMAT';
            break;
          }
          if (s.kind === 'write') {
            res.lines.push(s.record);
            s.record = '';
          } else s.needRecord = true;
          s.idx = 0;
          continue;
        }
        break;
      }
      const it = s.items[s.idx];
      if (it.k === 'H') {
        if (s.kind === 'read') {
          // the characters read replace the H field's text in core
          for (let k = 0; k < it.n; k++) {
            const ch = s.record[s.col + k] ?? ' ';
            const pos = it.at + k;
            const a = s.fmtAddr + 1 + Math.floor(pos / 6);
            mem.set(a, withBcdAt(read(a), pos % 6, bcdOf(ch) ?? BCD_BLANK));
          }
          s.col += it.n;
        } else {
          let t = '';
          for (let k = 0; k < it.n; k++) {
            const pos = it.at + k;
            t += bcdChar(bcdAt(read(s.fmtAddr + 1 + Math.floor(pos / 6)), pos % 6));
          }
          s.record += t;
        }
        res.chars += it.n;
        s.idx++;
        continue;
      }
      if (it.k === '/') {
        if (s.kind === 'write') {
          res.lines.push(s.record);
          s.record = '';
        } else s.needRecord = true;
        s.idx++;
        continue;
      }
      // a number field: an (IOL) converts it and returns at once (so a call run again after waiting
      // for a card never converts twice); the others stop in front of it
      if (goal !== 'item' || usedItem) break;
      usedItem = true;
      res.numbers++;
      res.chars += it.w;
      if (s.kind === 'read') {
        const field = s.record.slice(s.col, s.col + it.w);
        s.col += it.w;
        value = readNumber(field, it);
      } else {
        s.record += writeNumber(ac, it);
      }
      s.idx++;
      break;
    }
    if (s.kind === 'write' && s.record.length > 120) s.record = s.record.slice(0, 120);
    if (!dry) {
      this.state = s.done ? null : s;
      res.memWrites = [...mem.entries()];
      if (value !== undefined) res.value = value;
    }
    res.note = s.kind === 'read' ? (res.cards ? `read ${res.cards} card${res.cards > 1 ? 's' : ''}` : undefined) : res.lines.length ? `${res.lines.length} line${res.lines.length > 1 ? 's' : ''} to the output tape` : undefined;
    return res;
  }

  dispose(): void {
    this.state = null;
    this.cpu = null;
  }
}

/** A field from a card, as FORTRAN read it: blanks are zeros; an F or E field with no point punched has d digits after it. */
export function readNumber(field: string, it: FmtItem): number {
  // leading blanks are nothing; blanks after the number has begun are zeros
  const t = field.replace(/^ +/, '').replace(/ /g, '0');
  if (it.k === 'I') {
    const v = parseInt(t, 10);
    return fixedWord(Number.isFinite(v) ? v : 0);
  }
  if (it.k !== 'F' && it.k !== 'E') return 0;
  const m = /^([+-]?)(\d*)(\.?)(\d*)(?:E([+-]?\d+)|([+-]\d+))?$/.exec(t);
  if (!m) return floatWord(0);
  const [, sign, ip, dot, fp, e1, e2] = m;
  let mant: number;
  if (dot) mant = Number(`${ip || '0'}.${fp || '0'}`);
  else {
    const digits = ip + fp;
    mant = Number(digits || '0') / 10 ** it.d;
  }
  const ex = Number(e1 ?? e2 ?? 0);
  return floatWord((sign === '-' ? -1 : 1) * mant * 10 ** ex);
}

/** A number into a field, as FORTRAN printed it (a field too narrow is filled with *). */
export function writeNumber(w: number, it: FmtItem): string {
  let s: string;
  if (it.k === 'I') s = String(fixedValue(w));
  else if (it.k === 'F') {
    const v = floatValue(w);
    s = v.toFixed(it.d);
    if (/^-0\.0*$/.test(s)) s = s.slice(1);
  } else if (it.k === 'E') {
    const v = floatValue(w);
    if (v === 0) s = `0.${'0'.repeat(it.d)}E 00`;
    else {
      let e = Math.floor(Math.log10(Math.abs(v))) + 1;
      let mant = Math.abs(v) / 10 ** e;
      let digits = mant.toFixed(it.d);
      if (digits.startsWith('1')) {
        e += 1;
        mant /= 10;
        digits = mant.toFixed(it.d);
      }
      s = `${v < 0 ? '-' : ''}${digits}E${e < 0 ? '-' : ' '}${String(Math.abs(e)).padStart(2, '0')}`;
    }
  } else return '';
  const width = (it as { w: number }).w;
  return s.length > width ? '*'.repeat(width) : s.padStart(width, ' ');
}

/** Machine time the FORTRAN compiler takes for a program (see the station's Then: one data point, 47 statements in six minutes). */
export function compileTime(statements: number): Time {
  return 120e6 + statements * 5.1e6;
}

/** The raw text after the first `n` letters (skipping blanks among them): what follows a keyword like FORMAT. */
function afterLetters(raw: string, n: number): string {
  let seen = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === ' ') continue;
    seen++;
    if (seen === n) return raw.slice(i + 1);
  }
  return '';
}
