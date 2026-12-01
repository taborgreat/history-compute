/**
 * The Unix kernel, headless, on the sim clock: one machine (a PDP-11, a VAX)
 * with its process table, its processor, its clock interrupt, its core and
 * swap disk, its terminals and its file systems. No singletons: several
 * kernels run on one sim, each with its hostname (H7 and Z join two on an
 * Ethernet).
 *
 *  - Processes run programs (generators of system calls, program.ts). The
 *    processor runs one process at a time; a system call runs kernel code
 *    (another generator) that may compute, sleep on a channel until a
 *    wakeup, or wait for an operation (a disk transfer). A process that
 *    waits gives up the processor; the scheduler picks the next.
 *  - The clock interrupts HZ times a second while anything is ready: the
 *    running process's p_cpu goes up; once a second priorities are
 *    recomputed and the swapper looks for work; a switch is forced when the
 *    policy says so (sched.ts). The clock is only simulated while it can
 *    change something (the missed seconds are caught up), as timeshare's
 *    supervisor does.
 *  - Core: on the 11/20 (V1) one user program at a time, swapped whole on
 *    every switch while the processor waits (timeshare's SingleImageCore);
 *    with memory management (V4 on) several processes in core, whole ones
 *    swapped in and out by the swapper through the disk while others run
 *    (sched.ts UnixCore).
 *  - Accounting: every process's user and system time, and the processor's
 *    timeline (run, swap, idle) in timeshare's Segment shape.
 *
 * Extension points (README.md): `defineSyscall(name, handler)`,
 * `defineProgram(native)`, `defineDevice(major, open)`,
 * `defineLoader(kind, load)`, `mount(path, fs)`, `attachTerminal(line, port)`,
 * `installFile(p, file)`.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { ExperimentalRoundRobin, SingleImageCore, type CoreModel, type Segment, type SchedulingPolicy, type SwapDevice, type Transfer } from '../timeshare';
import type { TerminalPort } from '../terminal/line';
import { parseAout, payloadKind } from './aout';
import { unixTimeOf } from './clock';
import { swapDeviceOf, type BufferCache, type Disk } from './disk';
import type { Edition, Priorities } from './editions';
import { EACCES, EBADF, EINTR, EINVAL, EMFILE, ENOENT, ENOEXEC, ENOMEM, ENOTDIR, SIGKILL } from './errno';
import { OpenFile, type FileOps, type Pipe } from './file';
import type { FileSystem, Vnode } from './fs';
import { instrTime, tickOf, userBytes, type UnixMachineSpec } from './machines';
import { Proc, STAT_LETTER } from './proc';
import { runSync, type Exec, type KGen, type KWait, type Main, type NativeProgram, type Program, type PsEntry, type Sys } from './program';
import { UnixCore, UnixScheduler } from './sched';
import { isDir, permits, type Access, type Stat } from './stat';
import { Tty } from './tty';

export type SyscallHandler = (k: Kernel, p: Proc, call: Sys) => KGen<unknown>;
/** Open a character device's minor number: its file operations, or -errno. */
export type DeviceOpen = (k: Kernel, minor: number, p: Proc) => FileOps | number;
/** Turn an a.out payload of one kind into a running program. */
export type Loader = (k: Kernel, body: string, x: Exec, p: Proc) => Program | null;

/** Bytes of each process's user area and kernel stack (V6 USIZE: 16 blocks of 64 bytes), and its first stack. */
export const USIZE = 1024;
export const SSIZE = 1280;
/** Instructions for a trap into the kernel and back (an estimate). */
const TRAP_INSTR = 60;
/** Instructions per path component looked up, and per byte copied between user and kernel (estimates). */
const NAMEI_INSTR = 150;
const COPY_INSTR = 0.5;

/** One system call as the Paper lens shows it. */
export interface SyscallRecord {
  t: Time;
  pid: number;
  name: string;
  call: string;
  args: string;
  result: string;
  /** The process's descriptors after the call ('0 tty0 · 1 pipe 3 · 2 tty0'). */
  fds: string;
}

type Cpu =
  | { kind: 'idle'; since: Time }
  | { kind: 'swap'; p: Proc; since: Time }
  | { kind: 'run'; p: Proc; since: Time; segStart: Time; used: Time; allot: Time; event: EventHandle | null };

/** A finished exit: the process is a zombie now. */
const EXITED = Symbol('exited');

const PALETTE = ['#e8b04a', '#5fb0e0', '#79d08a', '#e07a9a', '#b392f0', '#e0915a', '#58c8b8', '#c8c860'];

export interface KernelOptions {
  hostname: string;
  edition: Edition;
  /** The machine (default: the edition's). */
  machine?: UnixMachineSpec;
  root: FileSystem;
  swapDisk: Disk;
  /** First block of the swap area on the swap disk. */
  swapBlock: number;
  cache?: BufferCache | null;
}

