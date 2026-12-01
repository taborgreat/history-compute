/**
 * I1's host: a small time-sharing computer with one terminal line per user,
 * attached to each terminal's TerminalPort exactly as G5's Unix attaches to a
 * Model 33's. For every line it keeps what a Unix tty driver kept:
 *
 *  - a line discipline: it echoes what you type (full duplex), takes DELETE
 *    or BACKSPACE as erase (on a screen it rubs the character out with
 *    BS SP BS; on paper it prints a backslash and the character erased),
 *    CTRL-U as kill, RETURN as the end of a line; or, for a full-screen
 *    program, it hands over each character as it arrives (raw mode);
 *  - output processing: a new line goes out as CR LF; on a capitals-only
 *    terminal small letters go out as capitals and capitals typed come in as
 *    small letters (Unix's LCASE); after a VT05's slow functions it sends the
 *    fill characters the VT05 needs at its speed;
 *  - an output queue that stops at XOFF and goes on at XON (the VT100 sends
 *    them when its silo fills).
 *
 * On top runs a shell (prompt "$ ") with a few commands, and whatever program
 * a command starts. The host's programs are the bench's own (named in I1's
 * Then panel); their terminal codes come from termCaps, as termcap supplied
 * them to vi.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { formatTimeOfDay, type Time } from '../../core/time';
import type { PortChar, TerminalPort } from '../../systems/terminal';
import { termCaps, vt05Fills, type TermCaps, type TermType } from '../../systems/terminal/glass';

/** A program running on one line: the shell, the box, the editor. */
export interface Program {
  readonly name: string;
  /** Raw mode: it reads each character as it arrives (full-screen programs). */
  readonly raw: boolean;
  start(io: HostLine): void;
  /** Raw mode: one character. */
  key?(io: HostLine, code: number): void;
  /** Cooked mode: a whole line, after RETURN (without it). */
  line?(io: HostLine, text: string): void;
  /** The line discipline changed what is being typed (for the message). */
  typing?(io: HostLine, partial: string): void;
  stop?(io: HostLine): void;
}

export interface HostLineOptions {
  /** 'tty0' */
  tty: string;
  /** Who is logged in on it. */
  user: string;
  /** The terminal's type (what the user set TERM to). */
  term: TermType;
  /** Line speed, for fill characters and readouts. */
  baud: number;
  /** A capitals-only terminal: capitals typed come in as small letters, small letters go out as capitals (default: for a Model 33 or a VT05). */
  lcase?: boolean;
}

/** One byte the host sent, tagged with the character of a text it carried (for delivering a message). */
export interface Delivered {
  /** The character it carried ('\n' for the LF of a new line). */
  ch: string;
  /** Which delivery it belongs to. */
  tag: string;
  t: Time;
}

