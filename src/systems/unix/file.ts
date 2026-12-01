/**
 * Open files. A file descriptor points at an `OpenFile` (the kernel's file
 * table entry: its offset, how it was opened, how many descriptors share
 * it), which points at `FileOps`: what reading and writing it does. The
 * kind is open-ended: a file on a disk, a terminal, a pipe, a device here;
 * H7 adds a socket by writing another FileOps.
 *
 *   const ops: FileOps = {
 *     kind: 'socket', target: sock,
 *     *read(k, p, f, n) { while (!sock.data) yield ksleep(sock, k.pri.PZERO + 1, 'socket'); … },
 *     *write(k, p, f, data) { … }, describe: () => 'socket 10.0.0.2:23',
 *   };
 *   const fd = k.installFile(p, new OpenFile(ops, { read: true, write: true }));
 */
import { EBADF, EPIPE } from './errno';
import type { Vnode } from './fs';
import type { Kernel } from './kernel';
import type { Proc } from './proc';
import { ksleep, type KGen } from './program';
import type { Tty } from './tty';

export interface FileOps {
  /** 'file', 'tty', 'pipe', 'null', 'socket'… */
  readonly kind: string;
  /** The thing behind it (a tty, a pipe, an inode's vnode, a socket): what the Inside board draws a descriptor's wire to. */
  readonly target: object;
  read(k: Kernel, p: Proc, f: OpenFile, count: number): KGen<string | number>;
  write(k: Kernel, p: Proc, f: OpenFile, data: string): KGen<number>;
  /** The last descriptor sharing it was closed. */
  close?(k: Kernel, f: OpenFile): void;
  /** Reading and writing move the offset, and seek works. */
  readonly seekable?: boolean;
  /** For gtty and stty. */
  readonly tty?: Tty;
  /** A few words for the board and the Paper lens: 'tty0', 'pipe (12 bytes)', '/usr/ken/mbox'. */
  describe(f: OpenFile): string;
}

let nextFileId = 1;

export class OpenFile {
  readonly id = nextFileId++;
  offset = 0;
  /** Descriptors (in any process) that point here. */
  refs = 1;
  readonly readable: boolean;
  readonly writable: boolean;
  /** The file's vnode and the name it was opened by (files and devices). */
  vnode: Vnode | null = null;
  path = '';

  constructor(
    readonly ops: FileOps,
    mode: { read?: boolean; write?: boolean },
  ) {
    this.readable = !!mode.read;
    this.writable = !!mode.write;
  }

  get kind(): string {
    return this.ops.kind;
  }

  describe(): string {
    return this.ops.describe(this);
  }
}

/** A file on a file system: reads and writes at the offset, through the file system's operations. */
export function inodeOps(v: Vnode): FileOps {
  return {
    kind: 'file',
    target: v,
    seekable: true,
    *read(_k, _p, f, count) {
      const r = yield* v.fs.read(v, f.offset, count);
      if (typeof r === 'string') f.offset += r.length;
      return r;
    },
    *write(_k, _p, f, data) {
      const n = yield* v.fs.write(v, f.offset, data);
      if (n > 0) f.offset += n;
      return n;
    },
    describe: (f) => f.path || `inode ${v.ino}`,
  };
}

/** /dev/null: reads find the end at once, writes vanish. */
export function nullOps(target: object): FileOps {
  return {
    kind: 'null',
    target,
    // eslint-disable-next-line require-yield
    *read() {
      return '';
    },
    // eslint-disable-next-line require-yield
    *write(_k, _p, _f, data) {
      return data.length;
    },
    describe: () => '/dev/null',
  };
}

/** A descriptor that can't be used (a closed slot's stand-in). */
export const badOps: FileOps = {
  kind: 'bad',
  target: {},
  // eslint-disable-next-line require-yield
  *read() {
    return -EBADF;
  },
  // eslint-disable-next-line require-yield
  *write() {
    return -EBADF;
  },
  describe: () => 'bad',
};

let nextPipeId = 1;

/**
 * A pipe: a buffer between a writer and a reader, in the kernel (V6 kept it in
 * an inode on the root device, up to PIPSIZ = 4096 bytes; the Third
 * Edition's held 504). A reader of an empty pipe sleeps until something is
 * written or every writer has gone (then it reads the end); a writer of a
 * full pipe sleeps until the reader takes some; writing to a pipe with no
 * reader is a broken pipe (SIGPIPE).
 */
export class Pipe {
  readonly id = nextPipeId++;
  buf = '';
  readers = 0;
  writers = 0;
  /** Bytes that have gone through it, for the board. */
  through = 0;
  /** When something last went in and came out. */
  lastIn = -Infinity;
  lastOut = -Infinity;
  /** The two channels processes sleep on. */
  readonly rchan = {};
  readonly wchan = {};

  constructor(readonly size: number) {}

  /** The pipe's two ends as file operations. */
  ends(): { read: FileOps; write: FileOps } {
    const pipe = this;
    const describe = () => `pipe ${pipe.id} (${pipe.buf.length} bytes)`;
    const read: FileOps = {
      kind: 'pipe',
      target: pipe,
      *read(k, _p, _f, count) {
        for (;;) {
          if (pipe.buf.length) {
            const n = Math.min(count, pipe.buf.length);
            const out = pipe.buf.slice(0, n);
            pipe.buf = pipe.buf.slice(n);
            pipe.lastOut = k.sim.now;
            k.wakeup(pipe.wchan);
            k.pipeChanged(pipe);
            return out;
          }
          if (pipe.writers === 0) return '';
          yield ksleep(pipe.rchan, k.pri.PPIPE, `pipe ${pipe.id} empty`);
        }
      },
      // eslint-disable-next-line require-yield
      *write() {
        return -EBADF;
      },
      close(k) {
        pipe.readers--;
        k.wakeup(pipe.wchan);
        k.pipeChanged(pipe);
      },
      describe,
    };
    const write: FileOps = {
      kind: 'pipe',
      target: pipe,
      // eslint-disable-next-line require-yield
      *read() {
        return -EBADF;
      },
      *write(k, p, _f, data) {
        let done = 0;
        while (done < data.length) {
          if (pipe.readers === 0) {
            k.psignal(p, 13 /* SIGPIPE */);
            return done || -EPIPE;
          }
          const room = pipe.size - pipe.buf.length;
          if (room <= 0) {
            yield ksleep(pipe.wchan, k.pri.PPIPE, `pipe ${pipe.id} full`);
            continue;
          }
          const part = data.slice(done, done + room);
          pipe.buf += part;
          pipe.through += part.length;
          pipe.lastIn = k.sim.now;
          done += part.length;
          k.wakeup(pipe.rchan);
          k.pipeChanged(pipe);
        }
        return done;
      },
      close(k) {
        pipe.writers--;
        k.wakeup(pipe.rchan);
        k.pipeChanged(pipe);
      },
      describe,
    };
    return { read, write };
  }
}

