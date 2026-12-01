/**
 * What the C library did for the programs, for programs written here in
 * TypeScript: typed wrappers around the system calls (`yield* read(0, 512)`),
 * line reading, printing, the password file, ctime. Everything still goes
 * through system calls, so the kernel sees (and charges for) every read and
 * write a real program would make.
 *
 *   function* cat({ argv }: Exec): Program {
 *     for (const name of argv.slice(1)) {
 *       const fd = yield* open(name);
 *       if (fd < 0) { yield* eprint(`cat: can't open ${name}\n`); continue; }
 *       for (let s = yield* read(fd, 512); typeof s === 'string' && s; s = yield* read(fd, 512)) yield* print(s);
 *       yield* close(fd);
 *     }
 *     return 0;
 *   }
 */
import { ctime as ctimeOf, localtime, zoneName, type Tz } from './clock';
import type { Edition } from './editions';
import { ERRMSG, isErr } from './errno';
import { sys, type Gen, type Program, type PsEntry, type TtyModes } from './program';
import type { Stat } from './stat';

export const read = function* (fd: number, count: number): Gen<string | number> {
  return (yield sys.read(fd, count)) as string | number;
};

export const write = function* (fd: number, data: string): Gen<number> {
  return (yield sys.write(fd, data)) as number;
};

/** Write all of it to standard output. */
export function* print(s: string): Gen<void> {
  if (s) yield sys.write(1, s);
}

/** Write to the diagnostic output. */
export function* eprint(s: string): Gen<void> {
  if (s) yield sys.write(2, s);
}

export const open = function* (path: string, mode = 0): Gen<number> {
  return (yield sys.open(path, mode)) as number;
};

export const creat = function* (path: string, mode = 0o666): Gen<number> {
  return (yield sys.creat(path, mode)) as number;
};

export const close = function* (fd: number): Gen<number> {
  return (yield sys.close(fd)) as number;
};

export const stat = function* (path: string): Gen<Stat | number> {
  return (yield sys.stat(path)) as Stat | number;
};

export const fstat = function* (fd: number): Gen<Stat | number> {
  return (yield sys.fstat(fd)) as Stat | number;
};

export const seek = function* (fd: number, off: number, whence = 0): Gen<number> {
  return (yield sys.seek(fd, off, whence)) as number;
};

export const time = function* (): Gen<number> {
  return (yield sys.time()) as number;
};

export const getuid = function* (): Gen<number> {
  return (yield sys.getuid()) as number;
};

export const getpid = function* (): Gen<number> {
  return (yield sys.getpid()) as number;
};

export const fork = function* (child: () => Program): Gen<number> {
  return (yield sys.fork(child)) as number;
};

export const wait = function* (): Gen<{ pid: number; status: number } | number> {
  return (yield sys.wait()) as { pid: number; status: number } | number;
};

export const pipe = function* (): Gen<[number, number] | number> {
  return (yield sys.pipe()) as [number, number] | number;
};

export const dup = function* (fd: number): Gen<number> {
  return (yield sys.dup(fd)) as number;
};

export const gtty = function* (fd: number): Gen<TtyModes | number> {
  return (yield sys.gtty(fd)) as TtyModes | number;
};

export const ttyname = function* (fd: number): Gen<string | number> {
  return (yield sys.ttyname(fd)) as string | number;
};

/** Compute: `instr` instructions of the machine's time. */
export function* compute(instr: number, what?: string): Gen<void> {
  if (instr > 0) yield sys.compute(instr, what);
}

/** Read a whole file, or an error number. */
export function* readFile(path: string): Gen<string | number> {
  const fd = yield* open(path);
  if (fd < 0) return fd;
  let out = '';
  for (;;) {
    const s = yield* read(fd, 512);
    if (typeof s === 'number') {
      yield* close(fd);
      return s;
    }
    if (!s) break;
    out += s;
  }
  yield* close(fd);
  return out;
}

/** Read everything from a descriptor (to the end of file). */
export function* readAll(fd: number): Gen<string> {
  let out = '';
  for (;;) {
    const s = yield* read(fd, 512);
    if (typeof s !== 'string' || !s) return out;
    out += s;
  }
}

/** Write a whole file (made or truncated). */
export function* writeFile(path: string, data: string, mode = 0o644): Gen<number> {
  const fd = yield* creat(path, mode);
  if (fd < 0) return fd;
  yield sys.write(fd, data);
  yield* close(fd);
  return 0;
}

/**
 * Reading a descriptor a line at a time, with a buffer as stdio kept one
 * (a terminal gives one line per read anyway).
 */
export class LineReader {
  private buf = '';
  private eof = false;

  constructor(
    readonly fd: number,
    /** Bytes asked for per read: 512 like stdio, or 1 like the Thompson shell (which read a character at a time). */
    readonly chunk = 512,
  ) {}

