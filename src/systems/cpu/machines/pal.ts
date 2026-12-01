/**
 * A two-pass assembler for the PDP-8 as DEC's PAL III describes it (PAL III
 * Symbolic Assembler Programming Manual, DEC-08-ASAB-D, 1965–67): names
 * instead of numbers, labels instead of addresses.
 *
 *   *200                    / origin: assemble from location 0200 (also where it starts)
 *   START,  CLA CLL         / a label (a name and a comma); a space ORs operate instructions
 *           TAD I PTR       / a memory reference: I sets the indirect bit; the page is worked out
 *           DCA 10          / page 0
 *           JMP LOOP        / a label used before or after it is defined
 *   COUNT=5                 / a name given a value
 *           -3              / a number: octal unless DECIMAL has been given
 *           310             / the Teletype code for H (ASCII + 200)
 *           "H              / the same, as MACRO-8 and later PALs wrote it (not PAL III)
 *           TAD (5)         / a literal (MACRO-8, PAL-D, PAL8; not PAL III): 5 kept at the top of this page
 *   $                       / the end
 *
 * Pass 1 reads the source, counts locations and notes where each label lands
 * (and the value of each name given with =); at its end PAL III typed the
 * symbol table in alphabetical order, with UA for every name used but never
 * defined. Pass 2 reads the source again and turns each line into its number,
 * filling in the addresses: for a memory reference instruction the address's
 * page bits are tested: page 0, or the instruction's own page (bit 4 set),
 * or else an IR diagnostic. Pass 3, optional, types the LISTING: each line
 * beside its location and its octal code, then the symbol table.
 *
 * As in PAL III: the operators are + − and the space (an OR, except after a
 * memory reference instruction, where it starts the address); ; also ends a
 * statement; / starts a comment; . is the current location; I and Z; DECIMAL
 * and OCTAL; names are significant to their first six characters; $ ends the
 * pass. Tabs, line feeds, form feeds, rubouts, blank tape and 200s are
 * ignored; lower case is read as capitals (the Model 33 had none).
 *
 * Its diagnostics, as PAL III typed them: IC dddd AT llll (an illegal
 * character, ignored); RD name AT llll (a name redefined with =: it takes the
 * new value); DT name AT llll (a label defined twice: the first stands);
 * UA name AT llll (used but never defined: it is given the last address of
 * the page where it was first used); IR aaaa AT llll (an address on neither
 * page 0 nor this page: assembled as if it were on this page); ST (the
 * symbol table is full: 590 of your names with the Teletype). PE and ZE are
 * the bench's, for a page whose literals run into its code.
 */
import { oct, PDP8_SYMBOLS } from './pdp8';

export const PAL_MRI = new Set(['AND', 'TAD', 'ISZ', 'DCA', 'JMS', 'JMP']);
/** Names are significant to their first six characters. */
export const PAL_SIGNIFICANT = 6;
/** PAL III's room for the programmer's names with the 33 ASR (the manual: 590). */
export const PAL_MAX_SYMBOLS = 590;

export type PalCode = 'UA' | 'DT' | 'RD' | 'IC' | 'IR' | 'ST' | 'PE' | 'ZE';

export interface PalError {
  /** 1-based source line. */
  line: number;
  code: PalCode;
  /** As PAL III typed it on the Teletype ('UA LOOPX AT 0212'). */
  typed: string;
  /** In plain words, for the source line's mark. */
  message: string;
  /** RD: a diagnostic, not an error (the name takes its new value). */
  warning?: boolean;
}

export interface PalListingLine {
  /** 1-based source line (null for a literal placed by the assembler). */
  line: number | null;
  /** Where the word went, or null for a line that makes no word. */
  loc: number | null;
  code: number | null;
  source: string;
  /** A literal kept at the top of a page. */
  literal?: boolean;
  error?: string;
}

