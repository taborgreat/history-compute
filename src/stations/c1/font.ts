/**
 * Letters woven into a ribbon: the Bench's alphabet, the way a designer drew
 * letters on point paper, square by square, and how they lie on a 16-thread
 * ribbon.
 *
 * Each letter is drawn on a grid five squares wide and seven tall. On the loom
 * the letters read ALONG the ribbon, as on woven name ribbons: a letter's
 * columns are picks (one card each, every square two picks long) and its rows
 * are warp threads (every square two threads wide), so a letter is 14 threads
 * tall on threads 2–15 of 16 and takes 10 picks, then 2 picks of gap: 12 cards
 * a letter. Thread 1 and thread 16 are the selvedges.
 *
 * A hole lifts its thread, so a drawn square shows the warp's colour on the
 * face. A ground weave holds the rest of the cloth together: on a real loom no
 * thread may float loose for long, and a pick with no thread lifted has no
 * shed for the shuttle to go through. 'satin' lifts one thread in five on
 * each pick (a five-end satin, moving two), 'tabby' every other one; the
 * selvedges are woven plain. A letter square is all four of its cells lifted,
 * which no ground ever does, so the letters can always be read back.
 */
import { stripAccents } from '../../codes/common';
import type { Unit } from '../../contracts/thread';

export const THREADS = 16;
export const GLYPH_W = 5;
export const GLYPH_H = 7;
/** Picks per glyph column, threads per glyph row. */
export const SCALE = 2;
export const GAP = 2;
/** Cards (picks) per letter. */
export const PICKS_PER_LETTER = GLYPH_W * SCALE + GAP;

export type Ground = 'none' | 'tabby' | 'satin';

const G = (rows: string): string[] => rows.trim().split(/\s+/);

/** The alphabet: '#' is a drawn square. Capitals, figures and the common marks. */
export const GLYPHS: Record<string, string[]> = {
  A: G('.###. #...# #...# ##### #...# #...# #...#'),
  B: G('####. #...# #...# ####. #...# #...# ####.'),
  C: G('.###. #...# #.... #.... #.... #...# .###.'),
  D: G('###.. #..#. #...# #...# #...# #..#. ###..'),
  E: G('##### #.... #.... ####. #.... #.... #####'),
  F: G('##### #.... #.... ####. #.... #.... #....'),
  G: G('.###. #...# #.... #.### #...# #...# .####'),
  H: G('#...# #...# #...# ##### #...# #...# #...#'),
  I: G('.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.'),
  J: G('..### ...#. ...#. ...#. ...#. #..#. .##..'),
  K: G('#...# #..#. #.#.. ##... #.#.. #..#. #...#'),
  L: G('#.... #.... #.... #.... #.... #.... #####'),
  M: G('#...# ##.## #.#.# #.#.# #...# #...# #...#'),
  N: G('#...# #...# ##..# #.#.# #..## #...# #...#'),
  O: G('.###. #...# #...# #...# #...# #...# .###.'),
  P: G('####. #...# #...# ####. #.... #.... #....'),
  Q: G('.###. #...# #...# #...# #.#.# #..#. .##.#'),
  R: G('####. #...# #...# ####. #.#.. #..#. #...#'),
  S: G('.#### #.... #.... .###. ....# ....# ####.'),
  T: G('##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..'),
  U: G('#...# #...# #...# #...# #...# #...# .###.'),
  V: G('#...# #...# #...# #...# #...# .#.#. ..#..'),
  W: G('#...# #...# #...# #.#.# #.#.# #.#.# .#.#.'),
  X: G('#...# #...# .#.#. ..#.. .#.#. #...# #...#'),
  Y: G('#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..'),
  Z: G('##### ....# ...#. ..#.. .#... #.... #####'),
  '0': G('.###. #...# #..## #.#.# ##..# #...# .###.'),
  '1': G('..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.'),
  '2': G('.###. #...# ....# ...#. ..#.. .#... #####'),
  '3': G('##### ...#. ..#.. ...#. ....# #...# .###.'),
  '4': G('...#. ..##. .#.#. #..#. ##### ...#. ...#.'),
  '5': G('##### #.... ####. ....# ....# #...# .###.'),
  '6': G('..##. .#... #.... ####. #...# #...# .###.'),
  '7': G('##### ....# ...#. ..#.. .#... .#... .#...'),
  '8': G('.###. #...# #...# .###. #...# #...# .###.'),
  '9': G('.###. #...# #...# .#### ....# ...#. .##..'),
  ' ': G('..... ..... ..... ..... ..... ..... .....'),
  '.': G('..... ..... ..... ..... ..... .##.. .##..'),
  ',': G('..... ..... ..... ..... .##.. ..#.. .#...'),
  '!': G('..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..'),
  '?': G('.###. #...# ....# ...#. ..#.. ..... ..#..'),
  "'": G('..#.. ..#.. .#... ..... ..... ..... .....'),
  '"': G('.#.#. .#.#. .#.#. ..... ..... ..... .....'),
  '-': G('..... ..... ..... ##### ..... ..... .....'),
  ':': G('..... .##.. .##.. ..... .##.. .##.. .....'),
  ';': G('..... .##.. .##.. ..... .##.. ..#.. .#...'),
  '&': G('.##.. #..#. #.#.. .#... #.#.# #..#. .##.#'),
  '/': G('..... ....# ...#. ..#.. .#... #.... .....'),
  '(': G('...#. ..#.. .#... .#... .#... ..#.. ...#.'),
  ')': G('.#... ..#.. ...#. ...#. ...#. ..#.. .#...'),
  '+': G('..... ..#.. ..#.. ##### ..#.. ..#.. .....'),
  '=': G('..... ..... ##### ..... ##### ..... .....'),
};