export class HostLine {
  readonly caps: TermCaps;
  readonly tty: string;
  readonly user: string;
  readonly term: TermType;
  readonly baud: number;
  lcase: boolean;
  echo = true;
  program: Program | null = null;
  /** The line being typed (cooked mode). */
  typed = '';
  readonly delivered = new Emitter<Delivered>();
  /** Every character the host read from this line, and every byte it sent, for readouts. */
  charsIn = 0;
  charsOut = 0;
  /** The terminal asked us to stop (XOFF), and how often. */
  stopped = false;
  xoffs = 0;
  /** The last command line run. */
  lastCommand = '';
  private readonly out: { b: number; tag: string | null; ch: string | null }[] = [];
  private readonly inFlight: { tag: string | null; ch: string | null }[] = [];
  private readonly inbox: number[] = [];
  private inboxTimer: EventHandle | null = null;
  private lastIn = -1;
  private escState: '' | 'esc' | 'seq' = '';
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly host: BenchHost,
    readonly port: TerminalPort,
    opts: HostLineOptions,
  ) {
    this.tty = opts.tty;
    this.user = opts.user;
    this.term = opts.term;
    this.baud = opts.baud;
    this.caps = termCaps(opts.term);
    // the Model 33 sends only capitals: Unix's LCASE mode. (A VT05's keyboard sends small letters; only its screen shows capitals.)
    this.lcase = opts.lcase ?? opts.term === 'tty33';
    this.offs.push(port.received.on((c) => this.receive(c)));
    this.offs.push(
      port.sentByte.on(({ t }) => {
        const f = this.inFlight.shift();
        if (f?.tag && f.ch !== null) this.delivered.emit({ ch: f.ch, tag: f.tag, t });
        this.feed();
      }),
    );
  }

  get sim(): Sim {
    return this.host.sim;
  }

  /** A full-screen program reads each character as it arrives. */
  get raw(): boolean {
    return !!this.program?.raw;
  }

  /** Bytes waiting to go out to the terminal (the host's queue and the line's). */
  get pendingOut(): number {
    return this.out.length + this.port.queued + (this.port.idle ? 0 : 1);
  }

  // --- output ---------------------------------------------------------------------------------------

  /** Text out with output processing: '\n' as CR LF (and the VT05's fills), small letters as capitals on a capitals-only line. */
  write(text: string, tag: string | null = null): void {
    for (const ch of text) {
      if (ch === '\n') {
        this.put(0x0d, tag, null);
        this.put(0x0a, tag, '\n');
        this.fills(tag);
        continue;
      }
      let c = ch.charCodeAt(0);
      if (c > 0x7e) continue;
      if (this.lcase && c >= 0x61 && c <= 0x7a) c -= 0x20;
      this.put(c, tag, tag ? String.fromCharCode(c) : null);
    }
    this.feed();
  }

  /** Bytes out exactly as given (escape sequences: a full-screen program's output). */
  writeRaw(text: string): void {
    for (const ch of text) this.put(ch.charCodeAt(0) & 0x7f, null, null);
    this.feed();
  }

  private fills(tag: string | null): void {
    if (this.term !== 'vt05') return;
    for (let i = 0; i < vt05Fills(this.baud); i++) this.put(0x00, tag, null);
  }

  private put(b: number, tag: string | null, ch: string | null): void {
    this.out.push({ b, tag, ch });
  }

  /** Keep the line's own buffer one byte deep, so an XOFF stops the output within a character or two. */
  private feed(): void {
    while (this.out.length && !this.stopped && this.port.queued < 1) {
      const o = this.out.shift()!;
      this.inFlight.push({ tag: o.tag, ch: o.ch });
      this.charsOut++;
      this.port.send(o.b);
    }
  }

  /** Drop all output not yet sent (a program quitting, the screen about to be cleared). */
  flushOutput(): void {
    this.out.length = 0;
  }

  // --- input -----------------------------------------------------------------------------------------

  private receive(c: PortChar): void {
    if (c.framingError) return; // a BREAK: ignored here
    const code = c.code;
    // flow control acts at once, in the line's hardware, not after the program
    if (code === 0x13) {
      this.stopped = true;
      this.xoffs++;
      return;
    }
    if (code === 0x11) {
      this.stopped = false;
      this.feed();
      return;
    }
    this.charsIn++;
    this.inbox.push(code);
    // the program's few hundred instructions for each character (a PDP-11 at about a microsecond each)
    if (!this.inboxTimer) this.inboxTimer = this.sim.after(this.host.programUs, () => this.drainInbox(), `${this.tty}: the host reads a character`);
  }

  private drainInbox(): void {
    this.inboxTimer = null;
    while (this.inbox.length) this.take(this.inbox.shift()!);
  }

  private take(code: number): void {
    let c = code;
    if (this.lcase && c >= 0x41 && c <= 0x5a) c += 0x20;
    const afterCr = this.lastIn === 0x0d;
    this.lastIn = c;
    if (this.raw) {
      this.program!.key?.(this, c);
      return;
    }
    // the line discipline; a teletype operator's RETURN LINE FEED is one end of line
    if (c === 0x0a && afterCr) return;
    // an arrow or keypad key's escape sequence means nothing to a line being typed: swallow it and ring the bell
    if (this.escState !== '') {
      if (this.escState === 'esc' && (c === 0x5b || c === 0x4f || c === 0x3f)) this.escState = 'seq';
      else if (this.escState === 'esc' || (c >= 0x40 && c <= 0x7e)) {
        this.escState = '';
        this.writeRaw(String.fromCharCode(7));
      }
      return;
    }
    if (c === 0x1b && this.caps.escapes) {
      this.escState = 'esc';
      return;
    }
    if (c === 0x0d || c === 0x0a) {
      if (this.echo) this.write('\n');
      const line = this.typed;
      this.typed = '';
      const p = this.program;
      p?.line?.(this, line);
      if (this.program === p) p?.typing?.(this, '');
      return;
    }
    if (c === 0x7f || c === 0x08) {
      if (!this.typed) return;
      const gone = this.typed[this.typed.length - 1];
      this.typed = this.typed.slice(0, -1);
      if (this.echo) {
        if (this.caps.escapes || this.term === 'vt05') this.writeRaw('\b \b');
        else this.write(`\\${gone}`);
      }
      this.program?.typing?.(this, this.typed);
      return;
    }
    if (c === 0x15) {
      const n = this.typed.length;
      this.typed = '';
      if (this.echo) {
        if (this.caps.escapes || this.term === 'vt05') this.writeRaw('\b \b'.repeat(n));
        else this.write('^U\n');
      }
      this.program?.typing?.(this, '');
      return;
    }
    if (c < 0x20 && c !== 0x09) return; // other controls: not part of a line
    const ch = String.fromCharCode(c);
    this.typed += ch;
    if (this.echo) this.write(ch);
    this.program?.typing?.(this, this.typed);
  }

  // --- programs ---------------------------------------------------------------------------------------

  /** Run a program on this line (it replaces the one there; the shell comes back when it calls exit()). */
  run(p: Program): void {
    this.program?.stop?.(this);
    this.program = p;
    this.typed = '';
    this.host.changed.emit();
    p.start(this);
  }

  /** The program is done: back to the shell. */
  exit(): void {
    this.run(new Shell());
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.sim.cancel(this.inboxTimer);
    this.delivered.clear();
  }
}

