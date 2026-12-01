/**
 * Code for the C subset: the tree (parse.ts) becomes instructions for a
 * small stack machine (vm.ts), written out as an assembly listing (what cc
 * -S would leave) and assembled back into an object: code, data and the
 * library functions it calls. The real cc made PDP-11 instructions; this
 * one makes the stack machine's, and the Code lens says so.
 *
 *   _main:
 *   	enter	2 0          frame of 2 bytes, 0 parameters
 *   	laddr	-2           the address of a local
 *   	push	0
 *   	store	2            int-sized store; leaves the value
 *   	pop
 *   	callb	printf 2     a library function, with 2 arguments
 *   	ret
 *   .data
 *   L1:	.byte	104,105,10,0
 */
import { CError, constValue, parseC, sizeOf, type CType, type Expr, type FuncDecl, type CTree as CProgram, type Stmt, type VarDecl } from './parse';

/** One instruction: its name and operands (numbers, or symbols until assembled). */
export type Op = [string, ...(number | string)[]];

export interface CObject {
  /** Bytes in an int and a pointer: 2 on the PDP-11, 4 on the VAX. */
  word: 2 | 4;
  code: Op[];
  /** The source line of each instruction. */
  lines: number[];
  funcs: { name: string; entry: number }[];
  /** Initial bytes of the data segment, from `dataBase`. */
  data: number[];
  dataBase: number;
  /** Bytes of zeroed data after it. */
  bss: number;
  /** Library functions it calls. */
  calls: string[];
  /** The source file's name, for the Code lens. */
  source?: string;
}

/** Where data starts in the C machine's memory (the low addresses are left alone, as page 0 was). */
export const DATA_BASE = 0o1000;

interface Sym {
  name: string;
  t: CType;
  global: boolean;
  /** Global: its label; local: its offset from the frame pointer. */
  label?: string;
  off?: number;
}

const isPtr = (t: CType) => t.ptr > 0 || t.array !== undefined;
const deref = (t: CType): CType => (t.array !== undefined ? { base: t.base, ptr: t.ptr } : { base: t.base, ptr: t.ptr - 1 });
const INT: CType = { base: 'int', ptr: 0 };

