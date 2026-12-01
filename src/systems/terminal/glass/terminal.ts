/**
 * A glass terminal (DEC VT05, VT52 or VT100), headless, on the sim clock. It
 * plugs into a TerminalLine exactly where a Model 33 does: a host attaches to
 * `term.port` and hears each key, and what it sends comes out on the screen.
 *
 *   keyboard (the carried part) ─▶ key codes ─▶ UART ─▶ line to the host ─▶ port.received
 *   port.send() ─▶ line to the terminal ─▶ UART ─▶ (VT100: the silo) ─▶ the control language
 *        ─▶ screen memory (codes, attributes, line sizes) and the cursor ─▶ the character ROM ─▶ the beam
 *
 * Its control language is the model's own:
 *  - VT05: single control codes (CTRL-N line column, CTRL-Z, CTRL-K, CTRL-X, BS,
 *    CTRL-], CTRL-^, CTRL-_). The slow ones (LF, cursor up and down, home,
 *    erase screen, the line address) keep it busy a little over one mains
 *    cycle; a character that arrives meanwhile is lost (the host sends fills).
 *  - VT52: ESC and a letter (A B C D H I J K Y line column, F G graphics, Z, = >).
 *  - VT100: ANSI X3.64 control sequences (CUP, HVP, CUU, CUD, CUF, CUB, ED, EL,
 *    SGR, DECSTBM, IND, NEL, RI, DECSC, DECRC, DECDHL, DECDWL, DECSWL, DECALN,
 *    SCS, SM/RM with LNM and the DEC private modes, DA, DSR, TBC, HTS, DECLL,
 *    RIS, DECKPAM, DECKPNM, DECID, DECREQTPARM), and the VT52's codes in VT52 mode.
 *
 * Every character and every complete sequence it acts on is announced on
 * `acted` (for the Paper lens, the Wire lens and the Inside view).
 */
