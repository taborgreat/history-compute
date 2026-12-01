/**
 * The NFS client: a file system (the Unix system's `FileSystem`, fs.ts)
 * whose every operation is a call to the server. Mounted on a directory, it
 * makes a server's files look like the workstation's own: the kernel walks
 * a path into it and every lookup, read and write becomes an NFS request in
 * a UDP datagram, the calling process asleep in the kernel until the reply
 * comes (Sandberg et al. 1985: "the NFS uses a stateless protocol ... the
 * server does not keep track of any past requests").
 *
 * What it keeps, as SunOS's client did:
 *  - the attributes of each file it has seen, for three seconds (thirty for
 *    a directory): "entries are discarded after three seconds for files or
 *    thirty seconds for directories. This caused the number of getattr
 *    requests to drop to about 10% of the total calls" (Sandberg 1985);
 *  - a file's data in blocks of up to 8 KB (rsize), thrown away when the
 *    attributes show the file has changed (its modification time or size);
 *  - names it has looked up, while the directory is unchanged.
 * Reads ask for 8 KB at a time; writes go out at once, up to 8 KB a call
 * (biod's read-ahead and write-behind are not built here).
 *
 * Every call carries AUTH_UNIX credentials: the machine's name and the
 * calling process's user and group ids, read from the process running when
 * the call is made. The server maps the super-user to -2.
 */
import type { Time } from '../../../core/time';
import type { IpAddr } from '../../net/tcpip';
import { EIO, EINTR, EISDIR, ENOTDIR } from '../errno';
import { dirBytes, type Cred, type DirEntry, type FileSystem, type Vnode } from '../fs';
import type { Kernel } from '../kernel';
import { kcpu, kio, type KGen } from '../program';
import { IFDIR, IFMT, IFREG, type Stat } from '../stat';
import {
  fhKey,
  fhText,
  NF,
  NFS_MAXDATA,
  NFS_OK,
  NFS_PORT,
  NFS_PROGRAM,
  NFS_VERSION,
  nfsArgs,
  nfsRes,
  NFSPROC,
  NFSPROC_NAMES,
  sattr,
  statOf,
  type Fattr,
} from './proto';
import { ACCEPT, authUnix, type RpcHost, type RpcOutcome } from './rpc';
import { bytesOf, textOf, XdrReader } from './xdr';

/** Mount options (SunOS 3.2 mount(8): "fg,retry=1,timeo=7,retrans=3,port=NFS_PORT,hard"). */
export interface NfsMountOptions {
  /** Bytes a READ asks for (the kernel's default 8192). */
  rsize: number;
  wsize: number;
  /** The first wait for a reply, tenths of a second. */
  timeo: number;
  /** Retransmissions before a soft mount fails a call, or a hard one says the server is not responding. */
  retrans: number;
  /** Retry for ever (hard) or fail the call (soft). */
  hard: boolean;
  /** A signal may interrupt a process waiting on a hard mount. */
  intr: boolean;
  /** Attribute cache: seconds for a file, for a directory. */
  acregmin: number;
  acdirmin: number;
  port: number;
}

export const NFS_DEFAULTS: NfsMountOptions = { rsize: NFS_MAXDATA, wsize: NFS_MAXDATA, timeo: 7, retrans: 3, hard: true, intr: false, acregmin: 3, acdirmin: 30, port: NFS_PORT };

/** Parse fstab's option words ('rw,hard,intr,timeo=10') over the defaults. */
export function nfsOptions(words: string): NfsMountOptions {
  const o = { ...NFS_DEFAULTS };
  for (const w of words.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [k, v] = w.split('=');
    const n = Number(v);
    if (k === 'soft') o.hard = false;
    else if (k === 'hard') o.hard = true;
    else if (k === 'intr') o.intr = true;
    else if (k === 'rsize' && n > 0) o.rsize = Math.min(NFS_MAXDATA, n);
    else if (k === 'wsize' && n > 0) o.wsize = Math.min(NFS_MAXDATA, n);
    else if (k === 'timeo' && n > 0) o.timeo = n;
    else if (k === 'retrans' && n >= 0) o.retrans = n;
    else if (k === 'port' && n > 0) o.port = n;
  }
  return o;
}

