/**
 * The C library a compiled program calls, and the loop that runs a C
 * machine as a process. Each kernel has its own library (no singletons);
 * a station adds functions to it, as H7 adds socket, bind, listen, accept
 * and connect, each one a system call:
 *
 *   defineCFunction(kernel, 'socket', function* (m, [domain, type]) {
 *     return (yield { sys: 'socket', domain, type }) as number;
 *   });
 *
 * A function gets the machine (to read and write its memory: m.str(p),
 * m.load(p, 2), m.putBytes(p, s)) and its arguments as numbers, may yield
 * system calls, and returns the int the program sees.
 *
 * stdio here is line-buffered: printf and putchar collect output and write
 * it at each new line, at exit, before reading, and before fork (V7's
 * stdio buffered a whole block unless the output was a terminal).
 */
import type { Kernel } from '../kernel';
import { sys, type Gen, type Program } from '../program';
import { CMachine, INSTR_PER_OP } from './vm';

export type CFunction = (m: CMachine, args: number[], k: Kernel) => Gen<number>;

export class CLibrary {
  readonly fns = new Map<string, CFunction>();
  define(name: string, fn: CFunction): void {
    this.fns.set(name, fn);
  }
  has(name: string): boolean {
    return this.fns.has(name);
  }
  get(name: string): CFunction | undefined {
    return this.fns.get(name);
  }
  get names(): string[] {
    return [...this.fns.keys()].sort();
  }
}

const libraries = new WeakMap<Kernel, CLibrary>();
const machines = new WeakMap<Kernel, Map<number, CMachine>>();

/** This kernel's C library (the standard one, made when first asked for). */
export function cLibraryOf(k: Kernel): CLibrary {
  let lib = libraries.get(k);
  if (!lib) {
    lib = standardLibrary();
    libraries.set(k, lib);
  }
  return lib;
}

/** Add a function (often a system call) to a kernel's C library. */
export function defineCFunction(k: Kernel, name: string, fn: CFunction): void {
  cLibraryOf(k).define(name, fn);
}

/** The C machines running on a kernel, by pid (for the Code lens to follow a program's line). */
export function cMachinesOf(k: Kernel): Map<number, CMachine> {
  let m = machines.get(k);
  if (!m) {
    m = new Map();
    machines.set(k, m);
  }
  return m;
}

export function* flush(m: CMachine): Gen<void> {
  if (!m.out) return;
  const s = m.out;
  m.out = '';
  yield sys.write(1, s);
}

/** A C machine running as a process: batches of instructions charged as computing, library calls made as system calls. */
export function* runC(m: CMachine, k: Kernel, resume?: number): Program {
  const lib = cLibraryOf(k);
  const pid = (yield sys.getpid()) as number;
  const running = cMachinesOf(k);
  running.set(pid, m);
  if (resume !== undefined) m.stack.push(resume);
  try {
    for (;;) {
      const r = m.run(2000);
      if (m.ops) {
        yield sys.compute(m.ops * INSTR_PER_OP);
        m.ops = 0;
      }
      if (r.kind === 'batch') continue;
      if (r.kind === 'exit') {
        yield* flush(m);
        return r.code;
      }
      if (r.kind === 'fault') {
        yield* flush(m);
        yield sys.kill(pid, r.sig);
        return 1;
      }
      const f = lib.get(r.name);
      if (!f) {
        yield* flush(m);
        yield sys.kill(pid, 12);
        return 1;
      }
      const v = yield* f(m, r.args, k);
      m.stack.push(m.wrap(v));
    }
  } finally {
    running.delete(pid);
  }
}

/** printf's formatting: %d %u %o %x %c %s %ld %%, with a width, '-' and '0'. */
export function format(m: CMachine, fmt: string, args: number[]): string {
  let out = '';
  let ai = 0;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') {
      out += c;
      continue;
    }
    const spec = /^%(-?)(0?)(\d*)(?:\.(\d+))?(l?)([duoxcs%])/.exec(fmt.slice(i));
    if (!spec) {
      out += c;
      continue;
    }
    i += spec[0].length - 1;
    const [, left, zero, width, prec, , conv] = spec;
    if (conv === '%') {
      out += '%';
      continue;
    }
    const a = args[ai++] ?? 0;
    let s: string;
    switch (conv) {
      case 'd':
        s = String(a);
        break;
      case 'u':
        s = String(m.word === 2 ? a & 0xffff : a >>> 0);
        break;
      case 'o':
        s = (m.word === 2 ? a & 0xffff : a >>> 0).toString(8);
        break;
      case 'x':
        s = (m.word === 2 ? a & 0xffff : a >>> 0).toString(16);
        break;
      case 'c':
        s = String.fromCharCode(a & 0xff);
        break;
      default:
        s = m.str(a);
        if (prec) s = s.slice(0, Number(prec));
    }
    const w = Number(width || 0);
    if (s.length < w) s = left ? s.padEnd(w) : zero && conv !== 's' ? s.padStart(w, '0') : s.padStart(w);
    out += s;
  }
  return out;
}

