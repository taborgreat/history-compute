/**
 * The server's side of NFS, and the RPC calls a machine's programs make.
 *
 * NFS on the server is kernel code run by processes: "NFS server daemons ...
 * user level processes that make an nfsd system call into the kernel, and
 * never return" (Sandberg et al. 1985); SunOS's /etc/nfsd started four
 * ("Four seems to be a good number", nfsd(8), 1986). Each one sleeps until a
 * request is waiting, takes it, does it against the server's own file
 * system as the caller's user (the super-user mapped to -2: "the server maps
 * uid 0 to -2 before doing its access checking", Sun 1986), and sends the
 * reply. A file handle names the file system and the file's i-number, so
 * any request can be served on its own: the server remembers nothing
 * between requests.
 *
 * A WRITE is answered only when the data has reached the disk: a server
 * that crashed after saying yes would otherwise lose it, and the client
 * would never know (statelessness has its price: Sandberg's writes ran at
 * 40 KB/s against 120 KB/s for reads).
 *
 * The system calls installed here (the bench's stand-ins where SunOS's were
 * library routines over sockets):
 *   nfssvc()                              serve NFS until killed (nfsd)
 *   getfh(path)                           a directory's file handle (mountd)
 *   svc_register(prog, vers, port)        offer a program on a UDP port; a descriptor number
 *   svc_getreq(h)                         sleep until a call comes: { xid, proc, args, cred, from }
 *   svc_reply(h, xid, results | null, stat?)
 *   pmap_lookup(prog, vers, prot)         this machine's port table (the portmapper reads it)
 *   rpccall({ to, port, prog, vers, proc, args, timeo, retrans })   a client call from a program
 */
import { kcpu, kio, ksleep, type KGen } from '../program';
import type { Kernel } from '../kernel';
import { EACCES, EINVAL, EPERM } from '../errno';
import type { DiskFs, FileSystem, Vnode } from '../fs';
import { IFDIR, IFMT, IFREG, isDir, permits, type Access, type Stat } from '../stat';
import type { UnixSystem } from '../system';
import { UnixInet } from '../net/inet';
import {
  fattrOf,
  makeFh,
  NFS_MAXDATA,
  NFS_MAXNAMLEN,
  NFS_OK,
  NFS_PORT,
  NFS_PROGRAM,
  NFS_VERSION,
  NFSERR,
  NFSPROC,
  nfsWrite,
  parseFh,
  readdirEntryBytes,
  readFh,
  readSattr,
  unset,
  type Fattr,
  type ReaddirEntry,
} from './proto';
import { ACCEPT, AUTH_NULL, authUnix, RpcHost, type AuthUnix, type RpcOutcome, type RpcRequest } from './rpc';
import { XdrReader } from './xdr';

/** The user id the super-user becomes on the server ("maps uid 0 to -2"), as an unsigned 32-bit number. */
export const NOBODY = -2 >>> 0;

/** Instructions the server's kernel spends on a request besides the file system's own work (an estimate). */
export const SERVER_INSTR = 1500;
const COPY_INSTR = 0.5;

/** One machine's RPC: its endpoint on the machine's UDP, and its services for programs. */
export interface RpcMachine {
  rpc: RpcHost;
  /** Programs' services by handle. */
  services: Map<number, { prog: number; vers: number; port: number; queue: RpcRequest[]; pending: Map<number, RpcRequest>; stop: () => void }>;
  nextHandle: number;
  /** The NFS server, if this machine serves. */
  server: NfsServer | null;
}

const machines = new WeakMap<Kernel, RpcMachine>();

/** A machine's RPC (made on its UnixInet's UDP the first time). The machine must be on the network (UnixInet). */
export function rpcOf(unix: UnixSystem): RpcMachine {
  let m = machines.get(unix.kernel);
  if (m) return m;
  const inet = UnixInet.of(unix.kernel);
  if (!inet) throw new Error(`${unix.kernel.hostname}: not on a network (make its UnixInet first)`);
  m = { rpc: new RpcHost(inet.udp, unix.kernel.hostname), services: new Map(), nextHandle: 1, server: null };
  machines.set(unix.kernel, m);
  installRpcCalls(unix, m);
  return m;
}

export function rpcMachineOf(k: Kernel): RpcMachine | null {
  return machines.get(k) ?? null;
}

