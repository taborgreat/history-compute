/**
 * A subset of C (1973–79, Kernighan and Ritchie's), lexed and parsed into a
 * tree. What it takes:
 *
 *   int and char, pointers (one or more *), one-dimensional arrays, string
 *   and character constants, globals and locals with initializers;
 *   functions (K&R `f(a, b) int a; char *b; {…}` or `int f(int a)`),
 *   recursion; if/else, while, do/while, for, break, continue, return,
 *   switch/case/default; every operator but the comma operator and the
 *   cast (= += -= *= /= %= &= |= ^= <<= >>=, ?:, || &&, | ^ &, == !=,
 *   < > <= >=, << >>, + -, * / %, unary - ! ~ * & ++ --, sizeof, calls,
 *   [ ]); #define of a name as a constant, #include ignored.
 * Not here: struct, union, typedef, float, long as a size of its own, goto,
 * casts, function pointers, multi-dimensional arrays, the old =+ forms.
 */

export interface CType {
  base: 'int' | 'char';
  /** Levels of pointer. */
  ptr: number;
  /** An array of this many elements (of base with ptr levels). */
  array?: number;
}

export type Expr =
  | { k: 'num'; v: number; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'name'; name: string; line: number }
  | { k: 'unary'; op: string; e: Expr; line: number }
  | { k: 'post'; op: '++' | '--'; e: Expr; line: number }
  | { k: 'bin'; op: string; a: Expr; b: Expr; line: number }
  | { k: 'assign'; op: string; a: Expr; b: Expr; line: number }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; line: number }
  | { k: 'call'; name: string; args: Expr[]; line: number }
  | { k: 'index'; a: Expr; i: Expr; line: number }
  | { k: 'sizeof'; t: CType; line: number };

export type Stmt =
  | { k: 'expr'; e: Expr | null; line: number }
  | { k: 'decl'; vars: VarDecl[]; line: number }
  | { k: 'block'; body: Stmt[]; line: number }
  | { k: 'if'; c: Expr; a: Stmt; b: Stmt | null; line: number }
  | { k: 'while'; c: Expr; body: Stmt; line: number }
  | { k: 'do'; c: Expr; body: Stmt; line: number }
  | { k: 'for'; init: Expr | null; c: Expr | null; step: Expr | null; body: Stmt; line: number }
  | { k: 'return'; e: Expr | null; line: number }
  | { k: 'break'; line: number }
  | { k: 'continue'; line: number }
  | { k: 'switch'; e: Expr; body: Stmt; line: number }
  | { k: 'case'; v: number; line: number }
  | { k: 'default'; line: number };

export interface VarDecl {
  name: string;
  t: CType;
  init: Expr | Expr[] | null;
  line: number;
}

export interface FuncDecl {
  name: string;
  ret: CType;
  params: { name: string; t: CType }[];
  body: Stmt;
  line: number;
}

export interface CTree {
  globals: VarDecl[];
  funcs: FuncDecl[];
}

export class CError extends Error {
  constructor(
    readonly line: number,
    msg: string,
  ) {
    super(msg);
  }
}

type Tok = { t: 'id' | 'num' | 'str' | 'chr' | 'op' | 'eof'; v: string; n?: number; line: number };

const KEYWORDS = new Set(['int', 'char', 'if', 'else', 'while', 'for', 'do', 'return', 'break', 'continue', 'sizeof', 'switch', 'case', 'default', 'extern', 'static', 'register', 'auto', 'unsigned', 'long', 'short']);
const OPS = ['<<=', '>>=', '...', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '(', ')', '[', ']', '{', '}', '.'];

function unescape(s: string, line: number): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const d = s[++i];
    if (d === undefined) throw new CError(line, 'Bad escape');
    if (d === 'n') out += '\n';
    else if (d === 't') out += '\t';
    else if (d === 'b') out += '\b';
    else if (d === 'r') out += '\r';
    else if (d === 'f') out += '\f';
    else if (/[0-7]/.test(d)) {
      let o = d;
      while (o.length < 3 && /[0-7]/.test(s[i + 1] ?? '')) o += s[++i];
      out += String.fromCharCode(parseInt(o, 8) & 0xff);
    } else out += d;
  }
  return out;
}

