/**
 * A Turing machine, headless and pure: a rule table, a tape unbounded both
 * ways, a head on one square, a state. Each step reads the square, looks up
 * (state, symbol), writes, moves one square left or right (or not at all), and
 * changes state. It halts in a halt state, and is stuck when no rule fits.
 *
 * The table is text in the five-column form later textbooks use:
 *
 *   // comments run from // to the end of the line
 *   start right                    (optional: the starting state; else the first rule's)
 *   right    0   0   R   right     state, symbol read, symbol written, move, next state
 *   right    _   _   L   carry     _ is a blank square; L, R or N (no move)
 *
 * Symbols are any tokens without spaces (0^, $, ; are symbols). A state named
 * halt (or H, or stop) has no rules: the machine halts there.
 *
 * Shorthand: `*` read means "any other symbol" (for this state), `*` written
 * means "the symbol read". It is only shorthand: compileTable writes every such
 * line out as one plain rule per symbol before the machine runs, so the
 * machine itself only ever has plain five-part rules, as Turing's abbreviated
 * tables stood for full ones.
 */

export const BLANK = '_';
export type Move = 'L' | 'R' | 'N';
export type MachineStatus = 'ready' | 'halted' | 'stuck';

export const isHaltState = (s: string): boolean => /^(halt|h|stop)$/i.test(s);

export interface Rule {
  state: string;
  read: string;
  write: string;
  move: Move;
  next: string;
  /** 1-based line of the table text it was written on (a `*` line gives several rules the same line). */
  line: number;
}

export interface TableError {
  line: number;
  message: string;
}

export interface ParsedTable {
  /** The rules as written, shorthand and all, in order. */
  written: Rule[];
  errors: TableError[];
  /** From a `start` line, if any. */
  start: string | null;
  /** Every state named, in order of first appearance. */
  states: string[];
  /** Every symbol named (not `*`), and the blank. */
  symbols: string[];
}

const MOVES: Record<string, Move> = { L: 'L', R: 'R', N: 'N', l: 'L', r: 'R', n: 'N' };

/** Read a rule table. Errors are reported by line; the good lines still load. */
export function parseTable(text: string): ParsedTable {
  const written: Rule[] = [];
  const errors: TableError[] = [];
  const seen = new Map<string, number>();
  let start: string | null = null;
  const states: string[] = [];
  const symbols = new Set<string>([BLANK]);
  const addState = (s: string) => {
    if (!states.includes(s)) states.push(s);
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const body = raw.split('//')[0].trim();
    if (!body) return;
    const t = body.split(/\s+/);
    if (t[0] === 'start' && t.length === 2) {
      if (start !== null) errors.push({ line, message: `a second start line (the first says ${start})` });
      else {
        start = t[1];
        addState(t[1]);
      }
      return;
    }
    if (t.length !== 5) {
      errors.push({ line, message: `a rule has five parts (state, read, write, move, next); this line has ${t.length}` });
      return;
    }
    const [state, read, write, mv, next] = t;
    const move = MOVES[mv];
    if (!move) {
      errors.push({ line, message: `move "${mv}": L (left), R (right) or N (no move)` });
      return;
    }
    if (isHaltState(state)) {
      errors.push({ line, message: `${state} is a halt state: the machine stops there, so it has no rules` });
      return;
    }
    const key = `${state}\u0000${read}`;
    const before = seen.get(key);
    if (before !== undefined) {
      errors.push({ line, message: `a second rule for ${state} reading ${read} (line ${before} has one)` });
      return;
    }
    seen.set(key, line);
    written.push({ state, read, write, move, next, line });
    addState(state);
    addState(next);
    if (read !== '*') symbols.add(read);
    if (write !== '*') symbols.add(write);
  });
  return { written, errors, start, states, symbols: [...symbols] };
}

export interface CompiledTable {
  /** Plain rules only: one per state and symbol, no shorthand. */
  rules: Rule[];
  start: string;
  states: string[];
  /** The symbols the rules were written out for (the table's, the tape's, the blank). */
  alphabet: string[];
  /** The rule for a state and a symbol, if there is one. */
  lookup(state: string, symbol: string): Rule | null;
}

/** Write the table out in full over an alphabet: the table's symbols, `symbols` (a tape's), and the blank. */
export function compileTable(p: ParsedTable, symbols: Iterable<string> = []): CompiledTable {
  const alphabet = [...new Set([...p.symbols, ...symbols, BLANK])];
  const index = new Map<string, Rule>();
  const rules: Rule[] = [];
  const add = (r: Rule) => {
    index.set(`${r.state}\u0000${r.read}`, r);
    rules.push(r);
  };
  for (const r of p.written) if (r.read !== '*') add({ ...r, write: r.write === '*' ? r.read : r.write });
  const wild = new Map<string, Rule>();
  for (const r of p.written) if (r.read === '*') wild.set(r.state, r);
  const expand = (w: Rule, sym: string): Rule => ({ ...w, read: sym, write: w.write === '*' ? sym : w.write });
  for (const w of wild.values()) for (const sym of alphabet) if (!index.has(`${w.state}\u0000${sym}`)) add(expand(w, sym));
  const start = p.start ?? p.written[0]?.state ?? 'halt';
  const states = p.states.length ? p.states : [start];
  return {
    rules,
    start,
    states,
    alphabet,
    lookup(state, symbol) {
      const r = index.get(`${state}\u0000${symbol}`);
      if (r) return r;
      // a symbol the alphabet did not have when the table was written out: write its line out now
      const w = wild.get(state);
      if (!w) return null;
      const e = expand(w, symbol);
      add(e);
      if (!alphabet.includes(symbol)) alphabet.push(symbol);
      return e;
    },
  };
}