/** The calls every machine with RPC has: programs' services and client calls. */
function installRpcCalls(unix: UnixSystem, m: RpcMachine): void {
  const k = unix.kernel;
  if (k.syscalls.has('svc_register')) return;

  k.defineSyscall('svc_register', function* (k, p, c) {
    yield kcpu(400);
    if (p.uid !== 0) return -EPERM;
    const prog = Number(c.prog) >>> 0;
    const vers = Number(c.vers) >>> 0;
    const port = Number(c.port) || m.rpc.freePort();
    const h = m.nextHandle++;
    const svc = { prog, vers, port, queue: [] as RpcRequest[], pending: new Map<number, RpcRequest>(), stop: () => {} };
    svc.stop = m.rpc.serve(prog, vers, port, (req) => {
      svc.queue.push(req);
      k.wakeup(svc);
    });
    m.services.set(h, svc);
    return h;
  });

  k.defineSyscall('svc_getreq', function* (k, _p, c) {
    const svc = m.services.get(Number(c.h));
    if (!svc) return -EINVAL;
    while (!svc.queue.length) yield ksleep(svc, k.pri.PZERO + 1, `waiting for an RPC call (program ${svc.prog})`);
    const req = svc.queue.shift()!;
    svc.pending.set(req.call.xid, req);
    yield kcpu(300 + req.call.args.length * COPY_INSTR);
    return { xid: req.call.xid, proc: req.call.proc, args: req.call.args, cred: req.unix, from: req.from };
  });

  k.defineSyscall('svc_reply', function* (_k, _p, c) {
    const svc = m.services.get(Number(c.h));
    if (!svc) return -EINVAL;
    const req = svc.pending.get(Number(c.xid));
    if (!req) return -EINVAL;
    svc.pending.delete(req.call.xid);
    const results = c.results as Uint8Array | null | undefined;
    yield kcpu(300 + (results?.length ?? 0) * COPY_INSTR);
    if (results) req.reply(results);
    else req.fail(Number(c.stat ?? ACCEPT.PROC_UNAVAIL));
    return 0;
  });

  // eslint-disable-next-line require-yield
  k.defineSyscall('pmap_lookup', function* (_k, _p, c) {
    return m.rpc.portOf(Number(c.prog) >>> 0, Number(c.vers) >>> 0, Number(c.prot ?? 17));
  });

  // eslint-disable-next-line require-yield
  k.defineSyscall('pmap_table', function* () {
    return m.rpc.ports.map((e) => ({ ...e }));
  });

  k.defineSyscall('rpccall', function* (k, p, c) {
    const args = (c.args as Uint8Array | undefined) ?? new Uint8Array(0);
    yield kcpu(1200 + args.length * COPY_INSTR);
    const cred = c.auth === 'none' ? undefined : authUnix({ stamp: Math.floor(k.sim.now / 1e6), machinename: k.hostname, uid: p.uid, gid: p.gid, gids: [p.gid] });
    let xid = 0;
    let finished = false;
    try {
      const out = (yield kio(
        (done) => {
          xid = m.rpc.call(
            { to: Number(c.to) >>> 0, port: Number(c.port), prog: Number(c.prog), vers: Number(c.vers), proc: Number(c.proc), args, cred, timeo: Number(c.timeo ?? 1e6), retrans: Number(c.retrans ?? 4), hard: false },
            (r) => done(r),
          );
        },
        k.pri.PZERO + 1,
        `waiting for an RPC reply`,
      )) as RpcOutcome | undefined;
      finished = true;
      if (!out) return -4; // EINTR
      if (!out.ok) return -60; // ETIMEDOUT
      return { accepted: out.reply.accepted, stat: out.reply.acceptStat, results: out.reply.results };
    } finally {
      if (!finished) m.rpc.cancel(xid);
    }
  });
}

// ---- the NFS server ---------------------------------------------------------------------------------------------------------------

/** One line of /etc/exports (SunOS 3.x: a directory, then the machines or netgroups that may mount it; none: anyone). */
export interface ExportLine {
  path: string;
  hosts: string[];
}

export function parseExports(text: string): ExportLine[] {
  const out: ExportLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [path, ...hosts] = line.split(/\s+/);
    if (path.startsWith('/')) out.push({ path, hosts });
  }
  return out;
}

