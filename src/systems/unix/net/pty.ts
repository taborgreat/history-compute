/**
 * Pseudo-terminals (4.2BSD, 1983): a terminal line with a program at the
 * far end instead of a terminal. The slave, /dev/ttyp0, is an ordinary
 * terminal line (the same Tty driver: echo, erase and kill, RETURN read as
 * NEWLINE, the interrupt character, a line at a time) that login and the
 * shell take for their terminal. The master, /dev/ptyp0, is the other end of
 * its cable: what a program writes to the master arrives at the slave as if
 * typed, and what the slave's driver sends out comes up the master to be
 * read. rlogind holds the master and copies between it and a TCP
 * connection, so a person at another machine works the shell as if their
 * terminal were wired to this one.
 *
 * Here the slave's Tty is attached to a `PtyPort` (a TerminalPort with no
 * line speed): bytes written to the master are handed to the Tty as
 * received characters; the Tty's output goes into a buffer the master reads.
 * When the buffer holds more than PTY_HIWAT bytes the driver stops handing
 * it more, so a writer on the slave sleeps (TTHIWAT) until the master reads.
 * Closing the master hangs the line up (SIGHUP to the processes on it, and
 * their reads find the end); once every descriptor on the slave has closed,
 * the master reads the end of file.
 */
import { Emitter } from '../../../core/emitter';
import type { Time } from '../../../core/time';
import type { PortChar, TerminalPort } from '../../terminal/line';
import { glassFormat } from '../../terminal/glass/kinds';
import { EIO, ENXIO, SIGHUP } from '../errno';
import type { FileOps } from '../file';
import type { Kernel } from '../kernel';
import { ksleep } from '../program';
import { IFCHR } from '../stat';
import { ttyOps } from '../syscalls';
import type { UnixSystem } from '../system';
import type { Tty } from '../tty';

/** Character devices: the slaves (ttyp0…) and the masters (ptyp0…). */
export const MAJOR_PTS = 20;
export const MAJOR_PTC = 21;
/** Output the master hasn't read past which the slave's driver holds back (its own queue then fills to TTHIWAT). */
export const PTY_HIWAT = 256;

export class Pty {
  /** 'ttyp0' and 'ptyp0'. */
  readonly name: string;
  readonly masterName: string;
  readonly tty: Tty;
  port: PtyPort | null = null;
  /** The slave's output, waiting for the master to read it. */
  out = '';
  masterOpen = false;
  /** Open files on the slave now, and whether it has been opened since the master was. */
  slaveOpens = 0;
  slaveOpened = false;
  readonly rchan = {};
  /** Bytes down (master → slave, as typed) and up (slave → master, its output), for the board. */
  down = 0;
  up = 0;
  lastDown = -Infinity;
  lastUp = -Infinity;
  /** Who holds the master (rlogind), for the board. */
  holder = '';

  constructor(
    readonly k: Kernel,
    readonly index: number,
    readonly changed: Emitter<void>,
    private readonly selwakeup: () => void,
  ) {
    const c = '0123456789abcdef'[index % 16];
    this.name = `ttyp${c}`;
    this.masterName = `ptyp${c}`;
    this.tty = k.ttyFor(this.name);
  }

  /** The master's end of file: the slave was opened and every descriptor on it has closed. */
  get slaveGone(): boolean {
    return this.slaveOpened && this.slaveOpens <= 0;
  }

  /** Something for the master to read (or its end). */
  get readable(): boolean {
    return this.out.length > 0 || this.slaveGone;
  }

  /** @internal the slave's driver sent bytes. */
  fromSlave(bytes: number[]): void {
    for (const b of bytes) this.out += String.fromCharCode(b & 0xff);
    this.up += bytes.length;
    this.lastUp = this.k.sim.now;
    this.k.wakeup(this.rchan);
    this.selwakeup();
    this.changed.emit();
  }

  /** Open the master: a fresh line, with the driver's usual modes. */
  openMaster(holder: string): void {
    this.masterOpen = true;
    this.holder = holder;
    this.out = '';
    this.slaveOpens = 0;
    this.slaveOpened = false;
    this.port = new PtyPort(this);
    const t = this.tty;
    t.flushInput();
    t.attach(this.port);
    Object.assign(t.modes, { echo: true, crmod: true, raw: false, lcase: false, xtabs: true, erase: this.k.edition.chars.erase, kill: this.k.edition.chars.kill });
    this.changed.emit();
  }

  /** Close the master: the line is hung up. */
  closeMaster(): void {
    if (!this.masterOpen) return;
    this.masterOpen = false;
    this.holder = '';
    this.k.signalTty(this.tty, SIGHUP);
    this.tty.detach();
    this.tty.flushInput();
    this.port = null;
    this.out = '';
    this.k.wakeup(this.tty.rchan);
    this.k.wakeup(this.tty.ochan);
    this.selwakeup();
    this.changed.emit();
  }

