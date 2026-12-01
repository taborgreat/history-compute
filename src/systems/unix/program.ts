/**
 * How code runs on a Unix machine here.
 *
 * A PROGRAM is a generator that yields system calls (`Sys`) and receives each
 * call's result, like timeshare's programs (src/systems/timeshare/job.ts).
 * The kernel runs it only while its process holds the processor, so a
 * program's computing is spread over as many bursts as the scheduler gives:
 *
 *   function* hello({ argv }: Exec): Program {
 *     yield sys.compute(2_000);                         // 2,000 instructions of the machine's own time
 *     yield sys.write(1, `hello, ${argv[1] ?? 'world'}\n`);
 *     return 0;                                          // the exit status
 *   }
 *
 * KERNEL code (system calls, drivers, file systems) is written the same way
 * one level down: a `KGen` generator that yields `KWait`s (compute in the
 * kernel, sleep on a channel until a wakeup, or wait for an operation such
 * as a disk transfer or a network reply) and returns the call's result. A
 * process that waits in the kernel sleeps there, as it did in the real
 * kernel, and goes on from the same place when woken.
 */
import type { Edition } from './editions';

/** A system call, or any other request a program makes of the kernel. Open-ended: H7 adds 'socket', 'connect'… */
export interface Sys {
  readonly sys: string;
  readonly [arg: string]: unknown;
}

/** A program: yields system calls, receives their results, returns its exit status. */
export type Program = Generator<Sys, number | void, unknown>;

/** What exec hands a new program. */
export interface Exec {
  argv: string[];
  /** The environment (V7 and later; empty before). */
  envp: Record<string, string>;
  /** The edition the machine runs (programs behave as their own edition's did). */
  edition: Edition;
}

/** A program's entry point. */
export type Main = (x: Exec) => Program;

/** A program built into the machine's binaries (`/bin/ls`): its code and the sizes its a.out claims. */
export interface NativeProgram {
  name: string;
  main: Main;
  /** Bytes of text, initialized data and bss in its a.out (estimates of the real binaries). */
  text: number;
  data?: number;
  bss?: number;
}

/** A generator of system calls returning T (a program's helper). */
export type Gen<T> = Generator<Sys, T, unknown>;

/** System call constructors. Results: a number (negative: minus an error number), a string of bytes, or as noted. */
export const sys = {
  /** Compute in user mode: `instr` instructions of this machine (PDP-11-sized ones), as many bursts as the scheduler gives. */
  compute: (instr: number, what?: string): Sys => ({ sys: 'compute', instr: Math.max(0, instr), what }),
  /** Up to `count` bytes: a string ('' at end of file), or -errno. */
  read: (fd: number, count: number): Sys => ({ sys: 'read', fd, count }),
  /** Bytes written, or -errno. */
  write: (fd: number, data: string): Sys => ({ sys: 'write', fd, data }),
  /** mode 0 read, 1 write, 2 both. A file descriptor, or -errno. */
  open: (path: string, mode = 0): Sys => ({ sys: 'open', path, mode }),
  /** Create (or truncate) for writing with permission bits `mode`. */
  creat: (path: string, mode = 0o666): Sys => ({ sys: 'creat', path, mode }),
  close: (fd: number): Sys => ({ sys: 'close', fd }),
  /** [read end, write end] or -errno. */
  pipe: (): Sys => ({ sys: 'pipe' }),
  dup: (fd: number): Sys => ({ sys: 'dup', fd }),
  /** V7's dup2: make `to` a copy of `fd`. */
  dup2: (fd: number, to: number): Sys => ({ sys: 'dup2', fd, to }),
  /**
   * fork: a new process, a copy of this one. The parent receives the child's
   * pid; the child runs `child` (a generator can't be copied, so a program
   * says what its copy does next; the C machine's fork copies itself for real).
   */
  fork: (child: () => Program): Sys => ({ sys: 'fork', child }),
  /** Replace this program by the one in `path`. Returns only on failure (-errno). */
  exec: (path: string, argv: string[], envp?: Record<string, string>): Sys => ({ sys: 'exec', path, argv, envp }),
  /** Wait for a child to die: { pid, status } (status: exit code << 8 | signal), or -ECHILD. */
  wait: (): Sys => ({ sys: 'wait' }),
  exit: (status = 0): Sys => ({ sys: 'exit', status }),
  chdir: (path: string): Sys => ({ sys: 'chdir', path }),
  /** A Stat, or -errno. */
  stat: (path: string): Sys => ({ sys: 'stat', path }),
  fstat: (fd: number): Sys => ({ sys: 'fstat', fd }),
  unlink: (path: string): Sys => ({ sys: 'unlink', path }),
  link: (from: string, to: string): Sys => ({ sys: 'link', from, to }),
  /** Make a directory (V6 and V7 did it with mknod and two links; here one call). */
  mkdir: (path: string, mode = 0o777): Sys => ({ sys: 'mkdir', path, mode }),
  rmdir: (path: string): Sys => ({ sys: 'rmdir', path }),
  chmod: (path: string, mode: number): Sys => ({ sys: 'chmod', path, mode }),
  chown: (path: string, uid: number, gid = -1): Sys => ({ sys: 'chown', path, uid, gid }),
  /** whence 0: from the start, 1: from here, 2: from the end. The new offset. */
  seek: (fd: number, offset: number, whence = 0): Sys => ({ sys: 'seek', fd, offset, whence }),
  getpid: (): Sys => ({ sys: 'getpid' }),
  getppid: (): Sys => ({ sys: 'getppid' }),
  getuid: (): Sys => ({ sys: 'getuid' }),
  getgid: (): Sys => ({ sys: 'getgid' }),
  setuid: (uid: number): Sys => ({ sys: 'setuid', uid }),
  setgid: (gid: number): Sys => ({ sys: 'setgid', gid }),
  /** Seconds since 00:00 GMT, 1 January 1970. */
  time: (): Sys => ({ sys: 'time' }),
  /** Sleep for whole seconds. */
  sleep: (seconds: number): Sys => ({ sys: 'sleep', seconds }),
  /** Send a signal (pid 0: every process on your terminal). */
  kill: (pid: number, sig: number): Sys => ({ sys: 'kill', pid, sig }),
  /** Ignore a signal ('ignore') or take its default action ('default'). Returns the previous setting. */
  signal: (sig: number, action: 'ignore' | 'default'): Sys => ({ sys: 'signal', sig, action }),
  nice: (incr: number): Sys => ({ sys: 'nice', incr }),
  /** The terminal's modes: { echo, lcase, crmod, raw, xtabs, erase, kill } (or -ENOTTY). */
  gtty: (fd: number): Sys => ({ sys: 'gtty', fd }),
  stty: (fd: number, modes: Partial<TtyModes>): Sys => ({ sys: 'stty', fd, modes }),
  /** The name of the terminal on `fd` ('tty0') or -ENOTTY (the library's ttyname did this by searching /dev). */
  ttyname: (fd: number): Sys => ({ sys: 'ttyname', fd }),
  access: (path: string, mode: number): Sys => ({ sys: 'access', path, mode }),
  umask: (mask: number): Sys => ({ sys: 'umask', mask }),
  sync: (): Sys => ({ sys: 'sync' }),
  /**
   * Read a kernel table (ps read the process table out of /dev/mem with the
   * kernel's name list; here the kernel hands over a copy): 'proc' gives
   * PsEntry[], 'hostname' the machine's name.
   */
  kmem: (table: 'proc' | 'hostname'): Sys => ({ sys: 'kmem', table }),
};