export interface PalSymbol {
  name: string;
  value: number;
  /** Where it was defined (a label, or NAME=value); for UA, where it was first used. */
  line: number;
  kind: 'label' | 'equate' | 'undefined';
  /** Lines that use it. */
  refs: number[];
}

export interface PalPass1Row {
  line: number;
  loc: number | null;
  /** The label (or name) defined here, and its value. */
  defined: string;
  source: string;
}

export interface PalPass2Row {
  line: number | null;
  loc: number | null;
  code: number | null;
  source: string;
  /** How the number was made ('TAD 1000 + this page (0200) + word 013 → 0213'). */
  how: string;
}

export interface PalResult {
  /** No errors (RD diagnostics allowed). */
  ok: boolean;
  /** Every word, in the order assembled (literals after the code). */
  words: { addr: number; value: number; line: number | null }[];
  listing: PalListingLine[];
  /** The programmer's names, alphabetical, as PAL III typed its symbol table (UA names included). */
  symbols: PalSymbol[];
  errors: PalError[];
  /** Where to start it: the label START if there is one, else the first location assembled. */
  start: number;
  pass1: PalPass1Row[];
  pass2: PalPass2Row[];
  /** Source lines read (up to $). */
  lines: number;
}

interface Statement {
  line: number;
  text: string;
  labels: string[];
  body: string;
  source: string;
}

const M12 = 0o7777;

function sig(name: string): string {
  return name.toUpperCase().slice(0, PAL_SIGNIFICANT);
}

/** Strip a comment (a / not inside a "x character), and split on ; into statements. */
function splitLine(raw: string): string[] {
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      cur += c + (raw[i + 1] ?? '');
      i++;
      continue;
    }
    if (c === '/') break;
    if (c === ';') {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

function peelLabels(text: string): { labels: string[]; body: string } {
  const labels: string[] = [];
  let s = text.trim();
  for (;;) {
    const m = /^([A-Za-z][A-Za-z0-9]*)\s*,/.exec(s);
    if (!m) break;
    labels.push(m[1]);
    s = s.slice(m[0].length).trim();
  }
  return { labels, body: s };
}

type Tok = { k: 'num'; v: number } | { k: 'sym'; v: string } | { k: 'dot' } | { k: 'chr'; v: number } | { k: 'op'; v: '+' | '-' } | { k: 'sp' } | { k: 'lit'; zero: boolean; inner: string };

class PalProblem extends Error {
  constructor(
    readonly code: PalCode,
    readonly typed: string,
    message: string,
  ) {
    super(message);
  }
}

/** Split an expression into elements and operators. Illegal characters are reported to `ic` and left out, as PAL III did. */
function tokenize(s: string, radix: 8 | 10, ic: (ch: string) => void): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const space = () => {
    if (toks.length && toks[toks.length - 1].k !== 'sp') toks.push({ k: 'sp' });
  };
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\f' || c === '\x7f') {
      space();
      i++;
      continue;
    }
    if (c === '"') {
      const ch = s[i + 1];
      const code = ch === undefined ? -1 : ch.toUpperCase().charCodeAt(0);
      if (code < 0x20 || code > 0x5f) ic('"');
      else toks.push({ k: 'chr', v: code | 0o200 });
      i += 2;
      continue;
    }
    if (c === '(' || c === '[') {
      const close = c === '(' ? ')' : ']';
      let j = i + 1;
      let inner = '';
      while (j < s.length && s[j] !== close) inner += s[j++];
      toks.push({ k: 'lit', zero: c === '[', inner });
      i = j < s.length ? j + 1 : j;
      continue;
    }
    if (c === '+' || c === '-') {
      toks.push({ k: 'op', v: c });
      i++;
      continue;
    }
    if (c === '.') {
      toks.push({ k: 'dot' });
      i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9]/.test(s[j])) j++;
      let digits = s.slice(i, j);
      if (radix === 8 && /[89]/.test(digits)) {
        ic(digits.match(/[89]/)![0]);
        digits = digits.replace(/[89]/g, '');
      }
      if (digits) toks.push({ k: 'num', v: parseInt(digits, radix) & M12 });
      i = j;
      continue;
    }
    if (/[A-Za-z]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9]/.test(s[j])) j++;
      toks.push({ k: 'sym', v: s.slice(i, j).toUpperCase() });
      i = j;
      continue;
    }
    ic(c);
    i++;
  }
  // spaces next to + or − are not operators
  const out: Tok[] = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.k === 'sp') {
      const prev = out[out.length - 1];
      const next = toks[k + 1];
      if (!prev || !next || prev.k === 'op' || next.k === 'op') continue;
    }
    out.push(t);
  }
  return out;
}

