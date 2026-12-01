/**
 * File systems. The kernel sees every file system through one interface
 * (`FileSystem`, its files as `Vnode`s), so a disk of its own and a remote
 * one look the same: I5 mounts a server's files over NFS by implementing
 * this interface with operations that wait for the network.
 *
 * Every operation is kernel code (a `KGen`): it may wait (for a disk
 * transfer here; for a reply over the network in a remote file system) and
 * the calling process sleeps until it can go on. Permission checks, path
 * walking and mount points are the kernel's (kernel.ts); a file system only
 * keeps files.
 *
 * `DiskFs` is the local file system: a tree of inodes with directories,
 * permissions, special files for devices (`/dev/tty2`), and data in 512-byte
 * blocks on a `Disk` behind the buffer cache, so reading a file that isn't in
 * core moves the arm and waits for the sector. It also has a synchronous API
 * (`mkdir`, `writeFile`, `readFile`…) for setting a machine up and for views
 * and tests to look inside, which takes no time.
 */
import { EEXIST, EISDIR, ENOENT, ENOSPC, ENOTDIR } from './errno';
import { BSIZE, type BufferCache, type Disk } from './disk';
import { kio, type KGen } from './program';
import { IFCHR, IFDIR, IFMT, IFREG, isDir, type Stat } from './stat';

/** A file, as a file system hands it to the kernel. */
export interface Vnode {
  readonly fs: FileSystem;
  readonly ino: number;
}

export interface DirEntry {
  name: string;
  ino: number;
}

/** Who is asking (the kernel checks permissions; a file system records owners). */
export interface Cred {
  uid: number;
  gid: number;
}

export interface FileSystem {
  /** Its device name ('rk0', 'rf0') or remote name ('alice:/usr'). */
  readonly id: string;
  readonly root: Vnode;
  /** The vnode for an inode number. */
  vnode(ino: number): Vnode;
  getattr(v: Vnode): KGen<Stat | number>;
  setattr(v: Vnode, a: Partial<Pick<Stat, 'mode' | 'uid' | 'gid' | 'atime' | 'mtime'>>): KGen<number>;
  /** The entry `name` in directory `dir` ('.' and '..' included), or -ENOENT. */
  lookup(dir: Vnode, name: string): KGen<Vnode | number>;
  /** Make a new file (a regular file, a directory, a device: `mode` holds the type bits) in `dir`. -EEXIST if there is one. */
  create(dir: Vnode, name: string, mode: number, cred: Cred, rdev?: { major: number; minor: number }): KGen<Vnode | number>;
  link(dir: Vnode, name: string, v: Vnode): KGen<number>;
  unlink(dir: Vnode, name: string): KGen<number>;
  readdir(dir: Vnode): KGen<DirEntry[] | number>;
  /** Bytes from `offset` (a string of byte values; '' at the end). */
  read(v: Vnode, offset: number, count: number): KGen<string | number>;
  /** Write at `offset`, growing the file as needed. Bytes written. */
  write(v: Vnode, offset: number, data: string): KGen<number>;
  truncate(v: Vnode, size: number): KGen<number>;
}

/** One file of the local file system: its inode and its contents. */
export interface Inode {
  ino: number;
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  /** Regular files: the bytes (each char 0–255). */
  data: string;
  /** Directories: name → inode number, in the order made ('.' and '..' first). */
  entries: Map<string, number> | null;
  rdev?: { major: number; minor: number };
  atime: number;
  mtime: number;
  ctime: number;
  /** The disk blocks holding its data, in order. */
  blocks: number[];
}

/** A directory's bytes as read() returns them: 16-byte entries, a 2-byte inode number and a 14-byte name. */
export function dirBytes(entries: Iterable<[string, number]>): string {
  let s = '';
  for (const [name, ino] of entries) {
    s += String.fromCharCode(ino & 0xff, (ino >> 8) & 0xff);
    const n = name.slice(0, 14);
    s += n + '\0'.repeat(14 - n.length);
  }
  return s;
}

/** Parse 16-byte directory entries (an inode number of 0 is a free slot). */
export function parseDir(bytes: string): DirEntry[] {
  const out: DirEntry[] = [];
  for (let i = 0; i + 16 <= bytes.length; i += 16) {
    const ino = bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8);
    if (!ino) continue;
    let name = bytes.slice(i + 2, i + 16);
    const z = name.indexOf('\0');
    if (z >= 0) name = name.slice(0, z);
    out.push({ name, ino });
  }
  return out;
}

