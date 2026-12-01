/**
 * A small two-pass assembler in the style of Intel's own (the MCS-4, MCS-8 and
 * 8080 assemblers of 1972–75), shared by i4004-asm.ts, i8008-asm.ts and
 * i8080-asm.ts. Each chip supplies only its encoder: mnemonic and operands in,
 * bytes out (always the same number of bytes for a mnemonic, so pass 1 can lay
 * out the addresses).
 *
 *   LOOP:   MOV  A,M        ; a label, an instruction, a comment
 *   CR      EQU  0DH        ; a name (no colon before EQU)
 *           ORG  100H       ; where the next byte goes
 *           DB   'HELLO',0  ; bytes and strings
 *           DW   LOOP       ; 16-bit words, low byte first
 *           DS   16         ; reserve bytes
 *           END  START      ; the end, and where it starts
 *
 * Numbers as Intel wrote them: 0FFH (hex, starting with a digit), 377Q or 377O
 * (octal), 1010B (binary), 255 or 255D (decimal); also $FF and 0xFF. 'A' is
 * the character's ASCII code. $ is the address of this line. Operators: + − *
 * / MOD, unary −, parentheses, HIGH x and LOW x.
 *
 *   const r = assembleIntel(source, encode8080, { addressBits: 16 });
 *   // { image, start, lines, lineOf, symbols, errors, listing }
 */

export interface IntelAsmError {
  line: number;
  message: string;
}

export interface IntelAsmListing {
  /** 1-based source line. */
  line: number;
  /** Address of the first byte, or null for a line with none. */
  addr: number | null;
  bytes: number[];
  source: string;
}

export interface IntelAsmResult {
  /** Every byte the program puts in memory. */
  image: { addr: number; value: number }[];
  /** END's address, or null. */
  start: number | null;
  /** Each instruction or data line: its address. */
  lines: { line: number; addr: number }[];
  /** Address of an instruction's first byte → its source line. */
  lineOf: Map<number, number>;
  symbols: Map<string, number>;
  errors: IntelAsmError[];
  listing: IntelAsmListing[];
}

export interface EncodeContext {
  /** Address of the instruction's first byte. */
  readonly pc: number;
  readonly pass: 1 | 2;
  /** An expression's value (in pass 1 an unknown name counts as 0). */
  value(expr: string): number;
  /** Stop with an error on this line. */
  fail(message: string): never;
}

/** A chip's encoder: the bytes for one instruction, or null if `op` is not one of its mnemonics. */
export type IntelEncoder = (op: string, operands: string[], ctx: EncodeContext) => number[] | null;

export interface IntelAsmOptions {
  /** Address width (the 4004: 12, the 8008: 14, the 8080: 16). */
  addressBits: number;
}

class AsmFail extends Error {}

interface Parsed {
  line: number;
  label: string | null;
  op: string | null;
  operands: string[];
  source: string;
}

/** Split operands at commas outside quotes and parentheses. */
export function splitOperands(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === '(') {
      depth++;
      cur += ch;
    } else if (ch === ')') {
      depth--;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}

function stripComment(s: string): string {
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === ';') return s.slice(0, i);
  }
  return s;
}

const NAME = /^[A-Za-z_?@.][\w?@.]*$/;

function parseLine(text: string, line: number): Parsed {
  let s = stripComment(text).replace(/\t/g, ' ');
  let label: string | null = null;
  const lab = /^\s*([A-Za-z_?@.][\w?@.]*)\s*:/.exec(s);
  if (lab) {
    label = lab[1];
    s = s.slice(lab[0].length);
  }
  s = s.trim();
  if (!s) return { line, label, op: null, operands: [], source: text };
  const m = /^(\S+)\s*(.*)$/.exec(s)!;
  let op = m[1];
  let rest = m[2];
  // NAME EQU value, NAME SET value (no colon)
  const second = /^(\S+)\s*(.*)$/.exec(rest);
  if (!label && second && /^(EQU|SET)$/i.test(second[1]) && NAME.test(op)) {
    label = op;
    op = second[1];
    rest = second[2];
  }
  return { line, label, op: op.toUpperCase(), operands: rest.trim() ? splitOperands(rest) : [], source: text };
}

/** Bytes for a string literal (its characters' codes, 7-bit ASCII). */
function stringBytes(lit: string): number[] {
  const body = lit.slice(1, -1);
  const q = lit[0];
  const s = body.split(q + q).join(q);
  return [...s].map((c) => c.charCodeAt(0) & 0x7f);
}

function isString(s: string): boolean {
  return s.length >= 2 && (s[0] === "'" || s[0] === '"') && s[s.length - 1] === s[0];
}

