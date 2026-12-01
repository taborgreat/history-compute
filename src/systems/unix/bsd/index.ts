/**
 * A few of 4.3BSD's own programs, as a Unix package (for Z, the 1986 lab):
 *
 *   ps      the Berkeley ps (bin/ps.c): "  PID TT STAT  TIME COMMAND", and
 *           with u "USER       PID %CPU %MEM   SZ  RSS TT STAT  TIME
 *           COMMAND", sorted by %CPU, so whose compile is eating the
 *           machine is the first line; a everyone's, x those with no terminal.
 *   uptime  " 11:05am  up  2:05,  5 users,  load average: 4.21, 2.85, 1.31"
 *   touch   4.2BSD's: read a character and write it back
 *   ls, sccs  (more.ts) 4.3BSD's ls, in columns; Allman's SCCS front end
 *
 * %CPU is the kernel's p_pctcpu: once a second it is multiplied by ccpu
 * (e^-1/20, 0.95) and the share of the last second's ticks the process ran
 * is added (4.3BSD kern_synch.c schedcpu); ps divides by 1 − ccpu^time for
 * a process young enough not to have built it up (ps.c pcpu). The load
 * averages are avenrun[]: every five seconds the runnable processes (and
 * those in a short disk wait) are averaged in with the weights e^-5/60,
 * e^-5/300 and e^-5/900: the last minute, five and fifteen (4.3BSD
 * vm_sched.c loadav). Both are kept by `bsdStatsOf(kernel)` from the
 * kernel's clock ticks, and read by a system call of the package's own
 * (the real ps and uptime read them out of /dev/kmem).
 */
import { localtime } from '../clock';
import type { Kernel } from '../kernel';
import { close, compute, creat, eprint, getuid, open, passwd, print, read, readFile, seek, write } from '../libc';
import type { Proc } from '../proc';
import type { Exec, NativeProgram, Program } from '../program';
import type { UnixPackage } from '../system';
import { parseUtmp } from '../bin/init';
import { ls, sccs } from './more';

export { ls, sccs } from './more';

/** e^-1/20: p_pctcpu's decay each second (4.3BSD's ccpu). */
export const CCPU = Math.exp(-1 / 20);
/** avenrun's weights every five seconds: the last 1, 5 and 15 minutes. */
const CEXP = [Math.exp(-5 / 60), Math.exp(-5 / 300), Math.exp(-5 / 900)];
/** A process asleep this long (s) shows I, idle, rather than S (MAXSLP). */
const MAXSLP = 20;

/** The kernel's %CPU and load averages, kept from its clock ticks. */
export class BsdStats {
  readonly avenrun: [number, number, number] = [0, 0, 0];
  private readonly pct = new Map<Proc, number>();
  private readonly ticks = new Map<Proc, number>();
  private second: number;
  private fiveSec: number;
  private readonly off: () => void;

  constructor(readonly k: Kernel) {
    this.second = Math.floor(k.sim.now / 1e6);
    this.fiveSec = Math.floor(k.sim.now / 5e6);
    this.off = k.ticked.on(({ running }) => {
      this.catchUp();
      if (running) this.ticks.set(running, (this.ticks.get(running) ?? 0) + 1);
    });
  }

  /** Bring the once-a-second and every-five-seconds work up to now (the clock stops while nothing is ready). */
  catchUp(): void {
    const now = this.k.sim.now;
    const s = Math.floor(now / 1e6);
    const hz = this.k.machine.hz;
    for (let n = 0; this.second < s && n < 4000; n++) {
      this.second++;
      for (const p of this.k.procs) {
        const t = this.ticks.get(p) ?? 0;
        const v = (this.pct.get(p) ?? 0) * CCPU + (1 - CCPU) * (t / hz);
        if (v < 1e-6 && !t) this.pct.delete(p);
        else this.pct.set(p, v);
      }
      this.ticks.clear();
    }
    if (this.second < s) this.second = s;
    const f = Math.floor(now / 5e6);
    const nrun = this.k.procs.filter((p) => p.alive && !p.system && (p.stat === 'SRUN' || p.stat === 'SSLEEP')).length;
    for (let n = 0; this.fiveSec < f && n < 2000; n++) {
      this.fiveSec++;
      for (let i = 0; i < 3; i++) this.avenrun[i] = this.avenrun[i] * CEXP[i] + nrun * (1 - CEXP[i]);
    }
    if (this.fiveSec < f) this.fiveSec = f;
  }

  /** p_pctcpu: the decayed share of the processor (0–1). */
  pctcpu(p: Proc): number {
    this.catchUp();
    return this.pct.get(p) ?? 0;
  }