/** A request served, for the lenses. */
export interface ServedRecord {
  t: number;
  pid: number;
  proc: string;
  what: string;
  result: string;
  /** Who asked, as the credential said: 'you@sun1' ('nobody' for the super-user). */
  who: string;
  /** µs from taking the request to replying. */
  took: number;
}

export class NfsServer {
  /** Requests waiting for an nfsd. */
  readonly queue: RpcRequest[] = [];
  readonly fsid = 1;
  readonly counts: Record<string, number> = {};
  readonly served: ServedRecord[] = [];
  /** nfsd processes asleep waiting for work now. */
  idle = 0;
  private readonly stop: () => void;

  constructor(
    readonly unix: UnixSystem,
    readonly m: RpcMachine,
  ) {
    const k = unix.kernel;
    this.stop = m.rpc.serve(NFS_PROGRAM, NFS_VERSION, NFS_PORT, (req) => {
      this.queue.push(req);
      k.wakeup(this);
    });
  }

  get kernel(): Kernel {
    return this.unix.kernel;
  }

  /** The file system the server exports (its root: the bench's servers keep every file on one). */
  get fs(): FileSystem {
    return this.unix.kernel.root;
  }

  /** The handle for a file of the server's own. */
  fhOf(v: Vnode): Uint8Array {
    return makeFh(this.fsid, v.ino, 0);
  }

  /** The vnode a handle names, or null (a stale handle: the file is gone). */
  vnodeOf(fh: Uint8Array): Vnode | null {
    const p = parseFh(fh);
    if (p.fsid !== this.fsid) return null;
    const fs = this.fs as DiskFs;
    if (typeof fs.inode === 'function' && !fs.inode(p.ino)) return null;
    return fs.vnode(p.ino);
  }

  dispose(): void {
    this.stop();
  }

  /** Serve requests for ever: the nfssvc system call's loop, in an nfsd process. */
  *serve(): KGen<number> {
    const k = this.kernel;
    for (;;) {
      while (!this.queue.length) {
        this.idle++;
        try {
          yield ksleep(this, k.pri.PZERO + 1, 'nfsd: waiting for a request');
        } finally {
          this.idle--;
        }
      }
      const req = this.queue.shift()!;
      yield* this.handle(req);
    }
  }

  private *handle(req: RpcRequest): KGen<void> {
    const k = this.kernel;
    const p = k.running;
    const t0 = k.sim.now;
    const c = req.call;
    const name = ['NULL', 'GETATTR', 'SETATTR', 'ROOT', 'LOOKUP', 'READLINK', 'READ', 'WRITECACHE', 'WRITE', 'CREATE', 'REMOVE', 'RENAME', 'LINK', 'SYMLINK', 'MKDIR', 'RMDIR', 'READDIR', 'STATFS'][c.proc] ?? `proc ${c.proc}`;
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    yield kcpu(SERVER_INSTR + c.args.length * COPY_INSTR);
    // who is asking: AUTH_UNIX's user and group, the super-user made -2; no credentials, nobody at all
    const u: AuthUnix | null = req.unix;
    const who = u ? { uid: u.uid === 0 ? NOBODY : u.uid, gid: u.uid === 0 ? NOBODY : u.gid } : { uid: NOBODY, gid: NOBODY };
    const whoText = u ? `${u.uid === 0 ? 'nobody (root)' : u.uid}@${u.machinename}` : 'nobody';
    let results: Uint8Array;
    let summary = '';
    try {
      if (c.cred.flavor !== 1 && c.proc !== NFSPROC.NULL && c.cred.flavor !== AUTH_NULL) {
        req.deny(1);
        return;
      }
      const r = new XdrReader(c.args);
      const out = yield* this.dispatch(c.proc, r, who);
      results = out.results;
      summary = out.summary;
    } catch {
      req.fail(ACCEPT.GARBAGE_ARGS);
      this.note(p?.pid ?? 0, name, 'garbled arguments', 'GARBAGE_ARGS', whoText, t0);
      return;
    }
    yield kcpu(400 + results.length * COPY_INSTR);
    req.reply(results);
    this.note(p?.pid ?? 0, name, summary, statusText(results, c.proc), whoText, t0);
  }

