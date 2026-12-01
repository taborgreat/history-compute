/**
 * A two-pass assembler for the System/360 subset in s360.ts, written for the
 * Bench, in the notation of IBM's Basic Assembler Language: a label in column
 * 1, the operation, the operands, then remarks; '*' in column 1 for a comment.
 *
 *   START, USING, DROP, EQU, DC, DS, CCW, END; literals are not supported.
 *   Operands: registers and masks as numbers; addresses as D(X,B), D(,B),
 *   D(B) or a symbol (made into base and displacement from the USING);
 *   SS lengths explicit, D1(L,B1) or S1(L), or the first operand's length.
 *   Self-defining terms: 12, X'C1', C'A', B'1010'; '*' is this location.
 *   DC types C, X, F, H, A (with lengths CL80, XL2 and duplication 3F), DS
 *   the same with no value (0D aligns to a doubleword).
 *   Extended mnemonics: B, BR, BE, BNE, BH, BL, BZ, BNZ, BO, NOP, NOPR.
 *
 * The listing is as Assembler F printed it: location, object code, the
 * addresses of the operands, the statement, the source.
 */
import { ebcdicByte } from '../../../codes/ebcdic';
import { instLength, op360, type Format } from './s360';

export interface AsmLine {
  stmt: number;
  source: string;
  loc: number | null;
  bytes: number[];
  addr1?: number;
  addr2?: number;
  error?: string;
}

export interface Assembly {
  ok: boolean;
  origin: number;
  entry: number;
  /** The image, from `origin`. */
  bytes: number[];
  lines: AsmLine[];
  symbols: Map<string, Sym>;
  errors: { stmt: number; message: string }[];
  /** Address → statement, for following the program as it runs. */
  stmtAt: Map<number, number>;
}

interface Sym {
  value: number;
  length: number;
  reloc: boolean;
}

const EXTENDED: Record<string, [string, number]> = {
  B: ['BC', 15],
  BE: ['BC', 8],
  BZ: ['BC', 8],
  BNE: ['BC', 7],
  BNZ: ['BC', 7],
  BH: ['BC', 2],
  BP: ['BC', 2],
  BL: ['BC', 4],
  BM: ['BC', 4],
  BO: ['BC', 1],
  NOP: ['BC', 0],
  BR: ['BCR', 15],
  NOPR: ['BCR', 0],
};

class AsmError extends Error {}

/** Split an operand field at top-level commas (outside quotes and parentheses). */
function splitOperands(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") q = !q;
    if (!q && ch === '(') depth++;
    if (!q && ch === ')') depth--;
    if (!q && depth === 0 && ch === ',') {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur || s.endsWith(',')) out.push(cur);
  return out;
}

/** The operand field: from the operation to the first blank outside quotes. */
function operandField(rest: string): string {
  let q = false;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === "'") q = !q;
    if (ch === ' ' && !q) return rest.slice(0, i);
  }
  return rest;
}

function charBytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.replace(/''/g, "'")) {
    const b = ebcdicByte(ch);
    if (b === null) throw new AsmError(`NO EBCDIC FOR ${ch}`);
    out.push(b);
  }
  return out;
}

