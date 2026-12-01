/**
 * Unix's scheduler and swapper, written against the time-sharing system's
 * interfaces (src/systems/timeshare: SchedulingPolicy, CoreModel), so the
 * kernel drives them exactly as G3's supervisor drives CTSS's.
 *
 * The First Edition (PDP-11/20, no memory management) ran one user program
 * at a time: the kernel uses timeshare's own ExperimentalRoundRobin with a
 * 30-tick quantum and its SingleImageCore (every switch writes the old
 * program to the fixed-head disk and reads the next one in).
 *
 * From the Fourth Edition (the 11/45's memory management) several processes
 * share core, and the scheduler is priority-driven:
 *  - every clock tick (60 a second) the running process's p_cpu goes up by 1
 *    (to 255);
 *  - once a second every process's p_cpu decays (V6: minus 10; V7: times
 *    8/10, plus its nice) and its priority is recomputed:
 *      V6 setpri: p_pri = p_cpu/16 + PUSER (100) + p_nice
 *      V7 setpri: p_pri = p_cpu/16 + PUSER (50) + p_nice − NZERO (20)
 *  - a process woken from a sleep runs at the sleep's priority (a terminal
 *    read's TTIPRI, the disk's PRIBIO), far better than any user priority, so
 *    an interactive process gets the processor at once; when it returns to
 *    user mode its priority is recomputed;
 *  - swtch runs the best-priority process in core, scanning the table round
 *    from the last one chosen (so equals take turns); a switch is forced when
 *    runrun is set (a better process woke, or V6 every 4 s and V7 every 1 s),
 *    checked as a process returns to user mode.
 * (V6 ken/clock.c, ken/slp.c; V7 sys/clock.c, sys/slp.c; Lions' Commentary §§11–14.)
 *
 * The swapper (V6 sched, "process 0") moves whole processes: once a second,
 * or when a swapped-out process becomes ready, it brings in the ready
 * process that has been out longest, making room first by writing out a
 * process asleep at a low priority (SWAIT) or stopped, or else, if the
 * newcomer has been out at least 3 s, the oldest process that has been in
 * core at least 2 s. That is `UnixCore.plan`.
 *
 * 4.3BSD (for Z): 100 ticks a second, p_cpu decayed once a second by
 * 2·load/(2·load+1), p_pri = p_cpu/4 + PUSER + 2·nice, and a round robin
 * among equals every 100 ms (4.3BSD kern_synch.c, kern_clock.c).
 */
import type { Rng } from '../../core/rng';
import type { Time } from '../../core/time';
import type { CoreModel, EnterReason, Image, QueueView, SchedulingPolicy, SwapDevice, SwapPlan, Transfer } from '../timeshare';
import type { Priorities } from './editions';
import type { Proc } from './proc';

export type UnixSchedVariant = 'v6' | 'v7' | 'bsd';

export interface UnixSchedulerOptions {
  variant: UnixSchedVariant;
  pri: Priorities;
  hz: number;
  /** The process table, in slot order (swtch scans it round from the last choice). */
  procs: () => readonly Proc[];
  /** Can it run now (in core, not locked)? */
  eligible: (p: Proc) => boolean;
}

export class UnixScheduler implements SchedulingPolicy<Proc> {
  readonly name: string;
  readonly variant: UnixSchedVariant;
  /** The priority of the process last chosen (curpri). */
  curpri = 0;
  /** A switch is wanted at the next return to user mode. */
  runrun = false;
  /** The process on the processor (the kernel keeps this up to date). */
  running: Proc | null = null;
  ticks = 0;
  seconds = 0;
  /** 4.3BSD's load average (runnable processes, exponentially smoothed every 5 s). */
  loadav = 0;
  private readonly runq = new Set<Proc>();
  private last: Proc | null = null;

  constructor(readonly o: UnixSchedulerOptions) {
    this.variant = o.variant;
    this.name = o.variant === 'v6' ? 'Sixth Edition priority scheduler' : o.variant === 'v7' ? 'Seventh Edition priority scheduler' : '4.3BSD priority scheduler';
  }

  get params(): Record<string, string | number> {
    const p = this.o.pri;
    const common = { HZ: `${this.o.hz} ticks a second`, PUSER: p.PUSER, 'sleep priorities': `PRIBIO ${p.PRIBIO}, PPIPE ${p.PPIPE}, TTIPRI ${p.TTIPRI}, TTOPRI ${p.TTOPRI}, PWAIT ${p.PWAIT}` };
    if (this.variant === 'v6') return { ...common, 'every tick': 'p_cpu + 1 (to 255)', 'every second': 'p_cpu − 10 (SCHMAG); p_pri = p_cpu/16 + PUSER + nice', 'forced switch': 'every 4 s, or when a better process wakes' };
    if (this.variant === 'v7') return { ...common, NZERO: p.NZERO, 'every tick': 'p_cpu + 1 (to 255)', 'every second': 'p_cpu × 8/10 + nice − NZERO; p_pri = p_cpu/16 + PUSER + nice − NZERO', 'forced switch': 'every second, or when a better process wakes' };
    return { ...common, 'every tick': 'p_cpu + 1; every 4 ticks p_pri = p_cpu/4 + PUSER + 2·nice', 'every second': 'p_cpu × 2·load/(2·load + 1) + nice', 'round robin': 'every 100 ms among equals' };
  }