export interface DiskFsOptions {
  /** Device name ('rk0'). */
  id: string;
  /** Where the blocks live (none: a file system in core, every access free). */
  disk?: Disk | null;
  cache?: BufferCache | null;
  /** Unix time now (seconds since 1970), for inode stamps. */
  clock: () => number;
  /** First block for file data (after the boot block, super-block and i-list). */
  firstBlock?: number;
  /** Blocks at the end kept for swapping. */
  reserveEnd?: number;
  /** The process-sleep priority for disk waits (the edition's PRIBIO). */
  pribio?: number;
}

const ROOT_INO = 1;

/** The local file system on a disk. */
export class DiskFs implements FileSystem {
  readonly id: string;
  readonly inodes = new Map<number, Inode>();
  readonly root: Vnode;
  private nextIno = ROOT_INO;
  private nextBlock: number;
  private readonly freeBlocks: number[] = [];
  private readonly limit: number;
  readonly disk: Disk | null;
  readonly cache: BufferCache | null;
  clock: () => number;
  pribio: number;
  private readonly vnodes = new Map<number, Vnode>();

  constructor(opts: DiskFsOptions) {
    this.id = opts.id;
    this.disk = opts.disk ?? null;
    this.cache = opts.cache ?? null;
    this.clock = opts.clock;
    this.pribio = opts.pribio ?? -50;
    this.nextBlock = opts.firstBlock ?? 34;
    this.limit = (this.disk?.spec.blocks ?? 1 << 20) - (opts.reserveEnd ?? 0);
    const r = this.alloc(IFDIR | 0o777, 0, 1);
    r.entries = new Map([
      ['.', r.ino],
      ['..', r.ino],
    ]);
    r.nlink = 2;
    this.root = this.vnode(r.ino);
  }

  vnode(ino: number): Vnode {
    let v = this.vnodes.get(ino);
    if (!v) {
      v = { fs: this, ino };
      this.vnodes.set(ino, v);
    }
    return v;
  }

  inode(v: Vnode | number): Inode | null {
    return this.inodes.get(typeof v === 'number' ? v : v.ino) ?? null;
  }

  // ---- blocks ------------------------------------------------------------------------------------------------
  private allocBlock(): number | null {
    if (this.freeBlocks.length) return this.freeBlocks.shift()!;
    if (this.nextBlock >= this.limit) return null;
    return this.nextBlock++;
  }

  private fitBlocks(ip: Inode, size: number): boolean {
    const need = Math.ceil(size / BSIZE);
    while (ip.blocks.length < need) {
      const b = this.allocBlock();
      if (b === null) return false;
      ip.blocks.push(b);
    }
    while (ip.blocks.length > need) {
      const b = ip.blocks.pop()!;
      this.freeBlocks.push(b);
      this.cache?.drop(this.id, b);
    }
    this.freeBlocks.sort((a, b) => a - b);
    return true;
  }

  /** Blocks used, and free (for df). */
  get usage(): { used: number; free: number } {
    let used = 0;
    for (const ip of this.inodes.values()) used += ip.blocks.length;
    return { used, free: this.limit - this.nextBlock + this.freeBlocks.length };
  }

  /** Wait for the blocks of [offset, offset + count) that aren't in the buffer cache. */
  private *fetch(ip: Inode, offset: number, count: number, what: string): KGen<void> {
    if (!this.disk || !this.cache || count <= 0) return;
    const first = Math.floor(offset / BSIZE);
    const last = Math.min(ip.blocks.length - 1, Math.floor((offset + count - 1) / BSIZE));
    const missing: number[] = [];
    for (let i = first; i <= last; i++) {
      const b = ip.blocks[i];
      if (b === undefined) continue;
      if (this.cache.has(this.id, b)) this.cache.hits++;
      else {
        this.cache.misses++;
        missing.push(b);
      }
    }
    // one transfer per run of consecutive blocks
    let i = 0;
    while (i < missing.length) {
      let j = i;
      while (j + 1 < missing.length && missing[j + 1] === missing[j] + 1) j++;
      const start = missing[i];
      const n = j - i + 1;
      const disk = this.disk;
      yield kio((done) => disk.request({ block: start, count: n, write: false, what, done: () => done() }), this.pribio, `the disk: reading ${what}`);
      for (let k = 0; k < n; k++) this.cache.add(this.id, start + k);
      i = j + 1;
    }
  }

