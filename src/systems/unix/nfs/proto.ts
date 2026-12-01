/**
 * The protocols themselves, as their specifications lay them out: NFS
 * version 2, the MOUNT protocol and the portmapper. Sun published them in
 * 1985–86 ("Networking on the Sun Workstation", Revision B of 17 February
 * 1986, ch. 2, "NFS Protocol Definition"); RFC 1094 (March 1989) and RFC
 * 1057 (June 1988, the portmapper in its appendix A) are the same
 * protocols written up later.
 *
 *   NFS      program 100003, version 2, UDP port 2049 ("This is a bug in the protocol
 *            and will be changed very shortly", Sun, 1986)
 *   MOUNT    program 100005, version 1, a port the portmapper gives
 *   PMAP     program 100000, version 2, UDP port 111
 *
 * A file handle is 32 bytes the server makes and only the server reads
 * (FHSIZE): here the file system's number, the file's i-number and a
 * generation number, then zeros. Times are timevals (seconds and
 * microseconds since 1970). In a sattr, -1 (all ones) means "leave it".
 */
import { IFCHR, IFDIR, IFMT, IFREG, type Stat } from '../stat';
import { defineRpcProgram } from './rpc';
import { XdrReader, XdrWriter } from './xdr';

// ---- NFS version 2 ----------------------------------------------------------------------------------------------------------------
export const NFS_PROGRAM = 100003;
export const NFS_VERSION = 2;
export const NFS_PORT = 2049;
/** "The maximum number of bytes of data in a READ or WRITE request." */
export const NFS_MAXDATA = 8192;
export const NFS_MAXPATHLEN = 1024;
export const NFS_MAXNAMLEN = 255;
export const NFS_COOKIESIZE = 4;
export const NFS_FHSIZE = 32;

export const NFSPROC = {
  NULL: 0,
  GETATTR: 1,
  SETATTR: 2,
  ROOT: 3,
  LOOKUP: 4,
  READLINK: 5,
  READ: 6,
  WRITECACHE: 7,
  WRITE: 8,
  CREATE: 9,
  REMOVE: 10,
  RENAME: 11,
  LINK: 12,
  SYMLINK: 13,
  MKDIR: 14,
  RMDIR: 15,
  READDIR: 16,
  STATFS: 17,
} as const;
export const NFSPROC_NAMES = ['NULL', 'GETATTR', 'SETATTR', 'ROOT', 'LOOKUP', 'READLINK', 'READ', 'WRITECACHE', 'WRITE', 'CREATE', 'REMOVE', 'RENAME', 'LINK', 'SYMLINK', 'MKDIR', 'RMDIR', 'READDIR', 'STATFS'];

/** enum stat: the errors are the Unix error numbers. */
export const NFS_OK = 0;
export const NFSERR = {
  PERM: 1,
  NOENT: 2,
  IO: 5,
  NXIO: 6,
  ACCES: 13,
  EXIST: 17,
  NODEV: 19,
  NOTDIR: 20,
  ISDIR: 21,
  FBIG: 27,
  NOSPC: 28,
  ROFS: 30,
  NAMETOOLONG: 63,
  NOTEMPTY: 66,
  DQUOT: 69,
  STALE: 70,
  WFLUSH: 99,
} as const;

export function nfsStatName(s: number): string {
  if (s === NFS_OK) return 'NFS_OK';
  const e = Object.entries(NFSERR).find(([, v]) => v === s);
  return e ? `NFSERR_${e[0]}` : `stat ${s}`;
}

/** enum ftype. */
export const NF = { NON: 0, REG: 1, DIR: 2, BLK: 3, CHR: 4, LNK: 5 } as const;

export interface Timeval {
  seconds: number;
  useconds: number;
}

export interface Fattr {
  type: number;
  /** The mode, with the file type's bits (0040000 a directory, 0100000 a regular file…). */
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  size: number;
  blocksize: number;
  rdev: number;
  /** In 512-byte units. */
  blocks: number;
  fsid: number;
  fileid: number;
  atime: Timeval;
  mtime: Timeval;
  ctime: Timeval;
}

/** What SETATTR and CREATE ask for; -1 leaves a field as it is. */
export interface Sattr {
  mode: number;
  uid: number;
  gid: number;
  size: number;
  atime: Timeval;
  mtime: Timeval;
}

