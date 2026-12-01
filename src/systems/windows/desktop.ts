/**
 * Overlapping windows on a bitmapped screen, every change a rasterop
 * (the approach of I4's Alto desk, shared here for any workstation):
 *
 *  - each window keeps its own picture in memory (its frame, its title and
 *    its contents), as a "retained" SunView window did;
 *  - the screen is a pattern with the windows' pictures copied onto it back
 *    to front, so a window in front covers those behind;
 *  - bringing a window to the front is one rop of its picture to the screen;
 *  - moving the front window is one rop of its rectangle of the screen to the
 *    new place (source and destination in the same memory, the lines taken
 *    in the order that keeps them whole), then the strips it uncovered are
 *    put back: the pattern, then each window's part of them;
 *  - a change inside a window (a letter typed) is copied to the screen, less
 *    whatever is in front of it.
 *
 * The frames, title bars, menus and the pattern are the bench's own design.
 * Keyboard input goes to the window under the pointer (SunView's default
 * then: the keyboard "follows the mouse"); a window shows it has the
 * keyboard by its title bar turning dark. A window is dragged by its title
 * bar with the left button; the right button on the background pops up the
 * menu the session gives (start a tool, leave).
 */
import { Emitter } from '../../core/emitter';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';
import { glyphArea, propRops, propWidth, titleFont } from './fonts';
import { inRect, intersect, PIX_CLR, PIX_NOT, PIX_DST, PIX_SET, PIX_SRC, type Pattern, type RasterQueue, subtract } from './raster';

/** The title bar's height, and the frame's border. */
export const TITLE_H = 18;
export const BORDER = 1;

/** What a window's contents do (a terminal, a mail tool…). */
export interface WindowContent {
  /** A character typed while the window has the keyboard. */
  key?(code: number): void;
  /** A button went down or up inside the content (x, y in the content's own dots), or the pointer moved with it held. */
  pointer?(e: { x: number; y: number; button: number; down: boolean; moved?: boolean }): void;
  /** The window got or lost the keyboard. */
  focus?(on: boolean): void;
  /** The window is going (closed): stop drawing. */
  closed?(): void;
}

export interface Win {
  id: number;
  title: string;
  /** Where it is on the screen (its frame's outside). */
  rect: Rect;
  /** Its own picture: rect.w × rect.h. */
  picture: Bitmap;
  /** The content area within the picture. */
  content: Rect;
  pictureName: string;
  kind: string;
  /** What draws and answers inside it. */
  handler: WindowContent | null;
  /** A pop-up menu: no frame, gone when the button comes up. */
  menu: boolean;
  /** Has the keyboard. */
  focused: boolean;
}

export interface MenuItem {
  label: string;
  /** What choosing it does. */
  pick: () => void;
}

export interface DesktopOptions {
  /** The pattern behind the windows (four scan lines, repeating). */
  pattern?: Pattern;
  /** The right button's menu on the background. */
  rootMenu?: () => MenuItem[];
}

/** The bench's background: a sparse stipple. */
export const DESK_PATTERN: Pattern = [0x8888, 0x0000, 0x2222, 0x0000];

export class Desktop {
  /** Back to front: the last is in front. */
  readonly windows: Win[] = [];
  readonly changed = new Emitter<void>();
  /** Where the pointer is (the cursor), dots. */
  pointer = { x: 0, y: 0 };
  /** The window being dragged, and where it was taken hold of. */
  drag: { win: Win; dx: number; dy: number } | null = null;
  /** The menu up now, and its items. */
  menu: { win: Win; items: MenuItem[]; hot: number } | null = null;
  /** The window with the keyboard. */
  focus: Win | null = null;
  /** The window a button went down in (it gets the button's moves and its release). */
  private grab: { win: Win; button: number } | null = null;
  private nextId = 1;
  readonly pattern: Pattern;

  constructor(
    readonly queue: RasterQueue,
    private readonly o: DesktopOptions = {},
  ) {
    this.pattern = o.pattern ?? DESK_PATTERN;
  }

  get screen(): Bitmap {
    return this.queue.screen;
  }

  get width(): number {
    return this.screen.width;
  }