interface EvalEnv {
  loc: number;
  lookup(name: string): number | undefined;
  literal?(value: number, zero: boolean): number;
  used?(name: string): void;
  radix: 8 | 10;
  ic(ch: string): void;
}

/** Elements joined by + − and space (inclusive OR), left to right. */
function evaluate(toks: Tok[], env: EvalEnv): number {
  let acc: number | null = null;
  let op: '+' | '-' | ' ' = '+';
  for (const t of toks) {
    if (t.k === 'op') {
      acc ??= 0;
      op = t.v;
      continue;
    }
    if (t.k === 'sp') {
      op = ' ';
      continue;
    }
    let v: number;
    if (t.k === 'num' || t.k === 'chr') v = t.v;
    else if (t.k === 'dot') v = env.loc;
    else if (t.k === 'lit') {
      const inner = evaluate(tokenize(t.inner, env.radix, env.ic), env);
      v = env.literal ? env.literal(inner, t.zero) : 0;
    } else {
      const name = sig(t.v);
      env.used?.(name);
      v = env.lookup(name) ?? 0;
    }
    if (acc === null) acc = v;
    else if (op === '+') acc = acc + v;
    else if (op === '-') acc = acc - v;
    else acc = acc | v;
    acc &= M12;
  }
  return (acc ?? 0) & M12;
}

/** The names an expression uses. */
function namesIn(s: string, radix: 8 | 10): string[] {
  const out: string[] = [];
  const walk = (toks: Tok[]) => {
    for (const t of toks) {
      if (t.k === 'sym') out.push(sig(t.v));
      else if (t.k === 'lit') walk(tokenize(t.inner, radix, () => {}));
    }
  };
  walk(tokenize(s, radix, () => {}));
  return out;
}

export interface PalOptions {
  /** Extra permanent symbols (an option's IOTs). */
  symbols?: Record<string, number>;
}