  /** The master's file operations. */
  masterOps(): FileOps {
    const pty = this;
    return {
      kind: 'pty',
      target: pty,
      *read(k, _p, _f, count) {
        for (;;) {
          if (pty.out.length) {
            const s = pty.out.slice(0, Math.max(1, count));
            pty.out = pty.out.slice(s.length);
            const port = pty.port;
            if (port) {
              port.sentByte.emit({ byte: s.charCodeAt(s.length - 1), t: k.sim.now });
              if (!pty.out.length) port.drained.emit({ t: k.sim.now });
            }
            pty.changed.emit();
            return s;
          }
          if (pty.slaveGone || !pty.masterOpen) return '';
          yield ksleep(pty.rchan, k.pri.TTIPRI, `${pty.masterName}: waiting for output`);
        }
      },
      // eslint-disable-next-line require-yield
      *write(k, _p, _f, data) {
        const port = pty.port;
        if (!port) return -EIO;
        for (const ch of data) {
          const byte = ch.charCodeAt(0) & 0xff;
          port.received.emit({ byte, code: byte & 0x7f, evenParity: true, framingError: false, t: k.sim.now });
        }
        pty.down += data.length;
        pty.lastDown = k.sim.now;
        pty.changed.emit();
        return data.length;
      },
      close() {
        pty.closeMaster();
      },
      describe: () => `/dev/${pty.masterName}`,
    };
  }

  /** A slave's file operations: the terminal line's own, counting who has it open. */
  slaveOps(): FileOps {
    const pty = this;
    pty.slaveOpens++;
    pty.slaveOpened = true;
    pty.changed.emit();
    return {
      ...ttyOps(pty.tty),
      close() {
        pty.slaveOpens--;
        pty.k.wakeup(pty.rchan);
        pty.selwakeup();
        pty.changed.emit();
      },
    };
  }
}

/** The slave Tty's "terminal": its far end is the master. No line speed: a byte goes as soon as it is sent. */
export class PtyPort implements TerminalPort {
  readonly name: string;
  readonly format = glassFormat(9600);
  readonly charUs: Time = 0;
  readonly received = new Emitter<PortChar>();
  readonly sentByte = new Emitter<{ byte: number; t: Time }>();
  readonly drained = new Emitter<{ t: Time }>();
  readonly terminalOnLine = true;

  constructor(private readonly pty: Pty) {
    this.name = pty.name;
  }

  send(data: number | string | Iterable<number>): void {
    const bytes = typeof data === 'number' ? [data] : typeof data === 'string' ? Array.from(data, (c) => c.charCodeAt(0)) : Array.from(data);
    this.pty.fromSlave(bytes);
  }

  get idle(): boolean {
    return this.pty.out.length === 0;
  }

  get queued(): number {
    return Math.max(0, this.pty.out.length - PTY_HIWAT);
  }

  flush(): void {
    this.pty.out = '';
  }

  /** A pseudo-terminal has no tape reader to advance. */
  readerAdvance(): void {}
}

/**
 * Put `n` pseudo-terminals on a machine: the special files (/dev/ptyp0…,
 * /dev/ttyp0…), the two drivers, and a line in /etc/ttys for each slave
 * with no getty on it (so login can find the line's place in utmp, as
 * 4.2BSD's /etc/ttys listed them).
 */
export function installPtys(unix: UnixSystem, n: number, changed: Emitter<void>, selwakeup: () => void): Pty[] {
  const k = unix.kernel;
  const ptys = Array.from({ length: n }, (_, i) => new Pty(k, i, changed, selwakeup));
  k.defineDevice(MAJOR_PTC, (_k, minor, p) => {
    const pty = ptys[minor];
    if (!pty) return -ENXIO;
    if (pty.masterOpen) return -EIO; // in use: rlogind tries the next
    pty.openMaster(p.name);
    return pty.masterOps();
  });
  k.defineDevice(MAJOR_PTS, (_k, minor, p) => {
    const pty = ptys[minor];
    if (!pty) return -ENXIO;
    if (!pty.masterOpen) return -EIO;
    // the first terminal a process opens becomes its own (its signals come from there)
    if (!p.tty) p.tty = pty.tty;
    return pty.slaveOps();
  });
  const fs = unix.fs;
  for (const pty of ptys) {
    fs.mknod(`/dev/${pty.masterName}`, IFCHR | 0o666, { major: MAJOR_PTC, minor: pty.index });
    fs.mknod(`/dev/${pty.name}`, IFCHR | 0o666, { major: MAJOR_PTS, minor: pty.index });
  }
  const e = unix.edition;
  if (e.passwdFormat === 'v7') {
    const ttys = fs.readFile('/etc/ttys') ?? '';
    const add = ptys.map((p) => `00${p.name}\n`).join('');
    fs.writeFile('/etc/ttys', ttys + add, { mode: 0o644 });
    const utmp = fs.readFile(e.utmp) ?? '';
    const lines = (ttys + add).split('\n').filter(Boolean).length;
    if (utmp.length < 20 * lines) fs.writeFile(e.utmp, utmp + '\0'.repeat(20 * lines - utmp.length), { mode: 0o644 });
  }
  return ptys;
}