const NO_TIME: Timeval = { seconds: -1, useconds: -1 };
export const SATTR_NONE: Sattr = { mode: -1, uid: -1, gid: -1, size: -1, atime: NO_TIME, mtime: NO_TIME };

/** A sattr that leaves everything but what is given. */
export function sattr(o: Partial<Sattr>): Sattr {
  return { ...SATTR_NONE, ...o };
}

/** Is a sattr field "leave it" (-1, all ones)? */
export const unset = (v: number) => v === -1 || v >>> 0 === 0xffffffff;

export function writeTimeval(w: XdrWriter, t: Timeval): void {
  w.uint(t.seconds).uint(t.useconds);
}

export function readTimeval(r: XdrReader): Timeval {
  return { seconds: r.uint(), useconds: r.uint() };
}

export function writeFattr(w: XdrWriter, a: Fattr): void {
  w.uint(a.type).uint(a.mode).uint(a.nlink).uint(a.uid).uint(a.gid).uint(a.size).uint(a.blocksize).uint(a.rdev).uint(a.blocks).uint(a.fsid).uint(a.fileid);
  writeTimeval(w, a.atime);
  writeTimeval(w, a.mtime);
  writeTimeval(w, a.ctime);
}

export function readFattr(r: XdrReader): Fattr {
  const type = r.uint();
  const mode = r.uint();
  const nlink = r.uint();
  const uid = r.uint();
  const gid = r.uint();
  const size = r.uint();
  const blocksize = r.uint();
  const rdev = r.uint();
  const blocks = r.uint();
  const fsid = r.uint();
  const fileid = r.uint();
  return { type, mode, nlink, uid, gid, size, blocksize, rdev, blocks, fsid, fileid, atime: readTimeval(r), mtime: readTimeval(r), ctime: readTimeval(r) };
}

export function writeSattr(w: XdrWriter, s: Sattr): void {
  w.uint(s.mode >>> 0).uint(s.uid >>> 0).uint(s.gid >>> 0).uint(s.size >>> 0);
  writeTimeval(w, { seconds: s.atime.seconds >>> 0, useconds: s.atime.useconds >>> 0 });
  writeTimeval(w, { seconds: s.mtime.seconds >>> 0, useconds: s.mtime.useconds >>> 0 });
}

export function readSattr(r: XdrReader): Sattr {
  const n = () => {
    const v = r.uint();
    return v === 0xffffffff ? -1 : v;
  };
  const mode = n();
  const uid = n();
  const gid = n();
  const size = n();
  const at = { seconds: n(), useconds: n() };
  const mt = { seconds: n(), useconds: n() };
  return { mode, uid, gid, size, atime: at, mtime: mt };
}

/** The NFS file type of a Unix mode. */
export function ftypeOf(mode: number): number {
  const t = mode & IFMT;
  if (t === IFDIR) return NF.DIR;
  if (t === IFREG) return NF.REG;
  if (t === IFCHR) return NF.CHR;
  if (t === 0o060000) return NF.BLK;
  if (t === 0o120000) return NF.LNK;
  return NF.NON;
}

/** A file's attributes as the server sends them (its block size 512 here: the bench's disks' blocks). */
export function fattrOf(st: Stat, fsid: number): Fattr {
  const t = (s: number): Timeval => ({ seconds: s >>> 0, useconds: 0 });
  return {
    type: ftypeOf(st.mode),
    mode: st.mode,
    nlink: st.nlink,
    uid: st.uid >>> 0,
    gid: st.gid >>> 0,
    size: st.size,
    blocksize: 512,
    rdev: st.rdev ? ((st.rdev.major << 8) | st.rdev.minor) >>> 0 : 0,
    blocks: Math.ceil(st.size / 512),
    fsid,
    fileid: st.ino,
    atime: t(st.atime),
    mtime: t(st.mtime),
    ctime: t(st.ctime),
  };
}

/** The attributes as the client's kernel keeps them (a Stat), named for the remote file system. */
export function statOf(a: Fattr, dev: string): Stat {
  const s: Stat = { dev, ino: a.fileid, mode: a.mode, nlink: a.nlink, uid: a.uid, gid: a.gid, size: a.size, atime: a.atime.seconds, mtime: a.mtime.seconds, ctime: a.ctime.seconds };
  if (a.type === NF.CHR || a.type === NF.BLK) s.rdev = { major: (a.rdev >>> 8) & 0xff, minor: a.rdev & 0xff };
  return s;
}