export class Kernel {
  readonly hostname: string;
  readonly edition: Edition;
  readonly machine: UnixMachineSpec;
  readonly pri: Priorities;
  readonly root: FileSystem;
  readonly rootVnode: Vnode;
  readonly swapDisk: Disk;
  readonly swapDevice: SwapDevice;
  readonly cache: BufferCache | null;
  /** The process table (zombies included until their parent waits). */
  readonly procs: Proc[] = [];
  readonly ttys = new Map<string, Tty>();
  readonly syscalls = new Map<string, SyscallHandler>();
  readonly programs = new Map<string, NativeProgram>();
  readonly devices = new Map<number, DeviceOpen>();
  readonly loaders = new Map<string, Loader>();
  /** Mount points: the vnode mounted on, and the file system's root that replaces it. */
  readonly mounts = new Map<Vnode, FileSystem>();
  readonly mountedOn = new Map<FileSystem, Vnode>();
  readonly policy: SchedulingPolicy<Proc>;
  readonly core: CoreModel;
  /** Several processes in core at once (memory management). */
  readonly multiprogramming: boolean;
  /** The processor's time, newest last. */
  readonly timeline: Segment<Proc>[] = [];
  /** Swaps done: who, which way, when. */
  readonly swaps: { p: Proc; dir: 'in' | 'out'; t0: Time; t1: Time }[] = [];
  /** Colours for the views, by user id. */
  readonly userColors = new Map<number, string>();
  /** Processes that have ended recently (for the board to fade them out). */
  readonly gone: Proc[] = [];
  /** Clock ticks, seconds, and processor time used and idle since boot. */
  ticks = 0;
  busyTime = 0;
  swapWait = 0;
  // events
  readonly changed = new Emitter<void>();
  readonly syscalled = new Emitter<SyscallRecord>();
  readonly forked = new Emitter<{ parent: Proc; child: Proc }>();
  readonly execed = new Emitter<{ p: Proc; path: string; argv: string[] }>();
  readonly exited = new Emitter<Proc>();
  readonly piped = new Emitter<Pipe>();
  readonly ticked = new Emitter<{ n: number; t: Time; running: Proc | null }>();
  readonly swapped = new Emitter<{ p: Proc; dir: 'in' | 'out'; t0: Time; t1: Time }>();
  /** Every Paper-worthy call is recorded; turn off for speed. */
  recordCalls = true;

  private cpu: Cpu;
  private clock: EventHandle | null = null;
  private lastSecond = 0;
  private nextPid = 0;
  private colorIx = 0;
  private swapperBusy = false;
  private swapperWanted = false;
  private disposed = false;
  private readonly timers = new Set<EventHandle>();
  private lastRunning: Proc | null = null;
  private readonly pipes = new Set<Pipe>();

  constructor(
    readonly sim: Sim,
    opts: KernelOptions,
  ) {
    this.hostname = opts.hostname;
    this.edition = opts.edition;
    this.machine = opts.machine ?? opts.edition.machine;
    this.pri = opts.edition.pri;
    this.root = opts.root;
    this.rootVnode = opts.root.root;
    this.swapDisk = opts.swapDisk;
    this.cache = opts.cache ?? null;
    this.swapDevice = swapDeviceOf(opts.swapDisk, opts.swapBlock);
    this.multiprogramming = this.machine.memoryManagement;
    const userWords = Math.floor(userBytes(this.machine) / 2);
    if (opts.edition.sched === 'v1' || !this.multiprogramming) {
      // the First Edition: one program in core, swapped whole on every change; a 30-tick quantum
      this.policy = new ExperimentalRoundRobin<Proc>({ quantum: (30 * 1e6) / this.machine.hz });
      this.core = new SingleImageCore({ size: userWords, swapTo: [this.swapDevice], commands: this.swapDevice, overlap: false });
    } else {
      this.policy = new UnixScheduler({
        variant: opts.edition.sched === 'v7' ? 'v7' : opts.edition.sched === 'bsd' ? 'bsd' : 'v6',
        pri: this.pri,
        hz: this.machine.hz,
        procs: () => this.procs,
        eligible: (p) => p.loaded && !p.locked,
      });
      this.core = new UnixCore({ size: userWords, swapTo: this.swapDevice });
    }
    this.swapBase = opts.swapBlock;
    // process 0 is the swapper where there is one; the First Edition's first process is init, 1
    this.nextPid = this.multiprogramming ? 0 : 1;
    this.cpu = { kind: 'idle', since: sim.now };
    this.lastSecond = Math.floor(sim.now / 1e6);
  }

  private readonly swapBase: number;

  get unix(): UnixScheduler | null {
    return this.policy instanceof UnixScheduler ? this.policy : null;
  }

  /** The scheduler as this machine's people knew it (the First Edition runs timeshare's round robin, named for 1961 there). */
  get schedName(): string {
    return this.unix ? this.policy.name : 'round robin, a 30-tick quantum (the First Edition)';
  }

  get schedParams(): Record<string, string | number> {
    if (this.unix) return this.policy.params;
    return { quantum: `30 ticks of the ${this.machine.hz} Hz clock (${(30 / this.machine.hz).toFixed(1)} s)`, order: 'every ready process in turn', core: 'one user program at a time: the others wait on the drum' };
  }

  // ---- extension points ---------------------------------------------------------------------------------------
  defineSyscall(name: string, handler: SyscallHandler): void {
    this.syscalls.set(name, handler);
  }

  defineProgram(p: NativeProgram): void {
    this.programs.set(p.name, p);
  }

  defineDevice(major: number, open: DeviceOpen): void {
    this.devices.set(major, open);
  }

  defineLoader(kind: string, load: Loader): void {
    this.loaders.set(kind, load);
  }

  /** Mount a file system on a directory (I5: a server's files over NFS). */
  mount(path: string, fs: FileSystem): void {
    const init = this.procs.find((p) => p.pid === 0) ?? null;
    const r = runSync(this.namei(init, path));
    if (typeof r === 'number') throw new Error(`mount: ${path}: error ${r}`);
    this.mounts.set(r.vnode, fs);
    this.mountedOn.set(fs, r.vnode);
  }

  /** A terminal line: plug a terminal's port in (a Model 33: `upperOnly`). The special file /dev/NAME must exist. */
  attachTerminal(line: string, port: TerminalPort | null, opts: { upperOnly?: boolean } = {}): Tty {
    const tty = this.ttyFor(line);
    if (port) tty.attach(port, opts);
    return tty;
  }

  /** The tty for a line name ('tty0', 'console'), made when first asked for. */
  ttyFor(line: string): Tty {
    let t = this.ttys.get(line);
    if (!t) {
      const c = this.edition.chars;
      t = new Tty(this, line, this.ttys.size, { intr: c.intr, quit: c.quit, eof: c.eof, erase: c.erase, kill: c.kill, lcaseOutput: this.edition.lcaseOutput });
      this.ttys.set(line, t);
    }
    return t;
  }

