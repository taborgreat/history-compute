/**
 * The C machine: what a program cc made runs on. A byte-addressed memory
 * (64K bytes on a 16-bit PDP-11, as a process's address space was), ints
 * and pointers of the machine's word (2 bytes, wrapping at 32767; 4 on the
 * VAX), data from the a.out at DATA_BASE, a stack growing down from the
 * top holding the locals (so & works on them), an operand stack for the
 * instructions, and calls into the C library (lib.ts) for printf, read,
 * fork… which make the system calls.
 *
 * Its state is plain data, so fork copies it: the child goes on from the
 * fork with 0, the parent with the child's pid.
 */
import { DATA_BASE, type CObject, type Op } from './gen';

export type RunResult = { kind: 'batch' } | { kind: 'call'; name: string; args: number[] } | { kind: 'exit'; code: number } | { kind: 'fault'; sig: number; why: string };

/** PDP-11 instructions one stack-machine instruction stands for (an estimate: a C statement cost about what cc's PDP-11 code for it did). */
export const INSTR_PER_OP = 0.4;

export class CMachine {
  readonly mem: Uint8Array;
  readonly word: 2 | 4;
  readonly code: Op[];
  readonly lines: number[];
  pc = 0;
  sp: number;
  fp: number;
  stack: number[] = [];
  frames: { pc: number; fp: number; sp: number }[] = [];
  /** Instructions run since the last charge, and in all. */
  ops = 0;
  totalOps = 0;
  /** stdio's buffers: what printf has made and not written, and what has been read and not taken. */
  out = '';
  inBuf = '';
  inEof = false;
  /** The end of the data (below it the stack must not come). */
  readonly dataEnd: number;

  constructor(
    readonly obj: CObject,
    memSize = obj.word === 2 ? 65536 : 262144,
  ) {
    this.word = obj.word;
    this.code = obj.code;
    this.lines = obj.lines;
    this.mem = new Uint8Array(memSize);
    this.mem.set(obj.data, obj.dataBase);
    this.dataEnd = obj.dataBase + obj.data.length + obj.bss;
    this.sp = memSize;
    this.fp = memSize;
  }

  clone(): CMachine {
    const c = Object.create(CMachine.prototype) as CMachine;
    Object.assign(c, this);
    (c as { mem: Uint8Array }).mem = new Uint8Array(this.mem);
    c.stack = [...this.stack];
    c.frames = this.frames.map((f) => ({ ...f }));
    c.ops = 0;
    c.out = '';
    c.inBuf = '';
    return c;
  }

  /** A value as the machine's int: 16 bits signed on the PDP-11, 32 on the VAX. */
  wrap(v: number): number {
    return this.word === 2 ? (v << 16) >> 16 : v | 0;
  }

  /** An address as the machine has it: 16 bits unsigned on the PDP-11 (pointer arithmetic wraps round), 32 on the VAX. */
  addr(a: number): number {
    return this.word === 2 ? a & 0xffff : a >>> 0;
  }

  private check(addr: number, size: number): number {
    const a = this.addr(addr);
    if (a + size > this.mem.length) throw new Fault(11, `address ${a}`);
    return a;
  }

  load(at: number, size: number): number {
    const addr = this.check(at, size);
    if (size === 1) return (this.mem[addr] << 24) >> 24;
    if (size === 2) return ((this.mem[addr] | (this.mem[addr + 1] << 8)) << 16) >> 16;
    return this.mem[addr] | (this.mem[addr + 1] << 8) | (this.mem[addr + 2] << 16) | (this.mem[addr + 3] << 24);
  }

  store(at: number, size: number, v: number): void {
    const addr = this.check(at, size);
    for (let b = 0; b < size; b++) this.mem[addr + b] = (v >> (8 * b)) & 0xff;
  }