/** Parse one number token as Intel wrote it. */
export function parseIntelNumber(tok: string): number | null {
  const t = tok.toUpperCase();
  if (/^\$[0-9A-F]+$/.test(t)) return parseInt(t.slice(1), 16);
  if (/^0X[0-9A-F]+$/.test(t)) return parseInt(t.slice(2), 16);
  if (/^[0-9][0-9A-F]*H$/.test(t)) return parseInt(t.slice(0, -1), 16);
  if (/^[01]+B$/.test(t)) return parseInt(t.slice(0, -1), 2);
  if (/^[0-7]+[OQ]$/.test(t)) return parseInt(t.slice(0, -1), 8);
  if (/^[0-9]+D?$/.test(t)) return parseInt(t.replace(/D$/, ''), 10);
  return null;
}

type Tok = { k: 'num'; v: number } | { k: 'name'; v: string } | { k: 'op'; v: string };

function tokenize(expr: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === ' ') {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      let s = '';
      while (j < expr.length) {
        if (expr[j] === ch) {
          if (expr[j + 1] === ch) {
            s += ch;
            j += 2;
            continue;
          }
          break;
        }
        s += expr[j++];
      }
      if (j >= expr.length) throw new AsmFail(`unclosed quote in ${expr}`);
      // 'A' is 41H; 'AB' is 4142H (the first character high, as in DW 'AB')
      let v = 0;
      for (const c of s) v = (v << 8) | (c.charCodeAt(0) & 0x7f);
      toks.push({ k: 'num', v });
      i = j + 1;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      toks.push({ k: 'op', v: ch });
      i++;
      continue;
    }
    if (ch === '$' && !/[0-9A-Fa-f]/.test(expr[i + 1] ?? '')) {
      toks.push({ k: 'name', v: '$' });
      i++;
      continue;
    }
    const m = /^(\$[0-9A-Fa-f]+|0[xX][0-9A-Fa-f]+|[0-9][0-9A-Za-z]*|[A-Za-z_?@.][\w?@.]*)/.exec(expr.slice(i));
    if (!m) throw new AsmFail(`can't read '${expr.slice(i)}'`);
    const w = m[1];
    if (/^[0-9$]/.test(w)) {
      const n = parseIntelNumber(w);
      if (n === null) throw new AsmFail(`not a number: ${w}`);
      toks.push({ k: 'num', v: n });
    } else if (/^MOD$/i.test(w)) toks.push({ k: 'op', v: '%' });
    else toks.push({ k: 'name', v: w });
    i += w.length;
  }
  return toks;
}

/**
 * Assemble `source` for one chip. Errors are collected (one per line) rather
 * than thrown, so the Code lens can mark them.
 */