  /** Give a process a new descriptor for an open file. Returns the descriptor or -EMFILE. */
  installFile(p: Proc, f: OpenFile): number {
    const fd = p.freeFd();
    if (fd < 0) return -EMFILE;
    p.fds[fd] = f;
    return fd;
  }

  getFile(p: Proc, fd: number): OpenFile | null {
    if (fd < 0 || fd >= p.fds.length) return null;
    return p.fds[fd];
  }

  /** Close a descriptor: the open file goes when its last descriptor does. */
  closeFd(p: Proc, fd: number): number {
    const f = this.getFile(p, fd);
    if (!f) return -EBADF;
    p.fds[fd] = null;
    this.release(f);
    return 0;
  }

  release(f: OpenFile): void {
    f.refs--;
    if (f.refs <= 0) f.ops.close?.(this, f);
  }

  /** @internal a pipe's contents changed (for the board). */
  pipeChanged(pipe: Pipe): void {
    if (pipe.readers <= 0 && pipe.writers <= 0) this.pipes.delete(pipe);
    else this.pipes.add(pipe);
    this.piped.emit(pipe);
  }

  /** Pipes with an end still open. */
  get openPipes(): Pipe[] {
    return [...this.pipes];
  }

  // ---- time -----------------------------------------------------------------------------------------------------
  /** Seconds since 1970 by this machine's clock. */
  unixTime(): number {
    return unixTimeOf(this.sim, this.edition.tz);
  }

  // ---- processes ------------------------------------------------------------------------------------------------
  private allocPid(): number {
    for (let tries = 0; tries < 40000; tries++) {
      const pid = this.nextPid++;
      if (this.nextPid >= 30000) this.nextPid = 2;
      if (!this.procs.some((p) => p.pid === pid)) return pid;
    }
    return -1;
  }

  colorFor(uid: number): string {
    let c = this.userColors.get(uid);
    if (!c) {
      c = PALETTE[this.colorIx++ % PALETTE.length];
      this.userColors.set(uid, c);
    }
    return c;
  }

  private newProc(ppid: number, uid: number, gid: number, cwd: Vnode, name: string): Proc {
    const p = new Proc(this.allocPid(), ppid, uid, gid, cwd, this.edition.nofile, this.sim.now, name, this.colorFor(uid));
    p.pri = this.pri.PUSER;
    p.nice = this.pri.NZERO;
    p.swapBlock = this.swapBase;
    this.procs.push(p);
    return p;
  }

  /** The swapper (V4 on: process 0, a system process that never runs a program here). */
  private makeSwapper(): void {
    if (!this.multiprogramming || this.procs.some((p) => p.pid === 0)) return;
    const s = this.newProc(0, 0, 0, this.rootVnode, 'swapper');
    s.system = true;
    s.stat = 'SSLEEP';
    s.pri = this.pri.PSWP;
    s.what = 'the swapper';
    s.wchan = {};
  }

  /**
   * Start a process running a program directly (init at boot; tests). Its
   * descriptors are none, its directory the root, its user `uid`.
   */
  spawn(path: string, argv: string[], opts: { uid?: number; gid?: number; ppid?: number; envp?: Record<string, string>; tty?: Tty | null } = {}): Proc {
    this.makeSwapper();
    const p = this.newProc(opts.ppid ?? 0, opts.uid ?? 0, opts.gid ?? 0, this.rootVnode, argv[0] ?? path);
    p.tty = opts.tty ?? null;
    p.stat = 'SRUN';
    // the program comes from exec, done by the new process itself (as /etc/init was by the hand-made process 1)
    p.user = (function* (): Program {
      const r = yield { sys: 'exec', path, argv, envp: opts.envp ?? {} };
      return typeof r === 'number' ? 1 : 0;
    })();
    p.bytes = USIZE + SSIZE;
    p.words = Math.ceil(p.bytes / 2);
    if (this.core instanceof UnixCore) this.core.place(p);
    else p.low = 0;
    this.policy.enter(p, 'command', this.sim.now);
    this.changed.emit();
    this.armClock();
    this.dispatch();
    return p;
  }

  proc(pid: number): Proc | null {
    return this.procs.find((p) => p.pid === pid) ?? null;
  }

  /** Processes alive (not zombies, not the swapper). */
  get live(): Proc[] {
    return this.procs.filter((p) => p.alive && !p.system);
  }

  /** What the processor is doing. */
  get running(): Proc | null {
    return this.cpu.kind === 'run' ? this.cpu.p : null;
  }

  get swappingIn(): Proc | null {
    return this.cpu.kind === 'swap' ? this.cpu.p : null;
  }

  // ---- sleep and wakeup ----------------------------------------------------------------------------------------
  /** Wake every process asleep on `chan`. */
  wakeup(chan: object): void {
    for (const p of this.procs) if (p.wchan === chan && (p.stat === 'SSLEEP' || p.stat === 'SWAIT')) this.setrun(p);
  }

  private interruptible(pri: number): boolean {
    return this.edition.sched === 'v6' || this.edition.sched === 'v1' ? pri >= this.pri.PZERO : pri > this.pri.PZERO;
  }

  private setrun(p: Proc): void {
    if (!p.alive) return;
    p.stat = 'SRUN';
    p.wchan = null;
    p.wait = null;
    p.what = '';
    this.policy.enter(p, 'resume', this.sim.now);
    if (!p.loaded && this.multiprogramming) this.wantSwapper();
    this.changed.emit();
    this.armClock();
    this.dispatch();
  }

  /** Send a signal (the kernel's psignal). */
  psignal(p: Proc, sig: number): void {
    if (!p.alive || p.system) return;
    if (sig !== SIGKILL && p.ignored.has(sig)) return;
    if (!p.killedBy) p.killedBy = sig;
    // an interruptible sleep is broken: the call returns EINTR and the signal is acted on
    if ((p.stat === 'SWAIT' || p.stat === 'SSLEEP') && p.wait && this.interruptible(p.pri)) {
      if (p.kgen) {
        try {
          p.kgen.return(undefined);
        } catch {
          /* closed anyway */
        }
        p.kgen = null;
      }
      p.input = -EINTR;
      this.setrun(p);
    }
    this.changed.emit();
  }