// ---- file handles ----------------------------------------------------------------------------------------------------------------

/** The server's handle for a file: its file system, i-number and generation, in 32 bytes. */
export function makeFh(fsid: number, ino: number, gen: number): Uint8Array {
  const w = new XdrWriter().uint(fsid).uint(ino).uint(gen);
  const fh = new Uint8Array(NFS_FHSIZE);
  fh.set(w.bytes());
  return fh;
}

export function parseFh(fh: Uint8Array): { fsid: number; ino: number; gen: number } {
  const r = new XdrReader(fh);
  return { fsid: r.uint(), ino: r.uint(), gen: r.uint() };
}

/** A handle as a map key. */
export function fhKey(fh: Uint8Array): string {
  let s = '';
  for (let i = 0; i < 12; i++) s += fh[i].toString(16).padStart(2, '0');
  return s;
}

/** A handle in a few characters for a lens: 'fh 1.27' (its file system and i-number, which only the server knows how to read). */
export function fhText(fh: Uint8Array): string {
  const p = parseFh(fh);
  return `fh ${p.fsid}.${p.ino}`;
}

export function writeFh(w: XdrWriter, fh: Uint8Array): void {
  w.fixed(fh, NFS_FHSIZE);
}

export function readFh(r: XdrReader): Uint8Array {
  return r.fixed(NFS_FHSIZE);
}

// ---- arguments ------------------------------------------------------------------------------------------------------------------

export const nfsArgs = {
  fh: (fh: Uint8Array) => {
    const w = new XdrWriter();
    writeFh(w, fh);
    return w.bytes();
  },
  sattr: (fh: Uint8Array, s: Sattr) => {
    const w = new XdrWriter();
    writeFh(w, fh);
    writeSattr(w, s);
    return w.bytes();
  },
  dirop: (dir: Uint8Array, name: string) => {
    const w = new XdrWriter();
    writeFh(w, dir);
    return w.string(name).bytes();
  },
  read: (fh: Uint8Array, offset: number, count: number) => {
    const w = new XdrWriter();
    writeFh(w, fh);
    // totalcount: "unused"
    return w.uint(offset).uint(count).uint(count).bytes();
  },
  write: (fh: Uint8Array, offset: number, data: Uint8Array) => {
    const w = new XdrWriter();
    writeFh(w, fh);
    // beginoffset and totalcount: "unused"
    return w.uint(offset).uint(offset).uint(data.length).opaque(data).bytes();
  },
  create: (dir: Uint8Array, name: string, s: Sattr) => {
    const w = new XdrWriter();
    writeFh(w, dir);
    w.string(name);
    writeSattr(w, s);
    return w.bytes();
  },
  rename: (fromDir: Uint8Array, fromName: string, toDir: Uint8Array, toName: string) => {
    const w = new XdrWriter();
    writeFh(w, fromDir);
    w.string(fromName);
    writeFh(w, toDir);
    return w.string(toName).bytes();
  },
  link: (from: Uint8Array, toDir: Uint8Array, toName: string) => {
    const w = new XdrWriter();
    writeFh(w, from);
    writeFh(w, toDir);
    return w.string(toName).bytes();
  },
  readdir: (dir: Uint8Array, cookie: number, count: number) => {
    const w = new XdrWriter();
    writeFh(w, dir);
    return w.uint(cookie).uint(count).bytes();
  },
};

// ---- results ----------------------------------------------------------------------------------------------------------------------

export interface ReaddirEntry {
  fileid: number;
  name: string;
  cookie: number;
}

export type AttrStat = { status: 0; attr: Fattr } | { status: number; attr: null };
export type DiropRes = { status: 0; fh: Uint8Array; attr: Fattr } | { status: number; fh: null; attr: null };
export type ReadRes = { status: 0; attr: Fattr; data: Uint8Array } | { status: number; attr: null; data: null };
export type ReaddirRes = { status: 0; entries: ReaddirEntry[]; eof: boolean } | { status: number; entries: null; eof: true };
export interface StatfsOk {
  tsize: number;
  bsize: number;
  blocks: number;
  bfree: number;
  bavail: number;
}
export type StatfsRes = { status: 0; fs: StatfsOk } | { status: number; fs: null };