function standardLibrary(): CLibrary {
  const lib = new CLibrary();
  const w = (m: CMachine) => m.word;
  lib.define('printf', function* (m, args) {
    const s = format(m, m.str(args[0] ?? 0), args.slice(1));
    yield sys.compute(60 + s.length * 12);
    m.out += s;
    if (m.out.includes('\n') || m.out.length >= 512) yield* flush(m);
    return s.length;
  });
  lib.define('putchar', function* (m, [c]) {
    m.out += String.fromCharCode((c ?? 0) & 0xff);
    if (c === 10 || m.out.length >= 512) yield* flush(m);
    return c ?? 0;
  });
  lib.define('puts', function* (m, [p]) {
    m.out += m.str(p ?? 0) + '\n';
    yield* flush(m);
    return 0;
  });
  lib.define('getchar', function* (m) {
    yield* flush(m);
    if (!m.inBuf) {
      if (m.inEof) return -1;
      const s = (yield sys.read(0, 512)) as string | number;
      if (typeof s !== 'string' || !s) {
        m.inEof = true;
        return -1;
      }
      m.inBuf = s;
    }
    const c = m.inBuf.charCodeAt(0);
    m.inBuf = m.inBuf.slice(1);
    return c;
  });
  lib.define('read', function* (m, [fd, buf, n]) {
    if (fd === 1 || fd === 2) yield* flush(m);
    const r = (yield sys.read(fd ?? 0, n ?? 0)) as string | number;
    if (typeof r !== 'string') return -1;
    m.putBytes(buf ?? 0, r);
    return r.length;
  });
  lib.define('write', function* (m, [fd, buf, n]) {
    if (fd === 1) yield* flush(m);
    const r = (yield sys.write(fd ?? 1, m.bytes(buf ?? 0, n ?? 0))) as number;
    return r < 0 ? -1 : r;
  });
  lib.define('open', function* (m, [p, mode]) {
    const r = (yield sys.open(m.str(p ?? 0), mode ?? 0)) as number;
    return r < 0 ? -1 : r;
  });
  lib.define('creat', function* (m, [p, mode]) {
    const r = (yield sys.creat(m.str(p ?? 0), mode ?? 0o666)) as number;
    return r < 0 ? -1 : r;
  });
  lib.define('close', function* (_m, [fd]) {
    const r = (yield sys.close(fd ?? -1)) as number;
    return r < 0 ? -1 : 0;
  });
  lib.define('unlink', function* (m, [p]) {
    const r = (yield sys.unlink(m.str(p ?? 0))) as number;
    return r < 0 ? -1 : 0;
  });
  lib.define('exit', function* (m, [code]) {
    yield* flush(m);
    yield sys.exit(code ?? 0);
    return 0;
  });
  lib.define('fork', function* (m, _args, k) {
    yield* flush(m);
    // the copy goes on from here, with fork returning 0 in it
    const child = m.clone();
    const r = (yield sys.fork(() => runC(child, k, 0))) as number;
    return r < 0 ? -1 : r;
  });
  lib.define('wait', function* (m, [p]) {
    const r = (yield sys.wait()) as { pid: number; status: number } | number;
    if (typeof r === 'number') return -1;
    if (p) m.store(p, w(m), r.status);
    return r.pid;
  });
  lib.define('execl', function* (m, args) {
    yield* flush(m);
    const path = m.str(args[0] ?? 0);
    const argv: string[] = [];
    for (const a of args.slice(1)) {
      if (!a) break;
      argv.push(m.str(a));
    }
    yield sys.exec(path, argv.length ? argv : [path]);
    return -1;
  });
  lib.define('execv', function* (m, [p, v]) {
    yield* flush(m);
    const argv: string[] = [];
    for (let a = v ?? 0; ; a += w(m)) {
      const s = m.load(a, w(m));
      if (!s) break;
      argv.push(m.str(m.word === 2 ? s & 0xffff : s));
    }
    yield sys.exec(m.str(p ?? 0), argv);
    return -1;
  });
  lib.define('pipe', function* (m, [p]) {
    const r = (yield sys.pipe()) as [number, number] | number;
    if (typeof r === 'number') return -1;
    m.store(p ?? 0, w(m), r[0]);
    m.store((p ?? 0) + w(m), w(m), r[1]);
    return 0;
  });
  lib.define('dup', function* (_m, [fd]) {
    const r = (yield sys.dup(fd ?? 0)) as number;
    return r < 0 ? -1 : r;
  });
  lib.define('sleep', function* (m, [n]) {
    yield* flush(m);
    yield sys.sleep(n ?? 0);
    return 0;
  });
  lib.define('getpid', function* () {
    return (yield sys.getpid()) as number;
  });
  lib.define('getuid', function* () {
    return (yield sys.getuid()) as number;
  });
  lib.define('kill', function* (_m, [pid, sig]) {
    const r = (yield sys.kill(pid ?? 0, sig ?? 15)) as number;
    return r < 0 ? -1 : 0;
  });
  lib.define('time', function* (m, [p]) {
    const t = (yield sys.time()) as number;
    if (p) {
      // a long: two words, high first (the PDP-11's order)
      m.store(p, 2, (t >>> 16) & 0xffff);
      m.store(p + 2, 2, t & 0xffff);
    }
    return m.wrap(t);
  });
  // eslint-disable-next-line require-yield
  lib.define('strlen', function* (m, [p]) {
    return m.str(p ?? 0).length;
  });
  // eslint-disable-next-line require-yield
  lib.define('strcpy', function* (m, [d, s]) {
    m.putBytes(d ?? 0, m.str(s ?? 0) + '\0');
    return d ?? 0;
  });
  // eslint-disable-next-line require-yield
  lib.define('strcmp', function* (m, [a, b]) {
    const x = m.str(a ?? 0);
    const y = m.str(b ?? 0);
    return x < y ? -1 : x > y ? 1 : 0;
  });
  // eslint-disable-next-line require-yield
  lib.define('atoi', function* (m, [p]) {
    const v = parseInt(m.str(p ?? 0).trim(), 10);
    return Number.isNaN(v) ? 0 : v;
  });
  return lib;
}