  /** Signal every process whose controlling terminal this is (the interrupt and quit keys). */
  signalTty(tty: Tty, sig: number): void {
    for (const p of [...this.procs]) if (p.tty === tty && p.alive) this.psignal(p, sig);
  }

  // ---- the processor -------------------------------------------------------------------------------------------
  private dispatch(): void {
    if (this.cpu.kind !== 'idle' || this.disposed) return;
    const next = this.policy.peek();
    if (!next) return;
    this.policy.take(next);
    if (!next.loaded) {
      if (this.multiprogramming) {
        // the scheduler offers only processes in core; put it back for the swapper
        this.policy.enter(next, 'preempted', this.sim.now);
        this.wantSwapper();
        return;
      }
      this.swapInWhole(next);
      return;
    }
    this.startRun(next);
  }

  /** V1: the one program in core goes out to the drum and the next comes in; the processor waits. */
  private swapInWhole(next: Proc): void {
    this.closeSegment();
    const t0 = this.sim.now;
    this.cpu = { kind: 'swap', p: next, since: t0 };
    const plan = this.core.plan(next, this.procs.filter((p) => p.alive), this.lastRunning, this.sim.rng);
    const steps = [...plan.transfers];
    const go = () => {
      const t = steps.shift();
      if (!t) {
        this.core.commit(plan);
        const t1 = this.sim.now;
        this.timeline.push({ t0, t1, kind: 'swap', session: next, transfers: plan.transfers });
        this.trimTimeline();
        this.swapWait += t1 - t0;
        for (const tr of plan.transfers) {
          const rec = { p: tr.image as Proc, dir: tr.dir === 'dump' ? ('out' as const) : ('in' as const), t0, t1 };
          this.swaps.push(rec);
          this.swapped.emit(rec);
        }
        if (this.swaps.length > 400) this.swaps.splice(0, this.swaps.length - 300);
        this.cpu = { kind: 'idle', since: t1 };
        if (next.alive && next.stat === 'SRUN') this.startRun(next);
        else this.dispatch();
        return;
      }
      this.diskTransfer(t, go);
    };
    this.changed.emit();
    go();
  }

  /** One transfer of a whole process to or from the swap area, through the disk's queue. */
  private diskTransfer(t: Transfer, done: () => void): void {
    const p = t.image as Proc;
    const blocks = Math.max(1, Math.ceil(t.words / 256));
    this.swapDisk.request({ block: p.swapBlock, count: blocks, write: t.dir === 'dump', what: `${t.dir === 'dump' ? 'swapping out' : 'swapping in'} ${p.pid} ${p.name}`, done });
  }

  private startRun(p: Proc): void {
    this.closeSegment();
    const allot = this.policy.allotment(p);
    this.cpu = { kind: 'run', p, since: this.sim.now, segStart: this.sim.now, used: 0, allot, event: null };
    p.lastRan = this.sim.now;
    this.lastRunning = p;
    if (this.unix) this.unix.running = p;
    this.changed.emit();
    this.proceed();
  }

  private endRun(): void {
    const c = this.cpu;
    if (c.kind === 'run') {
      if (c.event) {
        this.sim.cancel(c.event);
        this.account(c);
        c.event = null;
      }
      this.closeSegment();
      this.cpu = { kind: 'idle', since: this.sim.now };
      if (this.unix) this.unix.running = null;
    }
    this.changed.emit();
    this.dispatch();
  }

  /** The running process gives the processor back but stays ready. */
  private preempt(): void {
    const c = this.cpu;
    if (c.kind !== 'run') return;
    const p = c.p;
    this.endRunQuiet();
    if (p.alive && p.stat === 'SRUN') this.policy.enter(p, 'preempted', this.sim.now);
    this.changed.emit();
    this.dispatch();
  }

  private endRunQuiet(): void {
    const c = this.cpu;
    if (c.kind !== 'run') return;
    if (c.event) {
      this.sim.cancel(c.event);
      this.account(c);
      c.event = null;
    }
    this.closeSegment();
    this.cpu = { kind: 'idle', since: this.sim.now };
    if (this.unix) this.unix.running = null;
  }

  private account(c: Extract<Cpu, { kind: 'run' }>): void {
    const el = this.sim.now - c.segStart;
    if (el <= 0) return;
    const p = c.p;
    c.used += el;
    if (p.computeMode === 'user') p.utime += el;
    else p.stime += el;
    this.busyTime += el;
    p.computeLeft = Math.max(0, p.computeLeft - el / this.machine.instrUs);
    c.segStart = this.sim.now;
  }