  loadav(): [number, number, number] {
    this.catchUp();
    return [...this.avenrun];
  }

  dispose(): void {
    this.off();
  }
}

const stats = new WeakMap<Kernel, BsdStats>();
/** The tracker for a kernel (made on first use; the package makes it at boot so the averages start then). */
export function bsdStatsOf(k: Kernel): BsdStats {
  let s = stats.get(k);
  if (!s) {
    s = new BsdStats(k);
    stats.set(k, s);
  }
  return s;
}

/** One process as the Berkeley ps reads it out of the kernel. */
export interface BsdProcEntry {
  pid: number;
  uid: number;
  /** 4.3BSD's STAT: R S D I Z, then W if swapped out, then N or < for nice. */
  stat: string;
  /** 0–100, as ps prints it. */
  pcpu: number;
  /** Kbytes: virtual size, and resident. */
  sz: number;
  rss: number;
  /** 'tty03' or '' */
  tty: string;
  /** Processor time, seconds. */
  time: number;
  args: string;
  system: boolean;
}

/** What `ps` sees: every process with 4.3BSD's STAT and %CPU (the package's system call returns it). */
export function bsdProcTable(k: Kernel): BsdProcEntry[] {
  const st = bsdStatsOf(k);
  const now = k.sim.now;
  return k.procs
    .filter((p) => p.stat !== 'SIDL')
    .map((p) => {
      let a = '?';
      if (p.stat === 'SRUN') a = 'R';
      else if (p.stat === 'SZOMB') a = 'Z';
      else if (p.stat === 'SWAIT') a = now - p.lastRan > MAXSLP * 1e6 ? 'I' : 'S';
      else if (p.stat === 'SSLEEP') a = 'D';
      const b = p.alive && !p.loaded && !p.system ? 'W' : ' ';
      const c = p.nice > k.pri.NZERO ? 'N' : p.nice < k.pri.NZERO ? '<' : ' ';
      const age = Math.min(127, Math.max(0, (now - p.started) / 1e6));
      const raw = st.pctcpu(p);
      const pcpu = raw <= 0 ? 0 : (100 * raw) / Math.max(1e-6, 1 - Math.pow(CCPU, Math.max(age, 1)));
      const kb = Math.ceil(p.bytes / 1024);
      return {
        pid: p.pid,
        uid: p.uid,
        stat: a + b + c,
        pcpu: Math.min(100, pcpu),
        sz: kb,
        rss: p.loaded ? kb : 0,
        tty: p.tty ? p.tty.name : '',
        time: (p.utime + p.stime) / 1e6,
        args: p.system ? 'swapper' : p.stat === 'SZOMB' ? '<defunct>' : p.args.join(' '),
        system: p.system,
      };
    });
}

const two = (tty: string) => (tty ? tty.replace(/^tty/, '').slice(0, 2).padEnd(2) : '? ');
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(3)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

export function* ps(x: Exec): Program {
  yield* compute(9_000);
  const opt = (x.argv[1] ?? '').replace(/^-/, '');
  const all = opt.includes('a');
  const noTty = opt.includes('x');
  const user = opt.includes('u');
  const uid = yield* getuid();
  const table = (yield { sys: 'bsdproc' }) as BsdProcEntry[] | number;
  if (typeof table === 'number') {
    yield* print('ps: no proc table\n');
    return 1;
  }
  const users = user ? yield* passwd(x.edition) : [];
  const name = (u: number) => users.find((e) => e.uid === u)?.name ?? String(u);
  const memKb = x.edition.machine.coreBytes / 1024;
  const rows = table.filter((p) => !p.system && (p.tty || noTty) && (all || p.uid === uid));
  yield* compute(rows.length * 1_200);
  if (user) rows.sort((a, b) => b.pcpu - a.pcpu || a.pid - b.pid);
  else rows.sort((a, b) => (a.tty < b.tty ? -1 : a.tty > b.tty ? 1 : a.pid - b.pid));
  let out = user ? 'USER       PID %CPU %MEM   SZ  RSS TT STAT  TIME COMMAND\n' : '  PID TT STAT  TIME COMMAND\n';
  for (const p of rows) {
    const cmd = p.args.slice(0, user ? 30 : 50);
    if (user)
      out += `${name(p.uid).padEnd(8).slice(0, 8)} ${String(p.pid).padStart(5)}${p.pcpu.toFixed(1).padStart(5)}${((100 * p.rss) / memKb).toFixed(1).padStart(5)}${String(p.sz).padStart(5)}${String(p.rss).padStart(5)} ${two(p.tty)} ${p.stat.padEnd(4)}${mmss(p.time)} ${cmd}\n`;
    else out += `${String(p.pid).padStart(5)} ${two(p.tty)} ${p.stat.padEnd(4)}${mmss(p.time)} ${cmd}\n`;
  }
  yield* print(out);
  return 0;
}

