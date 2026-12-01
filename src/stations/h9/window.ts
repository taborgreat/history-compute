/**
 * The graphical browser's window on your friend's workstation (v2, 1993):
 * a 1-bit bitmap, as a monochrome workstation's screen memory held it, with
 * the page drawn into it by the glyphs part's fonts (bitmap fonts, the way
 * X servers kept them: the 12-point pictures drawn by hand, the larger sizes
 * filled once from the bench's outline letters).
 *
 * The window is the bench's own design (not NCSA Mosaic's): a title bar
 * with the page's title, Back, Home and Reload, the address field, the
 * page, and a status line. Links are underlined; pictures are drawn where
 * their <IMG> stands, a framed box until they have come.
 *
 * The browser program (browser.ts) runs on the workstation's Unix as a
 * process and draws here directly, as a program on a workstation drew into
 * its frame buffer; clicks and typing come back to it as events.
 */
import { Emitter } from '../../core/emitter';
import { BENCH_SANS, benchBitmapFamily, bitmapFontFromOutlines, bitmapStringWidth, Bitmap, bitblt, drawBitmapString, type BitmapFont, type FontChoice } from '../../parts/glyphs';
import { pageText, type HtmlBlock, type HtmlDoc, type HtmlInline } from '../../systems/unix/net';

export const WIN_W = 640;
export const WIN_H = 480;
const TITLE_H = 20;
const BAR_Y = 21;
const BAR_H = 26;
const PAGE_Y = 49;
const STATUS_H = 22;
const PAGE_H = WIN_H - PAGE_Y - STATUS_H - 2;
const MARGIN = 14;

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i));
const fonts = new Map<number, FontChoice>();
/** The font for a size: 12 point drawn by hand, the others filled from the outlines once. */
export function fontOf(size: number): FontChoice {
  let f = fonts.get(size);
  if (!f) {
    const fam = benchBitmapFamily();
    const font: BitmapFont = fam.sizes.get(size) ?? bitmapFontFromOutlines(BENCH_SANS, 'Bench', size, PRINTABLE);
    f = { font, requested: size, scale: 1, how: 'exact' };
    fonts.set(size, f);
  }
  return f;
}

/** Each kind of block: its font size, whether bold, space above, and indent. */
const BLOCK: Record<string, { size: number; bold: boolean; above: number; indent: number }> = {
  h1: { size: 24, bold: true, above: 10, indent: 0 },
  h2: { size: 18, bold: true, above: 10, indent: 0 },
  h3: { size: 14, bold: true, above: 8, indent: 0 },
  h4: { size: 12, bold: true, above: 8, indent: 0 },
  h5: { size: 12, bold: true, above: 6, indent: 0 },
  h6: { size: 12, bold: true, above: 6, indent: 0 },
  p: { size: 12, bold: false, above: 8, indent: 0 },
  li: { size: 12, bold: false, above: 3, indent: 22 },
  dt: { size: 12, bold: true, above: 4, indent: 0 },
  dd: { size: 12, bold: false, above: 2, indent: 30 },
  address: { size: 12, bold: false, above: 10, indent: 0 },
  pre: { size: 12, bold: false, above: 8, indent: 0 },
  hr: { size: 12, bold: false, above: 8, indent: 0 },
};

/** Something drawn on the page, in page coordinates (y down from the page's top). */
type Op =
  | { k: 'text'; x: number; baseline: number; text: string; font: FontChoice; bold: boolean; link: number | null; width: number }
  | { k: 'img'; x: number; y: number; w: number; h: number; src: string; link: number | null }
  | { k: 'rule'; x: number; y: number; w: number }
  | { k: 'bullet'; x: number; y: number; n?: number; font: FontChoice; baseline: number };

