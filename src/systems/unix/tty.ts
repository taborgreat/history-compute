/**
 * A terminal line and its driver (V6 tty.c, simplified): any terminal's
 * `TerminalPort` (a Model 33, a VT100…) plugs in here.
 *
 * Input, at interrupt level as each character arrives:
 *  - in upper-case mode (LCASE) capitals are read as small letters; '\'
 *    before a letter gives a capital, and \! \( \) \^ \' give | { } ~ `
 *    (V4 on);
 *  - RETURN is read as NEWLINE (CRMOD);
 *  - the interrupt character (DEL, RUB OUT on a Model 33) and the quit
 *    character (ALT MODE to V4, then FS) signal every process on the
 *    terminal, and throw away what was typed;
 *  - '#' erases the last character, '@' kills the line ('\#' and '\@' type
 *    them), and the line becomes readable when NEWLINE or end of file (EOT,
 *    ^D) is typed;
 *  - with ECHO each character is sent straight back (the Model 33 in full
 *    duplex prints only what comes back).
 * Output, when a process writes:
 *  - in upper-case mode small letters go out as capitals, and | { } ~ ` as
 *    \! \( \) \^ \' (V4 on; the earlier editions sent small letters, which
 *    their Teletype Model 37s could print: on the bench's Model 33s the
 *    driver folds them in every edition);
 *  - NEWLINE goes out as RETURN LINE FEED, tabs as spaces (XTABS);
 *  - it waits in the output queue for the line's speed; a writer that has
 *    filled it past 50 characters sleeps until it drains to 30 (TTHIWAT,
 *    TTLOWAT): on a Model 33, a long listing keeps its process asleep most
 *    of the time.
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import type { PortChar, TerminalPort } from '../terminal/line';
import type { Kernel } from './kernel';
import type { Proc } from './proc';
import { kcpu, ksleep, type KGen, type TtyModes } from './program';

/** V6 tty.h: the output queue's high and low water marks. */
export const TTHIWAT = 50;
export const TTLOWAT = 30;

/** Output escapes in upper-case mode, and what '\' + them reads as on input. */
const OUT_ESC: Record<string, string> = { '{': '(', '}': ')', '|': '!', '~': '^', '`': "'" };
const IN_ESC: Record<string, string> = { '(': '{', ')': '}', '!': '|', '^': '~', "'": '`' };

export interface TtyOptions {
  /** The edition's characters. */
  intr: number;
  quit: number;
  eof: number;
  erase: string;
  kill: string;
  /** The edition folded output to capitals in upper-case mode (V4 on). */
  lcaseOutput: boolean;
}

export interface TtyWrite {
  p: Proc;
  data: string;
  /** Offsets of its bytes in everything this terminal has been sent (echoes included), after conversion: [start, end). */
  start: number;
  end: number;
  t: Time;
}

export class Tty {
  port: TerminalPort | null = null;
  modes: TtyModes;
  /** The terminal can print only capitals (a Model 33): output is folded in upper-case mode in every edition. */
  upperOnly = false;
  /** The line being typed. */
  line = '';
  /** Complete lines waiting to be read; '' is an end of file. */
  readonly canq: string[] = [];
  /** Raw mode: what has been typed. */
  raw = '';
  /** Bytes waiting to go out, after conversion. */
  readonly outq: number[] = [];
  /** The carriage's column (for tabs). */
  col = 0;
  /** Bytes produced for the line so far (echoes and output), and handed to it. */
  produced = 0;
  sentTotal = 0;
  readonly rchan = {};
  readonly ochan = {};
  /** Every character that arrived, and every write by a process (with where its bytes fall in the output). */
  readonly typed = new Emitter<{ code: number; t: Time }>();
  readonly wrote = new Emitter<TtyWrite>();
  readonly changed = new Emitter<void>();
  private offs: (() => void)[] = [];
  private escaped = false;

  constructor(
    readonly k: Kernel,
    /** 'tty0', 'console' */
    readonly name: string,
    readonly minor: number,
    readonly opts: TtyOptions,
  ) {
    this.modes = { echo: true, lcase: false, crmod: true, raw: false, xtabs: true, erase: opts.erase, kill: opts.kill };
  }

  /** Plug a terminal into this line. `upperOnly` for a terminal with capitals only (a Model 33): upper-case mode starts on. */
  attach(port: TerminalPort, opts: { upperOnly?: boolean } = {}): void {
    this.detach();
    this.port = port;
    this.upperOnly = !!opts.upperOnly;
    this.modes.lcase = this.upperOnly;
    this.modes.xtabs = true;
    this.offs.push(port.received.on((c) => this.input(c)));
    this.offs.push(port.sentByte.on(() => this.start()));
    this.changed.emit();
  }

  detach(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.port = null;
  }

  /** Characters waiting to be read: complete lines (or raw input). */
  get pendingInput(): number {
    return this.canq.reduce((a, l) => a + l.length, 0) + this.raw.length;
  }

  /** Someone is waiting to read a line, nothing is typed ahead, and everything has printed: a person may type now. */
  get wantsLine(): boolean {
    return this.readers > 0 && this.canq.length === 0 && this.line === '' && this.raw === '' && this.outq.length === 0 && (!this.port || this.port.idle);
  }

  /** Processes asleep reading this terminal. */
  get readers(): number {
    let n = 0;
    for (const p of this.k.procs) if (p.wchan === this.rchan) n++;
    return n;
  }

