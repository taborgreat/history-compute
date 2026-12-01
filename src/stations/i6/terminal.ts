/**
 * v1 · the character ROM: a video terminal of the VT100's kind. The host
 * sends characters down a 9600-baud line; the terminal keeps their CODES in
 * screen memory (24 rows of 80); and sixty times a second the video circuit
 * reads each row's codes, and for each of the row's ten scans the character
 * ROM gives each character's eight dots, shifted out as the beam crosses its
 * cell. A character stored now appears the next time the beam paints its row.
 *
 * Only what drawing needs is here: printing characters, carriage return, line
 * feed (scrolling at the bottom), and the VT100's line sizes, which the host
 * sets with escape sequences while the cursor is on the line: ESC # 6 double
 * width, ESC # 3 and ESC # 4 the top and bottom halves of double height,
 * ESC # 5 back to single width. The rest of the VT100 (cursor addressing,
 * erasing, the keyboard) is I1's.
 */
import { asciiBits } from '../../codes';
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import { FORMATS, SerialRx, SerialTx } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { BENCH_ROM, type LineSize, rasterRomScreen, romAddress, romByte, romRowForScan, scanLine } from '../../parts/glyphs/rom';
import { DOT_TIME, FIELD_TIME, SCAN_TIME, VT } from './common';

export interface ScreenRow {
  codes: number[];
  size: LineSize;
}

/** A character the beam has painted for the first time. */
export interface PaintedChar {
  ch: string;
  code: number;
  row: number;
  col: number;
  size: LineSize;
  /** When it was stored, and when the beam finished its cell on the row's last scan. */
  storedAt: Time;
  paintedAt: Time;
  fromMessage: boolean;
}

export interface TerminalOptions {
  sim: Sim;
  courier: Courier;
  wire: WireRecorder;
  paper: PaperRecorder;
  changed: Emitter<void>;
}

/** One pass of the beam over a row, painting characters it has not painted before. */
interface Pass {
  row: number;
  field: number;
  chars: PaintedChar[];
  handles: import('../../core/sim').EventHandle[];
}

interface Queued {
  code: number;
  /** A character of the shared message (advance the courier when it has gone). */
  message: boolean;
  /** Characters of the message after this one that the host had no code for: passed over when this one goes. */
  skipAfter?: number;
  /** It has started onto the line. */
  started?: boolean;
}

export class Terminal {
  readonly rows: ScreenRow[] = [];
  cursorRow = 0;
  cursorCol = 0;
  /** Dot stretching (the VT100 always stretched; turn it off to see the ROM's own dots). */
  stretch = true;
  readonly line: Signal<boolean>;
  readonly tx: SerialTx;
  readonly rx: SerialRx;
  readonly painted: PaintedChar[] = [];
  /** The codes the host has sent, in order (the last few hundred): what drives the terminal. */
  readonly hostLog: number[] = [];
  /** Text the beam has painted that came from the message (what your friend can read). */
  messagePainted = '';
  private readonly outbox: Queued[] = [];
  private readonly inbox: Queued[] = [];
  private escape: '' | 'esc' | 'hash' = '';
  /** Passes of the beam still to come over rows holding characters it has not painted yet. */
  private readonly passes: Pass[] = [];
  private readonly video: WireTrack;
  private readonly sim: Sim;
  private readonly courier: Courier;
  private readonly paper: PaperRecorder;
  private readonly changed: Emitter<void>;
  private readonly offs: (() => void)[] = [];

  constructor(o: TerminalOptions) {
    this.sim = o.sim;
    this.courier = o.courier;
    this.paper = o.paper;
    this.changed = o.changed;
    for (let r = 0; r < VT.rows; r++) this.rows.push(blankRow());
    this.line = boolSignal(o.sim, 'the host line (mark)', true);
    this.tx = new SerialTx(o.sim, FORMATS.vt100, this.line);
    this.rx = new SerialRx(o.sim, FORMATS.vt100, this.line);

    o.wire.span = 4000;
    const lineTrack = o.wire.track({ id: 'line', label: 'From the host, 9600 baud', kind: 'digital', high: 'mark', low: 'space', color: '#e8e2d6' });
    lineTrack.bind(this.line);
    this.video = o.wire.track({ id: 'video', label: 'Video: the dots of each new character, scan by scan', kind: 'digital', high: 'lit', low: 'dark', color: '#7ee081' });
    this.offs.push(
      this.tx.unit.on((u) => {
        if (u.kind === 'start') lineTrack.mark(u.t0, u.t0 + (1e6 / VT.baud) * 10, visible(u.code), 1);
      }),
      this.tx.started.on(() => {
        const q = this.outbox[0];
        if (q) q.started = true;
        if (q?.message) {
          this.courier.advance(1);
          this.courier.record('encode', 'machine', 'the host computer', 'ASCII codes');
          this.courier.record('send', 'machine', 'the host computer’s serial port', `ASCII, 8 bits, 9600 baud: ${sentSoFar(this.courier)}`);
        }
        if (q?.skipAfter) this.courier.advance(q.skipAfter);
      }),
      this.tx.sent.on(() => {
        this.outbox.shift();
      }),
      this.rx.received.on((r) => {
        const q = this.inbox.shift() ?? { code: r.code, message: false };
        if (q.message) this.courier.record('carry', 'machine', 'the line to the terminal', 'start · 8 data bits, low-order first · stop, at 9600 baud');
        this.store(r.code & 0x7f, q.message, r.t);
      }),
    );

    o.paper.define('The character generator', [
      { key: 'ch', label: 'Character', predict: false },
      { key: 'code', label: 'Code', hint: 'what screen memory holds for it' },
      { key: 'scan', label: 'Scan', hint: 'which of the ten scans of its text row the beam is on' },
      { key: 'rom', label: 'ROM row', hint: 'which of the character’s ROM rows that scan shows (double height shows each twice)' },
      { key: 'addr', label: 'ROM address', hint: 'code × 16 + row: what goes to the ROM’s address pins' },
      { key: 'byte', label: 'ROM byte', hint: 'the eight dots it gives, leftmost first' },
      { key: 'dots', label: 'Dots on screen', hint: 'after the last dot is repeated and every dot is stretched by one' },
    ]);
  }