/** Assemble PAL source for the PDP-8. */
export function assemble(source: string, opts: PalOptions = {}): PalResult {
  // the permanent symbol table: the instructions, and I (the indirect bit) and Z (page zero)
  const perm = new Map<string, number>(Object.entries({ ...PDP8_SYMBOLS, I: 0o400, Z: 0, ...(opts.symbols ?? {}) }));
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const statements: Statement[] = [];
  let lines = rawLines.length;
  outer: for (let n = 0; n < rawLines.length; n++) {
    for (const part of splitLine(rawLines[n])) {
      if (part.trim() === '$' || part.trim().startsWith('$')) {
        lines = n + 1;
        break outer;
      }
      const { labels, body } = peelLabels(part);
      const firstOnLine = !statements.length || statements[statements.length - 1].line !== n + 1;
      statements.push({ line: n + 1, text: part, labels, body, source: firstOnLine ? rawLines[n] : `        ; ${part.trim()}` });
    }
  }

  const errors: PalError[] = [];
  const errorAt = new Map<number, PalError>();
  const report = (line: number, code: PalCode, typed: string, message: string, warning = false) => {
    if (errorAt.has(line) && !errorAt.get(line)!.warning) return;
    const e: PalError = { line, code, typed, message: `${code}: ${message}`, warning: warning || undefined };
    errors.push(e);
    errorAt.set(line, e);
  };
  const user = new Map<string, PalSymbol>();
  const lookup = (name: string) => user.get(name)?.value ?? perm.get(name);
  const mriNames = new Set(PAL_MRI);

  // ---- pass 1: count locations, note where each label lands, note every name used ------------------------------
  const pass1: PalPass1Row[] = [];
  let loc = 0o200;
  let radix: 8 | 10 = 8;
  let firstLoc: number | null = null;
  const locOf = new Map<Statement, number>();
  const firstUse = new Map<string, { line: number; loc: number }>();
  const icAt = (st: Statement, at: number) => (ch: string) => report(st.line, 'IC', `IC ${oct(ch.charCodeAt(0) | 0o200)} AT ${oct(at)}`, `illegal character '${ch}': ignored`);
  for (const st of statements) {
    const body = st.body.trim();
    const defined: string[] = [];
    for (const lab of st.labels) {
      const name = sig(lab);
      if (user.has(name) || perm.has(name)) report(st.line, 'DT', `DT ${name} AT ${oct(loc)}`, `${lab} is already defined${user.has(name) ? ` (line ${user.get(name)!.line})` : ' (an instruction’s name)'}: the first one stands`);
      else if (user.size >= PAL_MAX_SYMBOLS) report(st.line, 'ST', `ST ${name} AT ${oct(loc)}`, `the symbol table is full: PAL III has room for ${PAL_MAX_SYMBOLS} of your names`);
      else user.set(name, { name, value: loc, line: st.line, kind: 'label', refs: [] });
      defined.push(`${name} = ${oct(loc)}`);
    }
    if (!body) {
      if (st.labels.length) pass1.push({ line: st.line, loc, defined: defined.join(', '), source: st.source.trim() });
      continue;
    }
    const up = body.toUpperCase();
    const ic = icAt(st, loc);
    if (body.startsWith('*')) {
      for (const n of namesIn(body.slice(1), radix)) if (!firstUse.has(n)) firstUse.set(n, { line: st.line, loc });
      loc = evaluate(tokenize(body.slice(1), radix, ic), { loc, lookup, radix, ic });
      pass1.push({ line: st.line, loc: null, defined: `origin ${oct(loc)}`, source: st.source.trim() });
      continue;
    }
    const eq = /^([A-Za-z][A-Za-z0-9]*)\s*=(.*)$/.exec(body);
    if (eq) {
      const name = sig(eq[1]);
      const v = evaluate(tokenize(eq[2], radix, ic), { loc, lookup, radix, ic });
      const had = user.get(name);
      if (had || perm.has(name)) report(st.line, 'RD', `RD ${name} AT ${oct(loc)}`, `${eq[1]} is redefined: it now has the value ${oct(v)}`, true);
      if (perm.has(name) && mriNames.has(name)) mriNames.delete(name);
      user.set(name, { name, value: v, line: st.line, kind: 'equate', refs: had?.refs ?? [] });
      pass1.push({ line: st.line, loc: null, defined: `${name} = ${oct(v)}`, source: st.source.trim() });
      continue;
    }
    if (up === 'DECIMAL' || up === 'OCTAL') {
      radix = up === 'DECIMAL' ? 10 : 8;
      pass1.push({ line: st.line, loc: null, defined: up === 'DECIMAL' ? 'numbers now decimal' : 'numbers now octal', source: st.source.trim() });
      continue;
    }
    if (up === 'PAUSE' || up === 'FIXTAB') {
      pass1.push({ line: st.line, loc: null, defined: up.toLowerCase(), source: st.source.trim() });
      continue;
    }
    // an instruction or a number: one word here. Note the names it uses (for UA at the end of the pass).
    for (const n of namesIn(body, radix)) if (!firstUse.has(n)) firstUse.set(n, { line: st.line, loc });
    tokenize(body, radix, ic);
    firstLoc ??= loc;
    locOf.set(st, loc);
    pass1.push({ line: st.line, loc, defined: defined.join(', '), source: st.source.trim() });
    loc = (loc + 1) & M12;
  }
  // UA: used but never defined. PAL III gives each the last address of the page where it was first used.
  for (const [name, at] of firstUse) {
    if (lookup(name) !== undefined) continue;
    const value = (at.loc & 0o7600) | 0o177;
    user.set(name, { name, value, line: at.line, kind: 'undefined', refs: [] });
    report(at.line, 'UA', `UA ${name} AT ${oct(at.loc)}`, `${name} is used but never defined (PAL III gives it ${oct(value)}, the last address on its page)`);
  }

  // ---- pass 2: turn each line into its number -------------------------------------------------------------------------
  const pass2: PalPass2Row[] = [];
  const listing: PalListingLine[] = [];
  const out: { addr: number; value: number; line: number | null }[] = [];
  const codeAt = new Set<number>(locOf.values());
  const pools = new Map<number, { next: number; values: Map<number, number> }>();
  const literalWords: { addr: number; value: number; page: number }[] = [];
  const literal = (st: Statement, here: number) => (value: number, zero: boolean): number => {
    const page = zero ? 0 : here & 0o7600;
    let pool = pools.get(page);
    if (!pool) pools.set(page, (pool = { next: page | 0o177, values: new Map() }));
    const had = pool.values.get(value);
    if (had !== undefined) return had;
    const addr = pool.next;
    if ((addr & 0o7600) !== page || codeAt.has(addr)) {
      report(st.line, zero ? 'ZE' : 'PE', `${zero ? 'ZE' : 'PE'} AT ${oct(here)}`, `no room for the literal ${oct(value)}: the code on page ${oct(page)} has reached its literals`);
      return addr;
    }
    pool.values.set(value, addr);
    pool.next = addr - 1;
    literalWords.push({ addr, value, page });
    return addr;
  };
  radix = 8;
  const refs = (name: string, line: number) => {
    const s = user.get(name);
    if (s && !s.refs.includes(line) && s.line !== line) s.refs.push(line);
  };
  for (const st of statements) {
    const body = st.body.trim();
    const up = body.toUpperCase();
    const here = locOf.get(st);
    if (up === 'DECIMAL') radix = 10;
    if (up === 'OCTAL') radix = 8;
    if (body.startsWith('*')) pass2.push({ line: st.line, loc: null, code: null, source: st.source.trim(), how: `origin ${oct(evaluate(tokenize(body.slice(1), radix, () => {}), { loc: 0, lookup, radix, ic: () => {} }))}` });
    if (here === undefined) {
      listing.push({ line: st.line, loc: null, code: null, source: st.source, error: errorAt.get(st.line)?.message });
      continue;
    }
    const env: EvalEnv = { loc: here, lookup, radix, used: (n) => refs(n, st.line), literal: literal(st, here), ic: () => {} };
    const w = body.split(/\s+/);
    const first = w[0].toUpperCase();
    let value: number;
    let how: string;
    if (mriNames.has(first) && (lookup(first) ?? -1) <= 0o5000 && !/^[A-Za-z]+[+-]/.test(body)) {
      // a memory reference: the operation, I (and Z), then the address
      let rest = body.slice(w[0].length).trim();
      let ind = false;
      for (;;) {
        const m = /^([IZ])(?![A-Za-z0-9])\s*/i.exec(rest);
        if (!m) break;
        if (m[1].toUpperCase() === 'I') ind = true;
        rest = rest.slice(m[0].length);
      }
      const op = lookup(first)!;
      if (!rest.trim()) {
        value = op | (ind ? 0o400 : 0);
        how = `${first} ${oct(op)} with no address`;
      } else {
        const addr = evaluate(tokenize(rest, radix, () => {}), env);
        let page: string;
        let bits: number;
        if ((addr & 0o7600) === 0) {
          bits = addr;
          page = `page 0, word ${oct(addr & 0o177, 3)}`;
        } else {
          bits = 0o200 | (addr & 0o177);
          page = `this page (0200) + word ${oct(addr & 0o177, 3)}`;
          if ((addr & 0o7600) !== (here & 0o7600)) report(st.line, 'IR', `IR ${oct(addr)} AT ${oct(here)}`, `${rest.trim()} (${oct(addr)}) is on neither page 0 nor this page (${oct(here & 0o7600)}–${oct((here & 0o7600) | 0o177)}): assembled as if it were on this page; reach it with I and a pointer`);
        }
        value = op | (ind ? 0o400 : 0) | bits;
        how = `${first} ${oct(op)}${ind ? ' + I 0400' : ''} + ${page} → ${oct(addr)}`;
      }
    } else {
      value = evaluate(tokenize(body, radix, () => {}), env);
      how = /^"/.test(body) ? `the character ${body.slice(1, 2).toUpperCase()}: ASCII + 200` : w.length > 1 && !/[+-]/.test(body) ? `${w.map((x) => x.toUpperCase()).join(' | ')}, OR'ed` : `the value ${oct(value)}`;
    }
    out.push({ addr: here, value, line: st.line });
    listing.push({ line: st.line, loc: here, code: value, source: st.source, error: errorAt.get(st.line)?.message });
    pass2.push({ line: st.line, loc: here, code: value, source: st.source.trim(), how });
  }
  // the literal pools, after the code
  for (const l of literalWords.sort((a, b) => a.page - b.page || b.addr - a.addr)) {
    out.push({ addr: l.addr, value: l.value, line: null });
    listing.push({ line: null, loc: l.addr, code: l.value, source: '', literal: true });
    pass2.push({ line: null, loc: l.addr, code: l.value, source: '(literal)', how: `the literal ${oct(l.value)}, kept at the top of page ${oct(l.page)}` });
  }
  for (const l of listing) if (l.line !== null && errorAt.has(l.line)) l.error = errorAt.get(l.line)!.message;
  errors.sort((a, b) => a.line - b.line);
  const symbols = [...user.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    ok: errors.every((e) => e.warning),
    words: out,
    listing,
    symbols,
    errors,
    start: user.get('START')?.kind === 'label' ? user.get('START')!.value : (firstLoc ?? 0o200),
    pass1,
    pass2,
    lines,
  };
}