  /** The string at an address (up to its NUL). */
  str(at: number, max = 4096): string {
    let s = '';
    for (let a = this.addr(at); a < this.mem.length && s.length < max; a++) {
      const c = this.mem[a];
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  bytes(at: number, n: number): string {
    const addr = this.check(at, n);
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.mem[addr + i]);
    return s;
  }

  putBytes(at: number, s: string): void {
    const addr = this.check(at, s.length);
    for (let i = 0; i < s.length; i++) this.mem[addr + i] = s.charCodeAt(i) & 0xff;
  }

  /** Start main(argc, argv): the arguments' strings and the pointers to them at the top of memory. */
  start(argv: string[], entry: number): void {
    let top = this.mem.length;
    const ptrs: number[] = [];
    for (const a of [...argv].reverse()) {
      top -= a.length + 1;
      this.putBytes(top, a + '\0');
      ptrs.unshift(top);
    }
    top &= ~1;
    top -= (ptrs.length + 1) * this.word;
    ptrs.forEach((p, i) => this.store(top + i * this.word, this.word, p));
    this.store(top + ptrs.length * this.word, this.word, 0);
    this.sp = top;
    this.fp = top;
    const nparams = Number(this.code[entry]?.[2] ?? 0);
    if (nparams >= 1) this.stack.push(argv.length);
    if (nparams >= 2) this.stack.push(top);
    // a frame to return to: returning from main ends the program
    this.frames.push({ pc: -1, fp: this.fp, sp: this.sp });
    this.pc = entry;
  }

  /** The source line being run (for the Code lens). */
  get line(): number {
    return this.lines[this.pc] ?? 0;
  }

  /** Run up to `max` instructions, or until a library call or the end. */
  run(max: number): RunResult {
    try {
      for (let n = 0; n < max; n++) {
        const op = this.code[this.pc];
        if (!op) return { kind: 'fault', sig: 4, why: 'ran off the end of the code' };
        this.pc++;
        this.ops++;
        this.totalOps++;
        const r = this.exec(op);
        if (r) return r;
      }
      return { kind: 'batch' };
    } catch (err) {
      if (err instanceof Fault) return { kind: 'fault', sig: err.sig, why: err.message };
      throw err;
    }
  }

  private pop(): number {
    const v = this.stack.pop();
    if (v === undefined) throw new Fault(4, 'operand stack empty');
    return v;
  }

  private exec(op: Op): RunResult | null {
    const s = this.stack;
    switch (op[0]) {
      case 'push':
        s.push(this.wrap(Number(op[1])));
        return null;
      case 'gaddr':
        s.push(Number(op[1]));
        return null;
      case 'laddr':
        s.push(this.fp + Number(op[1]));
        return null;
      case 'load':
        s.push(this.load(this.pop(), Number(op[1])));
        return null;
      case 'store': {
        const v = this.pop();
        const a = this.pop();
        const size = Number(op[1]);
        this.store(a, size, v);
        s.push(size === 1 ? (v << 24) >> 24 : this.wrap(v));
        return null;
      }
      case 'post': {
        const old = this.pop();
        const a = this.pop();
        this.store(a, Number(op[2]), old + Number(op[1]));
        s.push(old);
        return null;
      }
      case 'dup':
        s.push(s[s.length - 1]);
        return null;
      case 'pop':
        this.pop();
        return null;
      case 'swap': {
        const b = this.pop();
        const a = this.pop();
        s.push(b, a);
        return null;
      }
      case 'neg':
        s.push(this.wrap(-this.pop()));
        return null;
      case 'not':
        s.push(this.wrap(~this.pop()));
        return null;
      case 'lnot':
        s.push(this.pop() ? 0 : 1);
        return null;
      case 'jmp':
        this.pc = Number(op[1]);
        return null;
      case 'jz':
        if (!this.pop()) this.pc = Number(op[1]);
        return null;
      case 'jnz':
        if (this.pop()) this.pc = Number(op[1]);
        return null;
      case 'call': {
        this.frames.push({ pc: this.pc, fp: this.fp, sp: this.sp });
        if (this.frames.length > 2000) throw new Fault(11, 'stack overflow');
        this.pc = Number(op[1]);
        return null;
      }
      case 'enter': {
        this.fp = this.sp;
        this.sp -= Number(op[1]);
        if (this.sp < this.dataEnd) throw new Fault(11, 'stack overflow');
        return null;
      }
      case 'ret': {
        const v = this.pop();
        const f = this.frames.pop();
        if (!f || f.pc < 0) return { kind: 'exit', code: v & 0xff };
        this.pc = f.pc;
        this.fp = f.fp;
        this.sp = f.sp;
        s.push(v);
        return null;
      }
      case 'callb': {
        const n = Number(op[2]);
        const args = s.splice(s.length - n, n);
        return { kind: 'call', name: String(op[1]), args };
      }
      default: {
        const b = this.pop();
        const a = this.pop();
        s.push(this.wrap(binop(String(op[0]), a, b, this.word)));
        return null;
      }
    }
  }
}

export class Fault extends Error {
  constructor(
    readonly sig: number,
    why: string,
  ) {
    super(why);
  }
}

function binop(op: string, a: number, b: number, word: number): number {
  switch (op) {
    case 'add':
      return a + b;
    case 'sub':
      return a - b;
    case 'mul':
      return Math.imul(a, b);
    case 'div':
      if (!b) throw new Fault(8, 'division by zero');
      return Math.trunc(a / b);
    case 'mod':
      if (!b) throw new Fault(8, 'division by zero');
      return a % b;
    case 'shl':
      return a << (b & 31);
    case 'shr':
      return word === 2 ? ((a << 16) >> 16) >> (b & 15) : a >> (b & 31);
    case 'and':
      return a & b;
    case 'or':
      return a | b;
    case 'xor':
      return a ^ b;
    case 'eq':
      return a === b ? 1 : 0;
    case 'ne':
      return a !== b ? 1 : 0;
    case 'lt':
      return a < b ? 1 : 0;
    case 'gt':
      return a > b ? 1 : 0;
    case 'le':
      return a <= b ? 1 : 0;
    case 'ge':
      return a >= b ? 1 : 0;
    default:
      throw new Fault(4, `illegal instruction ${op}`);
  }
}

export { DATA_BASE };
