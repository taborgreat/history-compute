/**
 * Overlapping windows on a bitmapped screen, all done with BITBLT.
 *
 * Each window keeps its own picture: a bit map of its frame, its title and
 * its contents. The screen is a grey background with the windows' pictures
 * copied onto it from the back one to the front one, so a window in front
 * covers the ones behind it. Then:
 *
 *  - to bring a window to the front: one BITBLT of its whole picture onto the screen;
 *  - to MOVE a window (the front one): one BITBLT of its rectangle of screen
 *    memory, from where it was to where it goes (source and destination in
 *    the same bit map; BITBLT takes the scan lines in the order that keeps
 *    them whole), then the strips it uncovered are put back: the grey, then
 *    each window's part of them from its picture;
 *  - when a window's picture changes (a letter typed), the changed part is
 *    copied to the screen, less whatever is in front of it.
 *
 * Windows stay inside the screen. The frames and title bars are the bench's
 * own design.
 */
import { GRAY_BLACK, GRAY_HALF, GRAY_WHITE } from '../../parts/glyphs/altoblt';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';
import { fontFor } from './letter';
import { intersect, inRect, type Screen, subtract } from './screen';

export const TITLE_H = 17;

/** Something lying on the desktop under the windows (the Star's icons): its place and its picture. */
export interface DeskIcon {
  id: string;
  name: string;
  rect: Rect;
  picture: Bitmap;
  pictureName: string;
}

export interface Win {
  id: string;
  title: string;
  /** Where it is on the screen. */
  rect: Rect;
  /** Its own picture, rect.w × rect.h. */
  picture: Bitmap;
  /** The content area, within the picture (below the title bar, inside the frame). */
  content: Rect;
  /** Its picture's name, for the BITBLT log. */
  pictureName: string;
}

export class Desk {
  /** Back to front: the last is in front. */
  readonly windows: Win[] = [];
  /** Icons on the desktop, under every window. */
  readonly icons: DeskIcon[] = [];
  readonly gray: readonly number[];

  constructor(
    private readonly screen: Screen,
    opts: { gray?: readonly number[] } = {},
  ) {
    this.gray = opts.gray ?? GRAY_HALF;
  }

  get width(): number {
    return this.screen.memory.width;
  }

  get height(): number {
    return this.screen.memory.height;
  }

  get frontWindow(): Win | null {
    return this.windows[this.windows.length - 1] ?? null;
  }

  /** A new window, at the front, its picture drawn (at once: the screen is being set up). */
  add(id: string, title: string, rect: Rect): Win {
    const picture = new Bitmap(rect.w, rect.h);
    const w: Win = { id, title, rect: { ...rect }, picture, content: { x: 1, y: TITLE_H, w: rect.w - 2, h: rect.h - TITLE_H - 1 }, pictureName: `the ${title} window’s picture` };
    const s = this.screen;
    // the frame: all black, then the inside white, then the title bar black again
    s.now({ operation: 'replace', sourceType: 'gray', gray: GRAY_BLACK, dest: picture, dx: 0, dy: 0, w: rect.w, h: rect.h });
    s.now({ operation: 'replace', sourceType: 'gray', gray: GRAY_WHITE, dest: picture, dx: 1, dy: TITLE_H, w: rect.w - 2, h: rect.h - TITLE_H - 1 });
    // the title, white on black: each letter BITBLTed from the font with Erase
    const f = fontFor(12).font;
    let pen = 8;
    for (const ch of title) {
      const g = f.glyphs.get(ch.charCodeAt(0)) ?? f.missing;
      if (g.width > 0) s.now({ operation: 'erase', source: f.strike, sx: g.strikeX, sy: 0, dest: picture, dx: pen + g.offset, dy: 3, w: g.width, h: f.ascent + f.descent });
      pen += g.advance;
    }
    this.windows.push(w);
    return w;
  }

  /** The whole screen from scratch, at once: the grey, then every window back to front. */
  composeNow(): void {
    const s = this.screen;
    s.now({ operation: 'replace', sourceType: 'gray', gray: this.gray, dest: s.memory, dx: 0, dy: 0, w: this.width, h: this.height });
    for (const i of this.icons) s.now({ operation: 'replace', source: i.picture, dest: s.memory, dx: i.rect.x, dy: i.rect.y, w: i.rect.w, h: i.rect.h });
    for (const w of this.windows) s.now({ operation: 'replace', source: w.picture, dest: s.memory, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h });
  }

  /** What the screen should hold, worked out from scratch (for checking: the screen BITBLT keeps up). */
  composed(): Bitmap {
    const b = new Bitmap(this.width, this.height);
    const s = this.screen;
    const put = (r: Omit<Parameters<Screen['now']>[0], 'dest'>) => s.now({ ...r, dest: b });
    put({ operation: 'replace', sourceType: 'gray', gray: this.gray, dx: 0, dy: 0, w: this.width, h: this.height });
    for (const i of this.icons) put({ operation: 'replace', source: i.picture, dx: i.rect.x, dy: i.rect.y, w: i.rect.w, h: i.rect.h });
    for (const w of this.windows) put({ operation: 'replace', source: w.picture, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h });
    return b;
  }

  /** The front-most window under a screen point, or null (the grey). */
  windowAt(x: number, y: number): Win | null {
    for (let i = this.windows.length - 1; i >= 0; i--) if (inRect(this.windows[i].rect, x, y)) return this.windows[i];
    return null;
  }

  /** Whether a screen point is on a window's title bar. */
  onTitle(w: Win, x: number, y: number): boolean {
    return inRect({ x: w.rect.x, y: w.rect.y, w: w.rect.w, h: TITLE_H }, x, y);
  }