/** A terminal's modes, as gtty/stty see them (V6's sgttyb, by name). */
export interface TtyModes {
  echo: boolean;
  /** Upper-case-only terminal: input mapped to lower case, output to upper (V4 on; see tty.ts). */
  lcase: boolean;
  /** RETURN is read as NEWLINE, and NEWLINE goes out as RETURN LINE FEED. */
  crmod: boolean;
  /** Every character as typed, no erase, kill or signals. */
  raw: boolean;
  /** Tabs go out as spaces (the Model 33 has no tab stops). */
  xtabs: boolean;
  erase: string;
  kill: string;
}

/** A process as ps sees it (from the 'proc' table). */
export interface PsEntry {
  pid: number;
  ppid: number;
  uid: number;
  /** V6 process status letter: S sleeping, W waiting, R running or ready, I being created, Z zombie, T stopped. */
  stat: string;
  /** Flags: 01 in core (SLOAD), 02 system process (SSYS)… */
  flag: number;
  pri: number;
  cpu: number;
  nice: number;
  /** Size in 64-byte clicks (V6 ps printed it so). */
  size: number;
  /** Core address in clicks, when in core. */
  addr: number;
  /** What it sleeps on, as a number. */
  wchan: number;
  /** Controlling terminal ('tty0', 'console', or '' for none). */
  tty: string;
  /** Processor time used, seconds (user + system). */
  time: number;
  /** The command and its arguments, as ps could read them from the process's stack. */
  args: string;
  /** This is the process that asked. */
  self: boolean;
}

// ---- kernel side -------------------------------------------------------------------------------------------

/** What kernel code can wait for. */
export type KWait =
  /** Compute in the kernel (system time): copying, searching. */
  | { k: 'cpu'; instr: number }
  /** sleep(chan, pri): until wakeup(chan). Priorities are the edition's (PRIBIO, PPIPE, TTIPRI…). */
  | { k: 'sleep'; chan: object; pri: number; what: string }
  /** Start something that finishes later (a disk transfer, a network reply) and sleep until it calls done(value). */
  | { k: 'io'; start: (done: (v?: unknown) => void) => void; pri: number; what: string };

/** Kernel code: yields waits, returns T. */
export type KGen<T> = Generator<KWait, T, unknown>;

export const kcpu = (instr: number): KWait => ({ k: 'cpu', instr });
export const ksleep = (chan: object, pri: number, what: string): KWait => ({ k: 'sleep', chan, pri, what });
export const kio = (start: (done: (v?: unknown) => void) => void, pri: number, what: string): KWait => ({ k: 'io', start, pri, what });

/** A kernel generator that never waits: returns its value at once. */
// eslint-disable-next-line require-yield
export function* kdone<T>(v: T): KGen<T> {
  return v;
}

/**
 * Run kernel code to the end without the sim (setting a machine up, tests):
 * computing is free; a sleep or an operation that would wait throws.
 */
export function runSync<T>(g: KGen<T>): T {
  let input: unknown = undefined;
  for (;;) {
    const r = g.next(input);
    input = undefined;
    if (r.done) return r.value;
    const w = r.value;
    if (w.k === 'cpu') continue;
    if (w.k === 'io') {
      const got: { v?: unknown; done: boolean } = { done: false };
      w.start((v) => {
        got.v = v;
        got.done = true;
      });
      if (!got.done) throw new Error(`runSync: ${w.what} would wait`);
      input = got.v;
      continue;
    }
    throw new Error(`runSync: ${w.what} would sleep`);
  }
}
