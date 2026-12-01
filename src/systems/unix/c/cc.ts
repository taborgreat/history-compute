/**
 * cc, as the Sixth Edition's ran it: a driver that forks a process for each
 * pass and waits for it.
 *
 *   /lib/c0 file.c /tmp/ctm1   parse and check: the tree, or errors "3: x undefined"
 *   /lib/c1 /tmp/ctm1 /tmp/ctm2   generate code: an assembly listing (cc -S keeps it as file.s)
 *   /bin/as /tmp/ctm2 /tmp/ctm3   assemble: an object (labels resolved, data laid out)
 *   /bin/ld /tmp/ctm3 -o a.out    link with the C library: the a.out
 *
 * The code is the C machine's (vm.ts), not PDP-11 instructions. Each pass
 * computes for about as long as the real one would on this machine; ps
 * shows them while they run, and five people compiling at once share the
 * processor (instruction counts per line are estimates).
 */
import type { Kernel } from '../kernel';
import { basename, close, compute, creat, eprint, fork, readFile, wait, write, writeFile } from '../libc';
import { sys, type Exec, type Gen, type NativeProgram, type Program } from '../program';
import type { UnixPackage, UnixSystem } from '../system';
import { makeAout } from '../aout';
import { assemble, generate, type CObject } from './gen';
import { cLibraryOf, runC } from './lib';
import { CError, parseC, type CTree } from './parse';
import { CMachine } from './vm';

/** The machine's word for C: 2 bytes on the PDP-11s, 4 on the VAX. */
const wordOf = (x: Exec): 2 | 4 => (x.edition.machine.wordBits === 32 ? 4 : 2);

/** Run a pass as a child process and wait for it: its exit code. */
function* pass(path: string, argv: string[]): Gen<number> {
  const pid = yield* fork(function* (): Program {
    yield sys.exec(path, argv);
    yield sys.write(2, `${argv[0]}: can't find\n`);
    return 1;
  });
  if (pid < 0) return 1;
  for (;;) {
    const r = yield* wait();
    if (typeof r === 'number') return 1;
    if (r.pid === pid) return r.status ? 1 : 0;
  }
}

/** The C library's function names, as the passes find them (the real ones searched /lib/libc.a): this machine's own library. */
function* libraryNames(): Gen<(name: string) => boolean> {
  const names = (yield { sys: 'clib' }) as string[] | number;
  const set = new Set(Array.isArray(names) ? names : []);
  return (n: string) => set.has(n);
}

export function* cc(x: Exec): Program {
  yield* compute(2500);
  const args = x.argv.slice(1);
  let out = 'a.out';
  let keepAsm = false;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-o') out = args[++i] ?? out;
    else if (a === '-S') keepAsm = true;
    else if (a === '-O' || a === '-c') continue;
    else files.push(a);
  }
  if (!files.length) {
    yield* eprint('cc: no input files\n');
    return 1;
  }
  const pid = (yield sys.getpid()) as number;
  const t1 = `/tmp/ctm${pid}a`;
  const t2 = `/tmp/ctm${pid}b`;
  const t3 = `/tmp/ctm${pid}c`;
  let st = 0;
  for (const f of files) {
    if (!f.endsWith('.c')) {
      yield* eprint(`${f}: not a .c file\n`);
      st = 1;
      continue;
    }
    if (files.length > 1) yield* write(1, `${f}:\n`);
    if ((yield* pass('/lib/c0', ['/lib/c0', f, t1])) !== 0) {
      st = 1;
      continue;
    }
    if ((yield* pass('/lib/c1', ['/lib/c1', t1, t2])) !== 0) {
      st = 1;
      continue;
    }
    if (keepAsm) {
      const s = yield* readFile(t2);
      if (typeof s === 'string') yield* writeFile(basename(f).replace(/\.c$/, '.s'), s, 0o644);
      continue;
    }
    if ((yield* pass('/bin/as', ['/bin/as', t2, t3])) !== 0) {
      st = 1;
      continue;
    }
    if ((yield* pass('/bin/ld', ['/bin/ld', t3, '-o', out, f])) !== 0) st = 1;
  }
  for (const t of [t1, t2, t3]) yield sys.unlink(t);
  return st;
}