  private note(pid: number, proc: string, what: string, result: string, who: string, t0: number): void {
    this.served.push({ t: this.kernel.sim.now, pid, proc, what, result, who, took: this.kernel.sim.now - t0 });
    if (this.served.length > 300) this.served.splice(0, this.served.length - 200);
  }

  /** Can this user do this to a file? Sun's rules: the owner always may; reading is allowed with read or execute permission. */
  private allowed(st: Stat, who: { uid: number; gid: number }, want: Access): boolean {
    if (st.uid >>> 0 === who.uid && want !== 'x') return true;
    if (permits(st, who.uid, who.gid, want)) return true;
    return want === 'r' && permits(st, who.uid, who.gid, 'x');
  }

  private *attrs(v: Vnode): KGen<Fattr | number> {
    const st = yield* v.fs.getattr(v);
    if (typeof st === 'number') return st;
    return fattrOf(st, this.fsid);
  }

  /** Wait until the server's disk has written what it was given (a WRITE is answered only then). */
  private *stable(): KGen<void> {
    const disk = this.unix.rootDisk;
    if (!disk.busy && !disk.queue.length) return;
    yield kio(
      (done) => {
        const off = disk.finished.on(() => {
          if (disk.busy || disk.queue.length) return;
          off();
          done();
        });
      },
      this.kernel.pri.PRIBIO,
      'nfsd: waiting for the disk to have the data',
    );
  }

