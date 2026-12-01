/**
 * A process: one slot of the kernel's process table, with the per-process
 * data the real kernel kept in the user area (open files, current
 * directory, the program and where it is in it).
 *
 * It is the time-sharing system's `Image` (its core image, in core or swapped
 * out to the disk) and `Queued` (what a scheduling policy needs), so
 * timeshare's core models and policies take it as they take a CTSS user.
 */
import type { Time } from '../../core/time';
import type { Image, Queued, SwapDevice } from '../timeshare';
import type { OpenFile } from './file';
import type { Vnode } from './fs';
import type { KGen, KWait, Program } from './program';
import type { Tty } from './tty';

/** V6's process states (proc.h): sleeping (high priority), waiting (low), running or ready, being made, zombie, stopped. */
export type ProcStat = 'SSLEEP' | 'SWAIT' | 'SRUN' | 'SIDL' | 'SZOMB' | 'SSTOP';
export const STAT_LETTER: Record<ProcStat, string> = { SSLEEP: 'S', SWAIT: 'W', SRUN: 'R', SIDL: 'I', SZOMB: 'Z', SSTOP: 'T' };

export class Proc implements Image, Queued {
  readonly id: number;
  ppid: number;
  /** Effective and real user ids, group. */
  uid: number;
  ruid: number;
  gid: number;
  stat: ProcStat = 'SIDL';
  /** The command as ps shows it ('-', 'sh', 'who', 'wc -l'), and its arguments. */
  name: string;
  args: string[];
  /** Its controlling terminal. */
  tty: Tty | null = null;
  readonly fds: (OpenFile | null)[];
  cwd: Vnode;
  umask = 0o022;
  /** Signals it ignores; a fatal one waiting to be acted on. */
  readonly ignored = new Set<number>();
  killedBy = 0;
  exitStatus = 0;
  /** Its children and its zombies are found by ppid; a parent sleeps on its own Proc in wait. */

  // ---- the core image (timeshare's Image) --------------------------------------------------------------------
  /** Bytes of its image: the user area, text, data, bss and stack. */
  bytes = 0;
  words = 0;
  /** Words not in core: 0 in core, `words` swapped out. */
  low = 0;
  device: SwapDevice | null = null;
  lastRan = -Infinity;
  /** Where it lives on the swap disk while out (first block). */
  swapBlock = 0;
  /** Locked in core or being moved (SLOCK). */
  locked = false;
  /** A system process (the swapper): never swapped, never scheduled here. */
  system = false;

  // ---- scheduling (timeshare's Queued, and Unix's own fields) -----------------------------------------------
  /** p_pri: the priority (lower runs first). Kept as `level` for timeshare's policies. */
  level = 0;
  levelSince = 0;
  /** p_cpu: clock ticks of processor recently used (decays once a second). */
  cpu = 0;
  /** p_nice. */
  nice = 0;
  /** p_time: seconds in core, or out of it (to 127). */
  time = 0;
  /** What it sleeps on, and why ('reading tty0', 'the disk'). */
  wchan: object | null = null;
  what = '';

  // ---- execution ------------------------------------------------------------------------------------------
  /** The program (user mode). */
  user: Program | null = null;
  /** The system call it is in (kernel mode). */
  kgen: KGen<unknown> | null = null;
  /** Which system call. */
  call = '';
  /** The value its next step receives (a result, or what a wait brought). */
  input: unknown = undefined;
  /** Instructions left in the computing it is doing, and in which mode. */
  computeLeft = 0;
  computeMode: 'user' | 'kernel' = 'user';
  /** The wait it is in, for the views. */
  wait: KWait | null = null;
  /** The program's path and its a.out sizes (for ps and the board). */
  path = '';
  text = 0;
  data = 0;

  // ---- accounting -----------------------------------------------------------------------------------------
  /** Processor time in user and kernel mode, µs. */
  utime = 0;
  stime = 0;
  readonly started: Time;
  ended: Time | null = null;
  /** Children's times, added at wait. */
  cutime = 0;
  cstime = 0;
  color: string;

  constructor(pid: number, ppid: number, uid: number, gid: number, cwd: Vnode, nofile: number, now: Time, name: string, color: string) {
    this.id = pid;
    this.ppid = ppid;
    this.uid = uid;
    this.ruid = uid;
    this.gid = gid;
    this.cwd = cwd;
    this.fds = new Array(nofile).fill(null);
    this.started = now;
    this.name = name;
    this.args = [name];
    this.color = color;
  }

  get pid(): number {
    return this.id;
  }

  /** p_pri. */
  get pri(): number {
    return this.level;
  }
  set pri(v: number) {
    this.level = v;
  }

  get label(): string {
    return `${this.id} ${this.name}`;
  }

  /** In core (SLOAD). */
  get loaded(): boolean {
    return this.low === 0;
  }

  get runnable(): boolean {
    return this.stat === 'SRUN';
  }

  get alive(): boolean {
    return this.stat !== 'SZOMB';
  }

  /** Lowest free file descriptor, or -1. */
  freeFd(from = 0): number {
    for (let i = from; i < this.fds.length; i++) if (!this.fds[i]) return i;
    return -1;
  }
}