/**
 * Instructions the client's kernel spends on a call: building the request
 * and the RPC and UDP headers, and taking the reply apart, plus copying the
 * data (estimates: Sandberg et al. measured 8.8 ms for a null call between
 * two Sun-2s, kernel to kernel and back).
 */
export const CLIENT_CALL_INSTR = 1300;
export const CLIENT_REPLY_INSTR = 900;
const COPY_INSTR = 0.5;

/** One remote file as the client knows it. */
export interface NfsNode extends Vnode {
  readonly fs: NfsFs;
  readonly ino: number;
  readonly fh: Uint8Array;
  readonly key: string;
  attr: Fattr | null;
  /** When the attributes were fetched. */
  attrAt: Time;
  /** Cached data, block number → bytes, valid for `pagesMtime` and `pagesSize`. */
  readonly pages: Map<number, string>;
  pagesMtime: number;
  pagesSize: number;
  /** Names looked up in this directory, valid while its modification time is `namesMtime`. */
  readonly names: Map<string, NfsNode>;
  namesMtime: number;
}

/** A call made, for the lenses (each one also appears on the RPC host's events). */
export interface NfsCallRecord {
  t: Time;
  proc: string;
  what: string;
  pid: number;
  /** 'NFS_OK', 'NFSERR_NOENT', 'timed out'. */
  result: string;
  /** µs from the call to the reply. */
  took: Time;
}

export class NfsFs implements FileSystem {
  readonly id: string;
  readonly root: NfsNode;
  readonly opts: NfsMountOptions;
  readonly nodes = new Map<string, NfsNode>();
  /** Calls by procedure, and what the caches saved. */
  readonly counts: Record<string, number> = {};
  readonly saved = { getattr: 0, read: 0, lookup: 0 };
  /** The last calls, for a Paper lens or a card. */
  readonly recent: NfsCallRecord[] = [];
  /** Where it is mounted on this machine ('/home'), set by the mount. */
  on = '';
  private readonly byIno = new Map<number, NfsNode>();

  constructor(
    readonly kernel: Kernel,
    readonly rpc: RpcHost,
    readonly server: IpAddr,
    /** The server's name, as the mount named it ('fs'). */
    readonly serverName: string,
    /** The path on the server ('/home'). */
    readonly path: string,
    rootFh: Uint8Array,
    opts: Partial<NfsMountOptions> = {},
  ) {
    this.opts = { ...NFS_DEFAULTS, ...opts };
    this.id = `${serverName}:${path}`;
    this.root = this.node(rootFh, null);
  }

  private get now(): Time {
    return this.kernel.sim.now;
  }

  /** The one vnode for a handle (the kernel compares vnodes, so there is one per file). */
  node(fh: Uint8Array, attr: Fattr | null): NfsNode {
    const key = fhKey(fh);
    let n = this.nodes.get(key);
    if (!n) {
      n = { fs: this, ino: attr?.fileid ?? 0, fh, key, attr: null, attrAt: -Infinity, pages: new Map(), pagesMtime: -1, pagesSize: -1, names: new Map(), namesMtime: -1 };
      this.nodes.set(key, n);
    }
    if (attr) this.setAttr(n, attr);
    return n;
  }

  vnode(ino: number): Vnode {
    return this.byIno.get(ino) ?? this.root;
  }

  private setAttr(n: NfsNode, a: Fattr): void {
    (n as { ino: number }).ino = a.fileid;
    this.byIno.set(a.fileid, n);
    n.attr = a;
    n.attrAt = this.now;
    // the file changed since its data was cached: the data goes
    if (n.pagesMtime !== a.mtime.seconds || n.pagesSize !== a.size) {
      if (n.pages.size) n.pages.clear();
      n.pagesMtime = a.mtime.seconds;
      n.pagesSize = a.size;
    }
    if (a.type === NF.DIR && n.namesMtime !== a.mtime.seconds) {
      n.names.clear();
      n.namesMtime = a.mtime.seconds;
    }
  }

  /** Are a node's attributes young enough to believe? */
  fresh(n: NfsNode): boolean {
    if (!n.attr) return false;
    const life = (n.attr.type === NF.DIR ? this.opts.acdirmin : this.opts.acregmin) * 1e6;
    return this.now - n.attrAt < life;
  }