  /** Bring a window to the front: one BITBLT of its picture. */
  toFront(w: Win): void {
    if (this.frontWindow === w) return;
    this.windows.splice(this.windows.indexOf(w), 1);
    this.windows.push(w);
    this.screen.blt({ operation: 'replace', source: w.picture, dest: this.screen.memory, dx: w.rect.x, dy: w.rect.y, w: w.rect.w, h: w.rect.h, purpose: 'front', label: `the ${w.title} window to the front`, from: w.pictureName, to: 'screen' });
  }

  /** Where a window may go: inside the screen. */
  clampTo(w: Win, x: number, y: number): { x: number; y: number } {
    return { x: Math.max(0, Math.min(this.width - w.rect.w, Math.round(x))), y: Math.max(0, Math.min(this.height - w.rect.h, Math.round(y))) };
  }

  /**
   * Move the front window: its rectangle of screen memory BITBLTed to the new
   * place, then the strips it uncovered put back. Returns the move's record.
   */
  move(w: Win, x: number, y: number): ReturnType<Screen['blt']> | null {
    if (this.frontWindow !== w) this.toFront(w);
    const to = this.clampTo(w, x, y);
    const from = { ...w.rect };
    if (to.x === from.x && to.y === from.y) return null;
    const rec = this.screen.blt({
      operation: 'replace',
      source: this.screen.memory,
      sx: from.x,
      sy: from.y,
      dest: this.screen.memory,
      dx: to.x,
      dy: to.y,
      w: from.w,
      h: from.h,
      purpose: 'move',
      label: `move the ${w.title} window`,
      from: 'screen',
      to: 'screen',
    });
    w.rect = { ...from, x: to.x, y: to.y };
    for (const strip of subtract(from, w.rect)) this.repaint(strip);
    return rec;
  }

  /** The icon under a screen point, or null. */
  iconAt(x: number, y: number): DeskIcon | null {
    for (let i = this.icons.length - 1; i >= 0; i--) if (inRect(this.icons[i].rect, x, y)) return this.icons[i];
    return null;
  }

  /**
   * Move an icon on the desktop (outside the windows): one BITBLT of its bits
   * from its old place on the screen to the new one, then the old place put back.
   */
  moveIcon(ic: DeskIcon, x: number, y: number): ReturnType<Screen['blt']> | null {
    const from = { ...ic.rect };
    if (from.x === x && from.y === y) return null;
    const rec = this.screen.blt({ operation: 'replace', source: this.screen.memory, sx: from.x, sy: from.y, dest: this.screen.memory, dx: x, dy: y, w: from.w, h: from.h, purpose: 'move', label: `move the ${ic.name} icon`, from: 'screen', to: 'screen' });
    ic.rect = { ...from, x, y };
    for (const strip of subtract(from, ic.rect)) this.repaint(strip);
    return rec;
  }

  /** An icon's picture changed (selected, unselected): copy it to the screen, less any window over it. */
  showIcon(ic: DeskIcon): void {
    let pieces: Rect[] = [ic.rect];
    for (const w of this.windows) pieces = pieces.flatMap((p) => subtract(p, w.rect));
    for (const p of pieces)
      this.screen.blt({ operation: 'replace', source: ic.picture, sx: p.x - ic.rect.x, sy: p.y - ic.rect.y, dest: this.screen.memory, dx: p.x, dy: p.y, w: p.w, h: p.h, purpose: 'icon', label: `the ${ic.name} icon`, from: ic.pictureName, to: 'screen' });
  }

  /** Put a rectangle of the screen back as it should be: the grey, then each window's part of it. */
  repaint(r: Rect): void {
    const s = this.screen;
    s.blt({ operation: 'replace', sourceType: 'gray', gray: this.gray, dest: s.memory, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'repair', label: 'the grey behind', from: 'gray', to: 'screen' });
    for (const ic of this.icons) {
      const i = intersect(r, ic.rect);
      if (!i) continue;
      s.blt({ operation: 'replace', source: ic.picture, sx: i.x - ic.rect.x, sy: i.y - ic.rect.y, dest: s.memory, dx: i.x, dy: i.y, w: i.w, h: i.h, purpose: 'repair', label: `the ${ic.name} icon, uncovered`, from: ic.pictureName, to: 'screen' });
    }
    for (const w of this.windows) {
      const i = intersect(r, w.rect);
      if (!i) continue;
      s.blt({ operation: 'replace', source: w.picture, sx: i.x - w.rect.x, sy: i.y - w.rect.y, dest: s.memory, dx: i.x, dy: i.y, w: i.w, h: i.h, purpose: 'repair', label: `the ${w.title} window, uncovered`, from: w.pictureName, to: 'screen' });
    }
  }

  /** A part of a window's picture changed (`r` in the picture's dots): copy it to the screen, less what is in front. */
  show(w: Win, r: Rect): void {
    const onScreen = intersect({ x: w.rect.x + r.x, y: w.rect.y + r.y, w: r.w, h: r.h }, w.rect);
    if (!onScreen) return;
    let pieces: Rect[] = [onScreen];
    for (let i = this.windows.indexOf(w) + 1; i < this.windows.length; i++) pieces = pieces.flatMap((p) => subtract(p, this.windows[i].rect));
    for (const p of pieces)
      this.screen.blt({ operation: 'replace', source: w.picture, sx: p.x - w.rect.x, sy: p.y - w.rect.y, dest: this.screen.memory, dx: p.x, dy: p.y, w: p.w, h: p.h, purpose: 'show', label: `the ${w.title} window’s change, to the screen`, from: w.pictureName, to: 'screen' });
  }
}