  /** The next line without its newline, or null at the end. */
  *line(): Gen<string | null> {
    for (;;) {
      const i = this.buf.indexOf('\n');
      if (i >= 0) {
        const l = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        return l;
      }
      if (this.eof) {
        if (!this.buf) return null;
        const l = this.buf;
        this.buf = '';
        return l;
      }
      const s = yield* read(this.fd, this.chunk);
      if (typeof s !== 'string' || !s) this.eof = true;
      else this.buf += s;
    }
  }

  /** The next character, or null at the end. */
  *char(): Gen<string | null> {
    if (!this.buf) {
      if (this.eof) return null;
      const s = yield* read(this.fd, this.chunk);
      if (typeof s !== 'string' || !s) {
        this.eof = true;
        return null;
      }
      this.buf = s;
    }
    const c = this.buf[0];
    this.buf = this.buf.slice(1);
    return c;
  }

  get atEnd(): boolean {
    return this.eof && !this.buf;
  }
}

/** perror: 'name: Permission denied'. */
export function errText(err: number): string {
  return ERRMSG[-err] ?? `Error ${-err}`;
}

export { isErr };

// ---- the password file ---------------------------------------------------------------------------------------------

export interface PasswdEntry {
  name: string;
  /** The encrypted password ('' for none). */
  password: string;
  uid: number;
  gid: number;
  gecos: string;
  dir: string;
  shell: string;
}

/** One line of /etc/passwd, in the edition's format. */
export function parsePasswdLine(line: string, format: Edition['passwdFormat']): PasswdEntry | null {
  const f = line.split(':');
  if (f.length < 4 || !f[0]) return null;
  if (format === 'v1') return { name: f[0], password: f[1] ?? '', uid: Number(f[2]) || 0, gid: 1, gecos: '', dir: f[3] ?? '/', shell: f[4] ?? '' };
  return { name: f[0], password: f[1] ?? '', uid: Number(f[2]) || 0, gid: Number(f[3]) || 0, gecos: f[4] ?? '', dir: f[5] ?? '/', shell: f[6] ?? '' };
}

export function passwdLine(e: PasswdEntry, format: Edition['passwdFormat']): string {
  if (format === 'v1') return `${e.name}:${e.password}:${e.uid}:${e.dir}:${e.shell}`;
  return `${e.name}:${e.password}:${e.uid}:${e.gid}:${e.gecos}:${e.dir}:${e.shell}`;
}

export function* passwd(edition: Edition): Gen<PasswdEntry[]> {
  const s = yield* readFile('/etc/passwd');
  if (typeof s !== 'string') return [];
  return s
    .split('\n')
    .map((l) => parsePasswdLine(l, edition.passwdFormat))
    .filter((e): e is PasswdEntry => !!e);
}

/**
 * crypt: a password's one-way form. The real crypt (V6: a rotor machine;
 * V7: DES, 13 characters from a 2-character salt) is replaced here by a
 * simple hash of the same shape.
 */
export function crypt(pw: string, salt = 'ab'): string {
  const A = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let h1 = 0x12345678 ^ salt.charCodeAt(0);
  let h2 = 0x9abcdef0 ^ salt.charCodeAt(1);
  for (let r = 0; r < 25; r++)
    for (let i = 0; i < pw.length; i++) {
      h1 = Math.imul(h1 ^ pw.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 + pw.charCodeAt(i) + r, 0x5bd1e995) >>> 0;
    }
  let out = salt.slice(0, 2);
  for (let i = 0; i < 11; i++) {
    const v = i < 6 ? (h1 >>> (i * 5)) & 63 : (h2 >>> ((i - 6) * 5)) & 63;
    out += A[v];
  }
  return out;
}

// ---- time --------------------------------------------------------------------------------------------------------

/** date's output for an edition. V1 printed the time without the year; V4–V6 'Sun Sep 16 01:03:52 EDT 1973'. */
export function dateLine(t: number, e: Edition): string {
  const c = ctimeOf(t, e.tz);
  if (e.date === 'v1') {
    const l = localtime(t, e.tz);
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][l.month - 1];
    return `${M} ${l.day} ${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}:${String(l.second).padStart(2, '0')}\n`;
  }
  return `${c.slice(0, 20)}${zoneName(t, e.tz)} ${c.slice(20)}`;
}

// ---- arguments ---------------------------------------------------------------------------------------------------

/** Split leading '-xyz' flags off the arguments (stops at '--' or the first non-flag). */
export function flags(argv: string[]): { flags: Set<string>; args: string[] } {
  const f = new Set<string>();
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      i++;
      break;
    }
    if (!a.startsWith('-') || a === '-') break;
    for (const ch of a.slice(1)) f.add(ch);
  }
  return { flags: f, args: argv.slice(i) };
}

/** The last part of a path. */
export const basename = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p;

export type { PsEntry };