  // ---- one call -----------------------------------------------------------------------------------------------------------------
  /** Make a call and sleep until its reply: the results to read, or minus an error number. */
  private *call(proc: number, args: Uint8Array, what: string): KGen<XdrReader | number> {
    const k = this.kernel;
    const p = k.running;
    const name = NFSPROC_NAMES[proc];
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    yield kcpu(CLIENT_CALL_INSTR + args.length * COPY_INSTR);
    const cred = authUnix({ stamp: Math.floor(this.now / 1e6), machinename: k.hostname, uid: p?.uid ?? 0, gid: p?.gid ?? 0, gids: [p?.gid ?? 0] });
    const t0 = this.now;
    let xid = 0;
    let finished = false;
    // a hard mount sleeps where no signal can wake it, unless mounted intr
    const pri = this.opts.hard && !this.opts.intr ? k.pri.PRIBIO : k.pri.PZERO + 1;
    try {
      const out = (yield kio(
        (done) => {
          xid = this.rpc.call(
            { to: this.server, port: this.opts.port, prog: NFS_PROGRAM, vers: NFS_VERSION, proc, args, cred, timeo: this.opts.timeo * 100_000, retrans: this.opts.retrans, hard: this.opts.hard },
            (r) => done(r),
          );
        },
        pri,
        `NFS ${name} ${what} (${this.serverName})`,
      )) as RpcOutcome | undefined;
      finished = true;
      if (!out) return -EINTR;
      if (!out.ok) {
        this.record(name, what, p?.pid ?? 0, out.why, t0);
        return -EIO;
      }
      const rep = out.reply;
      if (!rep.accepted || rep.acceptStat !== ACCEPT.SUCCESS) {
        this.record(name, what, p?.pid ?? 0, rep.accepted ? `accept_stat ${rep.acceptStat}` : 'MSG_DENIED', t0);
        return -EIO;
      }
      yield kcpu(CLIENT_REPLY_INSTR + rep.results.length * COPY_INSTR);
      const r = new XdrReader(rep.results);
      const status = proc === NFSPROC.NULL ? NFS_OK : new XdrReader(rep.results).uint();
      this.record(name, what, p?.pid ?? 0, status === NFS_OK ? 'NFS_OK' : `error ${status}`, t0);
      return r;
    } finally {
      // the process was killed while it waited: stop retransmitting
      if (!finished) this.rpc.cancel(xid);
    }
  }

  private record(proc: string, what: string, pid: number, result: string, t0: Time): void {
    this.recent.push({ t: this.now, proc, what, pid, result, took: this.now - t0 });
    if (this.recent.length > 200) this.recent.splice(0, this.recent.length - 150);
  }

  // ---- attributes ---------------------------------------------------------------------------------------------------------------
  private *refresh(n: NfsNode): KGen<number> {
    if (this.fresh(n)) {
      this.saved.getattr++;
      return 0;
    }
    const r = yield* this.call(NFSPROC.GETATTR, nfsArgs.fh(n.fh), fhText(n.fh));
    if (typeof r === 'number') return r;
    const a = nfsRes.attrstat(r);
    if (a.status !== NFS_OK) return -a.status;
    this.setAttr(n, a.attr!);
    return 0;
  }

  *getattr(v: Vnode): KGen<Stat | number> {
    const n = v as NfsNode;
    const e = yield* this.refresh(n);
    if (e < 0) return e;
    return statOf(n.attr!, this.id);
  }

  *setattr(v: Vnode, a: Partial<Pick<Stat, 'mode' | 'uid' | 'gid' | 'atime' | 'mtime'>>): KGen<number> {
    const n = v as NfsNode;
    const s = sattr({
      mode: a.mode !== undefined ? a.mode & 0o7777 : -1,
      uid: a.uid !== undefined && a.uid >= 0 ? a.uid : -1,
      gid: a.gid !== undefined && a.gid >= 0 ? a.gid : -1,
      atime: a.atime !== undefined ? { seconds: a.atime, useconds: 0 } : { seconds: -1, useconds: -1 },
      mtime: a.mtime !== undefined ? { seconds: a.mtime, useconds: 0 } : { seconds: -1, useconds: -1 },
    });
    const r = yield* this.call(NFSPROC.SETATTR, nfsArgs.sattr(n.fh, s), fhText(n.fh));
    if (typeof r === 'number') return r;
    const res = nfsRes.attrstat(r);
    if (res.status !== NFS_OK) return -res.status;
    this.setAttr(n, res.attr!);
    return 0;
  }