  /** Written blocks go into the cache and out to the disk behind the process's back (V6's delayed and asynchronous writes). */
  private flush(ip: Inode, offset: number, count: number, what: string): void {
    if (!this.disk || !this.cache || count <= 0) return;
    const first = Math.floor(offset / BSIZE);
    const last = Math.min(ip.blocks.length - 1, Math.floor((offset + count - 1) / BSIZE));
    let i = first;
    while (i <= last) {
      let j = i;
      while (j + 1 <= last && ip.blocks[j + 1] === ip.blocks[j] + 1) j++;
      const start = ip.blocks[i];
      for (let k = i; k <= j; k++) this.cache.add(this.id, ip.blocks[k]);
      this.disk.request({ block: start, count: j - i + 1, write: true, what });
      i = j + 1;
    }
  }

  // ---- inodes ------------------------------------------------------------------------------------------------
  private alloc(mode: number, uid: number, gid: number): Inode {
    const t = this.clock();
    const ip: Inode = { ino: this.nextIno++, mode, nlink: 1, uid, gid, data: '', entries: null, atime: t, mtime: t, ctime: t, blocks: [] };
    if (isDir(mode)) ip.entries = new Map();
    this.inodes.set(ip.ino, ip);
    return ip;
  }

  statOf(ip: Inode): Stat {
    return {
      dev: this.id,
      ino: ip.ino,
      mode: ip.mode,
      nlink: ip.nlink,
      uid: ip.uid,
      gid: ip.gid,
      size: this.sizeOf(ip),
      rdev: ip.rdev,
      atime: ip.atime,
      mtime: ip.mtime,
      ctime: ip.ctime,
    };
  }

  private sizeOf(ip: Inode): number {
    if (ip.entries) return ip.entries.size * 16;
    if ((ip.mode & IFMT) === IFCHR) return 0;
    return ip.data.length;
  }

  private release(ip: Inode): void {
    if (ip.nlink > 0) return;
    this.fitBlocks(ip, 0);
    this.inodes.delete(ip.ino);
  }

  // ---- FileSystem --------------------------------------------------------------------------------------------
  *getattr(v: Vnode): KGen<Stat | number> {
    const ip = this.inode(v);
    return ip ? this.statOf(ip) : -ENOENT;
  }

  *setattr(v: Vnode, a: Partial<Pick<Stat, 'mode' | 'uid' | 'gid' | 'atime' | 'mtime'>>): KGen<number> {
    const ip = this.inode(v);
    if (!ip) return -ENOENT;
    if (a.mode !== undefined) ip.mode = (ip.mode & IFMT) | (a.mode & 0o7777);
    if (a.uid !== undefined && a.uid >= 0) ip.uid = a.uid;
    if (a.gid !== undefined && a.gid >= 0) ip.gid = a.gid;
    if (a.atime !== undefined) ip.atime = a.atime;
    if (a.mtime !== undefined) ip.mtime = a.mtime;
    ip.ctime = this.clock();
    return 0;
  }

  *lookup(dir: Vnode, name: string): KGen<Vnode | number> {
    const dp = this.inode(dir);
    if (!dp) return -ENOENT;
    if (!dp.entries) return -ENOTDIR;
    yield* this.fetch(dp, 0, dp.entries.size * 16, 'a directory');
    const ino = dp.entries.get(name.slice(0, 14));
    return ino === undefined ? -ENOENT : this.vnode(ino);
  }