  /** The host sends a code down the line. */
  send(code: number, message = false): void {
    this.outbox.push({ code, message });
    this.inbox.push({ code, message });
    this.hostLog.push(code);
    if (this.hostLog.length > 600) this.hostLog.splice(0, this.hostLog.length - 400);
    this.tx.send(code);
  }

  /**
   * A character of the message the host has no code for: it is passed over (the
   * courier moves on) when the character queued before it goes, or now if the line is idle.
   */
  passOver(): void {
    const last = this.outbox[this.outbox.length - 1];
    if (last && !last.started) last.skipAfter = (last.skipAfter ?? 0) + 1;
    else this.courier.advance(1);
  }

  /** The host sends text: a newline goes as CR LF. */
  sendText(text: string, message = false): void {
    for (const ch of text) {
      if (ch === '\n') {
        this.send(0x0d, false);
        this.send(0x0a, message);
      } else this.send(ch.charCodeAt(0) & 0x7f, message);
    }
  }

  /** The host sets the line size of the cursor's line: ESC # 6, 3, 4 or 5. */
  sendLineSize(size: LineSize): void {
    const final = size === 'double-width' ? 0x36 : size === 'double-top' ? 0x33 : size === 'double-bottom' ? 0x34 : 0x35;
    this.send(0x1b);
    this.send(0x23);
    this.send(final);
  }

  get busy(): boolean {
    return !this.tx.idle || this.rx.busy || this.passes.length > 0;
  }

  /** Characters the host has queued that are not on the line yet. */
  get queued(): number {
    return this.tx.queue.length;
  }

  // --- the terminal: storing codes in screen memory --------------------------------------------------

  private store(code: number, fromMessage: boolean, t: Time): void {
    if (this.escape === 'esc') {
      this.escape = code === 0x23 ? 'hash' : '';
      return;
    }
    if (this.escape === 'hash') {
      this.escape = '';
      const row = this.rows[this.cursorRow];
      if (code === 0x36) row.size = 'double-width';
      else if (code === 0x33) row.size = 'double-top';
      else if (code === 0x34) row.size = 'double-bottom';
      else if (code === 0x35) row.size = 'normal';
      // a double-size line holds only forty characters
      if (row.size !== 'normal') this.cursorCol = Math.min(this.cursorCol, 39);
      this.changed.emit();
      return;
    }
    if (code === 0x1b) {
      this.escape = 'esc';
      return;
    }
    if (code === 0x0d) {
      this.cursorCol = 0;
      return;
    }
    if (code === 0x0a) {
      this.lineFeed();
      if (fromMessage) this.deliver('\n', t);
      return;
    }
    if (code < 0x20 || code === 0x7f) return;
    const row = this.rows[this.cursorRow];
    const width = row.size === 'normal' ? VT.columns : VT.columns / 2;
    if (this.cursorCol >= width) {
      // the cursor wraps to the next line
      this.cursorCol = 0;
      this.lineFeed();
    }
    const r = this.cursorRow;
    const c = this.cursorCol;
    this.rows[r].codes[c] = code;
    this.cursorCol++;
    const pc: PaintedChar = { ch: String.fromCharCode(code), code, row: r, col: c, size: this.rows[r].size, storedAt: t, paintedAt: -1, fromMessage };
    this.queueForBeam(pc, t);
    this.changed.emit();
  }

  private lineFeed(): void {
    if (this.cursorRow < VT.rows - 1) {
      this.cursorRow++;
      return;
    }
    // scroll: every row moves up one, and the beam now finds each row's characters one row higher
    this.rows.shift();
    this.rows.push(blankRow());
    for (const p of [...this.passes]) {
      for (const h of p.handles) this.sim.cancel(h);
      this.passes.splice(this.passes.indexOf(p), 1);
      for (const c of p.chars) c.row--;
      if (p.row === 0) {
        // scrolled off before the beam came round: it was in memory, never on the screen
        for (const c of p.chars) this.finishChar(c, this.sim.now);
        continue;
      }
      for (const c of p.chars) this.queueForBeam(c, this.sim.now);
    }
  }