/** The preprocessor's part: #define NAME text (replaced as whole words), #include and other lines dropped. */
export function preprocess(src: string): string {
  const defs = new Map<string, string>();
  const out: string[] = [];
  for (const line of src.split('\n')) {
    const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
    if (m) {
      if (m[1] === 'define') {
        const d = /^(\w+)\s*(.*)$/.exec(m[2]);
        if (d) defs.set(d[1], d[2].replace(/\/\*.*?\*\//g, '').trim());
      }
      out.push('');
      continue;
    }
    out.push(defs.size ? line.replace(/[A-Za-z_]\w*/g, (w) => defs.get(w) ?? w) : line);
  }
  return out.join('\n');
}

export function lex(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const j = src.indexOf('*/', i + 2);
      if (j < 0) throw new CError(line, 'Unterminated comment');
      for (const ch of src.slice(i, j)) if (ch === '\n') line++;
      i = j + 2;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      toks.push({ t: 'id', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXlL]/.test(src[j])) j++;
      let text = src.slice(i, j).replace(/[lL]$/, '');
      let v: number;
      if (/^0[xX]/.test(text)) v = parseInt(text.slice(2), 16);
      else if (text.length > 1 && text.startsWith('0')) v = parseInt(text, 8);
      else v = parseInt(text, 10);
      if (Number.isNaN(v)) throw new CError(line, `Bad number ${text}`);
      toks.push({ t: 'num', v: text, n: v, line });
      i = j;
      text = '';
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\n') throw new CError(line, c === '"' ? 'Nonterminated string' : 'Bad character constant');
        j += src[j] === '\\' ? 2 : 1;
      }
      if (j >= n) throw new CError(line, 'Nonterminated string');
      const body = unescape(src.slice(i + 1, j), line);
      if (c === '"') toks.push({ t: 'str', v: body, line });
      else {
        if (!body.length) throw new CError(line, 'Bad character constant');
        toks.push({ t: 'chr', v: body, n: body.charCodeAt(0), line });
      }
      i = j + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new CError(line, `Unknown character ${JSON.stringify(c)}`);
    toks.push({ t: 'op', v: op, line });
    i += op.length;
  }
  toks.push({ t: 'eof', v: '', line });
  return toks;
}

/** Bytes of a type on a machine with `word`-byte ints and pointers. */
export function sizeOf(t: CType, word: number): number {
  const one = t.ptr > 0 ? word : t.base === 'char' ? 1 : word;
  return t.array !== undefined ? one * t.array : one;
}