  get height(): number {
    return this.screen.height;
  }

  get front(): Win | null {
    return this.windows[this.windows.length - 1] ?? null;
  }

  /** The screen from scratch, at once: the pattern, then every window back to front. */
  composeNow(): void {
    const q = this.queue;
    q.now({ op: PIX_SRC, dest: this.screen, dx: 0, dy: 0, w: this.width, h: this.height, pattern: this.pattern });
    for (const w of this.windows) q.now({ op: PIX_SRC, dest: this.screen, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h, source: w.picture });
  }

  /** What the screen should hold, worked out from scratch (for checking that the rops kept up). */
  composed(): Bitmap {
    const b = new Bitmap(this.width, this.height);
    this.queue.now({ op: PIX_SRC, dest: b, dx: 0, dy: 0, w: this.width, h: this.height, pattern: this.pattern });
    for (const w of this.windows) this.queue.now({ op: PIX_SRC, dest: b, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h, source: w.picture });
    return b;
  }

  // ---- windows ----------------------------------------------------------------------------------------------------------------
  /**
   * A new window at the front: its frame and title drawn into its picture,
   * then the picture copied to the screen (by a rop, or at once with `now`).
   */
  open(o: { title: string; rect: Rect; kind?: string; handler?: WindowContent | null; now?: boolean }): Win {
    const r = this.clampRect(o.rect);
    const picture = new Bitmap(r.w, r.h);
    const w: Win = {
      id: this.nextId++,
      title: o.title,
      rect: r,
      picture,
      content: { x: BORDER, y: TITLE_H + 1, w: r.w - 2 * BORDER, h: r.h - TITLE_H - 1 - BORDER },
      pictureName: `the ${o.title} window’s picture`,
      kind: o.kind ?? 'window',
      handler: o.handler ?? null,
      menu: false,
      focused: false,
    };
    this.drawFrame(w);
    this.windows.push(w);
    if (o.now) this.queue.now({ op: PIX_SRC, dest: this.screen, dx: r.x, dy: r.y, w: r.w, h: r.h, source: picture });
    else this.queue.rop({ op: PIX_SRC, source: picture, dest: this.screen, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'front', label: `the ${o.title} window appears`, from: w.pictureName, to: 'screen' });
    this.refocus();
    this.changed.emit();
    return w;
  }

  /** Keep a window on the screen. */
  private clampRect(r: Rect): Rect {
    const w = Math.min(this.width, Math.max(60, Math.round(r.w)));
    const h = Math.min(this.height, Math.max(TITLE_H + 12, Math.round(r.h)));
    return { x: Math.max(0, Math.min(this.width - w, Math.round(r.x))), y: Math.max(0, Math.min(this.height - h, Math.round(r.y))), w, h };
  }

  /** The frame: black all over, white inside, the title bar white with its title, a rule under it. */
  private drawFrame(w: Win): void {
    const q = this.queue;
    const p = w.picture;
    const { w: W, h: H } = w.rect;
    q.now({ op: PIX_SET, dest: p, dx: 0, dy: 0, w: W, h: H });
    q.now({ op: PIX_CLR, dest: p, dx: BORDER, dy: BORDER, w: W - 2 * BORDER, h: TITLE_H - BORDER });
    q.now({ op: PIX_CLR, dest: p, dx: w.content.x, dy: w.content.y, w: w.content.w, h: w.content.h });
    this.drawTitle(w, true);
  }

  private titleRops(w: Win) {
    const f = titleFont();
    const text = w.title.length > 90 ? w.title.slice(0, 89) + '…' : w.title;
    const tw = propWidth(f, text);
    return propRops(f, text, Math.max(8, Math.round((w.rect.w - tw) / 2)), 13);
  }