export function assemble360(source: string): Assembly {
  const lines: AsmLine[] = [];
  const symbols = new Map<string, Sym>();
  const errors: { stmt: number; message: string }[] = [];
  const parsed = source.split(/\r?\n/).map((raw, i) => {
    const stmt = i + 1;
    if (!raw.trim() || raw.startsWith('*')) return { stmt, raw, label: '', op: '', ops: '' };
    const label = raw[0] !== ' ' ? raw.split(/\s+/)[0] : '';
    const rest = raw.slice(label.length).trimStart();
    const op = rest.split(/\s+/)[0] ?? '';
    const ops = operandField(rest.slice(op.length).trimStart());
    return { stmt, raw, label, op: op.toUpperCase(), ops };
  });

  let origin = 0;
  let entry: number | null = null;
  let using: { base: number; reg: number } | null = null;

  // --- expressions ---------------------------------------------------------------------------------
  let loc = 0;
  const term = (t: string, pass: number): { v: number; r: number } => {
    if (t === '*') return { v: loc, r: 1 };
    if (/^\d+$/.test(t)) return { v: Number(t), r: 0 };
    let m = /^X'([0-9A-F]+)'$/i.exec(t);
    if (m) return { v: parseInt(m[1], 16), r: 0 };
    m = /^B'([01]+)'$/.exec(t);
    if (m) return { v: parseInt(m[1], 2), r: 0 };
    m = /^C'(.+)'$/.exec(t);
    if (m) return { v: charBytes(m[1]).reduce((a, b) => a * 256 + b, 0), r: 0 };
    if (/^[A-Z@#$][A-Z0-9@#$]*$/i.test(t)) {
      const s = symbols.get(t.toUpperCase());
      if (!s) {
        if (pass === 1) return { v: 0, r: 1 };
        throw new AsmError(`UNDEFINED SYMBOL ${t}`);
      }
      return { v: s.value, r: s.reloc ? 1 : 0 };
    }
    throw new AsmError(`BAD TERM ${t}`);
  };
  const expr = (e: string, pass: number): { v: number; reloc: boolean } => {
    const parts = e.match(/[+-]?[^+-]+/g);
    if (!parts) throw new AsmError(`BAD EXPRESSION ${e}`);
    let v = 0;
    let r = 0;
    for (const p of parts) {
      const neg = p.startsWith('-');
      const t = term(p.replace(/^[+-]/, ''), pass);
      v += neg ? -t.v : t.v;
      r += neg ? -t.r : t.r;
    }
    return { v, reloc: r !== 0 };
  };
  /** An address operand: explicit D(X,B) / D(,B) / D(B), or implicit through the USING. */
  const address = (s: string, pass: number, kind: 'RX' | 'SS1' | 'S'): { d: number; b: number; x: number; l: number | null; value: number } => {
    const m = /^(.*?)\(([^()]*)\)$/.exec(s);
    let ex = s;
    let inner: string[] | null = null;
    if (m && !/'$/.test(s)) {
      ex = m[1];
      inner = m[2].split(',');
    }
    const e = expr(ex || '0', pass);
    let x = 0;
    let b = -1;
    let l: number | null = null;
    if (inner) {
      if (kind === 'RX') {
        if (inner.length === 1) x = expr(inner[0], pass).v;
        else {
          x = inner[0] ? expr(inner[0], pass).v : 0;
          b = expr(inner[1], pass).v;
        }
      } else if (kind === 'SS1') {
        l = expr(inner[0], pass).v;
        if (inner.length > 1) b = expr(inner[1], pass).v;
      } else b = expr(inner[0], pass).v;
    }
    if (b >= 0) {
      if (e.v < 0 || e.v > 4095) throw new AsmError(`DISPLACEMENT ${e.v} OUT OF RANGE`);
      return { d: e.v, b, x, l, value: e.v };
    }
    if (!e.reloc && e.v >= 0 && e.v < 4096) return { d: e.v, b: 0, x, l, value: e.v };
    if (!using) {
      if (pass === 1) return { d: 0, b: 0, x, l, value: e.v };
      throw new AsmError('NO USING: CANNOT MAKE A BASE AND DISPLACEMENT');
    }
    const d = e.v - using.base;
    if (d < 0 || d > 4095) {
      if (pass === 1) return { d: 0, b: using.reg, x, l, value: e.v };
      throw new AsmError(`ADDRESSABILITY: ${s} IS ${d} BYTES FROM THE BASE`);
    }
    return { d, b: using.reg, x, l, value: e.v };
  };

  // --- DC / DS --------------------------------------------------------------------------------------
  const dcItem = (spec: string, pass: number, isDs: boolean): { bytes: number[]; align: number; length: number } => {
    const m = /^(\d*)([CXFHAD])(?:L(\d+))?(?:'(.*)'|\((.*)\))?$/s.exec(spec);
    if (!m) throw new AsmError(`BAD CONSTANT ${spec}`);
    const dup = m[1] === '' ? 1 : Number(m[1]);
    const type = m[2];
    const len = m[3] ? Number(m[3]) : null;
    const val = m[4];
    const paren = m[5];
    const align = len !== null ? 1 : type === 'F' || type === 'A' ? 4 : type === 'H' ? 2 : type === 'D' ? 8 : 1;
    let one: number[];
    switch (type) {
      case 'C': {
        const chars = val !== undefined ? charBytes(val) : [];
        const n = len ?? (chars.length || 1);
        one = Array.from({ length: n }, (_, i) => chars[i] ?? 0x40);
        break;
      }
      case 'X': {
        const hex = (val ?? '').replace(/\s/g, '');
        const raw = hex.length % 2 ? '0' + hex : hex;
        const b = raw.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
        const n = len ?? (b.length || 1);
        one = b.length >= n ? b.slice(b.length - n) : [...Array(n - b.length).fill(0), ...b];
        break;
      }
      case 'F':
      case 'H': {
        const n = len ?? (type === 'F' ? 4 : 2);
        const v = val !== undefined ? Number(val) : 0;
        one = Array.from({ length: n }, (_, i) => (v >> (8 * (n - 1 - i))) & 0xff);
        break;
      }
      case 'A': {
        const n = len ?? 4;
        const v = paren !== undefined ? expr(paren, pass).v : 0;
        one = Array.from({ length: n }, (_, i) => (v >>> (8 * (n - 1 - i))) & 0xff);
        break;
      }
      default: {
        const n = len ?? 8;
        one = Array(n).fill(0);
      }
    }
    const bytes: number[] = [];
    for (let k = 0; k < dup; k++) bytes.push(...(isDs ? one.map(() => 0) : one));
    return { bytes, align, length: one.length };
  };

  // --- the two passes ---------------------------------------------------------------------------------
  const sizeOf = (p: (typeof parsed)[number], pass: number): { size: number; align: number } => {
    const o = op360(p.op) ?? (EXTENDED[p.op] ? op360(EXTENDED[p.op][0]) : undefined);
    if (o) return { size: instLength(o.code), align: 2 };
    if (p.op === 'DC' || p.op === 'DS') {
      let size = 0;
      let align = 1;
      for (const it of splitOperands(p.ops)) {
        const r = dcItem(it, pass, p.op === 'DS');
        if (!size) align = r.align;
        size = Math.ceil(size / r.align) * r.align + r.bytes.length;
      }
      return { size, align };
    }
    if (p.op === 'CCW') return { size: 8, align: 8 };
    return { size: 0, align: 1 };
  };

  for (const pass of [1, 2]) {
    loc = 0;
    using = null;
    for (const p of parsed) {
      const line: AsmLine | undefined = pass === 2 ? { stmt: p.stmt, source: p.raw, loc: null, bytes: [] } : undefined;
      if (line) lines.push(line);
      if (!p.op) continue;
      try {
        if (p.op === 'START') {
          origin = p.ops ? expr(p.ops, pass).v : 0;
          loc = origin;
          if (p.label) symbols.set(p.label.toUpperCase(), { value: loc, length: 1, reloc: true });
          if (line) line.loc = loc;
          continue;
        }
        if (p.op === 'EQU') {
          const e = expr(p.ops, pass);
          symbols.set(p.label.toUpperCase(), { value: e.v, length: 1, reloc: e.reloc });
          if (line) line.addr1 = e.v;
          continue;
        }
        if (p.op === 'USING') {
          const [b, r] = splitOperands(p.ops);
          using = { base: expr(b, pass).v, reg: expr(r, pass).v };
          continue;
        }
        if (p.op === 'DROP') {
          using = null;
          continue;
        }
        if (p.op === 'END') {
          if (p.ops) entry = expr(p.ops, pass).v;
          continue;
        }
        const { size, align } = sizeOf(p, pass);
        loc = Math.ceil(loc / align) * align;
        if (p.label) {
          let length = size;
          if (p.op === 'DC' || p.op === 'DS') length = dcItem(splitOperands(p.ops)[0], 1, true).length;
          if (pass === 1) symbols.set(p.label.toUpperCase(), { value: loc, length, reloc: true });
        }
        if (line) line.loc = loc;
        if (pass === 2 && line) line.bytes = encode(p, loc);
        loc += size;
      } catch (e) {
        if (!(e instanceof AsmError)) throw e;
        if (pass === 2 && line) {
          line.error = e.message;
          errors.push({ stmt: p.stmt, message: e.message });
        }
      }
    }
  }

  function encode(p: (typeof parsed)[number], at: number): number[] {
    if (p.op === 'DC' || p.op === 'DS') {
      const out: number[] = [];
      for (const it of splitOperands(p.ops)) {
        const r = dcItem(it, 2, p.op === 'DS');
        while ((at + out.length) % r.align) out.push(0);
        out.push(...r.bytes);
      }
      return out;
    }
    if (p.op === 'CCW') {
      const [c, a, f, n] = splitOperands(p.ops).map((x) => expr(x, 2).v);
      return [c & 0xff, (a >> 16) & 0xff, (a >> 8) & 0xff, a & 0xff, f & 0xff, 0, (n >> 8) & 0xff, n & 0xff];
    }
    let name = p.op;
    let ops = splitOperands(p.ops);
    const ext = EXTENDED[name];
    if (ext) {
      name = ext[0];
      ops = [String(ext[1]), ...ops];
    }
    const o = op360(name);
    if (!o) throw new AsmError(`UNKNOWN OPERATION ${p.op}`);
    const fmt: Format = o.format;
    const reg = (s: string | undefined) => {
      if (s === undefined) throw new AsmError('AN OPERAND IS MISSING');
      const v = expr(s, 2).v;
      if (v < 0 || v > 15) throw new AsmError(`REGISTER ${s} MUST BE 0 TO 15`);
      return v;
    };
    const db = (d: number, b: number) => [((b & 15) << 4) | ((d >> 8) & 15), d & 0xff];
    const line = lines[lines.length - 1];
    switch (fmt) {
      case 'RR':
        return [o.code, (reg(ops[0]) << 4) | reg(ops[1])];
      case 'RX': {
        const a = address(ops[1] ?? '', 2, 'RX');
        line.addr2 = a.value;
        return [o.code, (reg(ops[0]) << 4) | a.x, ...db(a.d, a.b)];
      }
      case 'RS': {
        if (ops.length === 2) {
          const a = address(ops[1], 2, 'S');
          return [o.code, reg(ops[0]) << 4, ...db(a.d, a.b)];
        }
        const a = address(ops[2] ?? '', 2, 'S');
        line.addr2 = a.value;
        return [o.code, (reg(ops[0]) << 4) | reg(ops[1]), ...db(a.d, a.b)];
      }
      case 'SI': {
        const a = address(ops[0] ?? '', 2, 'S');
        line.addr1 = a.value;
        const i2 = ops[1] !== undefined ? expr(ops[1], 2).v & 0xff : 0;
        return [o.code, i2, ...db(a.d, a.b)];
      }
      case 'SS': {
        const a1 = address(ops[0] ?? '', 2, 'SS1');
        const a2 = address(ops[1] ?? '', 2, 'S');
        line.addr1 = a1.value;
        line.addr2 = a2.value;
        let L = a1.l;
        if (L === null) {
          const sym = symbols.get((ops[0] ?? '').toUpperCase());
          if (!sym) throw new AsmError('AN SS LENGTH IS NEEDED');
          L = sym.length;
        }
        if (L < 1 || L > 256) throw new AsmError(`LENGTH ${L} MUST BE 1 TO 256`);
        return [o.code, L - 1, ...db(a1.d, a1.b), ...db(a2.d, a2.b)];
      }
    }
  }

  // the image
  let end = origin;
  for (const l of lines) if (l.loc !== null && l.bytes.length) end = Math.max(end, l.loc + l.bytes.length);
  const bytes = new Array<number>(end - origin).fill(0);
  const stmtAt = new Map<number, number>();
  for (const l of lines)
    if (l.loc !== null && l.bytes.length) {
      l.bytes.forEach((b, i) => (bytes[l.loc! - origin + i] = b));
      stmtAt.set(l.loc, l.stmt);
    }
  return { ok: errors.length === 0, origin, entry: entry ?? origin, bytes, lines, symbols, errors, stmtAt };
}

/** A listing line as Assembler F printed it: LOC, OBJECT CODE, ADDR1, ADDR2, STMT, SOURCE. */
export function listingLine(l: AsmLine): string {
  const h = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
  const loc = l.loc !== null && (l.bytes.length || /\bSTART\b/.test(l.source)) ? h(l.loc, 6) : '      ';
  const obj = l.bytes
    .slice(0, 8)
    .map((b) => h(b, 2))
    .join('')
    .replace(/^(.{4})(.{4})?(.{4})?(.*)$/, (_, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' '));
  const a1 = l.addr1 !== undefined ? h(l.addr1 & 0xffffff, 5) : '     ';
  const a2 = l.addr2 !== undefined ? h(l.addr2 & 0xffffff, 5) : '     ';
  return `${loc} ${obj.padEnd(14)} ${a1} ${a2} ${String(l.stmt).padStart(4)}  ${l.source}`;
}
