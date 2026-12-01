/**
 * A written sheet: the letters on a papyrus roll or a parchment page, one at a
 * time, as a hand put them there, with every slip and every correction kept.
 * Headless. The scroll and page views draw it; the station's copyist writes it.
 *
 * Slips (the kinds textual critics name; Reynolds & Wilson, Scribes and
 * Scholars, ch. 6):
 *  'misread'  one letter taken for another that looks like it
 *  'doubled'  a word written twice (dittography)
 *  'skipped'  the eye jumps from one line ending to another that ends alike,
 *             and the line between is left out (homoeoteleuton, saut du même au même)
 *  'dropped'  a word left out
 *
 * Corrections, as scribes made them: a wrong letter scraped off with the knife
 * and written again; a doubled word marked for deletion with dots under it; a
 * left-out line or word written in the margin with a sign to show where it goes.
 */
import { Emitter } from '../../../core/emitter';
import type { Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';

export type Material = 'papyrus' | 'parchment' | 'paper';
export type Slip = 'misread' | 'doubled' | 'skipped' | 'dropped';

export interface Glyph {
  ch: string;
  at: Time;
  /** Index of the exemplar letter it copies (-1 for a doubled word's letters). */
  src: number;
  slip: Slip | null;
  /** Marked for deletion (dots under it). */
  erased: boolean;
  /** Written in later, in the margin. */
  inserted: boolean;
  /** Scraped and written again. */
  rewritten: boolean;
  /** What it was before it was scraped. */
  was?: string;
}

export interface Omission {
  /** Where in the copy the gap falls (glyph index it comes before). */
  at: number;
  /** The exemplar letters left out, [from, to). */
  from: number;
  to: number;
  text: string;
  slip: 'skipped' | 'dropped';
  supplied: boolean;
}

export interface SheetOptions {
  material?: Material;
  /** Size of the writing surface, m. */
  width?: number;
  height?: number;
  /** Lines in a column and letters in a line. */
  lines?: number;
  cols?: number;
  /** Columns of text side by side (a roll has many). */
  columns?: number;
  /** Words run together with no spaces (scriptio continua). */
  continuous?: boolean;
}

export class WrittenSheet {
  readonly material: Material;
  readonly width: number;
  readonly height: number;
  readonly lines: number;
  readonly cols: number;
  readonly columns: number;
  readonly continuous: boolean;
  readonly glyphs: Glyph[] = [];
  readonly omissions: Omission[] = [];
  readonly changed = new Emitter<void>();
  /** The text as written, while nothing has been crossed out or added in the margin (kept as letters arrive). */
  private plain = '';
  private amended = false;

  constructor(
    private readonly sim: Sim,
    o: SheetOptions = {},
  ) {
    this.material = o.material ?? 'parchment';
    this.width = o.width ?? 0.24;
    this.height = o.height ?? 0.33;
    this.lines = o.lines ?? 30;
    this.cols = o.cols ?? 32;
    this.columns = o.columns ?? 1;
    this.continuous = !!o.continuous;
  }

  /** Write one letter. */
  write(ch: string, src: number, slip: Slip | null = null): Glyph {
    const g: Glyph = { ch, at: this.sim.now, src, slip, erased: false, inserted: false, rewritten: false };
    this.glyphs.push(g);
    this.plain += ch;
    this.changed.emit();
    return g;
  }

  /** A fresh sheet: everything written on it is gone. */
  clear(): void {
    this.glyphs.length = 0;
    this.omissions.length = 0;
    this.plain = '';
    this.amended = false;
    this.changed.emit();
  }

  /** Record letters of the exemplar left out here. */
  omit(from: number, to: number, text: string, slip: 'skipped' | 'dropped'): Omission {
    const o: Omission = { at: this.glyphs.length, from, to, text, slip, supplied: false };
    this.omissions.push(o);
    this.changed.emit();
    return o;
  }

  /** The text as it stands now: crossed-out letters left out, margin additions put in their place. */
  text(): string {
    if (!this.amended) return this.plain;
    let s = '';
    const pending = [...this.omissions].filter((o) => o.supplied).sort((a, b) => a.at - b.at);
    let k = 0;
    this.glyphs.forEach((g, i) => {
      while (k < pending.length && pending[k].at === i) s += pending[k++].text;
      if (!g.erased) s += g.ch;
    });
    while (k < pending.length) s += pending[k++].text;
    return s;
  }

  /** Letters written, not counting what was later crossed out. */
  get written(): number {
    let n = 0;
    for (const g of this.glyphs) if (!g.erased) n++;
    return n;
  }

  /** Slips made, and how many are still uncorrected. */
  slips(): { made: number; open: number; byKind: Record<Slip, number> } {
    const byKind: Record<Slip, number> = { misread: 0, doubled: 0, skipped: 0, dropped: 0 };
    let made = 0;
    let open = 0;
    this.glyphs.forEach((g, i) => {
      if (g.slip === 'misread') {
        made++;
        byKind.misread++;
        if (!g.rewritten) open++;
      } else if (g.slip === 'doubled' && (i === 0 || this.glyphs[i - 1].slip !== 'doubled')) {
        // a doubled word is one run of letters: count it once, open while any of its letters stands
        made++;
        byKind.doubled++;
        let k = i;
        let standing = false;
        while (k < this.glyphs.length && this.glyphs[k].slip === 'doubled') {
          if (!this.glyphs[k].erased && this.glyphs[k].ch !== ' ') standing = true;
          k++;
        }
        if (standing) open++;
      }
    });
    for (const o of this.omissions) {
      made++;
      byKind[o.slip]++;
      if (!o.supplied) open++;
    }
    return { made, open, byKind };
  }

  /** Scrape a wrong letter and write the right one. */
  rewrite(i: number, ch: string): void {
    const g = this.glyphs[i];
    if (!g) return;
    g.was ??= g.ch;
    g.ch = ch;
    g.rewritten = true;
    this.amended = true;
    this.changed.emit();
  }

  /** Mark letters for deletion (dots under them). */
  erase(from: number, to: number): void {
    for (let i = from; i < to; i++) if (this.glyphs[i]) this.glyphs[i].erased = true;
    this.amended = true;
    this.changed.emit();
  }

  /** Write a left-out passage in the margin. */
  supply(o: Omission): void {
    o.supplied = true;
    this.amended = true;
    this.changed.emit();
  }

  /** Lines as they fall on the sheet: the letters of each line with their glyph index (-1 for margin text). */
  layout(): { chars: { ch: string; glyph: number }[] }[] {
    const items: { ch: string; glyph: number }[] = [];
    this.glyphs.forEach((g, i) => items.push({ ch: g.ch, glyph: i }));
    return wrapItems(items, this.cols, this.continuous);
  }

  dispose(): void {
    this.changed.clear();
  }
}

/** Break text into lines of at most `cols` letters: at spaces, or anywhere if the words run together. */
export function wrapText(text: string, cols: number, continuous: boolean): string[] {
  return wrapItems(Array.from(text).map((ch, i) => ({ ch, glyph: i })), cols, continuous).map((l) => l.chars.map((c) => c.ch).join(''));
}

/** Like wrapText, keeping each letter's index: [{ chars: [{ ch, glyph }] }]. */
export function wrapItems<T extends { ch: string }>(items: T[], cols: number, continuous: boolean): { chars: T[] }[] {
  const lines: { chars: T[] }[] = [];
  let cur: T[] = [];
  const push = () => {
    lines.push({ chars: cur });
    cur = [];
  };
  if (continuous) {
    // the words run together: spaces take no room on the page (they only mark where a reader finds a break)
    for (const it of items) {
      if (it.ch === '\n') {
        push();
        continue;
      }
      if (it.ch === ' ') continue;
      cur.push(it);
      if (cur.length >= cols) push();
    }
    if (cur.length) push();
    return lines;
  }
  // word wrap: a word that would pass the end of the line starts the next one
  let word: T[] = [];
  const flushWord = () => {
    if (!word.length) return;
    const len = cur.length + word.length;
    if (cur.length && len > cols) {
      // drop the trailing space of the full line
      while (cur.length && cur[cur.length - 1].ch === ' ') cur.pop();
      push();
    }
    cur.push(...word);
    word = [];
  };
  for (const it of items) {
    if (it.ch === '\n') {
      flushWord();
      push();
      continue;
    }
    word.push(it);
    if (it.ch === ' ') flushWord();
  }
  flushWord();
  if (cur.length) push();
  return lines;
}