export interface LinkBox {
  link: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type WinEvent = { kind: 'follow'; link: number } | { kind: 'open'; url: string } | { kind: 'back' } | { kind: 'home' } | { kind: 'reload' };

/** Lay a page out at a width: where every word, picture and rule goes. */
export function layoutPage(doc: HtmlDoc, width: number, imageSize: (src: string) => { w: number; h: number }): { ops: Op[]; height: number; links: LinkBox[] } {
  const ops: Op[] = [];
  const links: LinkBox[] = [];
  let y = 0;
  for (const b of doc.blocks) {
    const s = BLOCK[b.kind] ?? BLOCK.p;
    const font = fontOf(s.size);
    const lineH = font.font.ascent + font.font.descent + font.font.leading;
    y += s.above;
    if (b.kind === 'hr') {
      ops.push({ k: 'rule', x: MARGIN, y: y + 2, w: width - 2 * MARGIN });
      y += 8;
      continue;
    }
    const left = MARGIN + s.indent + 18 * Math.max(0, b.depth - (b.kind === 'li' ? 1 : 0));
    const right = width - MARGIN;
    // the words (and pictures), each with its link
    const items = itemsOf(b, b.kind === 'pre');
    let line: { item: Item; w: number; h: number; asc: number }[] = [];
    let x = left;
    let firstLine = true;
    const flush = () => {
      const asc = Math.max(font.font.ascent, ...line.map((l) => l.asc));
      const desc = Math.max(font.font.descent + font.font.leading, ...line.map((l) => l.h - l.asc));
      const baseline = y + asc;
      if (firstLine && b.kind === 'li') ops.push({ k: 'bullet', x: left - 13, y: baseline - Math.round(font.font.ascent / 2), n: b.ordinal, font, baseline });
      let lx = left;
      for (const l of line) {
        const it = l.item;
        if (it.img) {
          ops.push({ k: 'img', x: lx, y: baseline - l.h, w: l.w, h: l.h, src: it.img, link: it.link });
          if (it.link !== null) links.push({ link: it.link, x: lx, y: baseline - l.h, w: l.w, h: l.h });
        } else if (it.text) {
          const f = it.fixed ? fontOf(12) : font;
          ops.push({ k: 'text', x: lx, baseline, text: it.text, font: f, bold: s.bold || it.bold, link: it.link, width: l.w });
          if (it.link !== null) links.push({ link: it.link, x: lx, y: baseline - f.font.ascent, w: l.w, h: f.font.ascent + f.font.descent + 2 });
        }
        lx += l.w;
      }
      y = baseline + desc;
      line = [];
      x = left;
      firstLine = false;
    };
    for (const it of items) {
      if (it.br) {
        flush();
        continue;
      }
      let w: number;
      let h = lineH;
      let asc = font.font.ascent;
      if (it.img) {
        const sz = imageSize(it.img);
        w = sz.w + 4;
        h = sz.h;
        asc = sz.h;
      } else w = bitmapStringWidth(it.fixed ? fontOf(12) : font, it.text) + (s.bold || it.bold ? 1 : 0);
      if (x + w > right && line.length && !(it.text === ' ')) flush();
      if (it.text === ' ' && !line.length) continue;
      line.push({ item: it, w, h, asc });
      x += w;
    }
    if (line.length) flush();
    else if (firstLine) y += lineH;
  }
  return { ops, height: y + MARGIN, links };
}

interface Item {
  text: string;
  img?: string;
  link: number | null;
  bold: boolean;
  fixed: boolean;
  br?: boolean;
}

/** A block's inlines as words and spaces (a word is never split; a space may end a line). */
function itemsOf(b: HtmlBlock, pre: boolean): Item[] {
  const out: Item[] = [];
  for (const r of b.inlines as HtmlInline[]) {
    if (r.kind === 'img') {
      out.push({ text: '', img: r.src, link: r.link, bold: false, fixed: false });
      continue;
    }
    const bold = r.style === 'bold';
    const fixed = r.style === 'fixed' || pre;
    const parts = r.text.split(/(\n| )/);
    for (const p of parts) {
      if (!p) continue;
      if (p === '\n') out.push({ text: '', br: true, link: null, bold, fixed });
      else out.push({ text: p, link: r.link, bold, fixed });
    }
  }
  return out;
}

export class BrowserWindow {
  readonly bitmap = new Bitmap(WIN_W, WIN_H);
  /** Bumped on every change, for the view to repaint. */
  version = 0;
  readonly changed = new Emitter<void>();
  /** What the window shows. */
  url = '';
  title = '';
  status = '';
  busy = false;
  doc: HtmlDoc | null = null;
  /** The pictures that have come, by their SRC. */
  readonly images = new Map<string, Bitmap>();
  /** The address field as typed (while typing), or null when it shows the page's own address. */
  typing: string | null = null;
  links: LinkBox[] = [];
  /** Text drawn on the page, in order (for tests and the courier: what the friend can read). */
  shownText = '';
  /** Pages shown since the window opened. */
  shows = 0;
  private ops: Op[] = [];
  private readonly queue: WinEvent[] = [];
  /** The browser process sleeps here waiting for an event. */
  readonly chan = {};
  /** Wake the process (set by the model: the kernel's wakeup on `chan`). */
  wake: () => void = () => {};
  /** Every page drawn (for the model: the message decoded). */
  readonly shown = new Emitter<{ url: string; doc: HtmlDoc; text: string }>();