  *create(dir: Vnode, name: string, mode: number, cred: Cred, rdev?: { major: number; minor: number }): KGen<Vnode | number> {
    const dp = this.inode(dir);
    if (!dp) return -ENOENT;
    if (!dp.entries) return -ENOTDIR;
    const nm = name.slice(0, 14);
    if (dp.entries.has(nm)) return -EEXIST;
    const t = (mode & IFMT) === 0 ? IFREG : 0;
    const ip = this.alloc(mode | t, cred.uid, cred.gid);
    if (rdev) ip.rdev = rdev;
    if (ip.entries) {
      ip.entries.set('.', ip.ino);
      ip.entries.set('..', dp.ino);
      ip.nlink = 2;
      dp.nlink++;
    }
    dp.entries.set(nm, ip.ino);
    dp.mtime = this.clock();
    if (!this.fitBlocks(dp, dp.entries.size * 16)) return -ENOSPC;
    this.flush(dp, (dp.entries.size - 1) * 16, 16, 'a directory');
    return this.vnode(ip.ino);
  }

  *link(dir: Vnode, name: string, v: Vnode): KGen<number> {
    const dp = this.inode(dir);
    const ip = this.inode(v);
    if (!dp || !ip) return -ENOENT;
    if (!dp.entries) return -ENOTDIR;
    const nm = name.slice(0, 14);
    if (dp.entries.has(nm)) return -EEXIST;
    dp.entries.set(nm, ip.ino);
    ip.nlink++;
    ip.ctime = this.clock();
    dp.mtime = this.clock();
    this.fitBlocks(dp, dp.entries.size * 16);
    return 0;
  }

  *unlink(dir: Vnode, name: string): KGen<number> {
    const dp = this.inode(dir);
    if (!dp) return -ENOENT;
    if (!dp.entries) return -ENOTDIR;
    const ino = dp.entries.get(name);
    if (ino === undefined) return -ENOENT;
    const ip = this.inodes.get(ino);
    dp.entries.delete(name);
    dp.mtime = this.clock();
    this.fitBlocks(dp, dp.entries.size * 16);
    if (ip) {
      if (ip.entries && name !== '.' && name !== '..') {
        // a directory being removed: its '..' no longer counts on the parent
        if (ip.entries.get('..') === dp.ino) dp.nlink--;
        ip.nlink = 0;
      } else ip.nlink--;
      ip.ctime = this.clock();
      this.release(ip);
    }
    return 0;
  }

  *readdir(dir: Vnode): KGen<DirEntry[] | number> {
    const dp = this.inode(dir);
    if (!dp) return -ENOENT;
    if (!dp.entries) return -ENOTDIR;
    yield* this.fetch(dp, 0, dp.entries.size * 16, 'a directory');
    return [...dp.entries].map(([name, ino]) => ({ name, ino }));
  }

  *read(v: Vnode, offset: number, count: number): KGen<string | number> {
    const ip = this.inode(v);
    if (!ip) return -ENOENT;
    const bytes = ip.entries ? dirBytes(ip.entries) : ip.data;
    if (offset >= bytes.length || count <= 0) return '';
    const n = Math.min(count, bytes.length - offset);
    yield* this.fetch(ip, offset, n, ip.entries ? 'a directory' : `inode ${ip.ino}`);
    ip.atime = this.clock();
    return bytes.slice(offset, offset + n);
  }

  *write(v: Vnode, offset: number, data: string): KGen<number> {
    const ip = this.inode(v);
    if (!ip) return -ENOENT;
    if (ip.entries) return -EISDIR;
    let d = ip.data;
    if (offset > d.length) d += '\0'.repeat(offset - d.length);
    const nd = d.slice(0, offset) + data + d.slice(offset + data.length);
    if (!this.fitBlocks(ip, nd.length)) return -ENOSPC;
    ip.data = nd;
    ip.mtime = this.clock();
    this.flush(ip, offset, data.length, `inode ${ip.ino}`);
    return data.length;
  }

  *truncate(v: Vnode, size: number): KGen<number> {
    const ip = this.inode(v);
    if (!ip) return -ENOENT;
    if (ip.entries) return -EISDIR;
    ip.data = ip.data.slice(0, size);
    this.fitBlocks(ip, ip.data.length);
    ip.mtime = this.clock();
    return 0;
  }

  // ---- the synchronous API (no time passes: setting up, views, tests) -------------------------------------
  /** The inode at an absolute path, or null. Follows no mount points. */
  find(path: string): Inode | null {
    let ip = this.inodes.get(ROOT_INO)!;
    for (const part of path.split('/').filter(Boolean)) {
      if (!ip.entries) return null;
      const ino = ip.entries.get(part.slice(0, 14));
      if (ino === undefined) return null;
      ip = this.inodes.get(ino)!;
    }
    return ip;
  }