export const nfsRes = {
  attrstat(r: XdrReader): AttrStat {
    const status = r.uint();
    return status === NFS_OK ? { status: 0, attr: readFattr(r) } : { status, attr: null };
  },
  diropres(r: XdrReader): DiropRes {
    const status = r.uint();
    if (status !== NFS_OK) return { status, fh: null, attr: null };
    const fh = readFh(r);
    return { status: 0, fh, attr: readFattr(r) };
  },
  readres(r: XdrReader): ReadRes {
    const status = r.uint();
    if (status !== NFS_OK) return { status, attr: null, data: null };
    const attr = readFattr(r);
    return { status: 0, attr, data: r.opaque(NFS_MAXDATA) };
  },
  stat(r: XdrReader): number {
    return r.uint();
  },
  readdirres(r: XdrReader): ReaddirRes {
    const status = r.uint();
    if (status !== NFS_OK) return { status, entries: null, eof: true };
    const entries: ReaddirEntry[] = [];
    while (r.bool()) entries.push({ fileid: r.uint(), name: r.string(NFS_MAXNAMLEN), cookie: r.uint() });
    return { status: 0, entries, eof: r.bool() };
  },
  statfsres(r: XdrReader): StatfsRes {
    const status = r.uint();
    if (status !== NFS_OK) return { status, fs: null };
    return { status: 0, fs: { tsize: r.uint(), bsize: r.uint(), blocks: r.uint(), bfree: r.uint(), bavail: r.uint() } };
  },
};

export const nfsWrite = {
  attrstat(status: number, attr: Fattr | null): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status === NFS_OK && attr) writeFattr(w, attr);
    return w.bytes();
  },
  diropres(status: number, fh: Uint8Array | null, attr: Fattr | null): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status === NFS_OK && fh && attr) {
      writeFh(w, fh);
      writeFattr(w, attr);
    }
    return w.bytes();
  },
  readres(status: number, attr: Fattr | null, data: Uint8Array | null): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status === NFS_OK && attr && data) {
      writeFattr(w, attr);
      w.opaque(data);
    }
    return w.bytes();
  },
  stat(status: number): Uint8Array {
    return new XdrWriter().uint(status).bytes();
  },
  readdirres(status: number, entries: ReaddirEntry[], eof: boolean): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status !== NFS_OK) return w.bytes();
    for (const e of entries) w.bool(true).uint(e.fileid).string(e.name).uint(e.cookie);
    return w.bool(false).bool(eof).bytes();
  },
  statfsres(status: number, fs: StatfsOk | null): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status === NFS_OK && fs) w.uint(fs.tsize).uint(fs.bsize).uint(fs.blocks).uint(fs.bfree).uint(fs.bavail);
    return w.bytes();
  },
};

/** Bytes one READDIR entry takes in the reply (value follows, fileid, name, cookie). */
export const readdirEntryBytes = (name: string) => 4 + 4 + 4 + name.length + ((4 - (name.length % 4)) % 4) + 4;

// ---- MOUNT -----------------------------------------------------------------------------------------------------------------------
export const MOUNT_PROGRAM = 100005;
export const MOUNT_VERSION = 1;
export const MNTPATHLEN = 1024;
export const MOUNTPROC = { NULL: 0, MNT: 1, DUMP: 2, UMNT: 3, UMNTALL: 4, EXPORT: 5 } as const;
export const MOUNTPROC_NAMES = ['NULL', 'MNT', 'DUMP', 'UMNT', 'UMNTALL', 'EXPORT'];

export interface MountEntry {
  hostname: string;
  directory: string;
}

export interface ExportEntry {
  filesys: string;
  groups: string[];
}

export const mountWrite = {
  fhstatus(status: number, fh: Uint8Array | null): Uint8Array {
    const w = new XdrWriter().uint(status);
    if (status === 0 && fh) writeFh(w, fh);
    return w.bytes();
  },
  mountlist(list: MountEntry[]): Uint8Array {
    const w = new XdrWriter();
    for (const m of list) w.bool(true).string(m.hostname).string(m.directory);
    return w.bool(false).bytes();
  },
  exportlist(list: ExportEntry[]): Uint8Array {
    const w = new XdrWriter();
    for (const e of list) {
      w.bool(true).string(e.filesys);
      for (const g of e.groups) w.bool(true).string(g);
      w.bool(false);
    }
    return w.bool(false).bytes();
  },
};