export class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(o = 0): Tok {
    return this.toks[Math.min(this.i + o, this.toks.length - 1)];
  }
  private next(): Tok {
    return this.toks[this.i++];
  }
  private is(v: string): boolean {
    const t = this.peek();
    return (t.t === 'op' || t.t === 'id') && t.v === v;
  }
  private eat(v: string): boolean {
    if (this.is(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  private expect(v: string): void {
    if (!this.eat(v)) throw new CError(this.peek().line, this.peek().t === 'eof' ? 'Unexpected end of file' : `Syntax error: expected ${v}`);
  }
  private isType(): boolean {
    const t = this.peek();
    return t.t === 'id' && ['int', 'char', 'extern', 'static', 'register', 'auto', 'unsigned', 'long', 'short'].includes(t.v);
  }
  /** Storage classes and the base type ('int' when only a class or nothing is written). */
  private baseType(): 'int' | 'char' {
    let base: 'int' | 'char' = 'int';
    while (this.isType()) {
      const v = this.next().v;
      if (v === 'char') base = 'char';
    }
    return base;
  }
  private ident(): Tok {
    const t = this.next();
    if (t.t !== 'id' || KEYWORDS.has(t.v)) throw new CError(t.line, 'Syntax error: a name was expected');
    return t;
  }
  /** One declarator: *s, a[10], name. */
  private declarator(base: 'int' | 'char'): { name: string; t: CType; line: number } {
    let ptr = 0;
    while (this.eat('*')) ptr++;
    const nm = this.ident();
    const t: CType = { base, ptr };
    if (this.eat('[')) {
      if (this.is(']')) t.array = -1;
      else {
        const n = this.constExpr();
        t.array = n;
      }
      this.expect(']');
    }
    return { name: nm.v, t, line: nm.line };
  }
  private constExpr(): number {
    const e = this.expr();
    const v = constValue(e);
    if (v === null) throw new CError(e.line, 'Constant required');
    return v;
  }

  program(): CTree {
    const globals: VarDecl[] = [];
    const funcs: FuncDecl[] = [];
    while (this.peek().t !== 'eof') {
      const line = this.peek().line;
      const base = this.isType() ? this.baseType() : 'int';
      // a function: name ( …
      let ptr = 0;
      const save = this.i;
      while (this.eat('*')) ptr++;
      const nm = this.peek();
      if (nm.t === 'id' && this.peek(1).v === '(') {
        this.i++;
        funcs.push(this.func(nm.v, { base, ptr }, line));
        continue;
      }
      this.i = save;
      for (;;) {
        const d = this.declarator(base);
        let init: Expr | Expr[] | null = null;
        if (this.eat('=')) init = this.initializer();
        globals.push({ name: d.name, t: d.t, init, line: d.line });
        if (this.eat(',')) continue;
        this.expect(';');
        break;
      }
    }
    return { globals, funcs };
  }

  private initializer(): Expr | Expr[] {
    if (this.eat('{')) {
      const list: Expr[] = [];
      while (!this.is('}')) {
        list.push(this.assign());
        if (!this.eat(',')) break;
      }
      this.expect('}');
      return list;
    }
    return this.assign();
  }

  private func(name: string, ret: CType, line: number): FuncDecl {
    this.expect('(');
    const params: { name: string; t: CType }[] = [];
    if (!this.is(')')) {
      for (;;) {
        if (this.isType()) {
          const base = this.baseType();
          const d = this.declarator(base);
          params.push({ name: d.name, t: d.t.array !== undefined ? { base: d.t.base, ptr: d.t.ptr + 1 } : d.t });
        } else {
          const nm = this.ident();
          params.push({ name: nm.v, t: { base: 'int', ptr: 0 } });
        }
        if (!this.eat(',')) break;
      }
    }
    this.expect(')');
    // K&R: the parameters' types between ) and {
    while (this.isType()) {
      const base = this.baseType();
      for (;;) {
        const d = this.declarator(base);
        const p = params.find((q) => q.name === d.name);
        if (!p) throw new CError(d.line, `${d.name} is not a parameter`);
        p.t = d.t.array !== undefined ? { base: d.t.base, ptr: d.t.ptr + 1 } : d.t;
        if (!this.eat(',')) break;
      }
      this.expect(';');
    }
    if (!this.is('{')) throw new CError(this.peek().line, 'Syntax error: { expected');
    const body = this.statement();
    return { name, ret, params, body, line };
  }

  statement(): Stmt {
    const t = this.peek();
    const line = t.line;
    if (this.eat('{')) {
      const body: Stmt[] = [];
      while (!this.is('}')) {
        if (this.peek().t === 'eof') throw new CError(this.peek().line, 'Unexpected end of file');
        body.push(this.statement());
      }
      this.expect('}');
      return { k: 'block', body, line };
    }
    if (this.isType()) {
      const base = this.baseType();
      const vars: VarDecl[] = [];
      for (;;) {
        const d = this.declarator(base);
        let init: Expr | Expr[] | null = null;
        if (this.eat('=')) init = this.initializer();
        vars.push({ name: d.name, t: d.t, init, line: d.line });
        if (this.eat(',')) continue;
        this.expect(';');
        break;
      }
      return { k: 'decl', vars, line };
    }
    if (this.eat('if')) {
      this.expect('(');
      const c = this.expr();
      this.expect(')');
      const a = this.statement();
      const b = this.eat('else') ? this.statement() : null;
      return { k: 'if', c, a, b, line };
    }
    if (this.eat('while')) {
      this.expect('(');
      const c = this.expr();
      this.expect(')');
      return { k: 'while', c, body: this.statement(), line };
    }
    if (this.eat('do')) {
      const body = this.statement();
      this.expect('while');
      this.expect('(');
      const c = this.expr();
      this.expect(')');
      this.expect(';');
      return { k: 'do', c, body, line };
    }
    if (this.eat('for')) {
      this.expect('(');
      const init = this.is(';') ? null : this.expr();
      this.expect(';');
      const c = this.is(';') ? null : this.expr();
      this.expect(';');
      const step = this.is(')') ? null : this.expr();
      this.expect(')');
      return { k: 'for', init, c, step, body: this.statement(), line };
    }
    if (this.eat('return')) {
      const e = this.is(';') ? null : this.expr();
      this.expect(';');
      return { k: 'return', e, line };
    }
    if (this.eat('break')) {
      this.expect(';');
      return { k: 'break', line };
    }
    if (this.eat('continue')) {
      this.expect(';');
      return { k: 'continue', line };
    }
    if (this.eat('switch')) {
      this.expect('(');
      const e = this.expr();
      this.expect(')');
      return { k: 'switch', e, body: this.statement(), line };
    }
    if (this.eat('case')) {
      const v = this.constExpr();
      this.expect(':');
      return { k: 'case', v, line };
    }
    if (this.eat('default')) {
      this.expect(':');
      return { k: 'default', line };
    }
    if (this.eat(';')) return { k: 'expr', e: null, line };
    const e = this.expr();
    this.expect(';');
    return { k: 'expr', e, line };
  }

  expr(): Expr {
    return this.assign();
  }

  private assign(): Expr {
    const a = this.cond();
    const t = this.peek();
    if (t.t === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(t.v)) {
      this.i++;
      const b = this.assign();
      return { k: 'assign', op: t.v, a, b, line: t.line };
    }
    return a;
  }

  private cond(): Expr {
    const c = this.binary(0);
    if (this.is('?')) {
      const line = this.next().line;
      const a = this.expr();
      this.expect(':');
      const b = this.cond();
      return { k: 'cond', c, a, b, line };
    }
    return c;
  }

  private static readonly PREC: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];

  private binary(level: number): Expr {
    if (level >= Parser.PREC.length) return this.unary();
    let a = this.binary(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.t !== 'op' || !Parser.PREC[level].includes(t.v)) return a;
      this.i++;
      const b = this.binary(level + 1);
      a = { k: 'bin', op: t.v, a, b, line: t.line };
    }
  }

  private unary(): Expr {
    const t = this.peek();
    if (t.t === 'op' && ['-', '!', '~', '*', '&', '++', '--', '+'].includes(t.v)) {
      this.i++;
      const e = this.unary();
      if (t.v === '+') return e;
      return { k: 'unary', op: t.v, e, line: t.line };
    }
    if (t.t === 'id' && t.v === 'sizeof') {
      this.i++;
      if (this.is('(') && this.peek(1).t === 'id' && ['int', 'char'].includes(this.peek(1).v)) {
        this.i++;
        const base = this.baseType();
        let ptr = 0;
        while (this.eat('*')) ptr++;
        this.expect(')');
        return { k: 'sizeof', t: { base, ptr }, line: t.line };
      }
      const e = this.unary();
      return { k: 'unary', op: 'sizeof', e, line: t.line };
    }
    return this.postfix();
  }

  private postfix(): Expr {
    let e = this.primary();
    for (;;) {
      const t = this.peek();
      if (this.eat('[')) {
        const i = this.expr();
        this.expect(']');
        e = { k: 'index', a: e, i, line: t.line };
      } else if (t.t === 'op' && (t.v === '++' || t.v === '--')) {
        this.i++;
        e = { k: 'post', op: t.v, e, line: t.line };
      } else return e;
    }
  }

  private primary(): Expr {
    const t = this.next();
    if (t.t === 'num' || t.t === 'chr') return { k: 'num', v: t.n!, line: t.line };
    if (t.t === 'str') {
      let v = t.v;
      // adjacent strings join
      while (this.peek().t === 'str') v += this.next().v;
      return { k: 'str', v, line: t.line };
    }
    if (t.t === 'id' && !KEYWORDS.has(t.v)) {
      if (this.eat('(')) {
        const args: Expr[] = [];
        if (!this.is(')')) {
          for (;;) {
            args.push(this.assign());
            if (!this.eat(',')) break;
          }
        }
        this.expect(')');
        return { k: 'call', name: t.v, args, line: t.line };
      }
      return { k: 'name', name: t.v, line: t.line };
    }
    if (t.t === 'op' && t.v === '(') {
      const e = this.expr();
      this.expect(')');
      return e;
    }
    throw new CError(t.line, t.t === 'eof' ? 'Unexpected end of file' : 'Expression syntax');
  }
}

/** The value of a constant expression, or null. */
export function constValue(e: Expr): number | null {
  if (e.k === 'num') return e.v;
  if (e.k === 'unary') {
    const v = constValue(e.e);
    if (v === null) return null;
    if (e.op === '-') return -v;
    if (e.op === '~') return ~v;
    if (e.op === '!') return v ? 0 : 1;
    return null;
  }
  if (e.k === 'bin') {
    const a = constValue(e.a);
    const b = constValue(e.b);
    if (a === null || b === null) return null;
    switch (e.op) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '/':
        return b ? Math.trunc(a / b) : null;
      case '%':
        return b ? a % b : null;
      case '<<':
        return a << b;
      case '>>':
        return a >> b;
      case '&':
        return a & b;
      case '|':
        return a | b;
      case '^':
        return a ^ b;
    }
  }
  return null;
}

export function parseC(src: string): CTree {
  return new Parser(lex(preprocess(src))).program();
}