  // ---- input (interrupt level) ---------------------------------------------------------------------------------
  private input(c: PortChar): void {
    if (c.framingError) return; // a BREAK: not acted on here
    let ch = c.code & 0x7f;
    this.typed.emit({ code: ch, t: c.t });
    const m = this.modes;
    if (m.raw) {
      this.raw += String.fromCharCode(ch);
      if (m.echo) this.echo(String.fromCharCode(ch));
      this.k.wakeup(this.rchan);
      this.changed.emit();
      return;
    }
    if (ch === 0x0d && m.crmod) ch = 0x0a;
    if (ch === this.opts.intr || ch === this.opts.quit) {
      // V6 flushtty: what was typed and what was waiting to print are both thrown away
      this.line = '';
      this.canq.length = 0;
      this.escaped = false;
      this.flushOutput();
      this.k.signalTty(this, ch === this.opts.intr ? 2 : 3);
      this.changed.emit();
      return;
    }
    if (m.lcase && ch >= 0x41 && ch <= 0x5a) ch += 0x20;
    let s = String.fromCharCode(ch);
    if (ch === this.opts.eof && !this.escaped) {
      // end of file: what has been typed becomes readable (nothing at all reads as the end)
      this.canq.push(this.line);
      this.line = '';
      this.k.wakeup(this.rchan);
      this.changed.emit();
      return;
    }
    if (m.echo) this.echo(s);
    if (this.escaped) {
      this.escaped = false;
      if (s === m.erase || s === m.kill || s === '\\') {
        this.line = this.line.slice(0, -1) + s;
        this.changed.emit();
        return;
      }
      if (m.lcase) {
        if (IN_ESC[s] && this.opts.lcaseOutput) {
          this.line = this.line.slice(0, -1) + IN_ESC[s];
          this.changed.emit();
          return;
        }
        if (s >= 'a' && s <= 'z') {
          this.line = this.line.slice(0, -1) + s.toUpperCase();
          this.changed.emit();
          return;
        }
      }
    }
    if (s === '\n') {
      this.canq.push(this.line + '\n');
      this.line = '';
      this.k.wakeup(this.rchan);
    } else if (s === m.erase) {
      this.line = this.line.slice(0, -1);
    } else if (s === m.kill) {
      this.line = '';
    } else {
      if (s === '\\') this.escaped = true;
      if (ch === 0) s = '';
      this.line += s;
    }
    this.changed.emit();
  }

  private echo(s: string): void {
    this.output(s);
    this.start();
  }

  // ---- reading and writing (process level) -------------------------------------------------------------------
  *read(_p: Proc, count: number): KGen<string | number> {
    for (;;) {
      if (this.modes.raw) {
        if (this.raw.length) {
          const out = this.raw.slice(0, count);
          this.raw = this.raw.slice(out.length);
          this.changed.emit();
          return out;
        }
      } else if (this.canq.length) {
        const l = this.canq[0];
        if (l === '') {
          this.canq.shift();
          this.changed.emit();
          return '';
        }
        const out = l.slice(0, count);
        if (out.length === l.length) this.canq.shift();
        else this.canq[0] = l.slice(out.length);
        this.changed.emit();
        return out;
      }
      // a line with no terminal on it just waits (its getty sits there until one is plugged in)
      yield ksleep(this.rchan, this.k.pri.TTIPRI, `reading ${this.name}`);
    }
  }

  *write(p: Proc, data: string): KGen<number> {
    const start = this.produced + 0;
    let started = -1;
    for (const ch of data) {
      while (this.outq.length > TTHIWAT && this.port) {
        this.start();
        yield ksleep(this.ochan, this.k.pri.TTOPRI, `printing on ${this.name}`);
      }
      if (started < 0) started = this.produced;
      this.output(ch);
      this.start();
    }
    // the driver's work: about 20 instructions a character (an estimate)
    yield kcpu(20 * data.length);
    this.wrote.emit({ p, data, start: started < 0 ? start : started, end: this.produced, t: this.k.sim.now });
    return data.length;
  }

  /** Characters typed on the terminal's behalf (a test, a program writing to /dev/ttyN is `write`). */
  flushInput(): void {
    this.line = '';
    this.canq.length = 0;
    this.raw = '';
  }

  /** Throw away output not yet sent (an interrupt). */
  flushOutput(): void {
    this.outq.length = 0;
    this.k.wakeup(this.ochan);
  }

  // ---- output conversion and the line ----------------------------------------------------------------------------
  private put(b: number): void {
    this.outq.push(b);
    this.produced++;
  }

  private output(ch: string): void {
    const m = this.modes;
    let c = ch;
    if (m.lcase && (this.opts.lcaseOutput || this.upperOnly)) {
      const esc = this.opts.lcaseOutput ? OUT_ESC[c] : undefined;
      if (esc) {
        this.put(0x5c);
        this.col++;
        c = esc;
      } else if (c >= 'a' && c <= 'z') c = c.toUpperCase();
    }
    if (c === '\n') {
      if (m.crmod) this.put(0x0d);
      this.put(0x0a);
      this.col = 0;
      return;
    }
    if (c === '\t' && m.xtabs) {
      do {
        this.put(0x20);
        this.col++;
      } while (this.col % 8);
      return;
    }
    const code = c.charCodeAt(0) & 0xff;
    if (code === 0x0d) this.col = 0;
    else if (code === 0x08) this.col = Math.max(0, this.col - 1);
    else if (code >= 0x20 && code < 0x7f) this.col++;
    this.put(code);
  }

  /** Keep the line busy: one byte waiting behind the one going out (the interface's buffer). */
  start(): void {
    const port = this.port;
    if (!port) {
      this.outq.length = 0;
      this.k.wakeup(this.ochan);
      return;
    }
    while (this.outq.length && port.queued < 1) {
      port.send(this.outq.shift()!);
      this.sentTotal++;
    }
    if (this.outq.length <= TTLOWAT) this.k.wakeup(this.ochan);
    this.changed.emit();
  }
}