/** Generate the listing for a program (its source, or the tree c0 made). Throws CError (line: message). */
export function generate(src: string | CProgram, word: 2 | 4, known: (name: string) => boolean): string {
  const prog = typeof src === 'string' ? parseC(src) : src;
  const out: string[] = ['.text'];
  const dataOut: string[] = ['.data'];
  const globals = new Map<string, Sym>();
  const funcs = new Map<string, FuncDecl>();
  for (const f of prog.funcs) funcs.set(f.name, f);
  let labelN = 0;
  const label = () => `L${++labelN}`;
  const strings = new Map<string, string>();
  const strLabel = (s: string): string => {
    let l = strings.get(s);
    if (!l) {
      l = label();
      strings.set(s, l);
      dataOut.push(`${l}:\t.byte\t${[...s].map((c) => c.charCodeAt(0) & 0xff).concat(0).join(',')}`);
    }
    return l;
  };
  const sz = (t: CType) => sizeOf(t, word);
  const elem = (t: CType) => sz(deref(t));

  for (const g of prog.globals) {
    const l = `_${g.name}`;
    globals.set(g.name, { name: g.name, t: g.t, global: true, label: l });
    dataOut.push(dataFor(g, l));
  }

  function dataFor(g: VarDecl, l: string): string {
    const t = g.t;
    if (t.array !== undefined) {
      if (typeof g.init === 'object' && g.init && !Array.isArray(g.init) && g.init.k === 'str' && t.base === 'char' && t.ptr === 0) {
        const bytes = [...g.init.v].map((c) => c.charCodeAt(0) & 0xff).concat(0);
        const n = t.array < 0 ? bytes.length : t.array;
        if (t.array < 0) t.array = n;
        while (bytes.length < n) bytes.push(0);
        return `${l}:\t.byte\t${bytes.slice(0, n).join(',')}`;
      }
      if (Array.isArray(g.init)) {
        const vals = g.init.map((e) => {
          const v = constValue(e);
          if (v === null) throw new CError(e.line, 'Constant required');
          return v;
        });
        const n = t.array < 0 ? vals.length : t.array;
        if (t.array < 0) t.array = n;
        while (vals.length < n) vals.push(0);
        const unit = t.ptr > 0 ? 'word' : t.base === 'char' ? 'byte' : 'word';
        return `${l}:\t.${unit}\t${vals.slice(0, n).join(',')}`;
      }
      if (t.array < 0) throw new CError(g.line, `${g.name}: size unknown`);
      return `${l}:\t.space\t${sz(t)}`;
    }
    if (g.init && !Array.isArray(g.init)) {
      if (g.init.k === 'str') return `${l}:\t.word\t${strLabel(g.init.v)}`;
      const v = constValue(g.init);
      if (v === null) throw new CError(g.line, 'Constant required');
      return `${l}:\t.${t.base === 'char' && t.ptr === 0 ? 'byte' : 'word'}\t${v}`;
    }
    return `${l}:\t.space\t${sz(t)}`;
  }

  for (const f of prog.funcs) {
    const scopes: Map<string, Sym>[] = [new Map()];
    let frame = 0;
    const loops: { brk: string; cont: string | null }[] = [];
    let switches: { cases: { v: number; l: string }[]; def: string | null }[] = [];
    const emit = (line: number, ...op: (string | number)[]) => out.push(`\t${op.join('\t')}\t;${line}`);
    const find = (name: string, line: number): Sym => {
      for (let i = scopes.length - 1; i >= 0; i--) {
        const s = scopes[i].get(name);
        if (s) return s;
      }
      const g = globals.get(name);
      if (g) return g;
      throw new CError(line, `${name} undefined`);
    };
    const local = (name: string, t: CType, line: number): Sym => {
      if (t.array !== undefined && t.array < 0) throw new CError(line, `${name}: size unknown`);
      const size = sz(t);
      frame += size + (size % 2);
      const s: Sym = { name, t, global: false, off: -frame };
      scopes[scopes.length - 1].set(name, s);
      return s;
    };
    // parameters: copied by enter into the frame, so & works on them
    const params = f.params.map((p) => local(p.name, p.t, f.line));

    /** Push an lvalue's address; its type. */
    const addr = (e: Expr): CType => {
      if (e.k === 'name') {
        const s = find(e.name, e.line);
        if (s.global) emit(e.line, 'gaddr', s.label!);
        else emit(e.line, 'laddr', s.off!);
        return s.t;
      }
      if (e.k === 'unary' && e.op === '*') {
        const t = value(e.e);
        if (!isPtr(t)) throw new CError(e.line, 'Illegal indirection');
        return deref(t);
      }
      if (e.k === 'index') {
        const t = value(e.a);
        const it = value(e.i);
        if (isPtr(t)) {
          scale(elem(t), e.line);
          emit(e.line, 'add');
          return deref(t);
        }
        if (isPtr(it)) {
          // i[a]
          emit(e.line, 'swap');
          scale(elem(it), e.line);
          emit(e.line, 'add');
          return deref(it);
        }
        throw new CError(e.line, 'Illegal indirection');
      }
      throw new CError(e.line, 'Lvalue required');
    };
    const scale = (n: number, line: number) => {
      if (n !== 1) {
        emit(line, 'push', n);
        emit(line, 'mul');
      }
    };
    const loadOf = (t: CType, line: number) => {
      if (t.array !== undefined) return; // an array stands for its address
      emit(line, 'load', t.ptr > 0 ? word : t.base === 'char' ? 1 : word);
    };
    const storeSize = (t: CType) => (t.ptr > 0 ? word : t.base === 'char' ? 1 : word);

    /** Push an expression's value; its type. */
    const value = (e: Expr): CType => {
      switch (e.k) {
        case 'num':
          emit(e.line, 'push', e.v);
          return INT;
        case 'str':
          emit(e.line, 'gaddr', strLabel(e.v));
          return { base: 'char', ptr: 1 };
        case 'name': {
          if (!scopes.some((s) => s.has(e.name)) && !globals.has(e.name) && (funcs.has(e.name) || known(e.name))) throw new CError(e.line, `${e.name}: a function, not a value`);
          const t = addr(e);
          loadOf(t, e.line);
          return t.array !== undefined ? { base: t.base, ptr: t.ptr + 1 } : t;
        }
        case 'index': {
          const t = addr(e);
          loadOf(t, e.line);
          return t.array !== undefined ? { base: t.base, ptr: t.ptr + 1 } : t;
        }
        case 'sizeof':
          emit(e.line, 'push', sz(e.t));
          return INT;
        case 'unary': {
          if (e.op === 'sizeof') {
            const t = typeOf(e.e);
            emit(e.line, 'push', sz(t));
            return INT;
          }
          if (e.op === '&') {
            const t = addr(e.e);
            return t.array !== undefined ? { base: t.base, ptr: t.ptr + 1 } : { base: t.base, ptr: t.ptr + 1 };
          }
          if (e.op === '*') {
            const t = addr(e);
            loadOf(t, e.line);
            return t.array !== undefined ? { base: t.base, ptr: t.ptr + 1 } : t;
          }
          if (e.op === '++' || e.op === '--') {
            const t = addr(e.e);
            emit(e.line, 'dup');
            loadOf(t, e.line);
            emit(e.line, 'push', isPtr(t) ? elem(t) : 1);
            emit(e.line, e.op === '++' ? 'add' : 'sub');
            emit(e.line, 'store', storeSize(t));
            return t;
          }
          const t = value(e.e);
          emit(e.line, e.op === '-' ? 'neg' : e.op === '!' ? 'lnot' : 'not');
          return e.op === '!' ? INT : t;
        }
        case 'post': {
          const t = addr(e.e);
          emit(e.line, 'dup');
          loadOf(t, e.line);
          // leave the old value under the store: addr old → old addr old+1 … done with 'postinc'
          emit(e.line, 'post', e.op === '++' ? (isPtr(t) ? elem(t) : 1) : -(isPtr(t) ? elem(t) : 1), storeSize(t));
          return t;
        }
        case 'assign': {
          const t = addr(e.a);
          if (e.op === '=') {
            const vt = value(e.b);
            void vt;
          } else {
            emit(e.line, 'dup');
            loadOf(t, e.line);
            const bt = value(e.b);
            const op = e.op.slice(0, -1);
            if ((op === '+' || op === '-') && isPtr(t) && !isPtr(bt)) scale(elem(t), e.line);
            emit(e.line, BINOP[op]);
          }
          emit(e.line, 'store', storeSize(t));
          return t;
        }
        case 'cond': {
          const lElse = label();
          const lEnd = label();
          value(e.c);
          emit(e.line, 'jz', lElse);
          const t = value(e.a);
          emit(e.line, 'jmp', lEnd);
          out.push(`${lElse}:`);
          value(e.b);
          out.push(`${lEnd}:`);
          return t;
        }
        case 'bin': {
          if (e.op === '&&' || e.op === '||') {
            const lShort = label();
            const lEnd = label();
            value(e.a);
            emit(e.line, e.op === '&&' ? 'jz' : 'jnz', lShort);
            value(e.b);
            emit(e.line, 'lnot');
            emit(e.line, 'lnot');
            emit(e.line, 'jmp', lEnd);
            out.push(`${lShort}:`);
            emit(e.line, 'push', e.op === '&&' ? 0 : 1);
            out.push(`${lEnd}:`);
            return INT;
          }
          const at = value(e.a);
          const bt = value(e.b);
          if (e.op === '+' || e.op === '-') {
            if (isPtr(at) && !isPtr(bt)) {
              scale(elem(at), e.line);
              emit(e.line, BINOP[e.op]);
              return isPtr(at) && at.array !== undefined ? { base: at.base, ptr: at.ptr + 1 } : at;
            }
            if (e.op === '+' && isPtr(bt) && !isPtr(at)) {
              emit(e.line, 'swap');
              scale(elem(bt), e.line);
              emit(e.line, 'add');
              return bt.array !== undefined ? { base: bt.base, ptr: bt.ptr + 1 } : bt;
            }
            if (e.op === '-' && isPtr(at) && isPtr(bt)) {
              emit(e.line, 'sub');
              const n = elem(at);
              if (n !== 1) {
                emit(e.line, 'push', n);
                emit(e.line, 'div');
              }
              return INT;
            }
          }
          emit(e.line, BINOP[e.op]);
          return ['==', '!=', '<', '>', '<=', '>='].includes(e.op) ? INT : isPtr(at) ? at : INT;
        }
        case 'call': {
          for (const a of e.args) value(a);
          if (funcs.has(e.name)) {
            emit(e.line, 'call', `_${e.name}`, e.args.length);
            return funcs.get(e.name)!.ret;
          }
          if (!known(e.name)) throw new CError(e.line, `${e.name} undefined`);
          emit(e.line, 'callb', e.name, e.args.length);
          return INT;
        }
      }
    };

    /** An expression's type without generating code (for sizeof). */
    const typeOf = (e: Expr): CType => {
      const save = out.length;
      const t = value(e);
      out.length = save;
      return t;
    };

    const stmt = (s: Stmt): void => {
      switch (s.k) {
        case 'expr':
          if (s.e) {
            value(s.e);
            emit(s.line, 'pop');
          }
          return;
        case 'decl':
          for (const v of s.vars) {
            if (v.t.array !== undefined && v.t.array < 0 && v.init && !Array.isArray(v.init) && v.init.k === 'str') v.t.array = v.init.v.length + 1;
            if (v.t.array !== undefined && v.t.array < 0 && Array.isArray(v.init)) v.t.array = v.init.length;
            const sym = local(v.name, v.t, v.line);
            if (!v.init) continue;
            if (Array.isArray(v.init)) {
              const es = elem({ ...v.t, ptr: v.t.ptr + 1, array: undefined });
              v.init.forEach((ie, k) => {
                emit(v.line, 'laddr', sym.off! + k * es);
                value(ie);
                emit(v.line, 'store', es);
                emit(v.line, 'pop');
              });
            } else if (v.t.array !== undefined && v.init.k === 'str') {
              const bytes = [...v.init.v].map((c) => c.charCodeAt(0) & 0xff).concat(0);
              bytes.forEach((b, k) => {
                emit(v.line, 'laddr', sym.off! + k);
                emit(v.line, 'push', b);
                emit(v.line, 'store', 1);
                emit(v.line, 'pop');
              });
            } else {
              emit(v.line, 'laddr', sym.off!);
              value(v.init);
              emit(v.line, 'store', storeSize(v.t));
              emit(v.line, 'pop');
            }
          }
          return;
        case 'block':
          scopes.push(new Map());
          for (const b of s.body) stmt(b);
          scopes.pop();
          return;
        case 'if': {
          const lElse = label();
          value(s.c);
          emit(s.line, 'jz', lElse);
          stmt(s.a);
          if (s.b) {
            const lEnd = label();
            emit(s.line, 'jmp', lEnd);
            out.push(`${lElse}:`);
            stmt(s.b);
            out.push(`${lEnd}:`);
          } else out.push(`${lElse}:`);
          return;
        }
        case 'while': {
          const lTop = label();
          const lEnd = label();
          out.push(`${lTop}:`);
          value(s.c);
          emit(s.line, 'jz', lEnd);
          loops.push({ brk: lEnd, cont: lTop });
          stmt(s.body);
          loops.pop();
          emit(s.line, 'jmp', lTop);
          out.push(`${lEnd}:`);
          return;
        }
        case 'do': {
          const lTop = label();
          const lCont = label();
          const lEnd = label();
          out.push(`${lTop}:`);
          loops.push({ brk: lEnd, cont: lCont });
          stmt(s.body);
          loops.pop();
          out.push(`${lCont}:`);
          value(s.c);
          emit(s.line, 'jnz', lTop);
          out.push(`${lEnd}:`);
          return;
        }
        case 'for': {
          const lTop = label();
          const lCont = label();
          const lEnd = label();
          if (s.init) {
            value(s.init);
            emit(s.line, 'pop');
          }
          out.push(`${lTop}:`);
          if (s.c) {
            value(s.c);
            emit(s.line, 'jz', lEnd);
          }
          loops.push({ brk: lEnd, cont: lCont });
          stmt(s.body);
          loops.pop();
          out.push(`${lCont}:`);
          if (s.step) {
            value(s.step);
            emit(s.line, 'pop');
          }
          emit(s.line, 'jmp', lTop);
          out.push(`${lEnd}:`);
          return;
        }
        case 'return':
          if (s.e) value(s.e);
          else emit(s.line, 'push', 0);
          emit(s.line, 'ret');
          return;
        case 'break': {
          const l = loops[loops.length - 1];
          if (!l) throw new CError(s.line, 'Break not in loop or switch');
          emit(s.line, 'jmp', l.brk);
          return;
        }
        case 'continue': {
          const l = [...loops].reverse().find((x) => x.cont);
          if (!l) throw new CError(s.line, 'Continue not in loop');
          emit(s.line, 'jmp', l.cont!);
          return;
        }
        case 'switch': {
          const lTest = label();
          const lEnd = label();
          const tmp = local(`.sw${labelN}`, INT, s.line);
          emit(s.line, 'laddr', tmp.off!);
          value(s.e);
          emit(s.line, 'store', word);
          emit(s.line, 'pop');
          emit(s.line, 'jmp', lTest);
          const saved = switches;
          switches = [...switches, { cases: [], def: null }];
          loops.push({ brk: lEnd, cont: null });
          stmt(s.body);
          loops.pop();
          const sw = switches[switches.length - 1];
          switches = saved;
          emit(s.line, 'jmp', lEnd);
          out.push(`${lTest}:`);
          for (const c of sw.cases) {
            emit(s.line, 'laddr', tmp.off!);
            emit(s.line, 'load', word);
            emit(s.line, 'push', c.v);
            emit(s.line, 'eq');
            emit(s.line, 'jnz', c.l);
          }
          emit(s.line, 'jmp', sw.def ?? lEnd);
          out.push(`${lEnd}:`);
          return;
        }
        case 'case': {
          const sw = switches[switches.length - 1];
          if (!sw) throw new CError(s.line, 'Case not in switch');
          const l = label();
          sw.cases.push({ v: s.v, l });
          out.push(`${l}:`);
          return;
        }
        case 'default': {
          const sw = switches[switches.length - 1];
          if (!sw) throw new CError(s.line, 'Default not in switch');
          sw.def = label();
          out.push(`${sw.def}:`);
          return;
        }
      }
    };

    const startAt = out.length;
    out.push(`_${f.name}:`);
    const enterAt = out.length;
    out.push('');
    // the arguments, last on top of the stack, go into the parameters' places in the frame
    for (let k = params.length - 1; k >= 0; k--) {
      emit(f.line, 'laddr', params[k].off!);
      emit(f.line, 'swap');
      emit(f.line, 'store', storeSize(params[k].t));
      emit(f.line, 'pop');
    }
    stmt(f.body);
    emit(f.line, 'push', 0);
    emit(f.line, 'ret');
    out[enterAt] = `\tenter\t${frame}\t${params.length}\t;${f.line}`;
    void startAt;
  }
  return [...out, ...dataOut].join('\n') + '\n';
}