  private *dispatch(proc: number, r: XdrReader, who: { uid: number; gid: number }): KGen<{ results: Uint8Array; summary: string }> {
    const err = (status: number, summary = '') => ({ results: nfsWrite.stat(status), summary });
    const attrErr = (status: number, summary = '') => ({ results: nfsWrite.attrstat(status, null), summary });
    const dirErr = (status: number, summary = '') => ({ results: nfsWrite.diropres(status, null, null), summary });
    const toStat = (e: number) => (e < 0 ? -e : NFSERR.IO);
    switch (proc) {
      case NFSPROC.NULL:
      case NFSPROC.ROOT:
      case NFSPROC.WRITECACHE:
        return { results: new Uint8Array(0), summary: '' };

      case NFSPROC.GETATTR: {
        const v = this.vnodeOf(readFh(r));
        if (!v) return attrErr(NFSERR.STALE);
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return attrErr(toStat(a));
        return { results: nfsWrite.attrstat(NFS_OK, a), summary: `i-node ${v.ino}` };
      }

      case NFSPROC.SETATTR: {
        const v = this.vnodeOf(readFh(r));
        const s = readSattr(r);
        if (!v) return attrErr(NFSERR.STALE);
        const st = yield* v.fs.getattr(v);
        if (typeof st === 'number') return attrErr(toStat(st));
        // changing modes and owners is the owner's (and not even the owner's: an owner here is never root)
        if ((!unset(s.mode) || !unset(s.uid) || !unset(s.gid)) && st.uid >>> 0 !== who.uid) return attrErr(NFSERR.PERM);
        if (!unset(s.uid) && s.uid >>> 0 !== who.uid) return attrErr(NFSERR.PERM);
        if (!unset(s.size)) {
          if (!this.allowed(st, who, 'w')) return attrErr(NFSERR.ACCES);
          if ((st.mode & IFMT) !== IFREG) return attrErr(NFSERR.ISDIR);
          const e = yield* v.fs.truncate(v, s.size);
          if (e < 0) return attrErr(toStat(e));
        }
        const patch: Parameters<FileSystem['setattr']>[1] = {};
        if (!unset(s.mode)) patch.mode = s.mode & 0o7777;
        if (!unset(s.gid)) patch.gid = s.gid;
        if (!unset(s.atime.seconds)) patch.atime = s.atime.seconds;
        if (!unset(s.mtime.seconds)) patch.mtime = s.mtime.seconds;
        if (Object.keys(patch).length) {
          const e = yield* v.fs.setattr(v, patch);
          if (e < 0) return attrErr(toStat(e));
        }
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return attrErr(toStat(a));
        return { results: nfsWrite.attrstat(NFS_OK, a), summary: unset(s.size) ? 'attributes' : `size ${s.size}` };
      }

      case NFSPROC.LOOKUP: {
        const dir = this.vnodeOf(readFh(r));
        const name = r.string(NFS_MAXNAMLEN);
        if (!dir) return dirErr(NFSERR.STALE);
        const dst = yield* dir.fs.getattr(dir);
        if (typeof dst === 'number') return dirErr(toStat(dst));
        if (!isDir(dst.mode)) return dirErr(NFSERR.NOTDIR);
        if (!permits(dst, who.uid, who.gid, 'x')) return dirErr(NFSERR.ACCES);
        const v = yield* dir.fs.lookup(dir, name);
        if (typeof v === 'number') return dirErr(toStat(v), `"${name}"`);
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return dirErr(toStat(a));
        return { results: nfsWrite.diropres(NFS_OK, this.fhOf(v), a), summary: `"${name}" is i-node ${v.ino}` };
      }

      case NFSPROC.READLINK:
        // no symbolic links on the bench's file systems
        return { results: nfsWrite.stat(NFSERR.NXIO), summary: '' };

      case NFSPROC.READ: {
        const v = this.vnodeOf(readFh(r));
        const offset = r.uint();
        const count = Math.min(NFS_MAXDATA, r.uint());
        if (!v) return { results: nfsWrite.readres(NFSERR.STALE, null, null), summary: '' };
        const st = yield* v.fs.getattr(v);
        if (typeof st === 'number') return { results: nfsWrite.readres(toStat(st), null, null), summary: '' };
        if (isDir(st.mode)) return { results: nfsWrite.readres(NFSERR.ISDIR, null, null), summary: '' };
        if (!this.allowed(st, who, 'r')) return { results: nfsWrite.readres(NFSERR.ACCES, null, null), summary: '' };
        const d = yield* v.fs.read(v, offset, count);
        if (typeof d === 'number') return { results: nfsWrite.readres(toStat(d), null, null), summary: '' };
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return { results: nfsWrite.readres(toStat(a), null, null), summary: '' };
        const bytes = new Uint8Array(d.length);
        for (let i = 0; i < d.length; i++) bytes[i] = d.charCodeAt(i) & 0xff;
        return { results: nfsWrite.readres(NFS_OK, a, bytes), summary: `i-node ${v.ino}: ${d.length} bytes from ${offset}` };
      }

      case NFSPROC.WRITE: {
        const v = this.vnodeOf(readFh(r));
        r.uint();
        const offset = r.uint();
        r.uint();
        const data = r.opaque(NFS_MAXDATA);
        if (!v) return attrErr(NFSERR.STALE);
        const st = yield* v.fs.getattr(v);
        if (typeof st === 'number') return attrErr(toStat(st));
        if (isDir(st.mode)) return attrErr(NFSERR.ISDIR);
        if (!this.allowed(st, who, 'w')) return attrErr(NFSERR.ACCES);
        let s = '';
        for (let i = 0; i < data.length; i += 4096) s += String.fromCharCode(...data.subarray(i, Math.min(data.length, i + 4096)));
        const n = yield* v.fs.write(v, offset, s);
        if (n < 0) return attrErr(toStat(n));
        yield* this.stable();
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return attrErr(toStat(a));
        return { results: nfsWrite.attrstat(NFS_OK, a), summary: `i-node ${v.ino}: ${n} bytes at ${offset}` };
      }

      case NFSPROC.CREATE:
      case NFSPROC.MKDIR: {
        const dir = this.vnodeOf(readFh(r));
        const name = r.string(NFS_MAXNAMLEN);
        const s = readSattr(r);
        if (!dir) return dirErr(NFSERR.STALE);
        if (!name || name.length > 255) return dirErr(NFSERR.NAMETOOLONG);
        const dst = yield* dir.fs.getattr(dir);
        if (typeof dst === 'number') return dirErr(toStat(dst));
        if (!isDir(dst.mode)) return dirErr(NFSERR.NOTDIR);
        const old = yield* dir.fs.lookup(dir, name);
        if (typeof old !== 'number') {
          // CREATE on a file that is there: SunOS's server took it, truncated if asked (that is how creat() of an existing file came over)
          if (proc === NFSPROC.MKDIR) return dirErr(NFSERR.EXIST, `"${name}"`);
          const ost = yield* old.fs.getattr(old);
          if (typeof ost === 'number') return dirErr(toStat(ost));
          if (isDir(ost.mode)) return dirErr(NFSERR.ISDIR);
          if (!this.allowed(ost, who, 'w')) return dirErr(NFSERR.ACCES, `"${name}"`);
          if (s.size === 0) {
            const e = yield* old.fs.truncate(old, 0);
            if (e < 0) return dirErr(toStat(e));
          }
          const a = yield* this.attrs(old);
          if (typeof a === 'number') return dirErr(toStat(a));
          return { results: nfsWrite.diropres(NFS_OK, this.fhOf(old), a), summary: `"${name}" was there: truncated` };
        }
        if (!permits(dst, who.uid, who.gid, 'w')) return dirErr(NFSERR.ACCES, `"${name}"`);
        const mode = (proc === NFSPROC.MKDIR ? IFDIR : IFREG) | (unset(s.mode) ? 0o644 : s.mode & 0o7777);
        const v = yield* dir.fs.create(dir, name, mode, { uid: who.uid === NOBODY ? -2 : who.uid, gid: who.gid === NOBODY ? -2 : who.gid });
        if (typeof v === 'number') return dirErr(toStat(v), `"${name}"`);
        if (who.uid === NOBODY) {
          // the new file belongs to nobody: what the super-user on a workstation makes on the server
          yield* v.fs.setattr(v, { uid: -2, gid: -2 });
        }
        const a = yield* this.attrs(v);
        if (typeof a === 'number') return dirErr(toStat(a));
        return { results: nfsWrite.diropres(NFS_OK, this.fhOf(v), a), summary: `"${name}" made: i-node ${v.ino}` };
      }

      case NFSPROC.REMOVE:
      case NFSPROC.RMDIR: {
        const dir = this.vnodeOf(readFh(r));
        const name = r.string(NFS_MAXNAMLEN);
        if (!dir) return err(NFSERR.STALE);
        const dst = yield* dir.fs.getattr(dir);
        if (typeof dst === 'number') return err(toStat(dst));
        if (!permits(dst, who.uid, who.gid, 'w')) return err(NFSERR.ACCES, `"${name}"`);
        const v = yield* dir.fs.lookup(dir, name);
        if (typeof v === 'number') return err(toStat(v), `"${name}"`);
        const st = yield* v.fs.getattr(v);
        if (typeof st === 'number') return err(toStat(st));
        if (proc === NFSPROC.REMOVE && isDir(st.mode)) return err(NFSERR.ISDIR, `"${name}"`);
        if (proc === NFSPROC.RMDIR) {
          if (!isDir(st.mode)) return err(NFSERR.NOTDIR, `"${name}"`);
          const list = yield* v.fs.readdir(v);
          if (typeof list !== 'number' && list.some((e) => e.name !== '.' && e.name !== '..')) return err(NFSERR.NOTEMPTY, `"${name}"`);
        }
        const e = yield* dir.fs.unlink(dir, name);
        return err(e < 0 ? toStat(e) : NFS_OK, `"${name}"`);
      }

      case NFSPROC.RENAME: {
        const fromDir = this.vnodeOf(readFh(r));
        const fromName = r.string(NFS_MAXNAMLEN);
        const toDir = this.vnodeOf(readFh(r));
        const toName = r.string(NFS_MAXNAMLEN);
        if (!fromDir || !toDir) return err(NFSERR.STALE);
        const v = yield* fromDir.fs.lookup(fromDir, fromName);
        if (typeof v === 'number') return err(toStat(v));
        const tst = yield* toDir.fs.getattr(toDir);
        if (typeof tst === 'number') return err(toStat(tst));
        if (!permits(tst, who.uid, who.gid, 'w')) return err(NFSERR.ACCES);
        // a rename is a link and an unlink here (the bench's file system has no rename of its own)
        const old = yield* toDir.fs.lookup(toDir, toName);
        if (typeof old !== 'number') yield* toDir.fs.unlink(toDir, toName);
        const e = yield* toDir.fs.link(toDir, toName, v);
        if (e < 0) return err(toStat(e));
        const e2 = yield* fromDir.fs.unlink(fromDir, fromName);
        return err(e2 < 0 ? toStat(e2) : NFS_OK, `"${fromName}" → "${toName}"`);
      }

      case NFSPROC.LINK: {
        const v = this.vnodeOf(readFh(r));
        const dir = this.vnodeOf(readFh(r));
        const name = r.string(NFS_MAXNAMLEN);
        if (!v || !dir) return err(NFSERR.STALE);
        const dst = yield* dir.fs.getattr(dir);
        if (typeof dst === 'number') return err(toStat(dst));
        if (!permits(dst, who.uid, who.gid, 'w')) return err(NFSERR.ACCES);
        const e = yield* dir.fs.link(dir, name, v);
        return err(e < 0 ? toStat(e) : NFS_OK, `"${name}"`);
      }

      case NFSPROC.SYMLINK:
        return err(NFSERR.PERM);

      case NFSPROC.READDIR: {
        const dir = this.vnodeOf(readFh(r));
        const cookie = r.uint();
        const count = r.uint();
        if (!dir) return { results: nfsWrite.readdirres(NFSERR.STALE, [], true), summary: '' };
        const dst = yield* dir.fs.getattr(dir);
        if (typeof dst === 'number') return { results: nfsWrite.readdirres(toStat(dst), [], true), summary: '' };
        if (!isDir(dst.mode)) return { results: nfsWrite.readdirres(NFSERR.NOTDIR, [], true), summary: '' };
        if (!this.allowed(dst, who, 'r')) return { results: nfsWrite.readdirres(NFSERR.ACCES, [], true), summary: '' };
        const list = yield* dir.fs.readdir(dir);
        if (typeof list === 'number') return { results: nfsWrite.readdirres(toStat(list), [], true), summary: '' };
        // as many entries from the cookie on as fit in `count` bytes (the status, the end mark and eof take 12)
        const out: ReaddirEntry[] = [];
        let used = 12;
        let i = cookie;
        for (; i < list.length; i++) {
          const need = readdirEntryBytes(list[i].name);
          if (used + need > count && out.length) break;
          used += need;
          out.push({ fileid: list[i].ino, name: list[i].name, cookie: i + 1 });
        }
        const eof = i >= list.length;
        return { results: nfsWrite.readdirres(NFS_OK, out, eof), summary: `${out.length} names from ${cookie}${eof ? ' (all)' : ''}` };
      }

      case NFSPROC.STATFS: {
        const v = this.vnodeOf(readFh(r));
        if (!v) return { results: nfsWrite.statfsres(NFSERR.STALE, null), summary: '' };
        const fs = this.fs as DiskFs;
        const u = fs.usage ?? { used: 0, free: 0 };
        const blocks = u.used + u.free;
        return { results: nfsWrite.statfsres(NFS_OK, { tsize: NFS_MAXDATA, bsize: 512, blocks, bfree: u.free, bavail: u.free }), summary: `${u.free} of ${blocks} blocks free` };
      }

      default:
        throw new Error(`NFS procedure ${proc}`);
    }
  }
}