  *truncate(v: Vnode, size: number): KGen<number> {
    const n = v as NfsNode;
    const r = yield* this.call(NFSPROC.SETATTR, nfsArgs.sattr(n.fh, sattr({ size })), `${fhText(n.fh)} size ${size}`);
    if (typeof r === 'number') return r;
    const res = nfsRes.attrstat(r);
    if (res.status !== NFS_OK) return -res.status;
    n.pages.clear();
    this.setAttr(n, res.attr!);
    return 0;
  }

  // ---- names ---------------------------------------------------------------------------------------------------------------------
  *lookup(dir: Vnode, name: string): KGen<Vnode | number> {
    const d = dir as NfsNode;
    if (name === '.' || name === '') return d;
    const e = yield* this.refresh(d);
    if (e < 0) return e;
    if (d.attr!.type !== NF.DIR) return -ENOTDIR;
    const hit = d.names.get(name);
    if (hit && d.namesMtime === d.attr!.mtime.seconds) {
      this.saved.lookup++;
      return hit;
    }
    const r = yield* this.call(NFSPROC.LOOKUP, nfsArgs.dirop(d.fh, name), `"${name}"`);
    if (typeof r === 'number') return r;
    const res = nfsRes.diropres(r);
    if (res.status !== NFS_OK) return -res.status;
    const n = this.node(res.fh!, res.attr!);
    d.names.set(name, n);
    return n;
  }

  *create(dir: Vnode, name: string, mode: number, _cred: Cred, rdev?: { major: number; minor: number }): KGen<Vnode | number> {
    const d = dir as NfsNode;
    const isDirectory = (mode & IFMT) === IFDIR;
    if (rdev) return -EIO; // special files over NFS: not on this bench
    const type = mode & IFMT || IFREG;
    const s = sattr({ mode: isDirectory ? mode & 0o7777 : type | (mode & 0o7777), size: isDirectory ? -1 : 0 });
    const proc = isDirectory ? NFSPROC.MKDIR : NFSPROC.CREATE;
    const r = yield* this.call(proc, nfsArgs.create(d.fh, name, s), `"${name}"`);
    if (typeof r === 'number') return r;
    const res = nfsRes.diropres(r);
    if (res.status !== NFS_OK) return -res.status;
    // the directory has changed: its attributes and names are old now
    d.attrAt = -Infinity;
    const n = this.node(res.fh!, res.attr!);
    d.names.set(name, n);
    return n;
  }

  *link(dir: Vnode, name: string, v: Vnode): KGen<number> {
    const d = dir as NfsNode;
    const n = v as NfsNode;
    const r = yield* this.call(NFSPROC.LINK, nfsArgs.link(n.fh, d.fh, name), `"${name}"`);
    if (typeof r === 'number') return r;
    const s = nfsRes.stat(r);
    d.attrAt = -Infinity;
    n.attrAt = -Infinity;
    return s === NFS_OK ? 0 : -s;
  }

  *unlink(dir: Vnode, name: string): KGen<number> {
    const d = dir as NfsNode;
    const target = yield* this.lookup(d, name);
    if (typeof target === 'number') return target;
    const t = target as NfsNode;
    const proc = t.attr?.type === NF.DIR ? NFSPROC.RMDIR : NFSPROC.REMOVE;
    const r = yield* this.call(proc, nfsArgs.dirop(d.fh, name), `"${name}"`);
    if (typeof r === 'number') return r;
    const s = nfsRes.stat(r);
    d.names.delete(name);
    d.attrAt = -Infinity;
    t.attrAt = -Infinity;
    return s === NFS_OK ? 0 : -s;
  }

  *readdir(dir: Vnode): KGen<DirEntry[] | number> {
    const d = dir as NfsNode;
    const out: DirEntry[] = [];
    let cookie = 0;
    for (let guard = 0; guard < 200; guard++) {
      const r = yield* this.call(NFSPROC.READDIR, nfsArgs.readdir(d.fh, cookie, 1024), `${fhText(d.fh)} from ${cookie}`);
      if (typeof r === 'number') return r;
      const res = nfsRes.readdirres(r);
      if (res.status !== NFS_OK) return -res.status;
      for (const e of res.entries!) {
        out.push({ name: e.name, ino: e.fileid });
        cookie = e.cookie;
      }
      if (res.eof || !res.entries!.length) break;
    }
    return out;
  }