/** A glyph's five columns as 7-bit numbers (bit 0 the top square). */
export function glyphColumns(ch: string): number[] | null {
  const g = GLYPHS[ch];
  if (!g) return null;
  return Array.from({ length: GLYPH_W }, (_, c) => {
    let v = 0;
    for (let r = 0; r < GLYPH_H; r++) if (g[r][c] === '#') v |= 1 << r;
    return v;
  });
}

/** The code as people would write it: the five columns in hex, '7E 09 09 09 7E'. */
export function glyphCode(ch: string): string | null {
  const cols = glyphColumns(ch);
  return cols ? cols.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ') : null;
}

const BY_CODE = new Map<string, string>();
for (const ch of Object.keys(GLYPHS)) {
  const code = glyphCode(ch)!;
  if (BY_CODE.has(code)) throw new Error(`two glyphs share a pattern: ${ch} and ${BY_CODE.get(code)}`);
  BY_CODE.set(code, ch);
}

/** The letter a woven pattern shows (capitals only; accents dropped), or null if the alphabet has no such letter. */
export function foldChar(ch: string): string | null {
  const up = stripAccents(ch.toUpperCase());
  if (GLYPHS[up]) return up;
  if (ch === '\n' || ch === '\t' || ch === ' ') return ' ';
  return null;
}

/** What the far end can read of `text`: capitals, letters it can weave, nothing else. */
export function weavable(text: string): string {
  return Array.from(text)
    .map((c) => foldChar(c) ?? '')
    .join('');
}

/** Text into units: one per letter it can weave, `code` its five columns. */
export function encodeWoven(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of Array.from(text)) {
    const f = foldChar(ch);
    if (f === null) continue;
    const cols = glyphColumns(f)!;
    out.push({ char: ch, code: glyphCode(f)!, bits: cols.flatMap((v) => Array.from({ length: GLYPH_H }, (_, r) => (v >> r) & 1)), kind: 'char' });
  }
  return out;
}

export function decodeWoven(units: Unit[]): string {
  return units.map((u) => BY_CODE.get(u.code) ?? '�').join('');
}

/** Is thread k lifted by the ground weave on pick p? (Selvedges: plain, alternating.) */
export function groundLift(ground: Ground, k: number, p: number): boolean {
  if (ground === 'none') return false;
  if (k === 0) return p % 2 === 0;
  if (k === THREADS - 1) return p % 2 === 1;
  if (ground === 'tabby') return (k + p) % 2 === 1;
  return ((((k - 2 * p) % 5) + 5) % 5) === 0;
}

/** The figure: which threads one glyph column lifts (threads 2–15 by the 1-based count, 1–14 as indices). */
function columnThreads(colValue: number): boolean[] {
  const row = Array.from({ length: THREADS }, () => false);
  for (let r = 0; r < GLYPH_H; r++) {
    if (!((colValue >> r) & 1)) continue;
    for (let s = 0; s < SCALE; s++) row[1 + r * SCALE + s] = true;
  }
  return row;
}

/**
 * Point paper for some text: one row per pick, 16 squares each, true where a
 * thread must lift (the figure, with the ground under it).
 */
export function designFor(text: string, ground: Ground = 'satin', startPick = 0): boolean[][] {
  const rows: boolean[][] = [];
  for (const ch of Array.from(text)) {
    const f = foldChar(ch);
    if (f === null) continue;
    const cols = glyphColumns(f)!;
    const picks: boolean[][] = [];
    for (const v of cols) for (let s = 0; s < SCALE; s++) picks.push(columnThreads(v));
    for (let s = 0; s < GAP; s++) picks.push(columnThreads(0));
    for (const p of picks) {
      const n = startPick + rows.length;
      rows.push(p.map((on, k) => on || groundLift(ground, k, n)));
    }
  }
  return rows;
}

/**
 * Read letters from woven picks, the way your friend reads the ribbon: a
 * letter's square is drawn where all four of its cells show the warp. Picks
 * are taken twelve at a time from the first; an incomplete last letter is
 * left unread. Patterns that are no letter read as U+FFFD.
 */
export function readWoven(picks: boolean[][]): string {
  let out = '';
  for (let i = 0; i + PICKS_PER_LETTER <= picks.length; i += PICKS_PER_LETTER) {
    const cols: number[] = [];
    for (let c = 0; c < GLYPH_W; c++) {
      let v = 0;
      for (let r = 0; r < GLYPH_H; r++) {
        let all = true;
        for (let dp = 0; dp < SCALE; dp++)
          for (let dk = 0; dk < SCALE; dk++) if (!picks[i + c * SCALE + dp]?.[1 + r * SCALE + dk]) all = false;
        if (all) v |= 1 << r;
      }
      cols.push(v);
    }
    const code = cols.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    out += BY_CODE.get(code) ?? '�';
  }
  return out;
}

/**
 * How many characters of `message` a ribbon reading `woven` carries: the
 * message is folded as the loom weaves it (capitals; characters it cannot
 * weave are skipped) and matched against the ribbon from the start.
 */
export function carriedChars(message: string, woven: string): number {
  const w = Array.from(woven);
  let j = 0;
  let n = 0;
  for (const ch of Array.from(message)) {
    const f = foldChar(ch);
    if (f === null) {
      // a character the loom cannot weave is left out, and counts as gone with the letters round it
      n++;
      continue;
    }
    if (j >= w.length || w[j] !== f) break;
    j++;
    n++;
  }
  return n;
}