export function assembleIntel(source: string, encode: IntelEncoder, opts: IntelAsmOptions): IntelAsmResult {
  const amask = 2 ** opts.addressBits - 1;
  const rows = source.split(/\r?\n/);
  const parsed = rows.map((r, n) => parseLine(r, n + 1));
  const symbols = new Map<string, number>();
  const errors: IntelAsmError[] = [];
  const errorLines = new Set<number>();
  const fail = (m: string): never => {
    throw new AsmFail(m);
  };

  const evaluate = (expr: string, pc: number, pass: 1 | 2): number => {
    const toks = tokenize(expr);
    let p = 0;
    const peek = () => toks[p];
    const primary = (): number => {
      const t = toks[p++];
      if (!t) fail(`expression ends too soon: ${expr}`);
      if (t.k === 'num') return t.v;
      if (t.k === 'op' && t.v === '(') {
        const v = sum();
        const c = toks[p++];
        if (!c || c.k !== 'op' || c.v !== ')') fail(`missing ) in ${expr}`);
        return v;
      }
      if (t.k === 'op' && t.v === '-') return -primary();
      if (t.k === 'op' && t.v === '+') return primary();
      if (t.k === 'name') {
        const u = t.v.toUpperCase();
        if (u === '$') return pc;
        if (u === 'HIGH') return (primary() >> 8) & 0xff;
        if (u === 'LOW') return primary() & 0xff;
        const v = symbols.get(u);
        if (v === undefined) {
          if (pass === 1) return 0;
          fail(`'${t.v}' is not defined`);
        }
        return v!;
      }
      return fail(`unexpected '${t.v}' in ${expr}`);
    };
    const product = (): number => {
      let v = primary();
      for (;;) {
        const t = peek();
        if (!t || t.k !== 'op' || !'*/%'.includes(t.v)) return v;
        p++;
        const r = primary();
        if (t.v === '*') v = v * r;
        else {
          if (r === 0) {
            if (pass === 1) return 0;
            fail('division by zero');
          }
          v = t.v === '/' ? Math.trunc(v / r) : v % r;
        }
      }
    };
    const sum = (): number => {
      let v = product();
      for (;;) {
        const t = peek();
        if (!t || t.k !== 'op' || (t.v !== '+' && t.v !== '-')) return v;
        p++;
        const r = product();
        v = t.v === '+' ? v + r : v - r;
      }
    };
    const v = sum();
    if (p < toks.length) fail(`unexpected '${(toks[p] as { v: unknown }).v}' in ${expr}`);
    return v;
  };

  const run = (pass: 1 | 2) => {
    let pc = 0;
    let start: number | null = null;
    const image: IntelAsmResult['image'] = [];
    const lines: IntelAsmResult['lines'] = [];
    const lineOf = new Map<number, number>();
    const listing: IntelAsmListing[] = [];
    let ended = false;
    for (const st of parsed) {
      if (ended) {
        listing.push({ line: st.line, addr: null, bytes: [], source: st.source });
        continue;
      }
      const at = pc;
      let bytes: number[] = [];
      try {
        const op = st.op;
        if (st.label && op !== 'EQU' && op !== 'SET') {
          const key = st.label.toUpperCase();
          if (pass === 1 && symbols.has(key)) fail(`'${st.label}' is defined twice`);
          symbols.set(key, pc);
        }
        if (!op) {
          // a label or a comment alone
        } else if (op === 'EQU' || op === 'SET') {
          if (!st.label) fail(`${op} needs a name`);
          const key = st.label!.toUpperCase();
          if (pass === 1 && op === 'EQU' && symbols.has(key)) fail(`'${st.label}' is defined twice`);
          symbols.set(key, evaluate(st.operands[0] ?? '', pc, pass));
        } else if (op === 'ORG') {
          pc = evaluate(st.operands[0] ?? '', pc, pass) & amask;
        } else if (op === 'END') {
          if (st.operands[0]) start = evaluate(st.operands[0], pc, pass) & amask;
          ended = true;
        } else if (op === 'DB') {
          for (const o of st.operands) {
            if (isString(o) && o.length !== 3) bytes.push(...stringBytes(o));
            else bytes.push(evaluate(o, pc, pass) & 0xff);
          }
        } else if (op === 'DW') {
          for (const o of st.operands) {
            const v = evaluate(o, pc, pass) & 0xffff;
            bytes.push(v & 0xff, v >> 8);
          }
        } else if (op === 'DS') {
          pc = (pc + evaluate(st.operands[0] ?? '0', pc, pass)) & amask;
        } else {
          const ctx: EncodeContext = { pc, pass, value: (e) => evaluate(e, pc, pass), fail };
          const b = encode(op, st.operands, ctx);
          if (!b) fail(`unknown instruction '${st.op}'`);
          bytes = b!;
        }
      } catch (e) {
        if (!(e instanceof AsmFail)) throw e;
        if (pass === 2 && !errorLines.has(st.line)) {
          errorLines.add(st.line);
          errors.push({ line: st.line, message: e.message });
        }
        // keep the layout: an instruction that failed still takes the bytes it would have taken
        if (st.op && !['EQU', 'SET', 'ORG', 'END', 'DS'].includes(st.op)) {
          try {
            const guess = encode(st.op, st.operands, { pc, pass: 1, value: () => 0, fail });
            if (guess) bytes = guess.map(() => 0);
          } catch {
            /* unknown: no bytes */
          }
        }
      }
      if (bytes.length) {
        lines.push({ line: st.line, addr: at });
        lineOf.set(at, st.line);
        bytes.forEach((v, i) => image.push({ addr: (at + i) & amask, value: v & 0xff }));
        pc = (pc + bytes.length) & amask;
      }
      listing.push({ line: st.line, addr: bytes.length || st.op === 'ORG' || st.op === 'DS' || st.label ? at : null, bytes, source: st.source });
    }
    return { image, start, lines, lineOf, listing };
  };

  run(1);
  const r = run(2);
  errors.sort((a, b) => a.line - b.line);
  return { ...r, symbols, errors };
}

/** Bytes as hex, '3E 41'. */
export function hexBytes(bytes: readonly number[]): string {
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

/** A number in hex with a trailing H, as Intel wrote it ('0FFH', '3CH'). */
export function intelHex(v: number, digits = 2): string {
  const s = v.toString(16).toUpperCase().padStart(digits, '0');
  return (/^[A-F]/.test(s) ? '0' : '') + s + 'H';
}
