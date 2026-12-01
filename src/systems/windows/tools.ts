/**
 * What goes inside the windows: the parts of SunView's tools that the
 * window shows and the person works, here in the window system; the rest
 * (reading a mailbox, running a shell) is done by the tool's Unix process,
 * which talks to its window through the window's device (session.ts).
 *
 *  - TtyWindow: a terminal in a window (shelltool's): a SunTerm drawing into
 *    the window's picture; what is typed is kept for the process to read.
 *  - MailWindow: the mail tool's face (the bench's own design, not
 *    SunView's): the letters' header lines, a row of buttons, a status line,
 *    and the letter being read, or a letter being written.
 */
import { Emitter } from '../../core/emitter';
import type { Rect } from '../../parts/glyphs/bitmap';
import { BORDER, type Desktop, TITLE_H, type Win, type WindowContent } from './desktop';
import { fixedRops, glyphArea, screenFont, type FixedFont } from './fonts';
import { inRect, PIX_CLR, PIX_DST, PIX_NOT, PIX_SET, PIX_SRC, type RasterQueue } from './raster';
import { SunTerm } from './term';

/** Dots between a window's frame and its text. */
export const MARGIN = 4;

/** The window's outside size for a terminal of `cols` × `rows` in a face. */
export function ttyWindowSize(cols: number, rows: number, f: FixedFont = screenFont()): { w: number; h: number } {
  return { w: cols * f.cellW + 2 * MARGIN + 2 * BORDER, h: rows * f.cellH + 2 * MARGIN + TITLE_H + 1 + BORDER };
}

/** Something a window has for its process: typed bytes, and events. */
export class WindowInput {
  /** Bytes typed, not yet read. */
  bytes = '';
  /** Events (buttons, choices), not yet taken. */
  readonly events: Record<string, unknown>[] = [];
  /** The window has gone: reads find the end. */
  closed = false;
  /** Something came: the kernel wakes whoever waits. */
  readonly arrived = new Emitter<void>();

  type(code: number): void {
    this.bytes += String.fromCharCode(code & 0xff);
    this.arrived.emit();
  }

  post(e: Record<string, unknown>): void {
    this.events.push(e);
    this.arrived.emit();
  }

  close(): void {
    this.closed = true;
    this.arrived.emit();
  }
}

// ---- a terminal in a window --------------------------------------------------------------------------------------------------------

export class TtyWindow implements WindowContent {
  readonly term: SunTerm;
  readonly input = new WindowInput();
  win!: Win;

  constructor(
    readonly desk: Desktop,
    o: { title: string; x: number; y: number; cols: number; rows: number; now?: boolean },
  ) {
    const f = screenFont();
    const size = ttyWindowSize(o.cols, o.rows, f);
    this.win = desk.open({ title: o.title, rect: { x: o.x, y: o.y, w: size.w, h: size.h }, kind: 'tty', handler: this, now: o.now });
    const w = this.win;
    this.term = new SunTerm(desk.queue, f, o.rows, o.cols, {
      bitmap: w.picture,
      x: w.content.x + MARGIN,
      y: w.content.y + MARGIN,
      name: w.pictureName,
      changed: (r, purpose) => desk.show(w, r, purpose === 'scroll' ? 'scroll' : 'show'),
    });
    this.term.cursorOn = w.focused;
  }

  key(code: number): void {
    this.input.type(code);
  }

  focus(on: boolean): void {
    // (the desktop may give a new window the keyboard before its terminal is made)
    if (this.term) this.term.setCursor(on);
  }

  closed(): void {
    this.input.close();
  }

  /** What the process writes: the terminal acts on it. */
  output(data: string): void {
    this.term.write(data);
  }
}

// ---- the mail tool's window ----------------------------------------------------------------------------------------------------------

export interface MailView {
  /** One line per letter. */
  headers: string[];
  /** The letter shown (an index into headers), or -1. */
  current: number;
  /** Its text (headers and body). */
  letter: string;
  status: string;
  mode: 'read' | 'write';
  /** What a new letter starts as ('To: friend\n\n'). */
  draft?: string;
}

interface Button {
  name: string;
  label: string;
  rect: Rect;
}

/** The buttons, by mode (the bench's words). */
const READ_BUTTONS: [string, string][] = [
  ['next', 'Next'],
  ['back', 'Back'],
  ['delete', 'Delete'],
  ['write', 'Write'],
  ['reply', 'Reply'],
  ['check', 'Check'],
];
const WRITE_BUTTONS: [string, string][] = [
  ['send', 'Send'],
  ['cancel', 'Cancel'],
];

