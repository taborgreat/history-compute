/**
 * The standard system calls and character devices, installed into a
 * kernel by `installSyscalls(k)` and `installDevices(k)`. Each call is
 * kernel code (a KGen): it may compute, sleep and wait, and returns its
 * result, or the negative of an error number. H7 adds socket, bind, listen,
 * accept and connect the same way: `k.defineSyscall('socket', function* (k, p, c) { … })`.
 *
 * Devices (V6's numbering): major 0 the console, 1 the terminal lines
 * (DC-11 or DH-11: minor i is the edition's line i), 2 /dev/tty (the
 * process's own terminal, V5 on), 8 memory (minor 2 is /dev/null).
 */
import { sec } from '../../core/time';
import { EACCES, EBADF, ECHILD, EEXIST, EINVAL, EISDIR, ENOENT, ENOTDIR, ENOTTY, ENXIO, EPERM, ESPIPE, ESRCH } from './errno';
import { inodeOps, nullOps, OpenFile, Pipe, type FileOps } from './file';
import type { Vnode } from './fs';
import { SSIZE, USIZE, type Kernel } from './kernel';
import type { Proc } from './proc';
import { kio, ksleep, type KGen, type Sys, type TtyModes } from './program';
import { IFCHR, IFDIR, IFMT, IFREG, isDir, ISUID, type Stat } from './stat';
import type { Tty } from './tty';

export const MAJOR_CONSOLE = 0;
export const MAJOR_LINES = 1;
export const MAJOR_TTY = 2;
export const MAJOR_MEM = 8;

const num = (v: unknown) => Number(v) | 0;
const str = (v: unknown) => String(v ?? '');

/** A terminal as an open file. */
export function ttyOps(tty: Tty): FileOps {
  return {
    kind: 'tty',
    target: tty,
    tty,
    *read(_k, p, _f, count) {
      return yield* tty.read(p, count);
    },
    *write(_k, p, _f, data) {
      return yield* tty.write(p, data);
    },
    describe: () => tty.name,
  };
}

/** The character devices every machine has. */
export function installDevices(k: Kernel): void {
  const openTty = (tty: Tty, p: Proc): FileOps => {
    // the first terminal a process opens becomes its own (its signals come from there)
    if (!p.tty) p.tty = tty;
    return ttyOps(tty);
  };
  k.defineDevice(MAJOR_CONSOLE, (k, _minor, p) => openTty(k.ttyFor(k.edition.console), p));
  k.defineDevice(MAJOR_LINES, (k, minor, p) => openTty(k.ttyFor(k.edition.line(minor)), p));
  k.defineDevice(MAJOR_TTY, (_k, _minor, p) => (p.tty ? ttyOps(p.tty) : -ENXIO));
  const devnull = {};
  k.defineDevice(MAJOR_MEM, (_k, minor) => (minor === 2 ? nullOps(devnull) : -EPERM));
}

/** What opening a file gives: a device's operations, or the file's own. */
function* openOps(k: Kernel, p: Proc, v: Vnode, st: Stat): KGen<FileOps | number> {
  if ((st.mode & IFMT) === IFCHR) {
    const open = st.rdev ? k.devices.get(st.rdev.major) : undefined;
    if (!open || !st.rdev) return -ENXIO;
    return open(k, st.rdev.minor, p);
  }
  return inodeOps(v);
}

function* openVnode(k: Kernel, p: Proc, v: Vnode, st: Stat, path: string, read: boolean, write: boolean): KGen<number> {
  const ops = yield* openOps(k, p, v, st);
  if (typeof ops === 'number') return ops;
  const f = new OpenFile(ops, { read, write });
  f.vnode = v;
  f.path = path;
  const fd = k.installFile(p, f);
  if (fd < 0) k.release(f);
  return fd;
}