  private drawTitle(w: Win, now: boolean): void {
    const f = titleFont();
    const { glyphs } = this.titleRops(w);
    const bar = { x: BORDER, y: BORDER, w: w.rect.w - 2 * BORDER, h: TITLE_H - BORDER };
    if (now) {
      this.queue.now({ op: w.focused ? PIX_SET : PIX_CLR, dest: w.picture, dx: bar.x, dy: bar.y, w: bar.w, h: bar.h });
      for (const g of glyphs) this.queue.now({ op: w.focused ? PIX_NOT(PIX_SRC) & PIX_DST : PIX_SRC | PIX_DST, dest: w.picture, dx: g.dx, dy: g.dy, w: g.w, h: g.h, source: f.strike, sx: g.sx, sy: g.sy });
      return;
    }
    this.queue.rop({ op: w.focused ? PIX_SET : PIX_CLR, dest: w.picture, dx: bar.x, dy: bar.y, w: bar.w, h: bar.h, purpose: 'frame', label: `the ${w.title} window’s title bar`, from: 'none', to: w.pictureName });
    this.queue.text({ op: w.focused ? PIX_NOT(PIX_SRC) & PIX_DST : PIX_SRC | PIX_DST, dest: w.picture, font: f.strike, glyphs, area: glyphArea(glyphs), label: `the title "${w.title}"`, to: w.pictureName });
    this.show(w, bar);
  }

  /** Change a window's title. */
  retitle(w: Win, title: string): void {
    if (w.title === title) return;
    w.title = title;
    w.pictureName = `the ${title} window’s picture`;
    this.drawTitle(w, false);
    this.changed.emit();
  }

  /** Close a window: it goes, and what it covered is put back. */
  close(w: Win): void {
    const i = this.windows.indexOf(w);
    if (i < 0) return;
    this.windows.splice(i, 1);
    if (this.focus === w) this.focus = null;
    if (this.drag?.win === w) this.drag = null;
    if (this.grab?.win === w) this.grab = null;
    w.handler?.closed?.();
    this.repaint(w.rect);
    this.refocus();
    this.changed.emit();
  }

  /** Close every window (the session is over). */
  closeAll(): void {
    for (const w of [...this.windows]) this.close(w);
  }

  /** The front-most window under a point, or null. */
  windowAt(x: number, y: number): Win | null {
    for (let i = this.windows.length - 1; i >= 0; i--) if (inRect(this.windows[i].rect, x, y)) return this.windows[i];
    return null;
  }

  onTitle(w: Win, x: number, y: number): boolean {
    return !w.menu && inRect({ x: w.rect.x, y: w.rect.y, w: w.rect.w, h: TITLE_H }, x, y);
  }

  /** Bring a window to the front: one rop of its picture. */
  raise(w: Win): void {
    if (this.front === w) return;
    this.windows.splice(this.windows.indexOf(w), 1);
    this.windows.push(w);
    this.queue.rop({ op: PIX_SRC, source: w.picture, dest: this.screen, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h, purpose: 'front', label: `the ${w.title} window to the front`, from: w.pictureName, to: 'screen' });
    this.changed.emit();
  }

  clampTo(w: Win, x: number, y: number): { x: number; y: number } {
    return { x: Math.max(0, Math.min(this.width - w.rect.w, Math.round(x))), y: Math.max(0, Math.min(this.height - w.rect.h, Math.round(y))) };
  }

  /** Move a window (brought to the front first): its rectangle of the screen to the new place, then the strips it left put back. */
  move(w: Win, x: number, y: number): void {
    if (this.front !== w) this.raise(w);
    const to = this.clampTo(w, x, y);
    const from = { ...w.rect };
    if (to.x === from.x && to.y === from.y) return;
    this.queue.rop({ op: PIX_SRC, source: this.screen, sx: from.x, sy: from.y, dest: this.screen, dx: to.x, dy: to.y, w: from.w, h: from.h, purpose: 'move', label: `move the ${w.title} window`, from: 'screen', to: 'screen' });
    w.rect = { ...from, x: to.x, y: to.y };
    for (const strip of subtract(from, w.rect)) this.repaint(strip);
    this.changed.emit();
  }

