/**
 * What the Inside lens draws of a running kernel, as plain data: the
 * processes as boxes (who, what program, its state and priority, in core
 * or swapped), each one's file descriptors as wires to what they point at
 * (a terminal, a file, a pipe; H7's sockets too), and each pipe as a buffer
 * with its writers on one side and its readers on the other. Processes
 * that have just ended stay a moment (fading) so a quick pipeline can be seen.
 *
 *   const v = inspect(unix.kernel, { names: uidNames(unix) });
 *   v.pipes[0].writers[0].name === 'who' && v.pipes[0].readers[0].name === 'wc'
 */
import type { Time } from '../../core/time';
import type { Pipe } from './file';
import type { Kernel } from './kernel';
import { parsePasswdLine } from './libc';
import type { Proc } from './proc';
import type { UnixSystem } from './system';
import type { Tty } from './tty';

export interface BoardFd {
  fd: number;
  /** 'tty', 'pipe', 'file', 'null', 'socket'… */
  kind: string;
  label: string;
  /** What the wire goes to (a Tty, a Pipe, a vnode, a socket). */
  target: object;
  read: boolean;
  write: boolean;
}

export interface BoardProc {
  proc: Proc;
  pid: number;
  ppid: number;
  /** The command as ps shows it. */
  name: string;
  args: string;
  user: string;
  uid: number;
  /** 'running', 'ready', 'asleep: reading tty0', 'zombie', 'ended'. */
  state: string;
  stat: string;
  running: boolean;
  loaded: boolean;
  pri: number;
  cpu: number;
  bytes: number;
  /** Processor time used, µs. */
  time: number;
  tty: string;
  fds: BoardFd[];
  color: string;
  /** It has ended: how long ago. */
  endedAgo: Time | null;
  system: boolean;
}

export interface BoardPipe {
  pipe: Pipe;
  id: number;
  /** Bytes in it now, and its size. */
  bytes: number;
  size: number;
  /** Bytes that have gone through it. */
  through: number;
  /** The processes holding its write end and its read end. */
  writers: BoardProc[];
  readers: BoardProc[];
}

export interface KernelView {
  t: Time;
  procs: BoardProc[];
  pipes: BoardPipe[];
  running: BoardProc | null;
  ttys: Tty[];
}

/** uid → login name, from the machine's password file. */
export function uidNames(unix: UnixSystem): Map<number, string> {
  const m = new Map<number, string>();
  for (const l of (unix.fs.readFile('/etc/passwd') ?? '').split('\n')) {
    const e = parsePasswdLine(l, unix.edition.passwdFormat);
    if (e) m.set(e.uid, e.name);
  }
  return m;
}

function stateOf(k: Kernel, p: Proc): string {
  if (p.stat === 'SZOMB') return p.ended !== null ? 'ended' : 'zombie';
  if (k.running === p) return 'running';
  if (k.swappingIn === p) return 'being swapped in';
  if (p.stat === 'SRUN') return p.loaded ? 'ready' : 'ready (swapped out)';
  if (p.stat === 'SSLEEP' || p.stat === 'SWAIT') return `asleep: ${p.what || 'waiting'}`;
  return p.stat;
}

/** A picture of the kernel now. `keep`: how long ended processes stay on the board. */
export function inspect(k: Kernel, opts: { names?: Map<number, string>; keep?: Time; system?: boolean } = {}): KernelView {
  const keep = opts.keep ?? 3e6;
  const now = k.sim.now;
  const names = opts.names ?? new Map<number, string>();
  const box = (p: Proc): BoardProc => {
    const fds: BoardFd[] = [];
    p.fds.forEach((f, fd) => {
      if (!f) return;
      fds.push({ fd, kind: f.kind, label: f.describe(), target: f.ops.target, read: f.readable, write: f.writable });
    });
    return {
      proc: p,
      pid: p.pid,
      ppid: p.ppid,
      name: p.name,
      args: p.args.join(' '),
      user: names.get(p.uid) ?? String(p.uid),
      uid: p.uid,
      state: stateOf(k, p),
      stat: p.stat,
      running: k.running === p,
      loaded: p.loaded,
      pri: p.pri,
      cpu: p.cpu,
      bytes: p.bytes,
      time: p.utime + p.stime,
      tty: p.tty?.name ?? '',
      fds,
      color: p.color,
      endedAgo: p.ended !== null ? now - p.ended : null,
      system: p.system,
    };
  };
  const live = k.procs.filter((p) => (opts.system || !p.system) && p.stat !== 'SZOMB');
  const recent = k.gone.filter((p) => p.ended !== null && now - p.ended <= keep && !live.includes(p));
  // an ended process keeps the descriptors it had when it died, for the moment it fades
  const procs = [...live.map(box), ...recent.map((p) => ({ ...box(p), fds: lastFds.get(p) ?? [] }))];
  for (const b of procs) if (b.endedAgo === null) lastFds.set(b.proc, b.fds);
  const pipes = new Map<Pipe, BoardPipe>();
  for (const b of procs) {
    for (const f of b.fds) {
      if (f.kind !== 'pipe') continue;
      const pipe = f.target as Pipe;
      let bp = pipes.get(pipe);
      if (!bp) {
        bp = { pipe, id: pipe.id, bytes: pipe.buf.length, size: pipe.size, through: pipe.through, writers: [], readers: [] };
        pipes.set(pipe, bp);
      }
      if (f.write && !bp.writers.includes(b)) bp.writers.push(b);
      if (f.read && !bp.readers.includes(b)) bp.readers.push(b);
    }
  }
  return { t: now, procs, pipes: [...pipes.values()], running: procs.find((b) => b.running) ?? null, ttys: [...k.ttys.values()] };
}

/** The descriptors each process last had (so a process that just exited still shows its wires while it fades). */
const lastFds = new WeakMap<Proc, BoardFd[]>();