  // --- the beam ----------------------------------------------------------------------------------------

  /** The field in which the beam next paints row `r`, after time t: this field if it has not reached the row yet. */
  private fieldFor(r: number, t: Time): number {
    const f = Math.floor(t / FIELD_TIME);
    const rowStart = f * FIELD_TIME + r * VT.scansPerRow * SCAN_TIME;
    return t < rowStart ? f : f + 1;
  }

  private queueForBeam(pc: PaintedChar, t: Time): void {
    const field = this.fieldFor(pc.row, t);
    const existing = this.passes.find((p) => p.row === pc.row && p.field === field);
    if (existing) {
      existing.chars.push(pc);
      return;
    }
    const pass: Pass = { row: pc.row, field, chars: [pc], handles: [] };
    const start = field * FIELD_TIME + pc.row * VT.scansPerRow * SCAN_TIME;
    for (let s = 0; s < VT.scansPerRow; s++) pass.handles.push(this.sim.at(start + s * SCAN_TIME, () => this.paintScan(pass, s), `the beam paints scan ${s} of row ${pc.row + 1}`));
    this.passes.push(pass);
  }

  /** One scan of a row with new characters: record their dots on the Wire lens and the Paper lens. */
  private paintScan(pass: Pass, s: number): void {
    const size = this.rows[pass.row]?.size ?? 'normal';
    const cell = size === 'normal' ? VT.cellDots : VT.cellDots * 2;
    const now = this.sim.now;
    const chars = [...pass.chars].sort((a, b) => a.col - b.col);
    for (const pc of chars) {
      const romRow = romRowForScan(s, size);
      const dots = scanLine(BENCH_ROM, [pc.code], s, size, { stretch: this.stretch });
      const t0 = now + pc.col * cell * DOT_TIME;
      // the dots of this cell, at their real times
      let prev = 0;
      dots.forEach((d, i) => {
        if (d !== prev) this.video.push(d, t0 + i * DOT_TIME);
        prev = d;
      });
      this.video.push(0, t0 + dots.length * DOT_TIME);
      this.video.mark(t0, t0 + dots.length * DOT_TIME, `scan ${s}`, 0);
      if (s === 0) this.video.mark(t0, t0 + VT.scansPerRow * SCAN_TIME, pc.ch, 1);
      const byte = romByte(BENCH_ROM, pc.code, romRow);
      this.paper.row({
        ch: pc.ch,
        code: `0x${pc.code.toString(16).toUpperCase().padStart(2, '0')}`,
        scan: s,
        rom: romRow,
        addr: `0x${romAddress(pc.code, romRow).toString(16).toUpperCase().padStart(3, '0')}`,
        byte: byte.toString(2).padStart(8, '0'),
        dots: dots.map((d) => (d ? '█' : '·')).join(''),
      });
    }
    if (s === VT.scansPerRow - 1) {
      this.passes.splice(this.passes.indexOf(pass), 1);
      for (const pc of chars) this.finishChar(pc, now + (pc.col + 1) * cell * DOT_TIME);
      this.changed.emit();
    }
  }

  private finishChar(pc: PaintedChar, t: Time): void {
    pc.paintedAt = t;
    this.painted.push(pc);
    if (this.painted.length > 4000) this.painted.splice(0, this.painted.length - 3000);
    if (pc.fromMessage) this.deliver(pc.ch, t);
  }

  private deliver(ch: string, _t: Time): void {
    this.courier.receive(ch);
    this.messagePainted += ch;
    this.courier.record('hold', 'machine', 'the terminal’s screen memory', 'character codes, 24 rows of 80');
    this.courier.record('decode', 'machine', 'the character ROM', this.messagePainted);
  }

  // --- reading the screen ------------------------------------------------------------------------------

  /** The whole screen as the beam paints it: 800 dots × 240 scans. */
  raster(): Bitmap {
    return rasterRomScreen(BENCH_ROM, this.rows, VT.columns, { stretch: this.stretch });
  }

  /** The text on a row of the screen. */
  rowText(r: number): string {
    const row = this.rows[r];
    const n = row.size === 'normal' ? VT.columns : VT.columns / 2;
    return String.fromCharCode(...row.codes.slice(0, n)).replace(/\s+$/, '');
  }

  /** Bits of a code as the line carries them, low-order first (for a readout). */
  static bits(code: number): string {
    return asciiBits(code).join('');
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}

function blankRow(): ScreenRow {
  return { codes: Array(VT.columns).fill(0x20), size: 'normal' };
}

function visible(code: number): string {
  if (code === 0x0d) return 'CR';
  if (code === 0x0a) return 'LF';
  if (code === 0x1b) return 'ESC';
  if (code === 0x20) return 'SP';
  return String.fromCharCode(code);
}

function sentSoFar(courier: Courier): string {
  const m = courier.message;
  if (!m) return '';
  const s = Array.from(m.text).slice(0, m.sent).join('');
  return s.length > 40 ? '…' + s.slice(-40) : s;
}