  /** Put a rectangle of the screen back as it should be: the pattern, then each window's part of it. */
  repaint(r: Rect): void {
    const q = this.queue;
    q.rop({ op: PIX_SRC, dest: this.screen, dx: r.x, dy: r.y, w: r.w, h: r.h, pattern: this.pattern, purpose: 'repair', label: 'the pattern behind', from: 'a pattern', to: 'screen' });
    for (const w of this.windows) {
      const i = intersect(r, w.rect);
      if (!i) continue;
      q.rop({ op: PIX_SRC, source: w.picture, sx: i.x - w.rect.x, sy: i.y - w.rect.y, dest: this.screen, dx: i.x, dy: i.y, w: i.w, h: i.h, purpose: 'repair', label: `the ${w.title} window, uncovered`, from: w.pictureName, to: 'screen' });
    }
  }

  /** Part of a window's picture changed (`r` in the picture's dots): copy it to the screen, less whatever is in front. */
  show(w: Win, r: Rect, purpose: 'show' | 'scroll' = 'show'): void {
    if (!this.windows.includes(w)) return;
    const onScreen = intersect({ x: w.rect.x + r.x, y: w.rect.y + r.y, w: r.w, h: r.h }, w.rect);
    if (!onScreen) return;
    let pieces: Rect[] = [onScreen];
    for (let i = this.windows.indexOf(w) + 1; i < this.windows.length; i++) pieces = pieces.flatMap((p) => subtract(p, this.windows[i].rect));
    for (const p of pieces)
      this.queue.rop({ op: PIX_SRC, source: w.picture, sx: p.x - w.rect.x, sy: p.y - w.rect.y, dest: this.screen, dx: p.x, dy: p.y, w: p.w, h: p.h, purpose, label: `the ${w.title} window’s change, to the screen`, from: w.pictureName, to: 'screen' });
  }

  // ---- the keyboard's window ------------------------------------------------------------------------------------------------------
  /** The keyboard follows the pointer: the window under it has it (a menu or a drag keeps it where it is). */
  refocus(): void {
    if (this.menu || this.drag) return;
    const w = this.windowAt(this.pointer.x, this.pointer.y);
    const want = w && !w.menu ? w : null;
    if (want === this.focus) return;
    const old = this.focus;
    this.focus = want;
    if (old && this.windows.includes(old)) {
      old.focused = false;
      this.drawTitle(old, false);
      old.handler?.focus?.(false);
    }
    if (want) {
      want.focused = true;
      this.drawTitle(want, false);
      want.handler?.focus?.(true);
    }
    this.changed.emit();
  }

  // ---- input -----------------------------------------------------------------------------------------------------------------------
  /** The pointer moved to (x, y). */
  pointerTo(x: number, y: number): void {
    this.pointer = { x: Math.max(0, Math.min(this.width - 1, Math.round(x))), y: Math.max(0, Math.min(this.height - 1, Math.round(y))) };
    if (this.menu) {
      this.menuHot();
    } else if (this.drag) {
      // the window follows, a move at a time: the next when the last one's rops are done
      if (!this.queue.busy) this.followDrag();
    } else if (this.grab) {
      const w = this.grab.win;
      w.handler?.pointer?.({ x: this.pointer.x - w.rect.x - w.content.x, y: this.pointer.y - w.rect.y - w.content.y, button: this.grab.button, down: true, moved: true });
    } else this.refocus();
    this.changed.emit();
  }

  /** Call when the queue has gone idle: a drag catches up with the pointer. */
  followDrag(): void {
    const d = this.drag;
    if (!d) return;
    const to = this.clampTo(d.win, this.pointer.x - d.dx, this.pointer.y - d.dy);
    if (to.x !== d.win.rect.x || to.y !== d.win.rect.y) this.move(d.win, to.x, to.y);
  }