export type Command = (io: HostLine, args: string[]) => void;

export class BenchHost {
  readonly lines: HostLine[] = [];
  /** The commands the shell knows besides its own (the station adds box, edit). */
  readonly commands = new Map<string, Command>();
  readonly changed = new Emitter<void>();
  /** µs from a character arriving to the program having read it. */
  programUs: Time = 150;

  constructor(
    readonly sim: Sim,
    readonly name = 'the host',
  ) {}

  /** Attach a terminal's line: the user is logged in (a greeting, if given) and the shell starts. */
  attach(port: TerminalPort, opts: HostLineOptions & { banner?: string }, shell = true): HostLine {
    const l = new HostLine(this, port, opts);
    this.lines.push(l);
    if (opts.banner) l.write(`${opts.banner}\n`);
    if (shell) l.run(new Shell());
    return l;
  }

  line(user: string): HostLine | undefined {
    return this.lines.find((l) => l.user === user);
  }

  /** The time of day for listings ('10:42'), from the sim's clock. */
  clock(): string {
    const tod = this.sim.timeOfDay();
    return tod === null ? '' : formatTimeOfDay(tod);
  }

  /** `who`: each user, their line and their terminal. */
  who(): string {
    return this.lines.map((l) => `${l.user.padEnd(8)} ${l.tty.padEnd(8)} ${l.term.padEnd(6)} ${this.clock()}`.trimEnd()).join('\n');
  }

  dispose(): void {
    for (const l of this.lines) l.dispose();
    this.changed.clear();
  }
}

/** The shell: a prompt, a line, a command. */
export class Shell implements Program {
  readonly name = 'sh';
  readonly raw = false;

  start(io: HostLine): void {
    io.echo = true;
    io.write('$ ');
  }

  line(io: HostLine, text: string): void {
    const words = text.trim().split(/\s+/).filter(Boolean);
    io.lastCommand = text.trim();
    if (!words.length) {
      io.write('$ ');
      return;
    }
    const [cmd, ...args] = words;
    const extra = io.host.commands.get(cmd);
    if (extra) {
      extra(io, args);
      io.host.changed.emit();
      return;
    }
    switch (cmd) {
      case 'who':
        io.write(io.host.who() + '\n');
        break;
      case 'echo':
        io.write(args.join(' ') + '\n');
        break;
      case 'tty':
        io.write(`/dev/${io.tty}\n`);
        break;
      case 'date':
        io.write(`${io.host.clock() || 'the time is not set'}\n`);
        break;
      case 'term':
        io.write(`${io.caps.name}: ${io.caps.columns} columns${io.caps.rows ? `, ${io.caps.rows} lines` : ''}, ${io.baud} baud${io.caps.escapes ? '' : ', no escape sequences'}\n`);
        break;
      case 'clear':
        if (io.caps.clear) io.writeRaw(io.caps.clear);
        else io.write('\n'.repeat(Math.max(1, io.caps.rows)));
        break;
      case 'help':
        io.write(['who    who is logged in, on which line and terminal', 'echo   print its words', 'tty    this line', 'term   this terminal', 'clear  clear the screen', ...[...io.host.commands.keys()].map((k) => `${k.padEnd(6)} ${HELP[k] ?? ''}`)].join('\n') + '\n');
        break;
      default:
        io.write(`${cmd}: not found\n`);
    }
    io.host.changed.emit();
    io.write('$ ');
  }
}

/** One-line help for the commands the station adds. */
export const HELP: Record<string, string> = {
  box: 'draw a box using only escape sequences',
  edit: 'write your message on the full screen',
};