  /** The running process goes on: computing, or its next step in the kernel or in its program. */
  private proceed(): void {
    for (let guard = 0; guard < 100_000; guard++) {
      const c = this.cpu;
      if (c.kind !== 'run') return;
      const p = c.p;
      if (p.computeLeft > 0.5) {
        const dt = instrTime(this.machine, p.computeLeft);
        c.segStart = this.sim.now;
        c.event = this.sim.after(dt, () => this.computed(), `${p.pid} ${p.name} computes`);
        return;
      }
      p.computeLeft = 0;
      if (p.kgen) {
        const input = p.input;
        p.input = undefined;
        let r: IteratorResult<KWait, unknown>;
        try {
          r = p.kgen.next(input);
        } catch (err) {
          // a fault in kernel code: the process dies (and the error is reported once)
          console.error(err);
          r = { done: true, value: -EINVAL };
          p.killedBy = 12;
        }
        if (r.done) {
          p.kgen = null;
          if (r.value === EXITED || p.stat === 'SZOMB') return this.endRun();
          p.input = r.value;
          if (!this.returnToUser(p)) return;
          continue;
        }
        const w = r.value;
        if (w.k === 'cpu') {
          p.computeLeft = w.instr;
          p.computeMode = 'kernel';
          continue;
        }
        this.block(p, w);
        return this.endRun();
      }
      // user mode
      if (p.killedBy) {
        this.startExit(p, p.killedBy & 0x7f);
        continue;
      }
      const user = p.user;
      if (!user) {
        this.startExit(p, 0);
        continue;
      }
      const input = p.input;
      p.input = undefined;
      let r: IteratorResult<Sys, number | void>;
      try {
        r = user.next(input);
      } catch (err) {
        // a program that throws dies of a "bus error" (the error is reported once)
        console.error(err);
        p.killedBy = 10;
        continue;
      }
      if (r.done) {
        this.startExit(p, ((r.value ?? 0) & 0xff) << 8);
        continue;
      }
      const op = r.value;
      if (op.sys === 'compute') {
        p.computeLeft = Number(op.instr) || 0;
        p.computeMode = 'user';
        continue;
      }
      const h = this.syscalls.get(op.sys);
      if (!h) {
        // V6: a bad system call is SIGSYS
        p.killedBy = 12;
        continue;
      }
      p.call = op.sys;
      p.kgen = this.traced(p, op, h(this, p, op));
      p.computeLeft = TRAP_INSTR;
      p.computeMode = 'kernel';
    }
    console.error(`unix ${this.hostname}: process ${this.running?.pid} looped without waiting`);
    this.endRun();
  }

  /** The system call is done: back to user mode. Signals, the user priority, a forced switch. False if it gave up the processor. */
  private returnToUser(p: Proc): boolean {
    p.call = '';
    if (p.killedBy) return true; // the loop starts its exit
    const u = this.unix;
    if (u) u.setpri(p);
    const c = this.cpu;
    if (c.kind === 'run' && c.used >= c.allot) {
      this.policy.expired(p, this.sim.now);
      this.endRunQuiet();
      this.dispatch();
      return false;
    }
    const cand = this.policy.peek();
    if (cand && this.policy.preempts(cand, p, c.kind === 'run' ? c.used : 0)) {
      this.preempt();
      return false;
    }
    if (!cand && u) u.runrun = false;
    if (!p.loaded) {
      // exec grew it past free core: it waits for the swapper to bring it back
      this.endRunQuiet();
      this.policy.enter(p, 'preempted', this.sim.now);
      this.wantSwapper();
      this.dispatch();
      return false;
    }
    return true;
  }

  private computed(): void {
    const c = this.cpu;
    if (c.kind !== 'run' || !c.event) return;
    this.account(c);
    c.event = null;
    c.p.computeLeft = 0;
    const p = c.p;
    // a quantum (V1) runs out at the end of a stretch of user computing
    if (p.computeMode === 'user' && c.used >= c.allot && !p.kgen) {
      this.policy.expired(p, this.sim.now);
      this.endRunQuiet();
      this.dispatch();
      return;
    }
    this.proceed();
  }

  private block(p: Proc, w: KWait): void {
    if (w.k === 'cpu') return;
    p.wait = w;
    p.pri = w.pri;
    p.what = w.what;
    p.stat = this.interruptible(w.pri) ? 'SWAIT' : 'SSLEEP';
    // a fatal signal already waiting breaks an interruptible sleep at once
    if (p.killedBy && this.interruptible(w.pri)) {
      try {
        p.kgen?.return(undefined);
      } catch {
        /* closed */
      }
      p.kgen = null;
      p.input = -EINTR;
      p.stat = 'SRUN';
      p.wait = null;
      this.policy.enter(p, 'resume', this.sim.now);
      return;
    }
    if (w.k === 'sleep') {
      p.wchan = w.chan;
      return;
    }
    const token = {};
    p.wchan = token;
    w.start((v) => {
      if (p.wchan !== token) return;
      p.input = v;
      this.setrun(p);
    });
  }

  // ---- exit -----------------------------------------------------------------------------------------------------
  private startExit(p: Proc, status: number): void {
    p.kgen = this.exitGen(p, status);
    p.call = 'exit';
    p.computeLeft = TRAP_INSTR;
    p.computeMode = 'kernel';
    p.killedBy = 0;
  }

  /** exit: close everything, give up core, become a zombie for the parent to collect. Status: code << 8 | signal. */
  *exitGen(p: Proc, status: number): KGen<unknown> {
    yield { k: 'cpu', instr: 200 };
    for (let fd = 0; fd < p.fds.length; fd++) if (p.fds[fd]) this.closeFd(p, fd);
    try {
      p.user?.return(undefined);
    } catch {
      /* closed */
    }
    p.user = null;
    this.core.release(p);
    p.stat = 'SZOMB';
    p.exitStatus = status;
    p.ended = this.sim.now;
    p.wchan = null;
    p.wait = null;
    p.what = '';
    this.policy.remove(p);
    // children go to init
    for (const c of this.procs) if (c.ppid === p.pid && c !== p) c.ppid = 1;
    const init = this.proc(1);
    if (init) this.wakeup(init);
    const parent = this.proc(p.ppid);
    if (parent) this.wakeup(parent);
    this.gone.push(p);
    if (this.gone.length > 40) this.gone.splice(0, this.gone.length - 30);
    this.record(p, 'exit', `${status >> 8}${status & 0x7f ? ` (signal ${status & 0x7f})` : ''}`, '');
    this.exited.emit(p);
    this.changed.emit();
    return EXITED;
  }

  /** wait's work: a zombie child collected, or none yet. */
  reap(p: Proc): { pid: number; status: number } | 'none' | 'wait' {
    const kids = this.procs.filter((c) => c.ppid === p.pid && c !== p);
    if (!kids.length) return 'none';
    const z = kids.find((c) => c.stat === 'SZOMB');
    if (!z) return 'wait';
    this.procs.splice(this.procs.indexOf(z), 1);
    p.cutime += z.utime + z.cutime;
    p.cstime += z.stime + z.cstime;
    this.changed.emit();
    return { pid: z.pid, status: z.exitStatus };
  }