  /** A mouse button (0 left, 1 middle, 2 right) went down or up. */
  button(i: number, down: boolean): void {
    const { x, y } = this.pointer;
    if (this.menu) {
      if (!down) this.closeMenu(true);
      return;
    }
    if (!down) {
      if (this.drag && i === 0) {
        this.followDrag();
        this.drag = null;
        this.refocus();
      }
      const g = this.grab;
      if (g && g.button === i) {
        this.grab = null;
        g.win.handler?.pointer?.({ x: x - g.win.rect.x - g.win.content.x, y: y - g.win.rect.y - g.win.content.y, button: i, down: false });
      }
      this.changed.emit();
      return;
    }
    const w = this.windowAt(x, y);
    if (!w) {
      if (i === 2 && this.o.rootMenu) this.openMenu(this.o.rootMenu(), x, y);
      return;
    }
    if (i === 0 && this.onTitle(w, x, y)) {
      this.raise(w);
      this.drag = { win: w, dx: x - w.rect.x, dy: y - w.rect.y };
      this.changed.emit();
      return;
    }
    if (i === 0) this.raise(w);
    if (inRect({ x: w.rect.x + w.content.x, y: w.rect.y + w.content.y, w: w.content.w, h: w.content.h }, x, y)) {
      this.grab = { win: w, button: i };
      w.handler?.pointer?.({ x: x - w.rect.x - w.content.x, y: y - w.rect.y - w.content.y, button: i, down: true });
    }
    this.changed.emit();
  }

  /** A character typed: to the window with the keyboard. False if no window took it. */
  key(code: number): boolean {
    const w = this.focus;
    if (!w?.handler?.key) return false;
    w.handler.key(code);
    return true;
  }

  // ---- menus ----------------------------------------------------------------------------------------------------------------------
  private static readonly ITEM_H = 18;

  openMenu(items: MenuItem[], x: number, y: number): void {
    if (!items.length) return;
    const f = titleFont();
    const wide = Math.max(...items.map((it) => propWidth(f, it.label))) + 28;
    const h = items.length * Desktop.ITEM_H + 6;
    const r = this.clampRect({ x, y, w: wide, h });
    const picture = new Bitmap(r.w, r.h);
    const w: Win = { id: this.nextId++, title: 'menu', rect: r, picture, content: { x: 0, y: 0, w: r.w, h: r.h }, pictureName: 'the menu’s picture', kind: 'menu', handler: null, menu: true, focused: false };
    const q = this.queue;
    q.now({ op: PIX_SET, dest: picture, dx: 0, dy: 0, w: r.w, h: r.h });
    q.now({ op: PIX_CLR, dest: picture, dx: 1, dy: 1, w: r.w - 3, h: r.h - 3 });
    items.forEach((it, k) => {
      const { glyphs } = propRops(f, it.label, 14, 3 + k * Desktop.ITEM_H + 13);
      for (const g of glyphs) q.now({ op: PIX_SRC | PIX_DST, dest: picture, dx: g.dx, dy: g.dy, w: g.w, h: g.h, source: f.strike, sx: g.sx, sy: g.sy });
    });
    this.windows.push(w);
    this.menu = { win: w, items, hot: -1 };
    q.rop({ op: PIX_SRC, source: picture, dest: this.screen, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'front', label: 'a menu pops up', from: w.pictureName, to: 'screen' });
    this.menuHot();
    this.changed.emit();
  }

  private menuHot(): void {
    const m = this.menu;
    if (!m) return;
    const r = m.win.rect;
    const { x, y } = this.pointer;
    const k = inRect(r, x, y) ? Math.floor((y - r.y - 3) / Desktop.ITEM_H) : -1;
    const hot = k >= 0 && k < m.items.length ? k : -1;
    if (hot === m.hot) return;
    const band = (i: number) => ({ x: 2, y: 3 + i * Desktop.ITEM_H, w: r.w - 5, h: Desktop.ITEM_H });
    for (const i of [m.hot, hot]) {
      if (i < 0) continue;
      const b = band(i);
      this.queue.rop({ op: PIX_NOT(PIX_DST), dest: m.win.picture, dx: b.x, dy: b.y, w: b.w, h: b.h, purpose: 'invert', label: `menu: ${m.items[i].label}`, from: 'none', to: m.win.pictureName });
      this.show(m.win, b);
    }
    m.hot = hot;
  }

  closeMenu(choose: boolean): void {
    const m = this.menu;
    if (!m) return;
    this.menu = null;
    const i = this.windows.indexOf(m.win);
    if (i >= 0) this.windows.splice(i, 1);
    this.repaint(m.win.rect);
    if (choose && m.hot >= 0) m.items[m.hot].pick();
    this.refocus();
    this.changed.emit();
  }
}

export { PIX_SRC, PIX_DST };