  // ---- data ------------------------------------------------------------------------------------------------------------------------
  *read(v: Vnode, offset: number, count: number): KGen<string | number> {
    const n = v as NfsNode;
    const e = yield* this.refresh(n);
    if (e < 0) return e;
    const a = n.attr!;
    if (a.type === NF.DIR) {
      // a directory read as a file: its entries in the Seventh Edition's 16-byte form
      const list = yield* this.readdir(n);
      if (typeof list === 'number') return list;
      const bytes = dirBytes(list.map((x) => [x.name, x.ino & 0xffff] as [string, number]));
      return bytes.slice(offset, offset + count);
    }
    if (offset >= a.size || count <= 0) return '';
    const end = Math.min(a.size, offset + count);
    const bs = this.opts.rsize;
    let out = '';
    for (let b = Math.floor(offset / bs); b * bs < end; b++) {
      let block = n.pages.get(b);
      if (block === undefined) {
        const r = yield* this.call(NFSPROC.READ, nfsArgs.read(n.fh, b * bs, bs), `${fhText(n.fh)} at ${b * bs}`);
        if (typeof r === 'number') return out.length ? out : r;
        const res = nfsRes.readres(r);
        if (res.status !== NFS_OK) return out.length ? out : -res.status;
        this.setAttr(n, res.attr!);
        block = textOf(res.data!);
        n.pages.set(b, block);
      } else this.saved.read++;
      const from = Math.max(offset, b * bs) - b * bs;
      const to = Math.min(end, b * bs + block.length) - b * bs;
      if (to > from) out += block.slice(from, to);
      if (block.length < bs) break;
    }
    return out;
  }

  *write(v: Vnode, offset: number, data: string): KGen<number> {
    const n = v as NfsNode;
    if (n.attr?.type === NF.DIR) return -EISDIR;
    let done = 0;
    while (done < data.length) {
      const part = data.slice(done, done + this.opts.wsize);
      const at = offset + done;
      const r = yield* this.call(NFSPROC.WRITE, nfsArgs.write(n.fh, at, bytesOf(part)), `${fhText(n.fh)} at ${at}`);
      if (typeof r === 'number') return done || r;
      const res = nfsRes.attrstat(r);
      if (res.status !== NFS_OK) return done || -res.status;
      // what we wrote is what the cache should hold: keep the pages in step, under the new attributes
      const keep = new Map(n.pages);
      this.setAttr(n, res.attr!);
      if (!n.pages.size && keep.size) for (const [b, s] of keep) n.pages.set(b, s);
      this.patchPages(n, at, part);
      done += part.length;
    }
    return done;
  }

  private patchPages(n: NfsNode, at: number, data: string): void {
    const bs = this.opts.rsize;
    for (const [b, s] of n.pages) {
      const lo = b * bs;
      const hi = lo + bs;
      if (at + data.length <= lo || at >= hi) continue;
      let page = s;
      const from = Math.max(at, lo);
      const to = Math.min(at + data.length, hi);
      if (from - lo > page.length) page += '\0'.repeat(from - lo - page.length);
      page = page.slice(0, from - lo) + data.slice(from - at, to - at) + page.slice(to - lo);
      n.pages.set(b, page);
    }
  }

  /** STATFS: the remote file system's size and free blocks (df), or minus an error number. */
  *statfs(): KGen<{ tsize: number; bsize: number; blocks: number; bfree: number; bavail: number } | number> {
    const r = yield* this.call(NFSPROC.STATFS, nfsArgs.fh(this.root.fh), 'the file system');
    if (typeof r === 'number') return r;
    const res = nfsRes.statfsres(r);
    return res.status === NFS_OK ? res.fs! : -res.status;
  }

  /** Forget everything cached (the bench's "flush": a server's files changed behind its back). */
  flush(): void {
    for (const n of this.nodes.values()) {
      n.attrAt = -Infinity;
      n.pages.clear();
      n.names.clear();
    }
  }

  /** A path for a lens: the mount's name and the file's handle. */
  describe(v: Vnode): string {
    const n = v as NfsNode;
    return `${this.id} ${fhText(n.fh)}`;
  }
}

/** Is this a file system mounted over NFS? */
export function isNfs(fs: FileSystem): fs is NfsFs {
  return fs instanceof NfsFs;
}