export const mountRes = {
  fhstatus(r: XdrReader): { status: number; fh: Uint8Array | null } {
    const status = r.uint();
    return { status, fh: status === 0 ? readFh(r) : null };
  },
  mountlist(r: XdrReader): MountEntry[] {
    const out: MountEntry[] = [];
    while (r.bool()) out.push({ hostname: r.string(255), directory: r.string(MNTPATHLEN) });
    return out;
  },
  exportlist(r: XdrReader): ExportEntry[] {
    const out: ExportEntry[] = [];
    while (r.bool()) {
      const filesys = r.string(MNTPATHLEN);
      const groups: string[] = [];
      while (r.bool()) groups.push(r.string(255));
      out.push({ filesys, groups });
    }
    return out;
  },
};

// ---- the portmapper ---------------------------------------------------------------------------------------------------------------
export const PMAP_PROGRAM = 100000;
export const PMAP_VERSION = 2;
export const PMAP_PORT = 111;
export const IPPROTO_UDP = 17;
export const IPPROTO_TCP = 6;
export const PMAPPROC = { NULL: 0, SET: 1, UNSET: 2, GETPORT: 3, DUMP: 4, CALLIT: 5 } as const;
export const PMAPPROC_NAMES = ['NULL', 'SET', 'UNSET', 'GETPORT', 'DUMP', 'CALLIT'];

export function pmapMapping(prog: number, vers: number, prot: number, port: number): Uint8Array {
  return new XdrWriter().uint(prog).uint(vers).uint(prot).uint(port).bytes();
}

const PROGRAM_NAMES: Record<number, string> = { [NFS_PROGRAM]: 'nfs', [MOUNT_PROGRAM]: 'mountd', [PMAP_PROGRAM]: 'portmapper' };

// ---- the lenses' words -----------------------------------------------------------------------------------------------------------

/** A file's attributes in a few words: 'file 812 bytes', 'dir'. */
export function attrText(a: Fattr): string {
  if (a.type === NF.DIR) return 'dir';
  if (a.type === NF.REG) return `${a.size} bytes`;
  return ['none', 'file', 'dir', 'blk', 'chr', 'link'][a.type] ?? 'file';
}