  constructor() {
    this.draw();
  }

  // ---- the program's side --------------------------------------------------------------------------------------------------------
  /** A page is on its way. */
  loading(url: string): void {
    this.url = url;
    this.typing = null;
    this.busy = true;
    this.draw();
  }

  setStatus(text: string): void {
    this.status = text;
    this.draw();
  }

  /** Draw a page (its pictures as frames until they come). */
  show(url: string, doc: HtmlDoc): void {
    this.url = url;
    this.doc = doc;
    this.title = doc.title || url;
    this.images.clear();
    this.relayout();
    this.shows++;
    this.shown.emit({ url, doc, text: this.shownText });
  }

  /** A picture has come: draw it in its place. */
  setImage(src: string, b: Bitmap): void {
    this.images.set(src, b);
    this.relayout();
  }

  done(): void {
    this.busy = false;
    this.draw();
  }

  /** The next event, or null (the program then sleeps on `chan`). */
  take(): WinEvent | null {
    return this.queue.shift() ?? null;
  }

  // ---- the person's side -------------------------------------------------------------------------------------------------------------
  post(e: WinEvent): void {
    this.queue.push(e);
    this.wake();
  }

  /** A click at a dot of the window: a button, the address field, or a link on the page. */
  click(x: number, y: number): WinEvent | 'field' | null {
    if (y >= BAR_Y && y < BAR_Y + BAR_H) {
      for (const b of this.buttons()) {
        if (x >= b.x && x < b.x + b.w) {
          if (b.id === 'field') {
            this.typing = this.typing ?? '';
            this.draw();
            return 'field';
          }
          const e = { kind: b.id } as WinEvent;
          this.post(e);
          return e;
        }
      }
      return null;
    }
    if (y >= PAGE_Y && y < PAGE_Y + PAGE_H) {
      const py = y - PAGE_Y;
      const hit = this.links.find((l) => x >= l.x && x < l.x + l.w && py >= l.y && py < l.y + l.h);
      if (hit) {
        const e: WinEvent = { kind: 'follow', link: hit.link };
        this.post(e);
        return e;
      }
    }
    return null;
  }

  /** Typing into the address field: printable characters, BACKSPACE, RETURN to go. */
  key(ch: string): void {
    if (this.typing === null) this.typing = '';
    if (ch === '\b') this.typing = this.typing.slice(0, -1);
    else if (ch === '\r' || ch === '\n') {
      const url = this.typing.trim();
      this.typing = null;
      if (url) this.post({ kind: 'open', url });
    } else if (ch >= ' ' && ch <= '~') this.typing += ch;
    this.draw();
  }

  // ---- drawing ------------------------------------------------------------------------------------------------------------------------
  private buttons(): { id: 'back' | 'home' | 'reload' | 'field'; label: string; x: number; w: number }[] {
    const f = fontOf(12);
    let x = 6;
    const out: { id: 'back' | 'home' | 'reload' | 'field'; label: string; x: number; w: number }[] = [];
    for (const [id, label] of [
      ['back', 'Back'],
      ['home', 'Home'],
      ['reload', 'Reload'],
    ] as const) {
      const w = bitmapStringWidth(f, label) + 14;
      out.push({ id, label, x, w });
      x += w + 6;
    }
    out.push({ id: 'field', label: '', x: x + 34, w: WIN_W - x - 40 });
    return out;
  }

  private relayout(): void {
    if (!this.doc) return;
    const sizeOf = (src: string) => {
      const b = this.images.get(src);
      return b ? { w: b.width, h: b.height } : { w: 32, h: 32 };
    };
    const l = layoutPage(this.doc, WIN_W - 4, sizeOf);
    this.ops = l.ops;
    this.links = l.links;
    this.shownText = pageText(this.doc);
    this.draw();
  }

