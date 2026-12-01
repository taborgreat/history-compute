/**
 * File modes and the status of a file, in the Seventh Edition's encoding
 * (V7 /usr/include/sys/stat.h). Every edition is kept in this one encoding
 * inside; `ls` prints it the way its own edition did (the First Edition had
 * only six permission bits: set-uid, executable, and read and write for the
 * owner and for everyone else).
 */

export const IFMT = 0o170000;
export const IFDIR = 0o040000;
export const IFCHR = 0o020000;
export const IFBLK = 0o060000;
export const IFREG = 0o100000;
/** A socket (4.2BSD): H7 adds sockets as a kind of open file; a file system never holds one here. */
export const IFSOCK = 0o140000;
export const ISUID = 0o4000;
export const ISGID = 0o2000;
export const ISVTX = 0o1000;
export const IREAD = 0o400;
export const IWRITE = 0o200;
export const IEXEC = 0o100;

export interface Stat {
  /** Which file system ('rk0', 'rf0', a remote one's name). */
  dev: string;
  ino: number;
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  /** Bytes. */
  size: number;
  /** For a device: its major and minor numbers. */
  rdev?: { major: number; minor: number };
  /** Seconds since 1970 (Unix time) of the last access, modification and inode change. */
  atime: number;
  mtime: number;
  ctime: number;
}

export const isDir = (mode: number) => (mode & IFMT) === IFDIR;
export const isChr = (mode: number) => (mode & IFMT) === IFCHR;
export const isReg = (mode: number) => (mode & IFMT) === IFREG;

/** What a permission check asks for: read, write or execute (search, for a directory). */
export type Access = 'r' | 'w' | 'x';

/**
 * The kernel's access(): the super-user may do anything (but execute only a
 * file with some execute bit); otherwise the owner's bits, the group's, or
 * everyone else's.
 */
export function permits(st: Pick<Stat, 'mode' | 'uid' | 'gid'>, uid: number, gid: number, want: Access): boolean {
  const bit = want === 'r' ? 4 : want === 'w' ? 2 : 1;
  if (uid === 0) return want !== 'x' || isDir(st.mode) || (st.mode & 0o111) !== 0;
  const shift = st.uid === uid ? 6 : st.gid === gid ? 3 : 0;
  return ((st.mode >> shift) & bit) !== 0;
}

/** '-rwxr-xr-x ' as the V4–V7 ls -l printed it (a trailing ' ' or 't' for the sticky bit). */
export function modeString(mode: number): string {
  const t = (mode & IFMT) === IFDIR ? 'd' : (mode & IFMT) === IFCHR ? 'c' : (mode & IFMT) === IFBLK ? 'b' : '-';
  const rwx = (shift: number, special: number, ch: string) => {
    const r = mode & (4 << shift) ? 'r' : '-';
    const w = mode & (2 << shift) ? 'w' : '-';
    let x = mode & (1 << shift) ? 'x' : '-';
    if (mode & special) x = ch;
    return r + w + x;
  };
  return t + rwx(6, ISUID, 's') + rwx(3, ISGID, 's') + rwx(0, 0, 'x') + (mode & ISVTX ? 't' : ' ');
}

/**
 * The First Edition's mode letters, as its ls -l printed them: d (directory)
 * or -, then s (set-uid), x (executable), and r w for the owner and r w for
 * everyone else (the 1971 manual, ls(I) and stat(II)).
 */
export function modeStringV1(mode: number): string {
  const d = isDir(mode) ? 'd' : isChr(mode) ? 'c' : '-';
  const s = mode & ISUID ? 's' : '-';
  const x = mode & 0o111 ? 'x' : '-';
  const or = mode & 0o400 ? 'r' : '-';
  const ow = mode & 0o200 ? 'w' : '-';
  const nr = mode & 0o004 ? 'r' : '-';
  const nw = mode & 0o002 ? 'w' : '-';
  return d + s + x + or + ow + nr + nw;
}