export function installSyscalls(k: Kernel): void {
  const def = (name: string, h: (k: Kernel, p: Proc, c: Sys) => KGen<unknown>) => k.defineSyscall(name, h);

  def('read', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f || !f.readable) return -EBADF;
    const r = yield* f.ops.read(k, p, f, Math.max(0, num(c.count)));
    if (typeof r === 'string') yield k.copyCost(r.length);
    return r;
  });

  def('write', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f || !f.writable) return -EBADF;
    const data = str(c.data);
    yield k.copyCost(data.length);
    return yield* f.ops.write(k, p, f, data);
  });

  def('open', function* (k, p, c) {
    const path = str(c.path);
    const mode = num(c.mode);
    const r = yield* k.namei(p, path);
    if (typeof r === 'number') return r;
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    const wantR = mode !== 1;
    const wantW = mode !== 0;
    if (wantR && !k.can(p, st, 'r')) return -EACCES;
    if (wantW && !k.can(p, st, 'w')) return -EACCES;
    if (isDir(st.mode) && wantW) return -EISDIR;
    return yield* openVnode(k, p, r.vnode, st, path, wantR, wantW);
  });

  def('creat', function* (k, p, c) {
    const path = str(c.path);
    const r = yield* k.namei(p, path, { parent: true });
    if (typeof r === 'number') return r;
    const dir = r.vnode;
    const old = yield* dir.fs.lookup(dir, r.name);
    if (typeof old !== 'number') {
      const v = k.mounts.get(old)?.root ?? old;
      const st = yield* v.fs.getattr(v);
      if (typeof st === 'number') return st;
      if (isDir(st.mode)) return -EISDIR;
      if (!k.can(p, st, 'w')) return -EACCES;
      if ((st.mode & IFMT) === IFREG) yield* v.fs.truncate(v, 0);
      return yield* openVnode(k, p, v, st, path, false, true);
    }
    if (old !== -ENOENT) return old;
    const dst = yield* dir.fs.getattr(dir);
    if (typeof dst === 'number') return dst;
    if (!k.can(p, dst, 'w')) return -EACCES;
    const v = yield* dir.fs.create(dir, r.name, IFREG | (num(c.mode) & ~p.umask & 0o7777), { uid: p.uid, gid: p.gid });
    if (typeof v === 'number') return v;
    const st = yield* v.fs.getattr(v);
    if (typeof st === 'number') return st;
    return yield* openVnode(k, p, v, st, path, false, true);
  });

  // eslint-disable-next-line require-yield
  def('close', function* (k, p, c) {
    return k.closeFd(p, num(c.fd));
  });

  def('pipe', function* (k, p) {
    if (k.edition.pipes === 'none') {
      p.killedBy = 12; // no such call in 1971: a bad system call
      return -EINVAL;
    }
    yield { k: 'cpu', instr: 300 };
    const pipe = new Pipe(k.edition.pipeSize);
    const ends = pipe.ends();
    const rf = new OpenFile(ends.read, { read: true });
    const wf = new OpenFile(ends.write, { write: true });
    pipe.readers = 1;
    pipe.writers = 1;
    const r = k.installFile(p, rf);
    if (r < 0) return r;
    const w = k.installFile(p, wf);
    if (w < 0) {
      k.closeFd(p, r);
      return w;
    }
    k.pipeChanged(pipe);
    return [r, w];
  });

  // eslint-disable-next-line require-yield
  def('dup', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    const fd = k.installFile(p, f);
    if (fd >= 0) f.refs++;
    return fd;
  });

  // eslint-disable-next-line require-yield
  def('dup2', function* (k, p, c) {
    const fd = num(c.fd);
    const to = num(c.to);
    const f = k.getFile(p, fd);
    if (!f || to < 0 || to >= p.fds.length) return -EBADF;
    if (fd === to) return to;
    if (p.fds[to]) k.closeFd(p, to);
    p.fds[to] = f;
    f.refs++;
    return to;
  });

  def('fork', function* (k, p, c) {
    yield { k: 'cpu', instr: 400 + p.fds.filter(Boolean).length * 20 };
    const child = k.forkProc(p, c.child as () => import('./program').Program);
    if (!child) return -11; // EAGAIN: the process table is full
    if (!k.multiprogramming) {
      // V1: the copy is written out to the drum while the processor waits
      const t = k.swapDevice.transfer(child.words, k.sim.rng);
      yield { k: 'cpu', instr: t / k.machine.instrUs };
    } else if (child.loaded) {
      // copying the image in core: about one instruction a word (an estimate)
      yield { k: 'cpu', instr: child.words };
    }
    return child.pid;
  });

  def('exec', function* (k, p, c) {
    const path = str(c.path);
    const argv = ((c.argv as string[] | undefined) ?? [path]).map(String);
    const r = yield* k.namei(p, path);
    if (typeof r === 'number') return r;
    const v = r.vnode;
    const st = yield* v.fs.getattr(v);
    if (typeof st === 'number') return st;
    if ((st.mode & IFMT) !== IFREG || !k.can(p, st, 'x')) return -EACCES;
    const bytes = yield* k.readAll(v);
    if (typeof bytes === 'number') return bytes;
    yield { k: 'cpu', instr: 800 + argv.join(' ').length * 4 };
    const envp = k.edition.shell === 'bourne' ? ((c.envp as Record<string, string> | undefined) ?? {}) : {};
    const loaded = k.loadProgram(p, bytes, { argv, envp: { ...envp }, edition: k.edition });
    if (typeof loaded === 'number') return loaded;
    const size = (k.multiprogramming ? USIZE : 64) + loaded.text + loaded.data + loaded.bss + (k.multiprogramming ? SSIZE : 512);
    if (!k.resize(p, size)) return -12; // ENOMEM: too big for core
    const old = p.user;
    p.user = loaded.program;
    try {
      old?.return(undefined);
    } catch {
      /* closed */
    }
    p.path = path;
    p.args = argv;
    p.name = (argv[0] ?? path).split('/').pop() || path;
    p.text = loaded.text;
    p.data = loaded.data;
    if (st.mode & ISUID) p.uid = st.uid;
    k.execed.emit({ p, path, argv });
    k.changed.emit();
    return 0;
  });

  def('wait', function* (k, p) {
    for (;;) {
      const r = k.reap(p);
      if (r === 'none') return -ECHILD;
      if (r !== 'wait') return r;
      yield ksleep(p, k.pri.PWAIT, 'waiting for a child');
    }
  });

  def('exit', function* (k, p, c) {
    return yield* k.exitGen(p, (num(c.status) & 0xff) << 8);
  });

  def('chdir', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path));
    if (typeof r === 'number') return r;
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    if (!isDir(st.mode)) return -ENOTDIR;
    if (!k.can(p, st, 'x')) return -EACCES;
    p.cwd = r.vnode;
    return 0;
  });

  def('stat', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path));
    if (typeof r === 'number') return r;
    return yield* r.vnode.fs.getattr(r.vnode);
  });

  def('fstat', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    if (f.vnode) return yield* f.vnode.fs.getattr(f.vnode);
    const st: Stat = { dev: 'pipe', ino: 0, mode: 0o10600, nlink: 0, uid: p.uid, gid: p.gid, size: 0, atime: 0, mtime: 0, ctime: 0 };
    return st;
  });

  def('unlink', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path), { parent: true });
    if (typeof r === 'number') return r;
    const dst = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof dst === 'number') return dst;
    if (!k.can(p, dst, 'w')) return -EACCES;
    const v = yield* r.vnode.fs.lookup(r.vnode, r.name);
    if (typeof v === 'number') return v;
    const st = yield* v.fs.getattr(v);
    if (typeof st === 'number') return st;
    if (isDir(st.mode) && p.uid !== 0) return -EPERM;
    return yield* r.vnode.fs.unlink(r.vnode, r.name);
  });

  def('link', function* (k, p, c) {
    const a = yield* k.namei(p, str(c.from));
    if (typeof a === 'number') return a;
    const ast = yield* a.vnode.fs.getattr(a.vnode);
    if (typeof ast === 'number') return ast;
    if (isDir(ast.mode) && p.uid !== 0) return -EPERM;
    const b = yield* k.namei(p, str(c.to), { parent: true });
    if (typeof b === 'number') return b;
    if (b.vnode.fs !== a.vnode.fs) return -18; // EXDEV
    const dst = yield* b.vnode.fs.getattr(b.vnode);
    if (typeof dst === 'number') return dst;
    if (!k.can(p, dst, 'w')) return -EACCES;
    return yield* b.vnode.fs.link(b.vnode, b.name, a.vnode);
  });

  def('mkdir', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path), { parent: true });
    if (typeof r === 'number') return r;
    const dst = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof dst === 'number') return dst;
    if (!k.can(p, dst, 'w')) return -EACCES;
    const v = yield* r.vnode.fs.create(r.vnode, r.name, IFDIR | (num(c.mode) & ~p.umask & 0o777), { uid: p.uid, gid: p.gid });
    return typeof v === 'number' ? v : 0;
  });

  def('rmdir', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path), { parent: true });
    if (typeof r === 'number') return r;
    if (r.name === '.' || r.name === '..') return -EINVAL;
    const dst = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof dst === 'number') return dst;
    if (!k.can(p, dst, 'w')) return -EACCES;
    const v = yield* r.vnode.fs.lookup(r.vnode, r.name);
    if (typeof v === 'number') return v;
    const list = yield* v.fs.readdir(v);
    if (typeof list === 'number') return list;
    if (list.some((e) => e.name !== '.' && e.name !== '..')) return -EEXIST;
    return yield* r.vnode.fs.unlink(r.vnode, r.name);
  });

  def('chmod', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path));
    if (typeof r === 'number') return r;
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    if (p.uid !== 0 && p.uid !== st.uid) return -EPERM;
    return yield* r.vnode.fs.setattr(r.vnode, { mode: num(c.mode) });
  });

  def('chown', function* (k, p, c) {
    if (p.uid !== 0) return -EPERM;
    const r = yield* k.namei(p, str(c.path));
    if (typeof r === 'number') return r;
    return yield* r.vnode.fs.setattr(r.vnode, { uid: num(c.uid), gid: c.gid === undefined ? -1 : num(c.gid) });
  });

  def('seek', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    if (!f.ops.seekable) return f.kind === 'tty' ? 0 : -ESPIPE;
    const whence = num(c.whence);
    let base = 0;
    if (whence === 1) base = f.offset;
    if (whence === 2 && f.vnode) {
      const st = yield* f.vnode.fs.getattr(f.vnode);
      if (typeof st === 'number') return st;
      base = st.size;
    }
    f.offset = Math.max(0, base + num(c.offset));
    return f.offset;
  });

  // eslint-disable-next-line require-yield
  def('getpid', function* (_k, p) {
    return p.pid;
  });
  // eslint-disable-next-line require-yield
  def('getppid', function* (_k, p) {
    return p.ppid;
  });
  // eslint-disable-next-line require-yield
  def('getuid', function* (_k, p) {
    return p.ruid;
  });
  // eslint-disable-next-line require-yield
  def('getgid', function* (_k, p) {
    return p.gid;
  });
  // eslint-disable-next-line require-yield
  def('setuid', function* (k, p, c) {
    const uid = num(c.uid);
    if (p.uid !== 0 && uid !== p.ruid) return -EPERM;
    p.uid = uid;
    p.ruid = uid;
    p.color = k.colorFor(uid);
    k.changed.emit();
    return 0;
  });
  // eslint-disable-next-line require-yield
  def('setgid', function* (_k, p, c) {
    if (p.uid !== 0) return -EPERM;
    p.gid = num(c.gid);
    return 0;
  });
  // eslint-disable-next-line require-yield
  def('time', function* (k) {
    return k.unixTime();
  });

  def('sleep', function* (k, _p, c) {
    const s = Math.max(0, num(c.seconds));
    if (!s) return 0;
    yield kio((done) => k.after(sec(s), () => done(0), 'a sleep ends'), k.pri.PSLEP, `sleeping ${s} s`);
    return 0;
  });

  // eslint-disable-next-line require-yield
  def('kill', function* (k, p, c) {
    const pid = num(c.pid);
    const sig = num(c.sig);
    const targets = pid === 0 ? k.procs.filter((q) => q.tty && q.tty === p.tty && q.alive) : [k.proc(pid)].filter((q): q is Proc => !!q && q.alive);
    if (!targets.length) return -ESRCH;
    let n = 0;
    for (const q of targets) {
      if (p.uid !== 0 && q.uid !== p.uid) continue;
      k.psignal(q, sig);
      n++;
    }
    return n ? 0 : -EPERM;
  });

  // eslint-disable-next-line require-yield
  def('signal', function* (_k, p, c) {
    const sig = num(c.sig);
    const was = p.ignored.has(sig) ? 1 : 0;
    if (c.action === 'ignore') p.ignored.add(sig);
    else p.ignored.delete(sig);
    return was;
  });

  // eslint-disable-next-line require-yield
  def('nice', function* (k, p, c) {
    let incr = num(c.incr);
    if (incr < 0 && p.uid !== 0) incr = 0;
    p.nice = Math.max(k.pri.NZERO - 20, Math.min(k.pri.NZERO + 19, p.nice + incr));
    return 0;
  });

  // eslint-disable-next-line require-yield
  def('gtty', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    if (!f.ops.tty) return -ENOTTY;
    return { ...f.ops.tty.modes };
  });

  // eslint-disable-next-line require-yield
  def('stty', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    const tty = f.ops.tty;
    if (!tty) return -ENOTTY;
    Object.assign(tty.modes, c.modes as Partial<TtyModes>);
    tty.changed.emit();
    return 0;
  });

  // eslint-disable-next-line require-yield
  def('ttyname', function* (k, p, c) {
    const f = k.getFile(p, num(c.fd));
    if (!f) return -EBADF;
    return f.ops.tty ? f.ops.tty.name : -ENOTTY;
  });

  def('access', function* (k, p, c) {
    const r = yield* k.namei(p, str(c.path));
    if (typeof r === 'number') return r;
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    const m = num(c.mode);
    const real = { ...p, uid: p.ruid } as unknown as Proc;
    if (m & 4 && !k.can(real, st, 'r')) return -EACCES;
    if (m & 2 && !k.can(real, st, 'w')) return -EACCES;
    if (m & 1 && !k.can(real, st, 'x')) return -EACCES;
    return 0;
  });

  // eslint-disable-next-line require-yield
  def('umask', function* (_k, p, c) {
    const old = p.umask;
    p.umask = num(c.mask) & 0o777;
    return old;
  });

  // eslint-disable-next-line require-yield
  def('sync', function* () {
    return 0;
  });

  def('kmem', function* (k, p, c) {
    yield { k: 'cpu', instr: 2000 };
    if (c.table === 'proc') return k.psTable(p);
    if (c.table === 'hostname') return k.hostname;
    return -EINVAL;
  });
}

export { ENOENT };