export class MailWindow implements WindowContent {
  readonly input = new WindowInput();
  win!: Win;
  readonly font = screenFont();
  view: MailView = { headers: [], current: -1, letter: '', status: '', mode: 'read' };
  /** The letter being written, as typed. */
  draft = '';
  /** A letter was put on the screen (its text), and the draft changed (for the message's courier). */
  readonly shown = new Emitter<{ index: number; text: string }>();
  readonly typed = new Emitter<string>();
  readonly cols: number;
  readonly listRows: number;
  readonly textRows: number;
  private buttons: Button[] = [];
  private pressed: Button | null = null;
  private readonly layout: { list: Rect; bar: Rect; status: Rect; text: Rect };

  constructor(
    readonly desk: Desktop,
    o: { title: string; x: number; y: number; w: number; h: number; now?: boolean },
  ) {
    const f = this.font;
    this.win = desk.open({ title: o.title, rect: { x: o.x, y: o.y, w: o.w, h: o.h }, kind: 'mail', handler: this, now: o.now });
    const c = this.win.content;
    this.cols = Math.floor((c.w - 2 * MARGIN) / f.cellW);
    this.listRows = 7;
    const list: Rect = { x: c.x + MARGIN, y: c.y + MARGIN, w: this.cols * f.cellW, h: this.listRows * f.cellH };
    const bar: Rect = { x: c.x, y: list.y + list.h + 6, w: c.w, h: 22 };
    const status: Rect = { x: c.x + MARGIN, y: bar.y + bar.h + 4, w: this.cols * f.cellW, h: f.cellH };
    const textTop = status.y + status.h + 8;
    this.textRows = Math.max(4, Math.floor((c.y + c.h - MARGIN - textTop) / f.cellH));
    const text: Rect = { x: c.x + MARGIN, y: textTop, w: this.cols * f.cellW, h: this.textRows * f.cellH };
    this.layout = { list, bar, status, text };
    this.drawAll();
  }

  get queue(): RasterQueue {
    return this.desk.queue;
  }

  // ---- what the process sets -------------------------------------------------------------------------------------------------
  /** The process shows its state (the bench's stand-in for the tool's calls into its panels and text). */
  set(v: Partial<MailView>): void {
    const wasMode = this.view.mode;
    const wasLetter = this.view.letter;
    const wasCurrent = this.view.current;
    this.view = { ...this.view, ...v };
    if (v.mode === 'write' && wasMode !== 'write') this.draft = v.draft ?? '';
    this.drawAll();
    if (this.view.mode === 'read' && this.view.current >= 0 && (this.view.letter !== wasLetter || this.view.current !== wasCurrent)) this.shown.emit({ index: this.view.current, text: this.view.letter });
  }

  // ---- input ------------------------------------------------------------------------------------------------------------------
  key(code: number): void {
    if (this.view.mode !== 'write') return;
    if (code === 0x08 || code === 0x7f) this.draft = this.draft.slice(0, -1);
    else if (code === 0x0d || code === 0x0a) this.draft += '\n';
    else if (code === 0x09) this.draft += '\t';
    else if (code >= 0x20 && code < 0x7f) this.draft += String.fromCharCode(code);
    else return;
    this.typed.emit(this.draft);
    this.drawText();
  }

  pointer(e: { x: number; y: number; button: number; down: boolean; moved?: boolean }): void {
    if (e.button !== 0) return;
    // the window's own dots (the desktop gives content coordinates)
    const x = e.x + this.win.content.x;
    const y = e.y + this.win.content.y;
    if (e.down && !e.moved) {
      const b = this.buttons.find((k) => inRect(k.rect, x, y));
      if (b) {
        this.pressed = b;
        this.invert(b.rect);
        return;
      }
      const l = this.layout.list;
      if (this.view.mode === 'read' && inRect(l, x, y)) {
        const row = Math.floor((y - l.y) / this.font.cellH);
        const index = this.firstListed() + row;
        if (index < this.view.headers.length) this.input.post({ kind: 'select', index });
      }
      return;
    }
    if (!e.down && this.pressed) {
      const b = this.pressed;
      this.pressed = null;
      this.invert(b.rect);
      if (inRect(b.rect, x, y)) this.click(b.name);
    }
  }

  /** A button's place on the screen (for a hand to point at), or null if it isn't showing. */
  buttonAt(name: string): Rect | null {
    const b = this.buttons.find((k) => k.name === name);
    return b ? { x: this.win.rect.x + b.rect.x, y: this.win.rect.y + b.rect.y, w: b.rect.w, h: b.rect.h } : null;
  }

  /** Where the letter (or the one being written) is on the screen. */
  textAt(): Rect {
    const t = this.layout.text;
    return { x: this.win.rect.x + t.x, y: this.win.rect.y + t.y, w: t.w, h: t.h };
  }

  /** The buttons showing now, by name. */
  get buttonNames(): string[] {
    return this.buttons.map((b) => b.name);
  }

  /** A button pressed (by the pointer, or by the bench's own controls). */
  click(name: string): void {
    if (name === 'send') this.input.post({ kind: 'button', name, draft: this.draft });
    else this.input.post({ kind: 'button', name });
  }