  enter(p: Proc, why: EnterReason, now: Time): void {
    this.runq.add(p);
    p.levelSince = now;
    // setrun: a process better than the one running asks for a switch
    if (why !== 'preempted' && p.pri < this.curpri) this.runrun = true;
  }

  remove(p: Proc): void {
    this.runq.delete(p);
  }

  has(p: Proc): boolean {
    return this.runq.has(p);
  }

  /** swtch's choice: the best priority among the ready processes in core, scanning round from the last one chosen. */
  peek(): Proc | null {
    const table = this.o.procs();
    const n = table.length;
    if (!n) return null;
    let start = this.last ? table.indexOf(this.last) + 1 : 0;
    if (start < 0) start = 0;
    let best: Proc | null = null;
    for (let i = 0; i < n; i++) {
      const p = table[(start + i) % n];
      if (!this.runq.has(p) || !this.o.eligible(p)) continue;
      if (!best || p.pri < best.pri) best = p;
    }
    return best;
  }

  /** The ready processes, in the order swtch would consider them (for the swapper). */
  ready(): Proc[] {
    return [...this.runq];
  }

  take(p: Proc): void {
    this.runq.delete(p);
    this.last = p;
    this.curpri = p.pri;
    this.runrun = false;
  }

  /** No fixed slice: a process runs until it sleeps or a switch is forced. */
  allotment(): Time {
    return Infinity;
  }

  expired(p: Proc, now: Time): void {
    this.enter(p, 'preempted', now);
  }

  /** At a return to user mode: does `candidate` take over from `running`? */
  preempts(candidate: Proc, running: Proc): boolean {
    if (!this.runrun) return false;
    if (candidate.pri <= running.pri) return true;
    this.runrun = false;
    return false;
  }

  /** A clock tick (the kernel has already charged it to the running process's p_cpu; it calls `second()` on each second). */
  tick(_now: Time): void {
    this.ticks++;
    const hz = this.o.hz;
    if (this.variant === 'bsd') {
      if (this.running && this.ticks % 4 === 0) this.setpri(this.running);
      if (this.ticks % Math.max(1, Math.round(hz / 10)) === 0) this.runrun = true; // roundrobin, every 100 ms
    }
  }

  /** Once a second (the clock's lbolt): age every process and recompute the priorities. */
  second(): void {
    this.seconds++;
    const P = this.o.pri;
    if (this.variant === 'bsd' && this.seconds % 5 === 0) {
      const n = this.runq.size + (this.running ? 1 : 0);
      const e = Math.exp(-1 / 12);
      this.loadav = this.loadav * e + n * (1 - e);
    }
    for (const p of this.o.procs()) {
      if (p.stat === 'SZOMB' || p.system) continue;
      if (p.time < 127) p.time++;
      if (this.variant === 'v6') {
        p.cpu = p.cpu > 10 ? p.cpu - 10 : 0;
        if (p.pri > P.PUSER) this.setpri(p);
      } else if (this.variant === 'v7') {
        p.cpu = Math.max(0, Math.min(255, Math.floor((p.cpu * 8) / 10) + p.nice - P.NZERO));
        if (p.pri >= P.PUSER) this.setpri(p);
      } else {
        const f = (2 * this.loadav) / (2 * this.loadav + 1);
        p.cpu = Math.max(0, Math.min(255, Math.floor(f * p.cpu) + p.nice));
        if (p.pri >= P.PUSER) this.setpri(p);
      }
    }
    if (this.variant === 'v6' && this.seconds % 4 === 0) this.runrun = true;
    if (this.variant === 'v7') this.runrun = true;
  }

  /** setpri: a process's user priority from its recent processor use. */
  setpri(p: Proc): void {
    const P = this.o.pri;
    let v: number;
    if (this.variant === 'v6') v = Math.floor((p.cpu & 0o377) / 16) + P.PUSER + p.nice;
    else if (this.variant === 'v7') v = Math.floor((p.cpu & 0o377) / 16) + P.PUSER + p.nice - P.NZERO;
    else v = Math.floor((p.cpu & 0o377) / 4) + P.PUSER + 2 * p.nice;
    if (v > 127) v = 127;
    // V6's test is the other way round (Lions: "surprising… not an error": setpri is called for the
    // process that is running, so a worse priority than it was chosen at means someone else may now be better)
    if (this.variant === 'v6' ? v > this.curpri : v < this.curpri) this.runrun = true;
    p.pri = v;
  }

  queues(): QueueView<Proc>[] {
    const by = new Map<number, Proc[]>();
    for (const p of this.runq) {
      const l = by.get(p.pri) ?? [];
      l.push(p);
      by.set(p.pri, l);
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([pri, members]) => ({ level: pri, label: `priority ${pri}`, members }));
  }
}