import { Emitter } from '../../../core/emitter';
import { charTime, SerialRx, SerialTx } from '../../../core/serial';
import type { EventHandle, Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import { createKeyboard, type Keyboard, type KeyDef, type ShiftKind } from '../../../parts/keyboard';
import { BENCH_ROM, ROM_SPECIAL_GRAPHICS, VT52_ROM, type CharRom, type LineSize } from '../../../parts/glyphs/rom';
import { TerminalLine, type TerminalPort } from '../line';
import { BREAK_US, GLASS, glassFormat, SMOOTH_SCROLL_LINE_US, VT100_SILO, type GlassKind, type GlassSpec } from './kinds';
import { glassKeyLabel, glassLayout, keyBytes, type KeyModes } from './keys';
import { ATTR, attrNames, GlassScreen, vt52CodeText } from './screen';

const ESC = 0x1b;
const XON = 0x11;
const XOFF = 0x13;

/** The VT100's SET-UP features the bench lets you change (User Guide ch. 1, SET-UP B). */
export interface GlassSetup {
  /** Characters past the right margin go on to the next line (DECAWM). The VT05 and VT52 never wrap. */
  wraparound: boolean;
  /** LNM: LF also returns the cursor, and RETURN sends CR LF. */
  newline: boolean;
  /** DECSCLM: scroll one scan a frame (6 lines a second) instead of jumping. */
  smoothScroll: boolean;
  cursor: 'block' | 'underline';
  /** Send XOFF when the silo fills to 32, XON when it drains to 16. */
  autoXonXoff: boolean;
  keyclick: boolean;
  /** The bell sounds when the cursor comes within eight columns of the right margin as you type. */
  marginBell: boolean;
  /** Sent in answer to ENQ. */
  answerback: string;
  /** VT100: ANSI mode (false: VT52 mode). */
  ansi: boolean;
  /** DECSCNM: dark characters on a light screen. */
  lightScreen: boolean;
}

export interface GlassOptions {
  kind: GlassKind;
  /** Line speed (default: the bench's speed for that terminal: 2400 for the VT05, 9600 for the others). */
  baud?: number;
  name?: string;
  /** A line you made (one per user on a multi-terminal host); default a fresh one. */
  line?: TerminalLine;
  setup?: Partial<GlassSetup>;
}

export type ActKind = 'print' | 'control' | 'sequence' | 'ignored' | 'lost';

/** What the terminal did with a character, or with a whole control sequence. */
export interface GlassAct {
  /** The bytes as received: [0x1b, 0x5b, 0x35, 0x48] for ESC [ 5 H. */
  bytes: number[];
  kind: ActKind;
  /** Its short name: 'A', 'CR', 'CUP', 'ESC Y', 'SGR', 'CAD'. */
  name: string;
  /** What it did, in words. */
  meaning: string;
  /** The cursor afterwards (0-based). */
  row: number;
  col: number;
  t: Time;
  /** For a stored character: where it went, the code screen memory holds, its attributes. */
  cell?: { row: number; col: number; code: number; attr: number };
}

/** A key that went down and what it sent. */
export interface GlassKeyed {
  key: KeyDef;
  label: string;
  bytes: number[];
  t: Time;
}

/** One byte the terminal's UART started sending. */
export interface GlassSent {
  byte: number;
  /** 'key', 'report' (an answer to DA, DSR, ENQ), 'flow' (XOFF/XON from the silo or NO SCROLL). */
  from: 'key' | 'report' | 'flow';
  label: string;
  t: Time;
}

interface Saved {
  row: number;
  col: number;
  attr: number;
  g: [string, string];
  gl: 0 | 1;
}

/** The bytes of a sequence written as people write them: 'ESC [ 1 2 ; 4 0 H'. */
export function seqText(bytes: readonly number[]): string {
  return bytes.map((b) => byteName(b)).join(' ');
}

/** The ROM code of the United Kingdom set's £ (in the ROM with the special graphics). */
const UK_POUND = ROM_SPECIAL_GRAPHICS.get('£')!;

/** One byte as a name: 'ESC', 'CR', 'LF', 'SP', 'A', 'NUL', 'CTRL-N'. */
export function byteName(b: number): string {
  const c = b & 0x7f;
  const names: Record<number, string> = { 0: 'NUL', 5: 'ENQ', 7: 'BEL', 8: 'BS', 9: 'HT', 10: 'LF', 11: 'VT', 12: 'FF', 13: 'CR', 14: 'SO', 15: 'SI', 17: 'XON', 19: 'XOFF', 24: 'CAN', 26: 'SUB', 27: 'ESC', 32: 'SP', 127: 'DEL' };
  if (names[c]) return names[c];
  if (c < 0x20) return `CTRL-${String.fromCharCode(c + 0x40)}`;
  return String.fromCharCode(c);
}

const SIZE_NAME: Record<LineSize, string> = { normal: 'single width', 'double-width': 'double width', 'double-top': 'double height, top half', 'double-bottom': 'double height, bottom half' };

export class GlassTerminal {
  readonly kind: GlassKind;
  readonly spec: GlassSpec;
  readonly name: string;
  readonly baud: number;
  readonly line: TerminalLine;
  /** The far end of the cable: a host attaches here, as to a Model 33's. */
  readonly port: TerminalPort;
  readonly keyboard: Keyboard;
  readonly screen: GlassScreen;
  /** The character ROM its video reads (the glyphs part): the VT52 has its own graphics set at codes 0–31, the others the VT100's. */
  readonly rom: CharRom;
  /** The terminal's UART: its transmitter drives the line to the host, its receiver listens to the line from it. */
  readonly uartTx: SerialTx;
  readonly uartRx: SerialRx;
  readonly setup: GlassSetup;

  // --- the cursor and the modes -------------------------------------------------------------
  row = 0;
  col = 0;
  /** The VT100's last-column flag: a character went into the last column and autowrap is on; the next one wraps. */
  wrapPending = false;
  /** SGR attributes for the next characters. */
  attr = 0;
  /** G0 and G1 character sets ('B' ASCII, '0' special graphics, 'A' United Kingdom), and which is in use (SI 0, SO 1). */
  g: [string, string] = ['B', 'B'];
  gl: 0 | 1 = 0;
  /** VT52 graphics mode (ESC F). */
  graphics = false;
  /** The scrolling region (DECSTBM), inclusive, 0-based. */
  top = 0;
  bottom: number;
  origin = false;
  cursorKeys = false;
  keypadApp = false;
  capsLock = false;
  /** L1–L4 on the VT100's keyboard (DECLL). */
  readonly leds = [false, false, false, false];
  /** The host sent XOFF: the terminal holds what it would send (KBD LOCKED). */
  txHeld = false;
  /** NO SCROLL has stopped the host (we sent XOFF). */
  noScroll = false;
  online = true;
  readonly tabs: boolean[];

  /** Waiting in the VT100's silo. */
  readonly silo: number[] = [];
  /** The silo asked the host to stop (XOFF sent, XON not yet). */
  siloStopped = false;
  /** Busy (a VT05 function, a VT100 smooth scroll) until this time. */
  busyUntil: Time = 0;
  /** A smooth scroll under way, for the view: rows top..bottom moving `dir` (1 up, -1 down). */
  scrolling: { top: number; bottom: number; dir: 1 | -1; start: Time; end: Time } | null = null;

  // --- what happened --------------------------------------------------------------------------
  readonly acted = new Emitter<GlassAct>();
  readonly keyed = new Emitter<GlassKeyed>();
  readonly sentByte = new Emitter<GlassSent>();
  readonly received = new Emitter<{ byte: number; t: Time }>();
  readonly bell = new Emitter<{ t: Time }>();
  readonly click = new Emitter<{ t: Time }>();
  readonly setupPressed = new Emitter<{ t: Time }>();
  readonly changed = new Emitter<void>();
  /** The last thing acted on (for readouts). */
  lastAct: GlassAct | null = null;
  /** Characters lost (the VT05 busy without fills; the silo overflowing). */
  lost = 0;
  /** Counts for readouts. */
  receivedCount = 0;
  sentCount = 0;
  /** The last key: what it sent. */
  lastKey: GlassKeyed | null = null;

  private st: 'ground' | 'esc' | 'escInter' | 'csi' | 'csiIgnore' | 'y1' | 'y2' | 'cadY' | 'cadX' = 'ground';
  private seq: number[] = [];
  private params = '';
  private priv = '';
  private inter = '';
  private yRow = 0;
  private saved: Saved | null = null;
  private readonly outQ: GlassSent[] = [];
  private txBusy = false;
  private pumpTimer: EventHandle | null = null;
  private breakTimer: EventHandle | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    opts: GlassOptions,
  ) {
    this.kind = opts.kind;
    this.spec = GLASS[opts.kind];
    this.name = opts.name ?? this.spec.name;
    // a line you made sets the speed; otherwise the bench's speed for this terminal (or the one asked for)
    this.baud = opts.line ? opts.line.format.baud : (opts.baud ?? this.spec.baud);
    this.line = opts.line ?? new TerminalLine(sim, glassFormat(this.baud), this.name);
    this.port = this.line.port;
    this.setup = {
      wraparound: true,
      newline: false,
      smoothScroll: false,
      cursor: this.spec.cursor,
      autoXonXoff: true,
      keyclick: true,
      marginBell: false,
      answerback: '',
      ansi: true,
      lightScreen: false,
      ...opts.setup,
    };
    this.screen = new GlassScreen(this.spec.rows, this.spec.columns);
    this.rom = this.kind === 'vt52' ? VT52_ROM : BENCH_ROM;
    if (this.kind === 'vt52') this.screen.textOf = vt52CodeText;
    this.bottom = this.spec.rows - 1;
    this.tabs = Array.from({ length: this.spec.columns }, (_, c) => c > 0 && c % 8 === 0);
    this.keyboard = createKeyboard(sim, glassLayout(this.kind), { travel: ms(8) });
    this.uartTx = new SerialTx(sim, this.line.format, this.line.toHost);
    this.uartRx = new SerialRx(sim, this.line.format, this.line.toTerminal);
    this.offs.push(
      this.uartRx.received.on((r) => this.fromLine(r.code & 0x7f, r.t)),
      this.uartTx.sent.on(() => {
        this.txBusy = false;
        this.pumpTx();
      }),
      this.keyboard.pressed.on((e) => this.keyDown(e.key, e.shifts)),
    );
  }

  // --- reading the state ----------------------------------------------------------------------

  get rows(): number {
    return this.spec.rows;
  }

  get columns(): number {
    return this.spec.columns;
  }

  /** In VT52 talk: a VT52, or a VT100 in VT52 mode. */
  get vt52Mode(): boolean {
    return this.kind === 'vt52' || (this.kind === 'vt100' && !this.setup.ansi);
  }

  /** The keys' modes now. */
  keyModes(): KeyModes {
    return { ansi: this.setup.ansi, cursorKeys: this.cursorKeys, keypadApp: this.keypadApp, newline: this.setup.newline, capsLock: this.capsLock };
  }

  /** Bytes the host has sent that the terminal hasn't acted on yet (in the VT100's silo). */
  get waiting(): number {
    return this.silo.length;
  }

  /** The VT100's KBD LOCKED light: the host has sent XOFF. */
  get kbdLocked(): boolean {
    return this.txHeld;
  }

  /** Nothing queued to send, nothing being received or waiting. */
  get idle(): boolean {
    return !this.txBusy && this.outQ.length === 0 && this.silo.length === 0 && !this.uartRx.busy && this.sim.now >= this.busyUntil;
  }

  /** The parser's state, for the Inside view: what it has of a sequence so far. */
  get parserState(): { state: string; bytes: number[] } {
    return { state: this.st, bytes: [...this.seq] };
  }

  /** The screen as text (for tests and the mission). */
  text(): string {
    return this.screen.text();
  }

  // --- the keyboard ------------------------------------------------------------------------------

  /** Press a key by id (the 3D key, the typist and the bench's keyboard all come here through the keyboard part). */
  press(id: string, down: boolean, by: 'hand' | 'auto' = 'hand'): boolean {
    return this.keyboard.press(id, down, by);
  }

  private keyDown(key: KeyDef, shifts: ShiftKind[]): void {
    const t = this.sim.now;
    if (key.kind === 'shift') {
      if (key.shift === 'caps') {
        this.capsLock = !this.capsLock;
        this.changed.emit();
      }
      return;
    }
    if (this.setup.keyclick) this.click.emit({ t });
    if (key.fn === 'setup') {
      this.setupPressed.emit({ t });
      return;
    }
    if (key.fn === 'break') {
      this.sendBreak();
      return;
    }
    if (key.fn === 'no-scroll') {
      // first press stops the host (XOFF), the next lets it go on (XON)
      this.noScroll = !this.noScroll;
      this.queueByte(this.noScroll ? XOFF : XON, 'flow', this.noScroll ? 'NO SCROLL: XOFF' : 'NO SCROLL: XON', true);
      this.changed.emit();
      return;
    }
    if (key.fn === 'scroll') return; // the VT52's hold-screen SCROLL key: hold screen is not modelled
    const bytes = keyBytes(this.kind, key, shifts, this.keyModes());
    if (!bytes) return;
    const label = glassKeyLabel(key, shifts, this.capsLock);
    const k: GlassKeyed = { key, label, bytes, t };
    this.lastKey = k;
    this.keyed.emit(k);
    if (!this.online) {
      // LOCAL: what you type goes straight to the screen
      for (const b of bytes) this.feed(b);
    } else for (const b of bytes) this.queueByte(b, 'key', label);
    if (this.setup.marginBell && key.kind === 'char' && this.col === this.columns - 9) this.bell.emit({ t });
    this.changed.emit();
  }

  /** ON LINE or LOCAL (the VT100's SET-UP key 4; the others' LINE/LOCAL switch). */
  setOnline(on: boolean): void {
    this.online = on;
    this.line.terminalOnLine = on;
    this.changed.emit();
  }

  /** BREAK: the line held at space for 0.2333 s. */
  sendBreak(): void {
    if (this.breakTimer || this.txBusy) return;
    this.line.toHost.set(false);
    this.breakTimer = this.sim.after(
      BREAK_US,
      () => {
        this.breakTimer = null;
        this.line.toHost.set(true);
        this.pumpTx();
      },
      'BREAK ends',
    );
  }

  // --- the transmitter -------------------------------------------------------------------------

  private queueByte(byte: number, from: GlassSent['from'], label: string, first = false): void {
    const item: GlassSent = { byte, from, label, t: this.sim.now };
    if (first) this.outQ.unshift(item);
    else this.outQ.push(item);
    this.pumpTx();
  }

  private pumpTx(): void {
    if (this.txBusy || this.breakTimer || !this.online) return;
    // XOFF from the host stops everything but XON and XOFF themselves
    const i = this.txHeld ? this.outQ.findIndex((q) => q.byte === XON || q.byte === XOFF) : this.outQ.length ? 0 : -1;
    if (i < 0) return;
    const [q] = this.outQ.splice(i, 1);
    this.txBusy = true;
    this.sentCount++;
    const sent = { ...q, t: this.sim.now };
    this.sentByte.emit(sent);
    this.uartTx.send(q.byte);
  }

  /** Send a report to the host (DA, DSR, ENQ's answerback). */
  private report(text: string, label: string): void {
    for (const ch of text) this.queueByte(ch.charCodeAt(0), 'report', label);
  }

  // --- the receiver ----------------------------------------------------------------------------------

  private fromLine(b: number, t: Time): void {
    this.receivedCount++;
    this.received.emit({ byte: b, t });
    if (this.kind === 'vt100') {
      // into the silo; the 8080 takes them out as fast as it can act on them
      if (this.silo.length >= VT100_SILO.size) {
        this.lost++;
        this.announce([b], 'lost', byteName(b), 'lost: the 64-character silo was full');
        return;
      }
      this.silo.push(b);
      if (this.setup.autoXonXoff && !this.siloStopped && this.silo.length >= VT100_SILO.xoffAt) {
        this.siloStopped = true;
        this.queueByte(XOFF, 'flow', 'the silo is half full: XOFF', true);
      }
      this.pump();
      return;
    }
    if (t < this.busyUntil) {
      // the VT05 is still doing its last function: what arrives now is lost (that is what fill characters are for)
      if (b !== 0) {
        this.lost++;
        this.announce([b], 'lost', byteName(b), `lost: the ${this.spec.name} was still busy (send fill characters after that function)`);
      }
      return;
    }
    this.feed(b);
  }

  /** Take characters out of the silo and act on them, unless busy. */
  private pump(): void {
    while (this.silo.length && this.sim.now >= this.busyUntil) {
      const b = this.silo.shift()!;
      this.feed(b);
      if (this.siloStopped && this.silo.length <= VT100_SILO.xonAt) {
        this.siloStopped = false;
        this.queueByte(XON, 'flow', 'the silo has emptied: XON', true);
      }
    }
    if (this.silo.length && !this.pumpTimer) {
      this.pumpTimer = this.sim.at(
        this.busyUntil,
        () => {
          this.pumpTimer = null;
          this.pump();
        },
        'the terminal goes on with its silo',
      );
    }
  }

  /** Act on one byte (from the line, or typed on LOCAL). */
  feed(b: number): void {
    switch (this.kind) {
      case 'vt05':
        this.feedVt05(b);
        break;
      case 'vt52':
        this.feedVt52(b);
        break;
      default:
        if (this.setup.ansi) this.feedAnsi(b);
        else this.feedVt52(b);
    }
  }

  private announce(bytes: number[], kind: ActKind, name: string, meaning: string, cell?: GlassAct['cell']): void {
    const a: GlassAct = { bytes, kind, name, meaning, row: this.row, col: this.col, t: this.sim.now, cell };
    this.lastAct = a;
    this.acted.emit(a);
    this.changed.emit();
  }

  private busy(us: Time): void {
    this.busyUntil = Math.max(this.busyUntil, this.sim.now + us);
  }

  // --- the VT05: single control codes ---------------------------------------------------------------------

  private feedVt05(b: number): void {
    const S = this.spec;
    if (this.st === 'cadY') {
      if (b === 0) return; // a fill
      this.seq.push(b);
      const y = b - 0x20;
      if (y < 0 || y >= S.rows) {
        this.st = 'ground';
        this.announce(this.seq, 'ignored', 'CAD', 'line address out of range: ignored');
        return;
      }
      this.yRow = y;
      this.st = 'cadX';
      this.busy(S.fillUs); // the line address needs fills after it
      return;
    }
    if (this.st === 'cadX') {
      if (b === 0) return; // fills after the line address
      this.seq.push(b);
      this.st = 'ground';
      const x = b - 0x20;
      if (x < 0 || x >= S.columns) {
        this.announce(this.seq, 'ignored', 'CAD', 'column address out of range: ignored');
        return;
      }
      this.row = this.yRow;
      this.col = x;
      this.announce(this.seq, 'sequence', 'CAD', `cursor to line ${this.row + 1}, column ${this.col + 1}`);
      return;
    }
    const slow = () => this.busy(S.fillUs);
    switch (b) {
      case 0x00:
      case 0x7f:
        return; // NUL fills and DEL: nothing
      case 0x07:
        this.bell.emit({ t: this.sim.now });
        return this.announce([b], 'control', 'BEL', 'the bell sounds');
      case 0x08:
        this.col = Math.max(0, this.col - 1);
        return this.announce([b], 'control', 'BS', 'cursor left one column');
      case 0x09: {
        // tab stops at columns 1, 9, 17 … 65; past 65 a tab moves one column
        if (this.col >= 64) this.col = Math.min(S.columns - 1, this.col + 1);
        else this.col = Math.min(64, (Math.floor(this.col / 8) + 1) * 8);
        return this.announce([b], 'control', 'TAB', `cursor to column ${this.col + 1}`);
      }
      case 0x0a:
        if (this.row === S.rows - 1) this.screen.scrollUp(0, S.rows - 1);
        else this.row++;
        slow();
        return this.announce([b], 'control', 'LF', this.row === S.rows - 1 ? 'line feed (on the last line: the screen scrolls up)' : 'cursor down one line');
      case 0x0b:
        this.row = Math.min(S.rows - 1, this.row + 1);
        slow();
        return this.announce([b], 'control', 'C↓ (CTRL-K)', 'cursor down one line (no scroll)');
      case 0x0d:
        this.col = 0;
        return this.announce([b], 'control', 'CR', 'cursor to column 1');
      case 0x0e:
        this.st = 'cadY';
        this.seq = [b];
        return;
      case 0x18:
        this.col = Math.min(S.columns - 1, this.col + 1);
        return this.announce([b], 'control', 'C→ (CTRL-X)', 'cursor right one column');
      case 0x1a:
        this.row = Math.max(0, this.row - 1);
        slow();
        return this.announce([b], 'control', 'C↑ (CTRL-Z)', 'cursor up one line');
      case 0x1d:
        this.row = 0;
        this.col = 0;
        slow();
        return this.announce([b], 'control', 'HOME (CTRL-])', 'cursor to line 1, column 1');
      case 0x1e:
        this.screen.erase(this.row, this.col, S.columns);
        return this.announce([b], 'control', 'EOL (CTRL-^)', 'erase to the end of the line');
      case 0x1f:
        this.screen.erase(this.row, this.col, S.columns);
        for (let r = this.row + 1; r < S.rows; r++) this.screen.eraseRow(r);
        slow();
        return this.announce([b], 'control', 'EOS (CTRL-_)', 'erase to the end of the screen');
    }
    // other controls, ALT (ESC) among them, do nothing
    if (b < 0x20) return this.announce([b], 'ignored', byteName(b), 'not a VT05 code: ignored');
    // capitals only: columns 6 and 7 are shown as 4 and 5
    const code = b >= 0x60 ? b & ~0x20 : b;
    this.store(code, 0, b, () => {
      if (this.col < S.columns - 1) this.col++;
    });
  }

  // --- the VT52's codes (and a VT100 in VT52 mode) ---------------------------------------------------------

  private feedVt52(b: number): void {
    if (b === 0x18 || b === 0x1a) {
      // CAN, SUB: abandon a sequence
      if (this.st !== 'ground') this.announce([...this.seq, b], 'ignored', byteName(b), 'sequence abandoned');
      this.st = 'ground';
      return;
    }
    if (b < 0x20 && b !== ESC) return this.control52(b);
    if (b === 0x7f || b === 0x00) return;
    switch (this.st) {
      case 'esc':
        this.seq.push(b);
        this.st = 'ground';
        return this.escape52(b);
      case 'y1':
        this.seq.push(b);
        this.yRow = b - 0x20;
        this.st = 'y2';
        return;
      case 'y2': {
        this.seq.push(b);
        this.st = 'ground';
        const x = b - 0x20;
        if (this.yRow >= 0 && this.yRow < this.rows) this.row = this.yRow;
        this.col = x >= 0 && x < this.columns ? x : this.columns - 1;
        this.wrapPending = false;
        return this.announce(this.seq, 'sequence', 'ESC Y', `cursor to line ${this.row + 1}, column ${this.col + 1}`);
      }
    }
    if (b === ESC) {
      this.st = 'esc';
      this.seq = [b];
      return;
    }
    // a printing character: no automatic wrap on the VT52; in the last column it replaces the one there
    const code = this.graphics && b >= 0x5f && b <= 0x7e ? b - 0x5f : b;
    this.store(code, 0, b, () => {
      if (this.col < this.columns - 1) this.col++;
    });
  }

  private control52(b: number): void {
    switch (b) {
      case 0x07:
        this.bell.emit({ t: this.sim.now });
        return this.announce([b], 'control', 'BEL', 'the bell sounds');
      case 0x08:
        this.col = Math.max(0, this.col - 1);
        return this.announce([b], 'control', 'BS', 'cursor left one column');
      case 0x09:
        this.col = Math.min(this.columns - 1, (Math.floor(this.col / 8) + 1) * 8);
        return this.announce([b], 'control', 'TAB', `cursor to column ${this.col + 1}`);
      case 0x0a:
        this.lineFeed52();
        return this.announce([b], 'control', 'LF', 'cursor down one line (on the last line, the screen scrolls up)');
      case 0x0d:
        this.col = 0;
        return this.announce([b], 'control', 'CR', 'cursor to column 1');
      case XON:
      case XOFF:
        return this.flowFromHost(b);
      case 0x05:
        if (this.kind === 'vt100') {
          this.report(this.setup.answerback, 'answerback');
          return this.announce([b], 'control', 'ENQ', 'sends the answerback message');
        }
    }
  }

  private lineFeed52(): void {
    if (this.row === this.rows - 1) this.scroll(0, this.rows - 1, 1);
    else this.row++;
  }

  private escape52(f: number): void {
    const ch = String.fromCharCode(f);
    const done = (name: string, meaning: string) => this.announce(this.seq, 'sequence', name, meaning);
    switch (ch) {
      case 'A':
        this.row = Math.max(0, this.row - 1);
        return done('ESC A', 'cursor up one line');
      case 'B':
        this.row = Math.min(this.rows - 1, this.row + 1);
        return done('ESC B', 'cursor down one line');
      case 'C':
        this.col = Math.min(this.columns - 1, this.col + 1);
        return done('ESC C', 'cursor right one column');
      case 'D':
        this.col = Math.max(0, this.col - 1);
        return done('ESC D', 'cursor left one column');
      case 'F':
        this.graphics = true;
        return done('ESC F', 'graphics mode: the line-drawing characters');
      case 'G':
        this.graphics = false;
        return done('ESC G', 'leave graphics mode');
      case 'H':
        this.row = 0;
        this.col = 0;
        return done('ESC H', 'cursor home');
      case 'I':
        if (this.row === 0) this.scroll(0, this.rows - 1, -1);
        else this.row--;
        return done('ESC I', 'reverse line feed: cursor up (on the top line, the screen scrolls down)');
      case 'J':
        this.screen.erase(this.row, this.col, this.columns);
        for (let r = this.row + 1; r < this.rows; r++) this.screen.eraseRow(r);
        return done('ESC J', 'erase to the end of the screen');
      case 'K':
        this.screen.erase(this.row, this.col, this.columns);
        return done('ESC K', 'erase to the end of the line');
      case 'Y':
        this.st = 'y1';
        return;
      case 'Z':
        // the VT52 answers ESC / K; a VT100 in VT52 mode ESC / Z
        this.report(this.kind === 'vt52' ? '\x1b/K' : '\x1b/Z', 'identify');
        return done('ESC Z', `identify: answers ESC / ${this.kind === 'vt52' ? 'K (a VT52)' : 'Z (a VT100 in VT52 mode)'}`);
      case '=':
        this.keypadApp = true;
        return done('ESC =', 'alternate keypad mode: the keypad sends escape sequences');
      case '>':
        this.keypadApp = false;
        return done('ESC >', 'numeric keypad mode');
      case '<':
        if (this.kind === 'vt100') {
          this.setup.ansi = true;
          return done('ESC <', 'enter ANSI mode');
        }
        break;
      case '[':
      case '\\':
        return done(`ESC ${ch}`, 'hold-screen mode on or off (not modelled)');
    }
    this.announce(this.seq, 'ignored', `ESC ${ch}`, 'not a VT52 sequence: ignored');
  }

  // --- the VT100: ANSI X3.64 -------------------------------------------------------------------------------

  private feedAnsi(b: number): void {
    // controls act at once, even in the middle of a sequence (which then goes on)
    if (b === 0x18 || b === 0x1a) {
      const was = this.st !== 'ground' ? [...this.seq, b] : [b];
      this.st = 'ground';
      this.seq = [];
      // the error character, a checkerboard, is shown
      this.store(0x02, this.attr, b, () => {
        if (this.col < this.screen.width(this.row) - 1) this.col++;
      });
      return this.announce(was, 'control', byteName(b), 'sequence abandoned; the error character (a checkerboard) is shown');
    }
    if (b === ESC) {
      this.st = 'esc';
      this.seq = [b];
      this.params = '';
      this.priv = '';
      this.inter = '';
      return;
    }
    if (b < 0x20) return this.controlAnsi(b);
    if (b === 0x7f) return;
    switch (this.st) {
      case 'ground':
        return this.printAnsi(b);
      case 'esc':
        this.seq.push(b);
        if (b === 0x5b) {
          this.st = 'csi';
          return;
        }
        if (b >= 0x20 && b <= 0x2f) {
          this.inter = String.fromCharCode(b);
          this.st = 'escInter';
          return;
        }
        this.st = 'ground';
        return this.escAnsi(String.fromCharCode(b));
      case 'escInter':
        this.seq.push(b);
        if (b >= 0x20 && b <= 0x2f) return; // more intermediates: not a VT100 sequence; wait for the final
        this.st = 'ground';
        return this.escInterAnsi(this.inter, String.fromCharCode(b));
      case 'csi':
      case 'csiIgnore':
        this.seq.push(b);
        if (b >= 0x30 && b <= 0x3f) {
          if (b === 0x3f && this.params === '' && this.priv === '') this.priv = '?';
          else if ((b >= 0x30 && b <= 0x39) || b === 0x3b) this.params += String.fromCharCode(b);
          else this.st = 'csiIgnore';
          return;
        }
        if (b >= 0x20 && b <= 0x2f) {
          this.st = 'csiIgnore';
          return;
        }
        {
          const ignore = this.st === 'csiIgnore';
          this.st = 'ground';
          if (ignore) return this.announce(this.seq, 'ignored', seqText(this.seq), 'not a VT100 sequence: ignored');
          return this.csiAnsi(String.fromCharCode(b));
        }
    }
  }

  private controlAnsi(b: number): void {
    switch (b) {
      case 0x00:
        return;
      case 0x05:
        this.report(this.setup.answerback, 'answerback');
        return this.announce([b], 'control', 'ENQ', 'sends the answerback message');
      case 0x07:
        this.bell.emit({ t: this.sim.now });
        return this.announce([b], 'control', 'BEL', 'the bell sounds');
      case 0x08:
        this.col = Math.max(0, this.col - 1);
        this.wrapPending = false;
        return this.announce([b], 'control', 'BS', 'cursor left one column');
      case 0x09: {
        const w = this.screen.width(this.row);
        let c = this.col + 1;
        while (c < w - 1 && !this.tabs[c]) c++;
        this.col = Math.min(w - 1, c);
        this.wrapPending = false;
        return this.announce([b], 'control', 'HT', `cursor to the next tab stop: column ${this.col + 1}`);
      }
      case 0x0a:
      case 0x0b:
      case 0x0c: {
        this.index();
        if (this.setup.newline) this.col = 0;
        this.wrapPending = false;
        return this.announce([b], 'control', byteName(b), this.setup.newline ? 'new line: cursor to column 1 of the next line' : 'line feed: cursor down one line (at the bottom margin the region scrolls up)');
      }
      case 0x0d:
        this.col = 0;
        this.wrapPending = false;
        return this.announce([b], 'control', 'CR', 'cursor to column 1');
      case 0x0e:
        this.gl = 1;
        return this.announce([b], 'control', 'SO', `shift out: use the G1 set (${setName(this.g[1])})`);
      case 0x0f:
        this.gl = 0;
        return this.announce([b], 'control', 'SI', `shift in: use the G0 set (${setName(this.g[0])})`);
      case XON:
      case XOFF:
        return this.flowFromHost(b);
    }
  }

  private flowFromHost(b: number): void {
    this.txHeld = b === XOFF;
    if (!this.txHeld) this.pumpTx();
    this.announce([b], 'control', byteName(b), b === XOFF ? 'the host asks the terminal to stop sending (KBD LOCKED)' : 'the host lets the terminal send again');
  }

  /** A character into screen memory at the cursor. */
  /** A character into screen memory at the cursor; then the cursor moves on (`advance`), and it is announced. */
  private store(code: number, attr: number, received: number, advance: () => void): void {
    const r = this.row;
    const c = Math.min(this.col, this.screen.width(r) - 1);
    this.screen.put(r, c, code, attr);
    advance();
    const shown = this.screen.textOf(code);
    const what = received === code ? `'${shown}'` : `'${shown}' (code ${hex2(code)} in screen memory)`;
    this.announce([received], 'print', String.fromCharCode(received), `${what} at line ${r + 1}, column ${c + 1}${attr ? ` (${attrNames(attr)})` : ''}`, { row: r, col: c, code, attr });
  }

  private printAnsi(b: number): void {
    const set = this.g[this.gl];
    // the special graphics set's 0x5F–0x7E are ROM codes 0–31; the United Kingdom set has £ where ASCII has #
    const code = set === '0' && b >= 0x5f && b <= 0x7e ? b - 0x5f : set === 'A' && b === 0x23 ? UK_POUND : b;
    if (this.wrapPending && this.setup.wraparound) {
      // the last column flag: this character goes at the start of the next line
      this.col = 0;
      this.index();
    }
    this.wrapPending = false;
    const w = this.screen.width(this.row);
    if (this.col >= w) this.col = w - 1;
    this.store(code, this.attr, b, () => {
      if (this.col < w - 1) this.col++;
      else if (this.setup.wraparound) this.wrapPending = true;
    });
  }

  /** IND: down one line; at the bottom margin the region scrolls up. */
  private index(): void {
    if (this.row === this.bottom) this.scroll(this.top, this.bottom, 1);
    else if (this.row < this.rows - 1) this.row++;
  }

  /** RI: up one line; at the top margin the region scrolls down. */
  private reverseIndex(): void {
    if (this.row === this.top) this.scroll(this.top, this.bottom, -1);
    else if (this.row > 0) this.row--;
  }

  private scroll(top: number, bottom: number, dir: 1 | -1): void {
    if (dir === 1) this.screen.scrollUp(top, bottom);
    else this.screen.scrollDown(top, bottom);
    if (this.kind === 'vt100' && this.setup.smoothScroll) {
      const now = this.sim.now;
      this.scrolling = { top, bottom, dir, start: now, end: now + SMOOTH_SCROLL_LINE_US };
      this.busy(SMOOTH_SCROLL_LINE_US);
    }
  }

  private escAnsi(f: string): void {
    const done = (name: string, meaning: string) => this.announce(this.seq, 'sequence', name, meaning);
    switch (f) {
      case 'D':
        this.index();
        this.wrapPending = false;
        return done('IND', 'index: cursor down one line (at the bottom margin the region scrolls up)');
      case 'E':
        this.col = 0;
        this.index();
        this.wrapPending = false;
        return done('NEL', 'next line: cursor to column 1 of the next line');
      case 'M':
        this.reverseIndex();
        this.wrapPending = false;
        return done('RI', 'reverse index: cursor up one line (at the top margin the region scrolls down)');
      case '7':
        this.saved = { row: this.row, col: this.col, attr: this.attr, g: [...this.g] as [string, string], gl: this.gl };
        return done('DECSC', `save the cursor (line ${this.row + 1}, column ${this.col + 1}), attributes and character sets`);
      case '8': {
        const s = this.saved ?? { row: 0, col: 0, attr: 0, g: ['B', 'B'] as [string, string], gl: 0 as const };
        this.row = s.row;
        this.col = s.col;
        this.attr = s.attr;
        this.g = [...s.g] as [string, string];
        this.gl = s.gl;
        this.wrapPending = false;
        return done('DECRC', `restore the saved cursor: line ${this.row + 1}, column ${this.col + 1}`);
      }
      case 'H':
        this.tabs[this.col] = true;
        return done('HTS', `set a tab stop at column ${this.col + 1}`);
      case 'c':
        this.reset();
        return done('RIS', 'reset to the power-up state: screen cleared, modes and tabs back to their defaults');
      case '=':
        this.keypadApp = true;
        return done('DECKPAM', 'the keypad sends escape sequences');
      case '>':
        this.keypadApp = false;
        return done('DECKPNM', 'the keypad sends its digits');
      case 'Z':
        this.report('\x1b[?1;2c', 'identify');
        return done('DECID', 'identify: answers ESC [ ? 1 ; 2 c (a VT100 with the Advanced Video Option)');
    }
    this.announce(this.seq, 'ignored', `ESC ${f}`, 'not a VT100 sequence: ignored');
  }

  private escInterAnsi(inter: string, f: string): void {
    const done = (name: string, meaning: string) => this.announce(this.seq, 'sequence', name, meaning);
    if (inter === '#') {
      const sizes: Record<string, LineSize> = { '3': 'double-top', '4': 'double-bottom', '5': 'normal', '6': 'double-width' };
      if (sizes[f]) {
        const size = sizes[f];
        this.screen.setSize(this.row, size);
        if (size !== 'normal') this.col = Math.min(this.col, this.screen.width(this.row) - 1);
        const name = f === '5' ? 'DECSWL' : f === '6' ? 'DECDWL' : 'DECDHL';
        return done(name, `this line becomes ${SIZE_NAME[size]}`);
      }
      if (f === '8') {
        for (let r = 0; r < this.rows; r++) {
          this.screen.sizes[r] = 'normal';
          for (let c = 0; c < this.columns; c++) this.screen.put(r, c, 0x45, 0);
        }
        this.top = 0;
        this.bottom = this.rows - 1;
        this.row = 0;
        this.col = 0;
        return done('DECALN', 'screen alignment: the screen fills with E');
      }
    }
    if (inter === '(' || inter === ')') {
      const which = inter === '(' ? 0 : 1;
      if ('AB012'.includes(f)) {
        // the alternate ROM sets (1, 2) were an option: the bench's terminal shows them as ASCII and special graphics
        this.g[which] = f === '1' ? 'B' : f === '2' ? '0' : f;
        return done('SCS', `G${which} is now ${setName(this.g[which])}`);
      }
    }
    this.announce(this.seq, 'ignored', seqText(this.seq), 'not a VT100 sequence: ignored');
  }

  private csiAnsi(f: string): void {
    const ps = this.params === '' ? [] : this.params.split(';').map((p) => (p === '' ? 0 : parseInt(p, 10)));
    const p = (i: number, dflt: number) => (ps[i] === undefined || ps[i] === 0 ? dflt : ps[i]);
    const done = (name: string, meaning: string) => this.announce(this.seq, 'sequence', name, meaning);
    const w = () => this.screen.width(this.row);
    if (this.priv === '?' && f !== 'h' && f !== 'l') return this.announce(this.seq, 'ignored', seqText(this.seq), 'not a VT100 sequence: ignored');
    switch (f) {
      case 'A': {
        const n = p(0, 1);
        this.row = Math.max(this.row >= this.top ? this.top : 0, this.row - n);
        this.wrapPending = false;
        return done('CUU', `cursor up ${n} (stops at the top margin): line ${this.row + 1}`);
      }
      case 'B': {
        const n = p(0, 1);
        this.row = Math.min(this.row <= this.bottom ? this.bottom : this.rows - 1, this.row + n);
        this.col = Math.min(this.col, w() - 1);
        this.wrapPending = false;
        return done('CUD', `cursor down ${n} (stops at the bottom margin): line ${this.row + 1}`);
      }
      case 'C': {
        const n = p(0, 1);
        this.col = Math.min(w() - 1, this.col + n);
        this.wrapPending = false;
        return done('CUF', `cursor right ${n}: column ${this.col + 1}`);
      }
      case 'D': {
        const n = p(0, 1);
        this.col = Math.max(0, this.col - n);
        this.wrapPending = false;
        return done('CUB', `cursor left ${n}: column ${this.col + 1}`);
      }
      case 'H':
      case 'f': {
        let r = p(0, 1) - 1;
        const c = p(1, 1) - 1;
        if (this.origin) r = Math.min(this.bottom, Math.max(this.top, r + this.top));
        else r = Math.min(this.rows - 1, Math.max(0, r));
        this.row = r;
        this.col = Math.min(w() - 1, Math.max(0, c));
        this.wrapPending = false;
        return done(f === 'H' ? 'CUP' : 'HVP', `cursor to line ${this.row + 1}, column ${this.col + 1}`);
      }
      case 'J': {
        const mode = ps[0] ?? 0;
        if (mode === 0) {
          this.screen.erase(this.row, this.col, this.columns);
          for (let r = this.row + 1; r < this.rows; r++) this.screen.eraseRow(r);
          return done('ED', 'erase from the cursor to the end of the screen');
        }
        if (mode === 1) {
          for (let r = 0; r < this.row; r++) this.screen.eraseRow(r);
          this.screen.erase(this.row, 0, this.col + 1);
          return done('ED', 'erase from the start of the screen to the cursor');
        }
        if (mode === 2) {
          for (let r = 0; r < this.rows; r++) this.screen.eraseRow(r);
          return done('ED', 'erase the whole screen (the cursor stays where it is)');
        }
        break;
      }
      case 'K': {
        const mode = ps[0] ?? 0;
        if (mode === 0) this.screen.erase(this.row, this.col, this.columns);
        else if (mode === 1) this.screen.erase(this.row, 0, this.col + 1);
        else if (mode === 2) this.screen.erase(this.row, 0, this.columns);
        else break;
        return done('EL', mode === 0 ? 'erase from the cursor to the end of the line' : mode === 1 ? 'erase from the start of the line to the cursor' : 'erase the whole line');
      }
      case 'm': {
        const list = ps.length ? ps : [0];
        for (const v of list) {
          if (v === 0) this.attr = 0;
          else if (v === 1) this.attr |= ATTR.bold;
          else if (v === 4) this.attr |= ATTR.underline;
          else if (v === 5) this.attr |= ATTR.blink;
          else if (v === 7) this.attr |= ATTR.reverse;
        }
        return done('SGR', `character attributes from now on: ${attrNames(this.attr)}`);
      }
      case 'r': {
        const t = p(0, 1) - 1;
        const b = p(1, this.rows) - 1;
        if (t < b && b < this.rows) {
          this.top = t;
          this.bottom = b;
        }
        this.row = this.origin ? this.top : 0;
        this.col = 0;
        this.wrapPending = false;
        return done('DECSTBM', `scrolling region: lines ${this.top + 1} to ${this.bottom + 1}; cursor home`);
      }
      case 'h':
      case 'l':
        return this.setModes(ps, f === 'h', done);
      case 'c':
        if ((ps[0] ?? 0) === 0) {
          this.report('\x1b[?1;2c', 'device attributes');
          return done('DA', 'what are you? Answers ESC [ ? 1 ; 2 c (a VT100 with the Advanced Video Option)');
        }
        break;
      case 'n': {
        const v = ps[0] ?? 0;
        if (v === 5) {
          this.report('\x1b[0n', 'status report');
          return done('DSR', 'status? Answers ESC [ 0 n (ready, no malfunction)');
        }
        if (v === 6) {
          const r = this.origin ? this.row - this.top + 1 : this.row + 1;
          this.report(`\x1b[${r};${this.col + 1}R`, 'cursor position report');
          return done('DSR', `where is the cursor? Answers ESC [ ${r} ; ${this.col + 1} R`);
        }
        break;
      }
      case 'g': {
        const v = ps[0] ?? 0;
        if (v === 0) this.tabs[this.col] = false;
        else if (v === 3) this.tabs.fill(false);
        else break;
        return done('TBC', v === 0 ? `clear the tab stop at column ${this.col + 1}` : 'clear every tab stop');
      }
      case 'q': {
        const list = ps.length ? ps : [0];
        for (const v of list) {
          if (v === 0) this.leds.fill(false);
          else if (v >= 1 && v <= 4) this.leds[v - 1] = true;
        }
        return done('DECLL', `keyboard lights: ${this.leds.map((on, i) => (on ? `L${i + 1}` : '')).filter(Boolean).join(' ') || 'all off'}`);
      }
      case 'x': {
        const sol = ps[0] ?? 0;
        if (sol === 0 || sol === 1) {
          const speed = SPEED_CODES.find(([b]) => b === this.baud)?.[1] ?? 112;
          this.report(`\x1b[${sol + 2};1;1;${speed};${speed};1;0x`, 'terminal parameters');
          return done('DECREQTPARM', `report the line settings: ${this.baud} baud, 8 bits, no parity`);
        }
        break;
      }
      case 'y':
        return done('DECTST', 'self-test (not modelled)');
    }
    this.announce(this.seq, 'ignored', seqText(this.seq), 'not a VT100 sequence: ignored');
  }

  private setModes(ps: number[], on: boolean, done: (name: string, meaning: string) => void): void {
    const said: string[] = [];
    for (const v of ps.length ? ps : [0]) {
      if (this.priv !== '?') {
        if (v === 20) {
          this.setup.newline = on;
          said.push(`LNM ${on ? 'set: LF also returns, RETURN sends CR LF' : 'reset: LF is only a line feed'}`);
        }
        continue;
      }
      switch (v) {
        case 1:
          this.cursorKeys = on;
          said.push(`DECCKM: the arrow keys send ${on ? 'ESC O A …' : 'ESC [ A …'}`);
          break;
        case 2:
          if (!on) {
            this.setup.ansi = false;
            said.push('DECANM reset: VT52 mode');
          }
          break;
        case 3:
          // 132 columns needs the AVO and a different dot clock; the bench keeps 80 but clears the screen as the VT100 did
          this.screen.clear();
          this.top = 0;
          this.bottom = this.rows - 1;
          this.row = 0;
          this.col = 0;
          said.push(`DECCOLM ${on ? '132' : '80'} columns: the screen is cleared (the bench stays at 80)`);
          break;
        case 4:
          this.setup.smoothScroll = on;
          said.push(`DECSCLM: ${on ? 'smooth' : 'jump'} scroll`);
          break;
        case 5:
          this.setup.lightScreen = on;
          this.screen.version++;
          said.push(`DECSCNM: ${on ? 'dark characters on a light screen' : 'light characters on a dark screen'}`);
          break;
        case 6:
          this.origin = on;
          this.row = on ? this.top : 0;
          this.col = 0;
          said.push(`DECOM: line numbers count from ${on ? 'the top margin' : 'the top of the screen'}; cursor home`);
          break;
        case 7:
          this.setup.wraparound = on;
          said.push(`DECAWM: wraparound ${on ? 'on' : 'off'}`);
          break;
        case 8:
          said.push(`DECARM: auto repeat ${on ? 'on' : 'off'}`);
          break;
        case 9:
          said.push(`DECINLM: interlace ${on ? 'on' : 'off'}`);
          break;
      }
    }
    this.wrapPending = false;
    if (said.length) done(on ? 'SM' : 'RM', said.join('; '));
    else this.announce(this.seq, 'ignored', seqText(this.seq), 'no mode the VT100 has: ignored');
  }

  /** RIS, or power up: everything back to its first state. */
  reset(): void {
    this.screen.clear();
    this.row = 0;
    this.col = 0;
    this.wrapPending = false;
    this.attr = 0;
    this.g = ['B', 'B'];
    this.gl = 0;
    this.graphics = false;
    this.top = 0;
    this.bottom = this.rows - 1;
    this.origin = false;
    this.cursorKeys = false;
    this.keypadApp = false;
    this.leds.fill(false);
    this.saved = null;
    this.tabs.forEach((_, c) => (this.tabs[c] = c > 0 && c % 8 === 0));
    this.setup.lightScreen = false;
    this.st = 'ground';
    this.changed.emit();
  }

  // --- for the Inside card -------------------------------------------------------------------------------

  state(): Record<string, string | number | boolean> {
    const s: Record<string, string | number | boolean> = {
      terminal: `${this.spec.name} (${this.spec.year})`,
      screen: `${this.rows} lines of ${this.columns}`,
      line: `${this.baud} baud: ${(charTime(this.line.format) / 1000).toFixed(2)} ms a character`,
      cursor: `line ${this.row + 1}, column ${this.col + 1}`,
      'last acted on': this.lastAct ? `${seqText(this.lastAct.bytes)}: ${this.lastAct.meaning}` : '—',
      'characters received': this.receivedCount,
      'characters sent': this.sentCount,
    };
    if (this.kind === 'vt100') {
      s.mode = this.setup.ansi ? 'ANSI' : 'VT52';
      s.attributes = attrNames(this.attr);
      s['character set'] = setName(this.g[this.gl]);
      s['scrolling region'] = `lines ${this.top + 1}–${this.bottom + 1}`;
      s.silo = `${this.silo.length} of ${VT100_SILO.size} waiting`;
      s.wraparound = this.setup.wraparound;
      s.scroll = this.setup.smoothScroll ? 'smooth (6 lines a second)' : 'jump';
    }
    if (this.lost) s['characters lost'] = this.lost;
    return s;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.sim.cancel(this.pumpTimer);
    this.sim.cancel(this.breakTimer);
    this.outQ.length = 0;
    this.uartTx.queue.length = 0;
    this.keyboard.dispose();
    this.acted.clear();
    this.keyed.clear();
    this.sentByte.clear();
    this.received.clear();
    this.bell.clear();
    this.click.clear();
    this.setupPressed.clear();
    this.changed.clear();
  }
}

function setName(s: string): string {
  return s === '0' ? 'the special graphics (line drawing)' : s === 'A' ? 'the United Kingdom set' : 'ASCII';
}

function hex2(n: number): string {
  return `0x${n.toString(16).toUpperCase().padStart(2, '0')}`;
}

/** DECREQTPARM's speed codes (VT100 User Guide). */
const SPEED_CODES: [number, number][] = [
  [50, 0], [75, 8], [110, 16], [134.5, 24], [150, 32], [200, 40], [300, 48], [600, 56],
  [1200, 64], [1800, 72], [2000, 80], [2400, 88], [3600, 96], [4800, 104], [9600, 112], [19200, 120],
];

export function createGlassTerminal(sim: Sim, opts: GlassOptions): GlassTerminal {
  return new GlassTerminal(sim, opts);
}