  // ---- fork and exec helpers (the system calls are in syscalls.ts) --------------------------------------------
  /** A copy of `p` running `child` (fork). Null if the process table is full. */
  forkProc(p: Proc, child: () => Program): Proc | null {
    if (this.live.length >= this.edition.nproc) return null;
    const c = this.newProc(p.pid, p.uid, p.gid, p.cwd, p.name);
    c.ruid = p.ruid;
    c.args = [...p.args];
    c.path = p.path;
    c.text = p.text;
    c.data = p.data;
    c.tty = p.tty;
    c.umask = p.umask;
    c.nice = p.nice;
    c.color = p.color;
    for (const s of p.ignored) c.ignored.add(s);
    for (let i = 0; i < p.fds.length; i++) {
      const f = p.fds[i];
      if (f) {
        c.fds[i] = f;
        f.refs++;
      }
    }
    c.bytes = p.bytes;
    c.words = p.words;
    c.user = child();
    c.pri = this.pri.PUSER;
    c.cpu = 0;
    if (this.core instanceof UnixCore) {
      // the copy goes into core if there is room, else straight onto the swap disk
      if (!this.core.place(c)) {
        c.low = c.words;
        c.device = this.swapDevice;
        this.swapDisk.request({ block: c.swapBlock, count: Math.ceil(c.words / 256), write: true, what: `fork: copy of ${p.pid} to the swap area` });
      }
    } else {
      // V1: the copy is written to the drum, and runs when its turn comes
      c.low = c.words;
      c.device = this.swapDevice;
    }
    c.stat = 'SRUN';
    this.policy.enter(c, 'resume', this.sim.now);
    if (!c.loaded && this.multiprogramming) this.wantSwapper();
    this.forked.emit({ parent: p, child: c });
    this.changed.emit();
    this.armClock();
    return c;
  }

  /** Make a running program from an a.out's bytes, or an error. */
  loadProgram(p: Proc, bytes: string, x: Exec): { program: Program; text: number; data: number; bss: number } | number {
    const a = parseAout(bytes);
    if (!a) return -ENOEXEC;
    const pk = payloadKind(a.payload);
    if (!pk) return -ENOEXEC;
    let program: Program | null = null;
    if (pk.kind === 'prog') {
      const n = this.programs.get(pk.body);
      if (!n) return -ENOEXEC;
      program = n.main(x);
    } else {
      const load = this.loaders.get(pk.kind);
      if (!load) return -ENOEXEC;
      program = load(this, pk.body, x, p);
    }
    if (!program) return -ENOEXEC;
    return { program, text: a.header.text, data: a.header.data, bss: a.header.bss };
  }

  /** Give a process a new image size (exec). False if it can never fit. */
  resize(p: Proc, bytes: number): boolean {
    const words = Math.ceil(bytes / 2);
    if (words > this.core.size) return false;
    p.bytes = bytes;
    p.words = words;
    if (this.core instanceof UnixCore) this.core.place(p);
    else p.low = 0;
    return true;
  }

  // ---- the swapper (V4 on) -------------------------------------------------------------------------------------
  private wantSwapper(): void {
    if (!this.multiprogramming) return;
    this.swapperWanted = true;
    if (!this.swapperBusy) {
      const h = this.sim.after(0, () => {
        this.timers.delete(h);
        this.runSwapper();
      }, 'the swapper wakes');
      this.timers.add(h);
    }
  }

  /** sched(): bring in the ready process out longest, making room as the rules allow; one move at a time. */
  private runSwapper(): void {
    if (this.swapperBusy || this.disposed || !(this.core instanceof UnixCore)) return;
    this.swapperWanted = false;
    const core = this.core;
    const out = this.procs.filter((p) => p.alive && !p.system && p.stat === 'SRUN' && !p.loaded).sort((a, b) => b.time - a.time);
    const next = out[0];
    if (!next) return;
    const plan = core.plan(next, this.procs.filter((p) => p.alive), this.running, this.sim.rng);
    if (!plan.transfers.length) return; // nothing can be moved yet: try again next second
    this.swapperBusy = true;
    const steps = [...plan.transfers];
    const go = () => {
      const t = steps.shift();
      if (!t) {
        this.swapperBusy = false;
        this.changed.emit();
        this.dispatch();
        if (this.swapperWanted || this.procs.some((p) => p.alive && !p.system && p.stat === 'SRUN' && !p.loaded)) this.wantSwapper();
        return;
      }
      const p = t.image as Proc;
      const t0 = this.sim.now;
      p.locked = true;
      if (t.dir === 'dump') {
        // it can't run while it is being written out
        if (this.running === p) {
          this.preempt();
        }
        this.policy.remove(p);
      }
      this.diskTransfer(t, () => {
        p.locked = false;
        core.commitTransfer(t);
        p.time = 0;
        const rec = { p, dir: t.dir === 'dump' ? ('out' as const) : ('in' as const), t0, t1: this.sim.now };
        this.swaps.push(rec);
        if (this.swaps.length > 400) this.swaps.splice(0, this.swaps.length - 300);
        this.swapped.emit(rec);
        if (t.dir === 'dump' && p.stat === 'SRUN') this.policy.enter(p, 'preempted', this.sim.now);
        if (t.dir === 'load' && p.stat === 'SRUN') this.policy.enter(p, 'resume', this.sim.now);
        this.changed.emit();
        this.armClock();
        this.dispatch();
        go();
      });
      this.changed.emit();
    };
    go();
  }

  // ---- the clock -------------------------------------------------------------------------------------------------
  private needsClock(): boolean {
    if (this.cpu.kind !== 'idle' || this.swapperBusy) return true;
    return this.procs.some((p) => p.stat === 'SRUN' && p.alive && !p.system);
  }

