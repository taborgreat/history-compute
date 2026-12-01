/**
 * Keeping a fast machine's traces cheap. A computer runs hundreds or millions
 * of cycles: the Paper recorder and the Wire tracks keep a capped history, and
 * trimming one item off the front of a full array on every push is slow. So:
 *
 *  - PaperSheets writes one row per cycle onto a SHEET; when a sheet is full
 *    it starts a fresh one (the old rows go, as a desk-checker turns the page),
 *    so the recorder never reaches its cap.
 *  - trimTrack() drops a large block of the oldest samples and marks at once,
 *    well before a Wire track reaches its cap.
 */
import type { PaperColumn, PaperRecorder, PaperValue } from '../../core/paper';
import type { WireRecorder, WireTrack } from '../../core/wire';

export class PaperSheets {
  /** Sheets started so far (1 for the first). */
  sheet = 1;
  private base = '';

  constructor(
    readonly paper: PaperRecorder,
    /** Rows on one sheet before a fresh one is started (the recorder keeps at most 20,000). */
    readonly rowsPerSheet = 4000,
  ) {}

  /** Define the sheet (title and columns). Starts sheet 1. */
  define(title: string, columns: PaperColumn[]): void {
    this.base = title;
    this.sheet = 1;
    this.paper.define(title, columns);
  }

  row(values: Record<string, PaperValue>, note?: string): void {
    if (this.paper.rows.length >= this.rowsPerSheet) {
      this.sheet++;
      this.paper.clear();
      this.paper.title = `${this.base} · sheet ${this.sheet}`;
    }
    this.paper.row(values, note);
  }
}

/** Drop the oldest samples and marks of a Wire track in one block when it grows past `keep` (amortised O(1) per push). */
export function trimTrack(track: WireTrack, keep = 20_000): void {
  if (track.samples.length > keep * 2) track.samples.splice(0, track.samples.length - keep);
  if (track.marks.length > keep / 2) track.marks.splice(0, track.marks.length - Math.floor(keep / 4));
}

/** Trim every track of a recorder (call now and then, e.g. once per cycle or per word). */
export function trimWire(wire: WireRecorder, keep = 20_000): void {
  for (const t of wire.tracks) trimTrack(t, keep);
}