/** The time as uptime and w print it: '11:05am', ' 9:15pm'. */
export function ampm(hour: number, minute: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h).padStart(2)}:${String(minute).padStart(2, '0')}${hour < 12 ? 'am' : 'pm'}`;
}

export function* uptime(x: Exec): Program {
  yield* compute(5_000);
  const info = (yield { sys: 'bsdload' }) as { now: number; boot: number; load: number[] } | number;
  if (typeof info === 'number') return 1;
  const utmp = yield* readFile(x.edition.utmp);
  const nusers = typeof utmp === 'string' ? parseUtmp(x.edition, utmp).filter((u) => u.name).length : 0;
  const l = localtime(info.now, x.edition.tz);
  const up = Math.max(0, info.now - info.boot);
  const days = Math.floor(up / 86400);
  const hrs = Math.floor((up % 86400) / 3600);
  const mins = Math.floor((up % 3600) / 60);
  let upText = days ? `${days} day${days > 1 ? 's' : ''}, ` : '';
  upText += hrs ? `${String(hrs).padStart(2)}:${String(mins).padStart(2, '0')}` : `${mins} min${mins === 1 ? '' : 's'}`;
  yield* print(`${ampm(l.hour, l.minute)}  up ${upText},  ${nusers} user${nusers === 1 ? '' : 's'},  load average: ${info.load.map((v) => v.toFixed(2)).join(', ')}\n`);
  return 0;
}

/**
 * touch (4.2BSD and 4.3BSD's touch(1): "This is done by reading a character
 * from the file and writing it back"): a file's time made now, so make
 * thinks it changed; a missing file is made, empty (unless -c).
 */
export function* touch(x: Exec): Program {
  yield* compute(1_500);
  const noCreate = x.argv.includes('-c');
  let status = 0;
  for (const f of x.argv.slice(1).filter((a) => !a.startsWith('-'))) {
    const fd = yield* open(f, 2);
    if (fd < 0) {
      if (noCreate) continue;
      const c = yield* creat(f, 0o666);
      if (c < 0) {
        yield* eprint(`touch: ${f}: cannot create\n`);
        status = 1;
      } else yield* close(c);
      continue;
    }
    const ch = yield* read(fd, 1);
    if (typeof ch === 'string' && ch.length) {
      yield* seek(fd, 0, 0);
      yield* write(fd, ch);
      yield* close(fd);
    } else {
      yield* close(fd);
      const c = yield* creat(f, 0o666);
      if (c >= 0) yield* close(c);
    }
  }
  return status;
}

export const BSD_PROGRAMS: NativeProgram[] = [
  { name: 'ps-bsd', main: ps, text: 18_000, data: 3_000, bss: 6_000 },
  { name: 'uptime', main: uptime, text: 7_000, data: 1_000, bss: 1_000 },
  { name: 'touch', main: touch, text: 2_500, data: 300 },
  { name: 'ls-bsd', main: ls, text: 14_000, data: 2_000, bss: 4_000 },
  { name: 'sccs', main: sccs, text: 16_000, data: 2_400, bss: 3_000 },
];

/** 4.3BSD's ps (in /bin, in place of the Seventh Edition's), uptime (/usr/ucb) and touch, with the kernel's %CPU and load averages. */
export function bsdPackage(): UnixPackage {
  return {
    programs: BSD_PROGRAMS,
    placements: [
      { path: '/bin/ps', program: 'ps-bsd', mode: 0o2755 },
      { path: '/usr/ucb/uptime', program: 'uptime' },
      { path: '/usr/bin/touch', program: 'touch' },
      { path: '/bin/ls', program: 'ls-bsd' },
      { path: '/usr/ucb/sccs', program: 'sccs' },
    ],
    install(s) {
      const k = s.kernel;
      const st = bsdStatsOf(k);
      const boot = k.unixTime();
      // eslint-disable-next-line require-yield
      k.defineSyscall('bsdproc', function* (kk) {
        return bsdProcTable(kk);
      });
      // eslint-disable-next-line require-yield
      k.defineSyscall('bsdload', function* (kk) {
        return { now: kk.unixTime(), boot, load: st.loadav() };
      });
    },
  };
}