  armClock(): void {
    if (this.clock || this.disposed) return;
    this.catchUp();
    const tick = tickOf(this.machine);
    const at = (Math.floor(this.sim.now / tick + 1e-9) + 1) * tick;
    this.clock = this.sim.at(
      at,
      () => {
        this.clock = null;
        this.tick();
        if (this.needsClock()) this.armClock();
      },
      'the clock interrupts',
    );
  }

  /** Seconds that passed with nothing to do: age the processes as the clock would have. */
  private catchUp(): void {
    const s = Math.floor(this.sim.now / 1e6);
    const missed = s - this.lastSecond;
    if (missed <= 0) return;
    this.lastSecond = s;
    const u = this.unix;
    if (u) for (let i = 0; i < Math.min(missed, 130); i++) u.second();
    else for (const p of this.procs) if (p.time < 127) p.time = Math.min(127, p.time + missed);
  }

  private tick(): void {
    this.ticks++;
    const now = this.sim.now;
    const c = this.cpu;
    if (c.kind === 'run') {
      if (c.event) this.account(c);
      if (c.p.cpu < 255) c.p.cpu++;
    }
    this.policy.tick(now);
    // once a second: priorities (in the policy), and the swapper looks for work
    const s = Math.floor(now / 1e6);
    if (s > this.lastSecond) {
      const u = this.unix;
      const n = s - this.lastSecond;
      this.lastSecond = s;
      if (u) for (let i = 0; i < Math.min(n, 130); i++) u.second();
      else for (const p of this.procs) if (p.time < 127) p.time++;
      if (this.multiprogramming) this.wantSwapper();
    }
    // the interrupted process returns to user mode: a forced switch, or its quantum is over
    if (c.kind === 'run' && c.event && c.p.computeMode === 'user') {
      const p = c.p;
      if (c.used >= c.allot) {
        this.policy.expired(p, now);
        this.endRunQuiet();
        this.dispatch();
      } else {
        const cand = this.policy.peek();
        if (cand && this.policy.preempts(cand, p, c.used)) this.preempt();
        else if (!cand && this.unix) this.unix.runrun = false;
      }
    }
    if (this.cpu.kind === 'idle') this.dispatch();
    this.ticked.emit({ n: this.ticks, t: now, running: this.running });
  }

  // ---- the timeline -----------------------------------------------------------------------------------------------
  private closeSegment(): void {
    const now = this.sim.now;
    const c = this.cpu;
    if (c.kind === 'idle' && now > c.since) this.timeline.push({ t0: c.since, t1: now, kind: 'idle', session: null });
    if (c.kind === 'run' && now > c.since) this.timeline.push({ t0: c.since, t1: now, kind: 'run', session: c.p });
    if (c.kind === 'run' || c.kind === 'idle') c.since = now;
    this.trimTimeline();
  }

  private trimTimeline(): void {
    if (this.timeline.length > 6000) this.timeline.splice(0, this.timeline.length - 4000);
  }

  /** The segment in progress (to draw up to now). */
  openSegment(): Segment<Proc>[] {
    const now = this.sim.now;
    const c = this.cpu;
    if (c.kind === 'idle') return [{ t0: c.since, t1: now, kind: 'idle', session: null }];
    if (c.kind === 'swap') return [{ t0: c.since, t1: now, kind: 'swap', session: c.p }];
    return [{ t0: c.since, t1: now, kind: 'run', session: c.p }];
  }

  /** Share of the processor running processes, waiting for swaps (V1), and idle, since `from` (default the last minute). */
  utilization(from = this.sim.now - 60e6): { run: number; swap: number; idle: number } {
    const now = this.sim.now;
    let run = 0;
    let swap = 0;
    for (const g of [...this.timeline, ...this.openSegment()]) {
      const a = Math.max(from, g.t0);
      const b = Math.min(now, g.t1);
      if (b <= a) continue;
      if (g.kind === 'run') run += b - a;
      else if (g.kind === 'swap') swap += b - a;
    }
    const span = Math.max(1, now - Math.max(from, 0));
    return { run: run / span, swap: swap / span, idle: Math.max(0, 1 - (run + swap) / span) };
  }

  // ---- paths and permissions -------------------------------------------------------------------------------------
  /** Can process p (or the super-user, for null) do this to a file with these attributes? */
  can(p: Proc | null, st: Stat, want: Access): boolean {
    if (!p) return true;
    return permits(st, p.uid, p.gid, want);
  }

  /**
   * namei: walk a path from the root or the process's directory, checking
   * search permission on every directory, crossing mount points. With
   * `parent`, stop at the last directory and hand back the last name.
   */
  *namei(p: Proc | null, path: string, opts: { parent?: boolean } = {}): KGen<{ vnode: Vnode; parent: Vnode | null; name: string } | number> {
    if (path === '') return -ENOENT;
    let cur: Vnode = path.startsWith('/') || !p ? this.rootVnode : p.cwd;
    const parts = path.split('/').filter(Boolean);
    let last = '';
    if (opts.parent) {
      last = parts.pop() ?? '';
      if (!last) return -ENOENT;
    }
    for (const part of parts) {
      yield { k: 'cpu', instr: NAMEI_INSTR };
      const st = yield* cur.fs.getattr(cur);
      if (typeof st === 'number') return st;
      if (!isDir(st.mode)) return -ENOTDIR;
      if (!this.can(p, st, 'x')) return -EACCES;
      let from = cur;
      if (part === '..' && cur === cur.fs.root && this.mountedOn.has(cur.fs)) from = this.mountedOn.get(cur.fs)!;
      if (part === '..' && cur === this.rootVnode) continue;
      const next = yield* from.fs.lookup(from, part);
      if (typeof next === 'number') return next;
      const mounted = this.mounts.get(next);
      cur = mounted ? mounted.root : next;
    }
    if (opts.parent) {
      const st = yield* cur.fs.getattr(cur);
      if (typeof st === 'number') return st;
      if (!isDir(st.mode)) return -ENOTDIR;
      if (!this.can(p, st, 'x')) return -EACCES;
      return { vnode: cur, parent: cur, name: last };
    }
    return { vnode: cur, parent: null, name: parts[parts.length - 1] ?? '/' };
  }

