/**
 * The Star's desktop icons (v2), drawn by the bench (not Xerox's designs):
 * pictures of the things on an office desk, each in a square of the
 * desktop's grid ("an array of 1-inch squares, 14 wide by 11 high", Smith et
 * al. 1982: 72 dots at 72 dots an inch), its name under it. Drawn at once
 * when the screen is set up; a selected icon is shown inverted.
 */
import { GRAY_BLACK } from '../../parts/glyphs/altoblt';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { fontFor, textWidth } from './letter';
import type { Screen } from './screen';

export type IconKind = 'document' | 'folder' | 'printer' | 'in-basket' | 'out-basket' | 'file-drawer';

/** The grid: squares of 72 dots, 14 across and 11 down, from this corner. */
export const GRID = { size: 72, cols: 14, rows: 11, x0: 8, y0: 8 } as const;

export const ICON_W = 64;
export const ICON_H = 64;

function frame(b: Bitmap, x: number, y: number, w: number, h: number): void {
  b.fillRect(x, y, w, 1, 1);
  b.fillRect(x, y + h - 1, w, 1, 1);
  b.fillRect(x, y, 1, h, 1);
  b.fillRect(x + w - 1, y, 1, h, 1);
}

/** A pictogram in the top 46 dots of a 64-dot square. */
function pictogram(kind: IconKind, b: Bitmap): void {
  const cx = 32;
  switch (kind) {
    case 'document': {
      // a page with its corner turned down, and lines of text
      const x = cx - 15;
      frame(b, x, 4, 30, 40);
      for (let k = 0; k < 9; k++) b.set(x + 21 + k, 4 + k, 1);
      b.fillRect(x + 21, 4, 1, 10, 1);
      b.fillRect(x + 21, 13, 9, 1, 1);
      b.fillRect(x + 22, 5, 8, 1, 0);
      for (let r = 0; r < 7; r++) b.fillRect(x + 4, 18 + r * 3, r === 6 ? 12 : 22, 1, 1);
      break;
    }
    case 'folder': {
      frame(b, cx - 20, 12, 40, 30);
      frame(b, cx - 20, 8, 16, 5);
      b.fillRect(cx - 19, 12, 14, 1, 0);
      break;
    }
    case 'printer': {
      // the paper going in at the back, the machine, the page coming out
      frame(b, cx - 12, 4, 24, 12);
      frame(b, cx - 20, 15, 40, 20);
      b.fillRect(cx - 16, 21, 32, 2, 1);
      frame(b, cx - 13, 34, 26, 10);
      for (let r = 0; r < 2; r++) b.fillRect(cx - 9, 37 + r * 3, 18, 1, 1);
      break;
    }
    case 'in-basket':
    case 'out-basket': {
      // a tray with papers, and an arrow in or out
      frame(b, cx - 20, 26, 40, 16);
      b.fillRect(cx - 16, 23, 32, 1, 1);
      b.fillRect(cx - 14, 20, 28, 1, 1);
      const down = kind === 'in-basket';
      const ay = down ? 4 : 2;
      b.fillRect(cx - 1, ay, 3, 14, 1);
      for (let k = 0; k < 6; k++) b.fillRect(cx - 5 + k, down ? ay + 13 - (5 - k) : ay + (5 - k), 11 - 2 * k, 1, 1);
      break;
    }
    case 'file-drawer': {
      frame(b, cx - 18, 4, 36, 40);
      frame(b, cx - 14, 8, 28, 15);
      frame(b, cx - 14, 26, 28, 15);
      b.fillRect(cx - 5, 14, 10, 2, 1);
      b.fillRect(cx - 5, 32, 10, 2, 1);
      break;
    }
  }
}

/** Draw an icon's picture: the pictogram, then its name BITBLTed from the 12-point font. */
export function iconPicture(screen: Screen, kind: IconKind, name: string): Bitmap {
  const b = new Bitmap(ICON_W, ICON_H);
  pictogram(kind, b);
  const f = fontFor(12).font;
  let pen = Math.max(0, Math.round((ICON_W - textWidth(name, 12)) / 2));
  for (const ch of name) {
    const g = f.glyphs.get(ch.charCodeAt(0)) ?? f.missing;
    if (g.width > 0 && ch !== ' ') screen.now({ operation: 'paint', source: f.strike, sx: g.strikeX, dest: b, dx: pen + g.offset, dy: 50, w: g.width, h: f.ascent + f.descent });
    pen += g.advance;
  }
  return b;
}

/** Invert an icon's picture (selected, or not): one BITBLT of black, Invert. */
export function invertPicture(screen: Screen, b: Bitmap, label: string): void {
  screen.blt({ operation: 'invert', sourceType: 'gray', gray: GRAY_BLACK, dest: b, dx: 0, dy: 0, w: b.width, h: b.height, purpose: 'icon', label, from: 'gray', to: 'the icon’s picture' });
}

/** The screen rectangle of a grid square. */
export function squareRect(col: number, row: number): { x: number; y: number; w: number; h: number } {
  return { x: GRID.x0 + col * GRID.size + (GRID.size - ICON_W) / 2, y: GRID.y0 + row * GRID.size + (GRID.size - ICON_H) / 2, w: ICON_W, h: ICON_H };
}

/** The grid square under a screen point. */
export function squareAt(x: number, y: number): { col: number; row: number } | null {
  const col = Math.floor((x - GRID.x0) / GRID.size);
  const row = Math.floor((y - GRID.y0) / GRID.size);
  return col >= 0 && col < GRID.cols && row >= 0 && row < GRID.rows ? { col, row } : null;
}