/** The status at the front of an NFS result, in words. */
function statusText(results: Uint8Array, proc: number): string {
  if (proc === NFSPROC.NULL || proc === NFSPROC.ROOT || proc === NFSPROC.WRITECACHE || results.length < 4) return 'void';
  const s = new XdrReader(results).uint();
  if (s === NFS_OK) return 'NFS_OK';
  const e = Object.entries(NFSERR).find(([, v]) => v === s);
  return e ? `NFSERR_${e[0]}` : `stat ${s}`;
}

/**
 * Make a machine an NFS server: the nfssvc and getfh calls (the daemons
 * that use them are in programs.ts: /etc/nfsd, /usr/etc/rpc.mountd,
 * /etc/portmap). Returns the server.
 */
export function installNfsServer(unix: UnixSystem): NfsServer {
  const m = rpcOf(unix);
  if (m.server) return m.server;
  const server = new NfsServer(unix, m);
  m.server = server;
  const k = unix.kernel;
  k.defineSyscall('nfssvc', function* (_k, p) {
    if (p.uid !== 0) return -EPERM;
    return yield* server.serve();
  });
  k.defineSyscall('getfh', function* (k, p, c) {
    if (p.uid !== 0) return -EPERM;
    const r = yield* k.namei(p, String(c.path ?? ''));
    if (typeof r === 'number') return r;
    if (r.vnode.fs !== server.fs) return -EINVAL; // only the server's own files have handles
    const st = yield* r.vnode.fs.getattr(r.vnode);
    if (typeof st === 'number') return st;
    if (!isDir(st.mode)) return -EACCES;
    return server.fhOf(r.vnode);
  });
  return server;
}