/** parseTable and compileTable in one. */
export function loadTable(text: string, symbols: Iterable<string> = []): CompiledTable {
  return compileTable(parseTable(text), symbols);
}

/**
 * A starting tape as a person writes it: with spaces between squares when the
 * symbols are longer than one character ("I $ ; I 0 0 R I"), or one character
 * a square ("1011"). `_` is a blank square.
 */
export function splitSquares(input: string): string[] {
  const t = input.trim();
  if (!t) return [];
  return /\s/.test(t) ? t.split(/\s+/) : Array.from(t);
}

/** The tape: squares numbered …, −1, 0, 1, …; blank where nothing is written. */
export class Tape {
  private cells = new Map<number, string>();
  /** Goes up by one at every write (for views that redraw only on a change). */
  version = 0;

  constructor(squares: readonly string[] = [], at = 0) {
    squares.forEach((s, i) => this.put(at + i, s));
  }

  get(i: number): string {
    return this.cells.get(i) ?? BLANK;
  }

  set(i: number, s: string): void {
    this.put(i, s);
    this.version++;
  }

  private put(i: number, s: string): void {
    if (s === BLANK) this.cells.delete(i);
    else this.cells.set(i, s);
  }

  /** The first and last written (non-blank) squares, or null for a blank tape. */
  extent(): { lo: number; hi: number } | null {
    if (!this.cells.size) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const k of this.cells.keys()) {
      if (k < lo) lo = k;
      if (k > hi) hi = k;
    }
    return { lo, hi };
  }

  slice(from: number, to: number): string[] {
    const out: string[] = [];
    for (let i = from; i <= to; i++) out.push(this.get(i));
    return out;
  }

  /** What is written, from the first written square to the last (blanks between as _), joined by `sep`. */
  text(sep = ''): string {
    const e = this.extent();
    return e ? this.slice(e.lo, e.hi).join(sep) : '';
  }

  /** The different symbols written on it. */
  symbols(): string[] {
    return [...new Set(this.cells.values())];
  }

  clone(): Tape {
    const t = new Tape();
    for (const [i, s] of this.cells) t.put(i, s);
    return t;
  }
}

export interface StepRecord {
  /** Step number, from 1. */
  n: number;
  state: string;
  square: number;
  read: string;
  write: string;
  move: Move;
  next: string;
  rule: Rule;
}

export class TuringMachine {
  table: CompiledTable;
  tape: Tape;
  head: number;
  state: string;
  steps = 0;
  status: MachineStatus;
  /** The squares the head has been on. */
  visited: { lo: number; hi: number };

  constructor(table: CompiledTable, squares: readonly string[] | Tape = [], head = 0, state?: string) {
    this.table = table;
    this.tape = squares instanceof Tape ? squares : new Tape(squares);
    this.head = head;
    this.state = state ?? table.start;
    this.visited = { lo: head, hi: head };
    this.status = isHaltState(this.state) ? 'halted' : 'ready';
  }

  /** Halted or stuck. */
  get stopped(): boolean {
    return this.status !== 'ready';
  }

  /** The rule that fits now, if any (without changing anything). */
  peek(): Rule | null {
    if (isHaltState(this.state)) return null;
    return this.table.lookup(this.state, this.tape.get(this.head));
  }

  /** Start a step: the rule to work, or null (and the status says why: halted, or stuck with no rule). */
  begin(): Rule | null {
    if (isHaltState(this.state)) {
      this.status = 'halted';
      return null;
    }
    const r = this.peek();
    this.status = r ? 'ready' : 'stuck';
    return r;
  }

  /** The writing part of a step. */
  writeFor(r: Rule): void {
    this.tape.set(this.head, r.write);
  }

  /** The end of a step: move, change state, count it. */
  finish(r: Rule, read: string, square: number): StepRecord {
    this.head = square + (r.move === 'R' ? 1 : r.move === 'L' ? -1 : 0);
    if (this.head < this.visited.lo) this.visited.lo = this.head;
    if (this.head > this.visited.hi) this.visited.hi = this.head;
    this.state = r.next;
    this.steps++;
    this.status = isHaltState(this.state) ? 'halted' : 'ready';
    return { n: this.steps, state: r.state, square, read, write: r.write, move: r.move, next: r.next, rule: r };
  }

  /** One whole step at once. Null if it is halted or stuck. */
  step(): StepRecord | null {
    const r = this.begin();
    if (!r) return null;
    const square = this.head;
    const read = this.tape.get(square);
    this.writeFor(r);
    return this.finish(r, read, square);
  }

  /** Run until it stops or `max` steps. Returns the steps taken. */
  run(max = 10_000_000): number {
    let n = 0;
    while (n < max && this.step()) n++;
    return n;
  }

  /** A new or corrected table, from the next step on. */
  setTable(t: CompiledTable): void {
    this.table = t;
    this.status = isHaltState(this.state) ? 'halted' : 'ready';
  }
}