export interface UnixCoreOptions {
  /** Words of core for user processes. */
  size: number;
  swapTo: SwapDevice;
}

/**
 * Core shared by several whole processes (V4 on): a process is either all
 * in core or all on the swap disk. `plan` is the swapper's choice of what to
 * write out to bring a process in (see the header).
 */
export class UnixCore implements CoreModel {
  readonly kind = 'whole' as const;
  readonly size: number;
  /** Where each resident image lies, for drawing (words). */
  private readonly at = new Map<Image, { lo: number; hi: number }>();

  constructor(private readonly opts: UnixCoreOptions) {
    this.size = opts.size;
  }

  /** Words of core in use. */
  get usedWords(): number {
    let n = 0;
    for (const r of this.at.values()) n += r.hi - r.lo;
    return n;
  }

  get freeWords(): number {
    return this.size - this.usedWords;
  }

  /** Put an image in core now if there is room (fork, exec, a fresh process). True if it is in. */
  place(img: Image): boolean {
    const have = this.at.get(img);
    const need = img.words;
    if (have) {
      // growing or shrinking in place (exec): it keeps its core if the rest still fits
      this.at.delete(img);
      if (this.freeWords >= need) {
        this.put(img, need);
        img.low = 0;
        return true;
      }
      img.low = img.words;
      return false;
    }
    if (this.freeWords < need) {
      img.low = img.words;
      return false;
    }
    this.put(img, need);
    img.low = 0;
    return true;
  }

  private put(img: Image, need: number): void {
    // first fit (the real coremap); compacting the drawing if the free space is in pieces
    const ranges = [...this.at.values()].sort((a, b) => a.lo - b.lo);
    let at = 0;
    for (const r of ranges) {
      if (r.lo - at >= need) break;
      at = r.hi;
    }
    if (at + need > this.size) {
      let pos = 0;
      for (const [im, r] of [...this.at.entries()].sort((a, b) => a[1].lo - b[1].lo)) {
        const w = r.hi - r.lo;
        this.at.set(im, { lo: pos, hi: pos + w });
        pos += w;
      }
      at = pos;
    }
    this.at.set(img, { lo: at, hi: at + need });
  }

  plan(next: Image, all: readonly Image[], prev: Image | null, rng: Rng): SwapPlan {
    const transfers: Transfer[] = [];
    const dev = this.opts.swapTo;
    if (next.low === 0) return { next, transfers, time: 0 };
    let free = this.freeWords;
    const need = next.words;
    const n = next as unknown as Proc;
    const victims: Proc[] = [];
    if (free < need) {
      const resident = all.filter((i) => i !== next && i !== prev && i.low === 0 && i.words > 0) as unknown as Proc[];
      const usable = resident.filter((p) => !p.locked && !p.system);
      // easy core first: processes asleep at a low priority, or stopped
      for (const p of usable) {
        if (free >= need) break;
        if (p.stat === 'SWAIT' || p.stat === 'SSTOP') {
          victims.push(p);
          free += p.words;
        }
      }
      // then, if the newcomer deserves it (out at least 3 s), the oldest in core at least 2 s
      if (free < need && n.time >= 3) {
        const old = usable.filter((p) => !victims.includes(p) && (p.stat === 'SRUN' || p.stat === 'SSLEEP') && p.time >= 2).sort((a, b) => b.time - a.time);
        for (const p of old) {
          if (free >= need) break;
          victims.push(p);
          free += p.words;
        }
      }
    }
    for (const p of victims) transfers.push({ image: p, dir: 'dump', words: p.words, device: dev, time: dev.transfer(p.words, rng), what: 'program' });
    if (free >= need) transfers.push({ image: next, dir: 'load', words: need, device: dev, time: dev.transfer(need, rng), what: 'program' });
    return { next, transfers, time: transfers.reduce((a, t) => a + t.time, 0) };
  }

  /** Carry out one transfer (the kernel does them one at a time through the disk). */
  commitTransfer(t: Transfer): void {
    if (t.dir === 'dump') {
      this.at.delete(t.image);
      t.image.low = t.image.words;
      t.image.device = t.device;
    } else {
      t.image.low = t.image.words;
      this.place(t.image);
    }
  }

  commit(plan: SwapPlan): void {
    for (const t of plan.transfers) this.commitTransfer(t);
  }

  release(img: Image): void {
    this.at.delete(img);
    img.words = 0;
    img.low = 0;
    img.device = null;
  }

  map(all: readonly Image[]): { image: Image; lo: number; hi: number }[] {
    return all
      .map((i) => ({ i, r: this.at.get(i) }))
      .filter((x) => x.r)
      .map((x) => ({ image: x.i, lo: x.r!.lo, hi: x.r!.hi }))
      .sort((a, b) => a.lo - b.lo);
  }

  used(all: readonly Image[]): Map<SwapDevice, number> {
    const m = new Map<SwapDevice, number>();
    for (const i of all) if (i.low > 0 && i.words > 0) m.set(this.opts.swapTo, (m.get(this.opts.swapTo) ?? 0) + i.words);
    return m;
  }
}