  private parentOf(path: string): { dir: Inode; name: string } {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();
    if (!name) throw new Error(`DiskFs: no name in ${path}`);
    const dir = this.find('/' + parts.join('/'));
    if (!dir || !dir.entries) throw new Error(`DiskFs: no directory for ${path}`);
    return { dir, name };
  }

  /** Make a directory (and its parents). */
  mkdir(path: string, opts: { mode?: number; uid?: number; gid?: number } = {}): Inode {
    let cur = this.inodes.get(ROOT_INO)!;
    for (const part of path.split('/').filter(Boolean)) {
      const ino = cur.entries!.get(part);
      if (ino !== undefined) {
        cur = this.inodes.get(ino)!;
        continue;
      }
      const ip = this.alloc(IFDIR | (opts.mode ?? 0o755), opts.uid ?? 0, opts.gid ?? 1);
      ip.entries!.set('.', ip.ino);
      ip.entries!.set('..', cur.ino);
      ip.nlink = 2;
      cur.nlink++;
      cur.entries!.set(part, ip.ino);
      this.fitBlocks(cur, cur.entries!.size * 16);
      this.fitBlocks(ip, 32);
      cur = ip;
    }
    if (opts.mode !== undefined) cur.mode = IFDIR | opts.mode;
    if (opts.uid !== undefined) cur.uid = opts.uid;
    if (opts.gid !== undefined) cur.gid = opts.gid;
    return cur;
  }

  /** Write a whole file (made if missing). */
  writeFile(path: string, data: string, opts: { mode?: number; uid?: number; gid?: number; mtime?: number } = {}): Inode {
    let ip = this.find(path);
    if (!ip) {
      const { dir, name } = this.parentOf(path);
      ip = this.alloc(IFREG | (opts.mode ?? 0o644), opts.uid ?? 0, opts.gid ?? 1);
      dir.entries!.set(name.slice(0, 14), ip.ino);
      this.fitBlocks(dir, dir.entries!.size * 16);
    } else {
      if (opts.mode !== undefined) ip.mode = (ip.mode & IFMT) | opts.mode;
      if (opts.uid !== undefined) ip.uid = opts.uid;
      if (opts.gid !== undefined) ip.gid = opts.gid;
    }
    ip.data = data;
    this.fitBlocks(ip, data.length);
    const t = opts.mtime ?? this.clock();
    ip.mtime = t;
    ip.atime = t;
    ip.ctime = t;
    return ip;
  }

  /** Make a special file for a device. */
  mknod(path: string, mode: number, rdev: { major: number; minor: number }, opts: { uid?: number; gid?: number } = {}): Inode {
    const { dir, name } = this.parentOf(path);
    const old = dir.entries!.get(name);
    if (old !== undefined) return this.inodes.get(old)!;
    const ip = this.alloc(mode, opts.uid ?? 0, opts.gid ?? 1);
    ip.rdev = rdev;
    dir.entries!.set(name, ip.ino);
    this.fitBlocks(dir, dir.entries!.size * 16);
    return ip;
  }

  /** A second name for a file. */
  linkSync(from: string, to: string): void {
    const ip = this.find(from);
    if (!ip) throw new Error(`DiskFs: no ${from}`);
    const { dir, name } = this.parentOf(to);
    dir.entries!.set(name, ip.ino);
    ip.nlink++;
    this.fitBlocks(dir, dir.entries!.size * 16);
  }

  /** The bytes of a file, or null. */
  readFile(path: string): string | null {
    const ip = this.find(path);
    if (!ip || ip.entries) return null;
    return ip.data;
  }

  exists(path: string): boolean {
    return this.find(path) !== null;
  }

  /** Names in a directory (without . and ..), or null. */
  list(path: string): string[] | null {
    const ip = this.find(path);
    if (!ip || !ip.entries) return null;
    return [...ip.entries.keys()].filter((n) => n !== '.' && n !== '..');
  }

  remove(path: string): boolean {
    const ip = this.find(path);
    if (!ip) return false;
    const { dir, name } = this.parentOf(path);
    dir.entries!.delete(name);
    ip.nlink--;
    this.release(ip);
    return true;
  }
}