defineRpcProgram({
  prog: NFS_PROGRAM,
  vers: NFS_VERSION,
  name: 'NFS',
  procs: NFSPROC_NAMES,
  args(proc, r) {
    switch (proc) {
      case NFSPROC.GETATTR:
      case NFSPROC.READLINK:
      case NFSPROC.STATFS:
        return fhText(readFh(r));
      case NFSPROC.SETATTR: {
        const fh = readFh(r);
        const s = readSattr(r);
        const parts = [fhText(fh)];
        if (!unset(s.size)) parts.push(`size ${s.size}`);
        if (!unset(s.mode)) parts.push(`mode ${(s.mode & 0o7777).toString(8)}`);
        if (!unset(s.uid)) parts.push(`uid ${s.uid}`);
        return parts.join(' ');
      }
      case NFSPROC.LOOKUP:
      case NFSPROC.REMOVE:
      case NFSPROC.RMDIR:
        return `${fhText(readFh(r))} "${r.string(NFS_MAXNAMLEN)}"`;
      case NFSPROC.READ: {
        const fh = readFh(r);
        return `${fhText(fh)} at ${r.uint()}, ${r.uint()} bytes`;
      }
      case NFSPROC.WRITE: {
        const fh = readFh(r);
        r.uint();
        const off = r.uint();
        r.uint();
        return `${fhText(fh)} at ${off}, ${r.opaque(NFS_MAXDATA).length} bytes`;
      }
      case NFSPROC.CREATE:
      case NFSPROC.MKDIR:
        return `${fhText(readFh(r))} "${r.string(NFS_MAXNAMLEN)}"`;
      case NFSPROC.RENAME: {
        const a = `${fhText(readFh(r))} "${r.string(NFS_MAXNAMLEN)}"`;
        return `${a} → ${fhText(readFh(r))} "${r.string(NFS_MAXNAMLEN)}"`;
      }
      case NFSPROC.LINK: {
        const from = fhText(readFh(r));
        return `${from} → ${fhText(readFh(r))} "${r.string(NFS_MAXNAMLEN)}"`;
      }
      case NFSPROC.READDIR: {
        const fh = readFh(r);
        return `${fhText(fh)} from ${r.uint()}, ${r.uint()} bytes`;
      }
      default:
        return '';
    }
  },
  results(proc, r) {
    switch (proc) {
      case NFSPROC.NULL:
      case NFSPROC.ROOT:
      case NFSPROC.WRITECACHE:
        return 'void';
      case NFSPROC.GETATTR:
      case NFSPROC.SETATTR:
      case NFSPROC.WRITE: {
        const a = nfsRes.attrstat(r);
        return a.status === NFS_OK ? `NFS_OK ${attrText(a.attr!)}` : nfsStatName(a.status);
      }
      case NFSPROC.LOOKUP:
      case NFSPROC.CREATE:
      case NFSPROC.MKDIR: {
        const d = nfsRes.diropres(r);
        return d.status === NFS_OK ? `NFS_OK ${fhText(d.fh!)} ${attrText(d.attr!)}` : nfsStatName(d.status);
      }
      case NFSPROC.READ: {
        const d = nfsRes.readres(r);
        return d.status === NFS_OK ? `NFS_OK ${d.data!.length} bytes` : nfsStatName(d.status);
      }
      case NFSPROC.READDIR: {
        const d = nfsRes.readdirres(r);
        return d.status === NFS_OK ? `NFS_OK ${d.entries!.length} names${d.eof ? ', eof' : ''}` : nfsStatName(d.status);
      }
      case NFSPROC.STATFS: {
        const d = nfsRes.statfsres(r);
        return d.status === NFS_OK ? `NFS_OK ${d.fs!.bfree} of ${d.fs!.blocks} blocks free` : nfsStatName(d.status);
      }
      default:
        return nfsStatName(r.uint());
    }
  },
  failure(proc, r) {
    if (proc === NFSPROC.NULL || proc === NFSPROC.ROOT || proc === NFSPROC.WRITECACHE) return null;
    const s = r.uint();
    return s === NFS_OK ? null : nfsStatName(s);
  },
});

defineRpcProgram({
  prog: MOUNT_PROGRAM,
  vers: MOUNT_VERSION,
  name: 'MOUNT',
  procs: MOUNTPROC_NAMES,
  args(proc, r) {
    return proc === MOUNTPROC.MNT || proc === MOUNTPROC.UMNT ? `"${r.string(MNTPATHLEN)}"` : '';
  },
  results(proc, r) {
    if (proc === MOUNTPROC.MNT) {
      const s = mountRes.fhstatus(r);
      return s.status === 0 ? `OK ${fhText(s.fh!)}` : `error ${s.status}`;
    }
    if (proc === MOUNTPROC.EXPORT) return mountRes.exportlist(r).map((e) => e.filesys).join(' ');
    if (proc === MOUNTPROC.DUMP) return `${mountRes.mountlist(r).length} mounts`;
    return 'void';
  },
  failure(proc, r) {
    if (proc !== MOUNTPROC.MNT) return null;
    const s = r.uint();
    return s === 0 ? null : `error ${s}`;
  },
});

defineRpcProgram({
  prog: PMAP_PROGRAM,
  vers: PMAP_VERSION,
  name: 'PMAP',
  procs: PMAPPROC_NAMES,
  args(proc, r) {
    if (proc === PMAPPROC.GETPORT || proc === PMAPPROC.SET || proc === PMAPPROC.UNSET) {
      const prog = r.uint();
      const vers = r.uint();
      const prot = r.uint();
      return `${PROGRAM_NAMES[prog] ?? prog} v${vers} ${prot === IPPROTO_UDP ? 'udp' : prot === IPPROTO_TCP ? 'tcp' : prot}`;
    }
    return '';
  },
  results(proc, r) {
    if (proc === PMAPPROC.GETPORT) {
      const port = r.uint();
      return port ? `port ${port}` : 'port 0 (not registered)';
    }
    if (proc === PMAPPROC.SET || proc === PMAPPROC.UNSET) return r.bool() ? 'TRUE' : 'FALSE';
    return 'void';
  },
  failure(proc, r) {
    return proc === PMAPPROC.GETPORT && r.uint() === 0 ? 'not registered' : null;
  },
});