/** c0: read the source, parse and check it; write the tree. */
export function* c0(x: Exec): Program {
  const [, src, outPath] = x.argv;
  yield* compute(20_000);
  const text = yield* readFile(src ?? '');
  if (typeof text !== 'string') {
    yield* eprint(`Can't find ${src}\n`);
    return 1;
  }
  const lines = text.split('\n').length;
  yield* compute(15_000 * lines);
  const known = yield* libraryNames();
  let tree: CTree;
  try {
    tree = parseC(text);
    // the checks c0 made (names defined, lvalues): a trial code generation
    generate(JSON.parse(JSON.stringify(tree)) as CTree, wordOf(x), known);
  } catch (err) {
    if (err instanceof CError) {
      yield* eprint(`${err.line}: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
  if ((yield* writeFile(outPath ?? '/tmp/ctm1', JSON.stringify({ src, tree }), 0o600)) < 0) return 1;
  return 0;
}

/** c1: the code, as an assembly listing. */
export function* c1(x: Exec): Program {
  const [, inPath, outPath] = x.argv;
  yield* compute(20_000);
  const s = yield* readFile(inPath ?? '');
  if (typeof s !== 'string') return 1;
  const { src, tree } = JSON.parse(s) as { src: string; tree: CTree };
  const known = yield* libraryNames();
  const listing = generate(tree, wordOf(x), known);
  yield* compute(6_000 * listing.split('\n').length);
  if ((yield* writeFile(outPath ?? '/tmp/ctm2', `/ ${src}\n${listing}`, 0o600)) < 0) return 1;
  return 0;
}

/** as: the listing assembled into an object. */
export function* as(x: Exec): Program {
  const [, inPath, outPath] = x.argv;
  yield* compute(15_000);
  const s = yield* readFile(inPath ?? '');
  if (typeof s !== 'string') {
    yield* eprint(`as: can't open ${inPath}\n`);
    return 1;
  }
  const n = s.split('\n').length;
  yield* compute(3_000 * n);
  let obj: CObject;
  try {
    obj = assemble(s.replace(/^\/ .*\n/, ''), wordOf(x));
  } catch (err) {
    if (err instanceof CError) {
      yield* eprint(`as: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
  obj.source = /^\/ (.*)\n/.exec(s)?.[1];
  if ((yield* writeFile(outPath ?? 'a.out', JSON.stringify(obj), 0o600)) < 0) return 1;
  return 0;
}

/** ld: link with the C library (every function it calls must be there) and write the a.out. */
export function* ld(x: Exec): Program {
  const args = x.argv.slice(1);
  const inPath = args[0];
  const oi = args.indexOf('-o');
  const out = oi >= 0 ? (args[oi + 1] ?? 'a.out') : 'a.out';
  const source = oi >= 0 ? args[oi + 2] : undefined;
  // searching the library for what the program calls
  yield* compute(250_000);
  const s = yield* readFile(inPath ?? '');
  if (typeof s !== 'string') {
    yield* eprint(`ld: can't open ${inPath}\n`);
    return 1;
  }
  const obj = JSON.parse(s) as CObject;
  if (source) obj.source = source;
  const known = yield* libraryNames();
  const missing = obj.calls.filter((c) => !known(c));
  if (missing.length) {
    yield* eprint(`Undefined:\n${missing.map((m) => `_${m}`).join('\n')}\n`);
    return 1;
  }
  if (!obj.funcs.some((f) => f.name === 'main')) {
    yield* eprint('Undefined:\n_main\n');
    return 1;
  }
  const payload = `cvm:${JSON.stringify(obj)}\0`;
  // the sizes ls and size would show: about two bytes an instruction, and the data
  const image = makeAout({ text: obj.code.length * 3, data: obj.data.length }, payload);
  const fd = yield* creat(out, 0o755);
  if (fd < 0) {
    yield* eprint(`ld: can't create ${out}\n`);
    return 1;
  }
  yield sys.write(fd, image);
  yield* close(fd);
  yield sys.chmod(out, 0o755);
  return 0;
}

export const CC_PROGRAMS: NativeProgram[] = [
  { name: 'cc', main: cc, text: 3200, data: 600 },
  { name: 'c0', main: c0, text: 21000, data: 3000, bss: 6000 },
  { name: 'c1', main: c1, text: 19000, data: 4000, bss: 5000 },
  { name: 'as', main: as, text: 9000, data: 2000, bss: 6000 },
  { name: 'ld', main: ld, text: 7000, data: 1500, bss: 4000 },
];

/** Load a 'cvm:' a.out: a C machine with the program's code and data, started at main with its arguments. */
export function loadC(k: Kernel, body: string, x: Exec): Program | null {
  let obj: CObject;
  try {
    obj = JSON.parse(body) as CObject;
  } catch {
    return null;
  }
  const main = obj.funcs.find((f) => f.name === 'main');
  if (!main) return null;
  const m = new CMachine(obj);
  m.start(x.argv, main.entry);
  return runC(m, k);
}

/** cc for a Unix machine: the driver and its passes, the loader, and the library. */
export function ccPackage(): UnixPackage {
  return {
    programs: CC_PROGRAMS,
    placements: [
      { path: '/bin/cc', program: 'cc' },
      { path: '/lib/c0', program: 'c0' },
      { path: '/lib/c1', program: 'c1' },
      { path: '/bin/as', program: 'as' },
      { path: '/bin/ld', program: 'ld' },
    ],
    install(s: UnixSystem) {
      const k = s.kernel;
      k.defineLoader('cvm', (kk, body, x) => loadC(kk, body, x));
      // the passes ask for the library's names (H7 adds socket, bind… to it)
      // eslint-disable-next-line require-yield
      k.defineSyscall('clib', function* (kk) {
        return cLibraryOf(kk).names;
      });
    },
  };
}