/** The symbol table as PAL III typed it at the end of pass 1: alphabetical, UA for names never defined. */
export function formatSymbolTable(r: PalResult): string {
  return r.symbols.map((s) => (s.kind === 'undefined' ? `UA ${s.name} AT ${oct(r.pass1.find((p) => p.line === s.line)?.loc ?? s.value)}` : `${s.name.padEnd(6, ' ')} ${oct(s.value)}`)).join('\n');
}

/** One line of the pass 3 listing as PAL III typed it: location, code, the source line (and a diagnostic under it). */
export function listingLine(r: PalResult, l: PalListingLine): string {
  if (l.literal) return `${oct(l.loc!)} ${oct(l.code!)}`;
  const head = l.loc !== null && l.code !== null ? `${oct(l.loc)} ${oct(l.code)}` : '         ';
  const diag = l.error && l.line !== null ? r.errors.find((e) => e.line === l.line)?.typed : null;
  return `${head} ${l.source.replace(/\t/g, ' ')}`.trimEnd() + (diag ? `\n${diag}` : '');
}

/** The pass 3 listing: every line, then the symbol table. */
export function formatListing(r: PalResult): string {
  const rows = r.listing.map((l) => listingLine(r, l));
  rows.push('', formatSymbolTable(r));
  return rows.join('\n');
}

/** The words as a map from address to value (for comparing with core). */
export function wordMap(r: PalResult): Map<number, number> {
  const m = new Map<number, number>();
  for (const w of r.words) m.set(w.addr, w.value);
  return m;
}