const BINOP: Record<string, string> = {
  '+': 'add',
  '-': 'sub',
  '*': 'mul',
  '/': 'div',
  '%': 'mod',
  '<<': 'shl',
  '>>': 'shr',
  '&': 'and',
  '|': 'or',
  '^': 'xor',
  '==': 'eq',
  '!=': 'ne',
  '<': 'lt',
  '>': 'gt',
  '<=': 'le',
  '>=': 'ge',
};

/** Assemble a listing: labels resolved, data laid out from DATA_BASE. */
export function assemble(listing: string, word: 2 | 4): CObject {
  const code: Op[] = [];
  const lines: number[] = [];
  const labels = new Map<string, number>();
  const dataLabels = new Map<string, number>();
  const funcs: { name: string; entry: number }[] = [];
  const data: number[] = [];
  const fix: { at: number; idx: number; sym: string }[] = [];
  const dataFix: { at: number; sym: string }[] = [];
  const calls = new Set<string>();
  let section = 'text';
  for (const raw of listing.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line) continue;
    if (line === '.text' || line === '.data') {
      section = line.slice(1);
      continue;
    }
    const lm = /^([A-Za-z_.][\w.]*):(.*)$/.exec(line);
    if (lm) {
      if (section === 'text') {
        labels.set(lm[1], code.length);
        if (lm[1].startsWith('_')) funcs.push({ name: lm[1].slice(1), entry: code.length });
      } else {
        dataLabels.set(lm[1], DATA_BASE + data.length);
        const d = lm[2].trim();
        if (d) emitData(d);
      }
      continue;
    }
    if (section === 'data') {
      emitData(line.trim());
      continue;
    }
    const [body, src] = line.split(';');
    const parts = body.trim().split(/\s+/);
    const op: Op = [parts[0]];
    parts.slice(1).forEach((a, k) => {
      if (/^-?\d+$/.test(a)) op.push(Number(a));
      else {
        op.push(a);
        if (parts[0] !== 'callb') fix.push({ at: code.length, idx: k + 1, sym: a });
      }
    });
    if (parts[0] === 'callb') calls.add(String(parts[1]));
    code.push(op);
    lines.push(Number(src) || 0);
  }
  function emitData(d: string): void {
    const m = /^\.(byte|word|space)\s+(.*)$/.exec(d);
    if (!m) return;
    if (m[1] === 'space') {
      for (let i = 0; i < Number(m[2]); i++) data.push(0);
      return;
    }
    // align words to 2 bytes
    if (m[1] === 'word' && data.length % 2) data.push(0);
    for (const v of m[2].split(',').map((s) => s.trim())) {
      if (m[1] === 'byte') data.push(Number(v) & 0xff);
      else {
        let n = Number(v);
        if (Number.isNaN(n)) {
          dataFix.push({ at: data.length, sym: v });
          n = 0;
        }
        for (let b = 0; b < word; b++) data.push((n >> (8 * b)) & 0xff);
      }
    }
  }
  for (const f of fix) {
    const v = labels.get(f.sym) ?? dataLabels.get(f.sym);
    if (v === undefined) throw new CError(0, `${f.sym.replace(/^_/, '')} undefined`);
    code[f.at][f.idx] = v;
  }
  for (const f of dataFix) {
    const v = dataLabels.get(f.sym);
    if (v === undefined) throw new CError(0, `${f.sym} undefined`);
    for (let b = 0; b < word; b++) data[f.at + b] = (v >> (8 * b)) & 0xff;
  }
  return { word, code, lines, funcs, data, dataBase: DATA_BASE, bss: 0, calls: [...calls] };
}

/** Compile in one go (the Code lens checks a program as you type). */
export function compileC(src: string, word: 2 | 4, known: (name: string) => boolean): CObject {
  return assemble(generate(src, word, known), word);
}