  closed(): void {
    this.input.close();
  }

  // ---- drawing ------------------------------------------------------------------------------------------------------------------
  private firstListed(): number {
    const n = this.view.headers.length;
    const cur = Math.max(0, this.view.current);
    return Math.max(0, Math.min(n - this.listRows, cur - Math.floor(this.listRows / 2)));
  }

  private textRun(text: string, x: number, y: number, reverse = false): void {
    const f = this.font;
    const s = text.length > this.cols ? text.slice(0, this.cols) : text;
    if (!s.length) return;
    const glyphs = fixedRops(f, s, x, y);
    this.queue.text({ op: reverse ? PIX_NOT(PIX_SRC) : PIX_SRC, dest: this.win.picture, font: f.strike, glyphs, area: glyphArea(glyphs), label: `the mail tool’s text "${s.slice(0, 30)}"`, to: this.win.pictureName });
  }

  private clear(r: Rect, set = false): void {
    this.queue.rop({ op: set ? PIX_SET : PIX_CLR, dest: this.win.picture, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'clear', label: 'the mail tool clears a part', from: 'none', to: this.win.pictureName });
  }

  private invert(r: Rect): void {
    this.queue.rop({ op: PIX_NOT(PIX_DST), dest: this.win.picture, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'invert', label: 'a button pressed', from: 'none', to: this.win.pictureName });
    this.desk.show(this.win, r);
  }

  private drawAll(): void {
    this.drawList();
    this.drawBar();
    this.drawStatus();
    this.drawText();
  }

  private drawList(): void {
    const f = this.font;
    const l = this.layout.list;
    this.clear(l);
    const first = this.firstListed();
    for (let r = 0; r < this.listRows; r++) {
      const i = first + r;
      const h = this.view.headers[i];
      if (h === undefined) break;
      const cur = i === this.view.current && this.view.mode === 'read';
      const line = `${cur ? '>' : ' '}${String(i + 1).padStart(3)} ${h}`;
      this.textRun(line.padEnd(this.cols), l.x, l.y + r * f.cellH, cur);
    }
    if (!this.view.headers.length) this.textRun('No mail.', l.x, l.y);
    this.desk.show(this.win, l);
  }

  private drawBar(): void {
    const f = this.font;
    const bar = this.layout.bar;
    this.clear(bar);
    // a rule above and below the buttons
    this.clear({ x: bar.x, y: bar.y, w: bar.w, h: 1 }, true);
    this.clear({ x: bar.x, y: bar.y + bar.h - 1, w: bar.w, h: 1 }, true);
    const set = this.view.mode === 'write' ? WRITE_BUTTONS : READ_BUTTONS;
    let x = bar.x + MARGIN;
    this.buttons = [];
    for (const [name, label] of set) {
      const w = label.length * f.cellW + 12;
      const r = { x, y: bar.y + 3, w, h: bar.h - 6 };
      // a box: its outline, then the label
      this.clear(r, true);
      this.clear({ x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 });
      this.textRun(label, r.x + 6, r.y + Math.floor((r.h - f.cellH) / 2));
      this.buttons.push({ name, label, rect: r });
      x += w + 6;
    }
    this.desk.show(this.win, bar);
  }

  private drawStatus(): void {
    const s = this.layout.status;
    this.clear(s);
    this.textRun(this.view.status, s.x, s.y);
    this.desk.show(this.win, s);
  }

  /** The letter being read, or the one being written (lines wrapped at the width). */
  private drawText(): void {
    const f = this.font;
    const t = this.layout.text;
    this.clear(t);
    const writing = this.view.mode === 'write';
    const source = writing ? this.draft : this.view.letter;
    const lines = wrapLines(source, this.cols);
    // writing: keep the end in view (and a caret after it)
    const from = writing ? Math.max(0, lines.length - this.textRows) : 0;
    for (let r = 0; r < this.textRows && from + r < lines.length; r++) this.textRun(lines[from + r], t.x, t.y + r * f.cellH);
    if (writing) {
      const last = lines.length ? lines[lines.length - 1] : '';
      const row = Math.min(this.textRows - 1, lines.length - 1 - from);
      const caret = { x: t.x + Math.min(this.cols - 1, last.length) * f.cellW, y: t.y + Math.max(0, row) * f.cellH, w: 2, h: f.cellH };
      this.clear(caret, true);
    }
    this.desk.show(this.win, t);
  }
}

/** A text's lines, each cut to `cols` columns (tabs as spaces to the next eighth column). */
export function wrapLines(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const ch of raw) {
      if (ch === '\t') line += ' '.repeat(8 - (line.length % 8));
      else line += ch;
    }
    if (!line.length) out.push('');
    while (line.length) {
      out.push(line.slice(0, cols));
      line = line.slice(cols);
    }
  }
  if (out.length && out[out.length - 1] === '') out.pop();
  return out;
}
