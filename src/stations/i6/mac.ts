/**
 * v2 and v3 · the Macintosh (1984): a 512 × 342 screen whose every dot is a
 * bit in memory, and QuickDraw, the code that puts letters and shapes there.
 * A program asks for "this text, this font, this size, here"; QuickDraw finds
 * the font's pictures for that size (or, if it has none, the Font Manager
 * picks other pictures and QuickDraw stretches them) and BitBLTs each letter
 * from the font's strike into screen memory, ORed in, moving the pen on.
 *
 * The screen here is drawn the same way: the menu bar's words and the Size
 * menu are the 12-point face; the menu, when it opens, saves the bits under
 * it and puts them back when it closes; a full window scrolls by copying its
 * bits up. In v3 the document's text is filled from outlines at 72 dots an
 * inch instead (as Adobe Type Manager did on Macs from 1989: in 1985 the
 * screen still showed bitmaps, and only the printer used outlines).
 */
import type { Courier } from '../../contracts/thread';
import type { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { SequenceTrack, WireRecorder, WireTrack } from '../../core/wire';
import { bitblt, Bitmap, type Rect } from '../../parts/glyphs/bitmap';
import { benchBitmapFamily, bitmapGlyphPicture, charAdvance, chooseBitmapFont, drawBitmapChar, drawBitmapString, type FontChoice } from '../../parts/glyphs/bitmapfont';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { fillPath } from '../../parts/glyphs/raster';
import { MAC, MENU_SIZES, quickDrawTime } from './common';

export interface MacParagraph {
  text: string;
  size: number;
  /** How its letters were drawn: 'bitmap 12 pt', 'bitmap 24 pt ×2', 'outline'. */
  how: string;
  /** It is the shared message (or a copy of it). */
  message: boolean;
  /** Drawing it moves the shared message on (v2: the screen is where it is read). */
  courier: boolean;
  /** v3: it has gone to the printer (its message characters with it). */
  printed: boolean;
  /** Letters drawn so far. */
  drawn: number;
}

export interface MacCharDraw {
  ch: string;
  size: number;
  paragraph: number;
  t: Time;
  /** Where its dots went on the screen (at the time it was drawn). */
  dst: Rect;
  /** The picture copied (bitmaps), or filled (outlines), as it was drawn. */
  picture: Bitmap;
  /** Where the picture's top-left went (the pen and baseline place it). */
  at: { x: number; y: number };
  /** The pen and the baseline it was drawn at. */
  pen: { x: number; baseline: number };
  /** How far the pen moved on, dots. */
  advance: number;
  /** How long QuickDraw took to draw it, µs. */
  dur: Time;
  /** Bitmaps: the size of the pictures used, and the stretch (1 = its own pictures). */
  from: number;
  scale: number;
  mode: 'bitmap' | 'outline';
  /** Strike rectangle (bitmaps). */
  src?: Rect;
  fromMessage: boolean;
}

interface Pending {
  ch: string;
  paragraph: number;
}

export interface MacOptions {
  sim: Sim;
  courier: Courier;
  wire: WireRecorder;
  paper: PaperRecorder;
  changed: Emitter<void>;
  /** Draw the document from outlines (v3) instead of bitmap fonts (v2). */
  outlines: boolean;
}

const CONTENT: Rect = { x: MAC.window.x + 1, y: MAC.window.y + MAC.window.title + 1, w: MAC.window.w - 2, h: MAC.window.h - MAC.window.title - 2 };
const LEFT = CONTENT.x + MAC.margin;
const RIGHT = CONTENT.x + CONTENT.w - MAC.margin;
const BOTTOM = CONTENT.y + CONTENT.h - 2;
const SIZE_TITLE: Rect = { x: 118, y: 0, w: 34, h: MAC.menuBar };
const MENU: Rect = { x: 112, y: MAC.menuBar - 1, w: 76, h: MENU_SIZES.length * 16 + 4 };

export class Macintosh {
  readonly screen = new Bitmap(MAC.width, MAC.height);
  readonly family = benchBitmapFamily();
  readonly outlines: boolean;
  size = 12;
  menuOpen = false;
  readonly paragraphs: MacParagraph[] = [];
  readonly draws: MacCharDraw[] = [];
  /** The last letter drawn (for the magnified view and the Inside lens). */
  last: MacCharDraw | null = null;
  /** Dots scrolled off the top of the window so far. */
  scrolled = 0;
  private readonly queue: Pending[] = [];
  private timer: EventHandle | null = null;
  private penX = LEFT;
  private baseline = CONTENT.y;
  private lineDescent = 0;
  private underMenu: Bitmap | null = null;
  private readonly sim: Sim;
  private readonly courier: Courier;
  private readonly paper: PaperRecorder;
  private readonly changed: Emitter<void>;
  private readonly calls: SequenceTrack;
  private readonly writes: WireTrack;
  private receivedHere = '';

  constructor(o: MacOptions) {
    this.sim = o.sim;
    this.courier = o.courier;
    this.paper = o.paper;
    this.changed = o.changed;
    this.outlines = o.outlines;
    this.drawDesktop();
    // the Size menu starts pulled down, showing which sizes the font has pictures for
    this.openMenu();
    o.wire.span = 20_000;
    this.calls = o.wire.sequence({ id: 'quickdraw', label: 'The drawing code', lanes: ['The program', 'QuickDraw', 'Screen memory'] });
    this.writes = o.wire.track({ id: 'writes', label: 'Writing screen memory', kind: 'digital', high: 'writing', low: 'idle', color: '#6fd3ff' });
    if (!o.outlines)
      o.paper.define('QuickDraw drawing letters', [
        { key: 'ch', label: 'Letter', predict: false },
        { key: 'size', label: 'Size asked', hint: 'points: dots to the em on the 72-dpi screen' },
        { key: 'pictures', label: 'Pictures used', hint: 'the size the font has pictures for, chosen by the Font Manager' },
        { key: 'scale', label: 'Stretch', hint: '1 when the font has that size; otherwise QuickDraw stretches the pictures' },
        { key: 'strike', label: 'Strike x', hint: 'where the letter’s picture starts in the font’s strike' },
        { key: 'box', label: 'Picture', hint: 'width × height of the rectangle copied, in screen dots' },
        { key: 'pen', label: 'Pen x', hint: 'where the pen stood' },
        { key: 'dots', label: 'Dots set', hint: 'screen-memory dots this BitBLT turned on (ORed in)' },
        { key: 'next', label: 'Pen after', hint: 'pen x plus the letter’s width (scaled)' },
      ]);
  }

  /** Characters still to draw. */
  get pending(): number {
    return this.queue.length;
  }

  get busy(): boolean {
    return this.queue.length > 0 || this.timer !== null;
  }

  /** The Font Manager's choice for a size (bitmaps). */
  choice(size: number): FontChoice {
    return chooseBitmapFont(this.family, size);
  }

  /** Whether the font has its own pictures for a size. */
  hasPictures(size: number): boolean {
    return this.family.sizes.has(size);
  }

  setSize(size: number): void {
    this.size = size;
    if (this.menuOpen) this.closeMenu();
    this.changed.emit();
  }

  /** Set a paragraph of text at the current size: its letters are drawn one after another. */
  setText(text: string, opts: { message?: boolean; courier?: boolean } = {}): number {
    if (this.menuOpen) this.closeMenu();
    const idx = this.paragraphs.length;
    const how = this.outlines ? 'outline' : describeChoice(this.choice(this.size));
    this.paragraphs.push({ text, size: this.size, how, message: !!opts.message, courier: !!opts.courier, printed: false, drawn: 0 });
    for (const ch of text) this.queue.push({ ch, paragraph: idx });
    if (!this.timer) this.timer = this.sim.after(0, () => this.drawNext(), 'the program draws the next letter');
    this.changed.emit();
    return idx;
  }

  /** A click on the screen at (x, y) in screen dots: the Size menu. */
  click(x: number, y: number): number | null {
    if (inRect(SIZE_TITLE, x, y)) {
      if (this.menuOpen) this.closeMenu();
      else this.openMenu();
      this.changed.emit();
      return null;
    }
    if (this.menuOpen && inRect(MENU, x, y)) {
      const i = Math.floor((y - MENU.y - 2) / 16);
      const s = MENU_SIZES[Math.max(0, Math.min(MENU_SIZES.length - 1, i))];
      this.setSize(s);
      return s;
    }
    if (this.menuOpen) {
      this.closeMenu();
      this.changed.emit();
    }
    return null;
  }

  openMenu(): void {
    if (this.menuOpen) return;
    this.menuOpen = true;
    // save the bits under the menu, as the Menu Manager did, then draw the menu over them
    this.underMenu = this.screen.crop(MENU.x, MENU.y, MENU.w + 2, MENU.h + 2);
    this.drawMenu();
  }

  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    if (this.underMenu) bitblt(this.underMenu, 0, 0, this.underMenu.width, this.underMenu.height, this.screen, MENU.x, MENU.y, 'copy');
    this.underMenu = null;
    this.drawMenuBar();
  }

  /** Screen geometry for views and clicks. */
  static readonly geometry = { content: CONTENT, sizeTitle: SIZE_TITLE, menu: MENU };

  // --- drawing ---------------------------------------------------------------------------------------

  private lineHeight(size: number): { ascent: number; descent: number; height: number } {
    if (this.outlines) return { ascent: Math.ceil(size * 0.75), descent: Math.ceil(size * 0.22), height: Math.round(size * 1.2) };
    const c = this.choice(size);
    const a = Math.round(c.font.ascent * c.scale);
    const d = Math.round(c.font.descent * c.scale);
    return { ascent: a, descent: d, height: a + d + Math.round(c.font.leading * c.scale) };
  }

  private advance(ch: string, size: number): number {
    return this.outlines ? (outlineGlyph(BENCH_SANS, ch).advance * size) / 1000 : charAdvance(this.choice(size), ch);
  }

  private newLine(size: number): void {
    const lh = this.lineHeight(size);
    this.penX = LEFT;
    this.baseline = this.baseline === CONTENT.y ? CONTENT.y + 4 + lh.ascent : this.baseline + this.lineDescent + Math.max(1, lh.height - lh.descent);
    this.lineDescent = lh.descent;
    // a full window scrolls: QuickDraw copies its bits up (ScrollRect) and clears the bottom
    const over = this.baseline + lh.descent - BOTTOM;
    if (over > 0) {
      bitblt(this.screen, CONTENT.x, CONTENT.y + over, CONTENT.w, CONTENT.h - over, this.screen, CONTENT.x, CONTENT.y, 'copy');
      this.screen.fillRect(CONTENT.x, CONTENT.y + CONTENT.h - over, CONTENT.w, over, 0);
      this.baseline -= over;
      this.scrolled += over;
      for (const d of this.draws) {
        d.dst = { ...d.dst, y: d.dst.y - over };
        d.at = { x: d.at.x, y: d.at.y - over };
        d.pen = { x: d.pen.x, baseline: d.pen.baseline - over };
      }
    }
  }

  private drawNext(): void {
    this.timer = null;
    const item = this.queue.shift();
    if (!item) {
      this.changed.emit();
      return;
    }
    const para = this.paragraphs[item.paragraph];
    const size = para.size;
    // a paragraph starts on a new line; a word that will not fit goes to the next
    if (para.drawn === 0) this.newLine(size);
    if (item.ch === '\n') {
      this.newLine(size);
    } else {
      const startsWord = item.ch !== ' ' && (para.drawn === 0 || /\s/.test(Array.from(para.text)[para.drawn - 1] ?? ' '));
      if (startsWord) {
        const word = (Array.from(para.text).slice(para.drawn).join('').match(/^\S+/) ?? [item.ch])[0];
        let w = 0;
        for (const c of word) w += this.advance(c, size);
        if (this.penX + w > RIGHT && this.penX > LEFT) this.newLine(size);
      } else if (item.ch !== ' ' && this.penX + this.advance(item.ch, size) > RIGHT) this.newLine(size);
    }
    para.drawn++;
    let dt: Time = 20;
    // a newline, or a space where a line was broken, moves the pen but draws nothing
    const draws = item.ch !== '\n' && !(item.ch === ' ' && this.penX === LEFT && para.drawn > 1);
    // on the Macintosh's own screen (v2) the message is read where it is drawn; in v3 it goes on to the printer
    const carries = para.courier && !this.outlines;
    if (draws) dt = this.drawChar(item.ch, size, item.paragraph, carries);
    else if (carries) {
      this.courier.advance(1);
      this.deliver(item.ch);
    }
    this.timer = this.sim.after(dt, () => this.drawNext(), 'the program draws the next letter');
    this.changed.emit();
  }

  /** Draw one letter at the pen; returns how long it took. */
  private drawChar(ch: string, size: number, paragraph: number, fromMessage: boolean): Time {
    const t = this.sim.now;
    if (fromMessage) {
      this.courier.advance(1);
      this.courier.record('encode', 'machine', 'the program', 'character codes in the document');
    }
    let rec: MacCharDraw;
    let time: Time;
    if (this.outlines) {
      const g = outlineGlyph(BENCH_SANS, ch);
      const x = Math.round(this.penX);
      const pic = new Bitmap(Math.ceil(size * 1.4) + 4, Math.ceil(size * 1.4) + 4);
      const oy = Math.ceil(size * 1.05) + 2;
      const n = fillPath(pic, g.path, { matrix: glyphMatrix(BENCH_SANS, size, 2, oy) });
      bitblt(pic, 0, 0, pic.width, pic.height, this.screen, x - 2, this.baseline - oy, 'or');
      rec = { ch, size, paragraph, t, dst: { x: x - 2, y: this.baseline - oy, w: pic.width, h: pic.height }, picture: pic, at: { x: x - 2, y: this.baseline - oy }, pen: { x, baseline: this.baseline }, advance: (g.advance * size) / 1000, from: size, scale: 1, mode: 'outline', fromMessage, dur: 0 };
      this.penX += (g.advance * size) / 1000;
      time = quickDrawTime(n, true);
    } else {
      const choice = this.choice(size);
      const d = drawBitmapChar(this.screen, choice, ch, Math.round(this.penX), this.baseline, 'or');
      const pic = bitmapGlyphPicture(choice, ch).picture;
      rec = { ch, size, paragraph, t, dst: d.dst, picture: pic, at: { x: d.dst.x, y: d.dst.y }, pen: { x: d.penX, baseline: this.baseline }, advance: d.advance, from: choice.font.size, scale: choice.scale, mode: 'bitmap', src: d.src, fromMessage, dur: 0 };
      this.paper.row({
        ch,
        size,
        pictures: `${choice.font.size} pt`,
        scale: choice.scale === 1 ? '1' : `×${+choice.scale.toFixed(3)}`,
        strike: d.src.x,
        box: `${d.dst.w} × ${d.dst.h}`,
        pen: d.penX,
        dots: d.changed,
        next: d.penX + d.advance,
      });
      this.penX += d.advance;
      time = quickDrawTime(d.dst.w * d.dst.h, choice.scale !== 1);
    }
    rec.dur = time;
    this.draws.push(rec);
    if (this.draws.length > 3000) this.draws.splice(0, this.draws.length - 2000);
    this.last = rec;
    this.calls.send({ t0: t, t1: t + time * 0.1, from: 'The program', to: 'QuickDraw', label: `DrawChar('${ch}') ${size} pt` });
    this.calls.send({ t0: t + time * 0.1, t1: t + time, from: 'QuickDraw', to: 'Screen memory', label: rec.mode === 'bitmap' ? `BitBLT ${rec.dst.w}×${rec.dst.h}${rec.scale !== 1 ? ` stretched ×${+rec.scale.toFixed(2)}` : ''}, OR` : `fill outline, ${rec.dst.w}×${rec.dst.h}` });
    this.writes.push(true, t + time * 0.1);
    this.writes.push(false, t + time);
    this.writes.mark(t + time * 0.1, t + time, ch, 1);
    if (fromMessage) this.sim.at(t + time, () => this.deliver(ch), 'the letter is on the screen');
    return time;
  }

  private deliver(ch: string): void {
    this.courier.receive(ch);
    this.receivedHere += ch;
    this.courier.record('hold', 'machine', 'the Macintosh’s screen memory', '21,888 bytes: one bit a dot, 512 × 342');
    this.courier.record('decode', 'machine', this.outlines ? 'the outline font, filled at 72 dots an inch' : 'QuickDraw, from the bitmap font', this.receivedHere);
  }

  // --- the screen's furniture ---------------------------------------------------------------------------

  private drawDesktop(): void {
    const s = this.screen;
    // the desktop's grey: every other dot
    for (let y = MAC.menuBar; y < s.height; y++) for (let x = (y & 1); x < s.width; x += 2) s.set(x, y, 1);
    this.drawMenuBar();
    // the window: a frame, a title bar with its lines, a close box, and a white inside
    const w = MAC.window;
    s.fillRect(w.x - 1, w.y - 1, w.w + 3, w.h + 3, 1);
    s.fillRect(w.x, w.y, w.w, w.h, 0);
    s.fillRect(w.x + 1, w.y + w.title, w.w - 2, 1, 1);
    for (let k = 0; k < 6; k++) s.fillRect(w.x + 2, w.y + 3 + k * 2, w.w - 4, 1, 1);
    const title = ' Message ';
    const c12 = chooseBitmapFont(this.family, 12);
    let tw = 0;
    for (const ch of title) tw += charAdvance(c12, ch);
    const tx = w.x + Math.round((w.w - tw) / 2);
    s.fillRect(tx - 2, w.y + 1, tw + 4, w.title - 2, 0);
    drawBitmapString(s, c12, title, tx, w.y + 13, 'or');
    s.fillRect(w.x + 8, w.y + 3, 11, 11, 0);
    s.fillRect(w.x + 9, w.y + 4, 9, 1, 1);
    s.fillRect(w.x + 9, w.y + 12, 9, 1, 1);
    s.fillRect(w.x + 9, w.y + 4, 1, 9, 1);
    s.fillRect(w.x + 17, w.y + 4, 1, 9, 1);
  }

  private drawMenuBar(): void {
    const s = this.screen;
    s.fillRect(0, 0, s.width, MAC.menuBar - 1, 0);
    s.fillRect(0, MAC.menuBar - 1, s.width, 1, 1);
    const c12 = chooseBitmapFont(this.family, 12);
    // an apple-shaped mark is Apple's: the bench puts a plain star there
    drawBitmapString(s, c12, '*', 12, 14, 'or');
    const titles: [string, number][] = [
      ['File', 30],
      ['Edit', 64],
      ['Font', 98],
      ['Size', SIZE_TITLE.x + 4],
    ];
    for (const [t, x] of titles) drawBitmapString(s, c12, t, x, 14, 'or');
    if (this.menuOpen) {
      // the open menu's title is shown inverted
      bitblt(invertRect(SIZE_TITLE), 0, 0, SIZE_TITLE.w, SIZE_TITLE.h - 1, s, SIZE_TITLE.x, 0, 'xor');
    }
  }

  private drawMenu(): void {
    const s = this.screen;
    this.drawMenuBar();
    s.fillRect(MENU.x, MENU.y, MENU.w, MENU.h, 1);
    s.fillRect(MENU.x + 1, MENU.y + 1, MENU.w - 2, MENU.h - 2, 0);
    // a drop shadow on the right and bottom
    s.fillRect(MENU.x + MENU.w, MENU.y + 2, 1, MENU.h, 1);
    s.fillRect(MENU.x + 2, MENU.y + MENU.h, MENU.w, 1, 1);
    const c12 = chooseBitmapFont(this.family, 12);
    MENU_SIZES.forEach((sz, i) => {
      const y = MENU.y + 2 + i * 16 + 12;
      // sizes the font has pictures for are shown outlined, as on the Mac's menus
      drawBitmapString(s, c12, `${sz} Point`, MENU.x + 16, y, 'or', this.family.sizes.has(sz) ? 'outline' : 'plain');
      if (sz === this.size) {
        // a check mark
        for (let k = 0; k < 4; k++) s.set(MENU.x + 4 + k, y - 4 + k, 1);
        for (let k = 0; k < 7; k++) s.set(MENU.x + 7 + k, y - 1 - k, 1);
      }
    });
  }

  dispose(): void {
    this.sim.cancel(this.timer);
    this.timer = null;
  }
}

function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

function invertRect(r: Rect): Bitmap {
  const b = new Bitmap(r.w, r.h);
  b.clear(1);
  return b;
}

export function describeChoice(c: FontChoice): string {
  return c.scale === 1 ? `its own ${c.font.size}-point pictures` : `the ${c.font.size}-point pictures ×${+c.scale.toFixed(3)} (${c.how})`;
}