  /** Read a whole file through its file system (exec, the loaders). */
  *readAll(v: Vnode): KGen<string | number> {
    let out = '';
    for (;;) {
      const r = yield* v.fs.read(v, out.length, 4096);
      if (typeof r === 'number') return r;
      if (!r.length) return out;
      out += r;
    }
  }

  /** Copying bytes between a process and the kernel. */
  copyCost(n: number): KWait {
    return { k: 'cpu', instr: 40 + n * COPY_INSTR };
  }

  // ---- the Paper lens -----------------------------------------------------------------------------------------------
  /** A process's descriptors in a few words: '0 tty0 · 1 pipe 3 · 2 tty0'. */
  fdsOf(p: Proc): string {
    const out: string[] = [];
    p.fds.forEach((f, i) => {
      if (f) out.push(`${i} ${f.kind === 'pipe' ? `pipe ${(f.ops.target as Pipe).id}${f.readable ? ' r' : ' w'}` : f.describe()}`);
    });
    return out.join(' · ');
  }

  /** @internal Record a call for the Paper lens. */
  record(p: Proc, call: string, args: string, result: string): void {
    if (!this.recordCalls) return;
    this.syscalled.emit({ t: this.sim.now, pid: p.pid, name: p.name, call, args, result, fds: this.fdsOf(p) });
  }

  /** Wrap a system call so its result can be recorded. */
  private *traced(p: Proc, op: Sys, g: KGen<unknown>): KGen<unknown> {
    const r = yield* g;
    if (this.recordCalls && PAPER_CALLS.has(op.sys)) this.record(p, op.sys, describeArgs(op), describeResult(r));
    return r;
  }

  // ---- what ps and the board read ------------------------------------------------------------------------------
  /** The process table as ps read it out of core. */
  psTable(asker: Proc | null): PsEntry[] {
    const clicks = (b: number) => Math.ceil(b / 64);
    const map = this.core.map(this.procs);
    return this.procs
      .filter((p) => p.stat !== 'SIDL')
      .map((p) => {
        const m = map.find((x) => x.image === p);
        return {
          pid: p.pid,
          ppid: p.ppid,
          uid: p.uid,
          stat: STAT_LETTER[p.stat],
          flag: (p.loaded ? 1 : 0) | (p.system ? 2 : 0) | (p.locked ? 4 : 0),
          pri: p.pri,
          cpu: p.cpu,
          nice: p.nice,
          size: clicks(p.bytes),
          addr: m ? Math.floor((m.lo * 2) / 64) : 0,
          wchan: p.wchan ? (hashObj(p.wchan) & 0o177777) : 0,
          tty: p.tty ? p.tty.name : '',
          time: (p.utime + p.stime) / 1e6,
          args: p.system ? 'swapper' : p.args.join(' '),
          self: p === asker,
        };
      });
  }

  dispose(): void {
    this.disposed = true;
    this.sim.cancel(this.clock);
    for (const h of this.timers) this.sim.cancel(h);
    const c = this.cpu;
    if (c.kind === 'run' && c.event) this.sim.cancel(c.event);
    for (const p of this.procs) {
      try {
        p.user?.return(undefined);
        p.kgen?.return(undefined);
      } catch {
        /* closed */
      }
    }
    for (const t of this.ttys.values()) t.detach();
    this.changed.clear();
    this.syscalled.clear();
    this.forked.clear();
    this.execed.clear();
    this.exited.clear();
    this.piped.clear();
    this.ticked.clear();
    this.swapped.clear();
  }

  /** Keep a timer the kernel cancels on dispose (sleep, cron's alarms). */
  after(dt: Time, fn: () => void, label: string): EventHandle {
    const h = this.sim.after(
      dt,
      () => {
        this.timers.delete(h);
        fn();
      },
      label,
    );
    this.timers.add(h);
    return h;
  }

  /** Seconds as sim time. */
  static seconds(n: number): Time {
    return sec(n);
  }
}

/** The calls the Paper lens shows (the ones that build processes and plumbing). */
const PAPER_CALLS = new Set(['fork', 'exec', 'wait', 'pipe', 'open', 'creat', 'close', 'dup', 'dup2', 'chdir', 'kill']);

function describeArgs(op: Sys): string {
  switch (op.sys) {
    case 'exec':
      return `${String(op.path)} ${JSON.stringify((op.argv as string[] | undefined)?.slice(1) ?? []).replace(/"/g, '')}`;
    case 'open':
    case 'creat':
    case 'chdir':
      return `${String(op.path)}${op.sys === 'open' ? ` ${op.mode}` : ''}`;
    case 'close':
    case 'dup':
      return String(op.fd);
    case 'dup2':
      return `${op.fd} ${op.to}`;
    case 'kill':
      return `${op.pid} ${op.sig}`;
    default:
      return '';
  }
}

function describeResult(r: unknown): string {
  if (typeof r === 'number') return r < 0 ? `error ${-r}` : String(r);
  if (Array.isArray(r)) return r.join(', ');
  if (r && typeof r === 'object' && 'pid' in r) {
    const w = r as unknown as { pid: number; status: number };
    return `pid ${w.pid}, status ${w.status}`;
  }
  return r === undefined ? '' : String(r);
}

const objIds = new WeakMap<object, number>();
let nextObjId = 0o140000;
function hashObj(o: object): number {
  let n = objIds.get(o);
  if (n === undefined) {
    n = nextObjId += 0o24;
    objIds.set(o, n);
  }
  return n;
}

export type { Main };
export { ENOMEM };