  /** Repaint the whole window into the bitmap. */
  draw(): void {
    const b = this.bitmap;
    b.clear(0);
    const f12 = fontOf(12);
    // the title bar: black, the title in white
    b.fillRect(0, 0, WIN_W, TITLE_H, 1);
    const title = this.title ? `${this.title}` : 'Browser';
    drawBitmapString(b, f12, title, Math.max(6, Math.round((WIN_W - bitmapStringWidth(f12, title)) / 2)), 15, 'bic');
    // the buttons and the address field
    for (const btn of this.buttons()) {
      frameRect(b, btn.x, BAR_Y + 3, btn.w, BAR_H - 6);
      if (btn.id === 'field') {
        drawBitmapString(b, f12, 'URL:', btn.x - 32, BAR_Y + 17, 'or');
        const text = this.typing !== null ? `${this.typing}_` : this.url;
        drawBitmapString(b, f12, fit(f12, text, btn.w - 10), btn.x + 5, BAR_Y + 17, 'or');
        if (this.typing !== null) frameRect(b, btn.x + 1, BAR_Y + 4, btn.w - 2, BAR_H - 8);
      } else drawBitmapString(b, f12, btn.label, btn.x + 7, BAR_Y + 17, 'or');
    }
    // busy: a small box of stripes at the right of the bar
    if (this.busy) for (let i = 0; i < 4; i++) b.fillRect(WIN_W - 22 + i * 4, BAR_Y + 7, 2, 12, 1);
    b.fillRect(0, PAGE_Y - 2, WIN_W, 1, 1);
    // the page
    const page = new Bitmap(WIN_W - 4, PAGE_H);
    for (const o of this.ops) {
      if (o.k === 'text') {
        if (o.baseline - o.font.font.ascent > PAGE_H) continue;
        drawBitmapString(page, o.font, o.text, o.x, o.baseline, 'or');
        if (o.bold) drawBitmapString(page, o.font, o.text, o.x + 1, o.baseline, 'or');
        if (o.link !== null && o.text.trim()) page.fillRect(o.x, o.baseline + 2, o.width, 1, 1);
        else if (o.link !== null) page.fillRect(o.x, o.baseline + 2, o.width, 1, 1);
      } else if (o.k === 'img') {
        const pic = this.images.get(o.src);
        if (pic) bitblt(pic, 0, 0, pic.width, pic.height, page, o.x + 2, o.y, 'or');
        else {
          frameRect(page, o.x + 2, o.y, o.w - 4, o.h);
          page.fillRect(o.x + 6, o.y + 4, o.w - 12, 2, 1);
        }
        if (o.link !== null) frameRect(page, o.x + 1, o.y - 1, o.w - 2, o.h + 2);
      } else if (o.k === 'rule') {
        page.fillRect(o.x, o.y, o.w, 2, 1);
      } else if (o.k === 'bullet') {
        if (o.n) drawBitmapString(page, o.font, `${o.n}.`, o.x - 4, o.baseline, 'or');
        else page.fillRect(o.x, o.y - 2, 5, 5, 1);
      }
    }
    bitblt(page, 0, 0, page.width, page.height, b, 2, PAGE_Y, 'copy');
    // the status line
    b.fillRect(0, WIN_H - STATUS_H - 1, WIN_W, 1, 1);
    drawBitmapString(b, f12, fit(f12, this.status, WIN_W - 12), 6, WIN_H - 7, 'or');
    this.version++;
    this.changed.emit();
  }
}

function frameRect(b: Bitmap, x: number, y: number, w: number, h: number): void {
  b.fillRect(x, y, w, 1, 1);
  b.fillRect(x, y + h - 1, w, 1, 1);
  b.fillRect(x, y, 1, h, 1);
  b.fillRect(x + w - 1, y, 1, h, 1);
}

/** Text cut to fit a width, with '...' if it had to be cut. */
function fit(f: FontChoice, text: string, w: number): string {
  if (bitmapStringWidth(f, text) <= w) return text;
  let t = text;
  while (t && bitmapStringWidth(f, `${t}...`) > w) t = t.slice(0, -1);
  return `${t}...`;
}
