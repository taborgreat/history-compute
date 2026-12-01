/**
 * A PostScript raster output device: page memory one bit per dot, as on a
 * laser printer's controller. The Apple LaserWriter (1985) imaged a letter-
 * size page at 300 dots per inch: 2,550 × 3,300 dots, about a megabyte of
 * page memory (its 1.5 MB of RAM held the page and the interpreter's
 * workspace). Default user space is PostScript's: 1/72 inch units, origin at
 * the lower-left corner of the page, y up.
 */
import { Bitmap } from '../../parts/glyphs/bitmap';
import type { Matrix } from '../../parts/glyphs/path';
import { Emitter } from '../../core/emitter';

export interface PageSize {
  /** Points (1/72 inch). Letter: 612 × 792. */
  widthPt: number;
  heightPt: number;
}

export const LETTER: PageSize = { widthPt: 612, heightPt: 792 };

export class PageDevice {
  readonly bitmap: Bitmap;
  /** Pages printed so far. */
  pages = 0;
  /** The last page printed (its dots as they left page memory), or null. */
  lastPage: Bitmap | null = null;
  /** Fires when `showpage` sends a page to the print engine. */
  readonly printed = new Emitter<{ page: Bitmap; number: number }>();

  constructor(
    readonly dpi = 300,
    readonly size: PageSize = LETTER,
  ) {
    this.bitmap = new Bitmap(Math.round((size.widthPt * dpi) / 72), Math.round((size.heightPt * dpi) / 72));
  }

  /** The default matrix: points to dots, y flipped so y goes up the page. */
  get defaultMatrix(): Matrix {
    const s = this.dpi / 72;
    return [s, 0, 0, -s, 0, this.bitmap.height];
  }

  erase(): void {
    this.bitmap.clear(0);
  }

  /** Send the page to the engine and clear page memory for the next. */
  showpage(): Bitmap {
    const page = this.bitmap.clone();
    this.pages++;
    this.lastPage = page;
    this.printed.emit({ page, number: this.pages });
    this.erase();
    return page;
  }
}
