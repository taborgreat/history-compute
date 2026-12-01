/**
 * The character ROM: how a video terminal turned a character code into dots.
 *
 * The terminal's screen memory holds character CODES, not dots. Every time
 * the beam sweeps a line of the screen, the video circuit reads each code of
 * that text row from memory, and a read-only memory chip gives the row of dots
 * for that code and that scan line: the code picks a group of locations, the
 * scan counter picks one within the group. A shift register sends the eight
 * dots out one at a time while the beam crosses the character's cell.
 *
 * The geometry here is the DEC VT100's (VT100 Technical Manual, EK-VT100-TM,
 * §4.6): the ROM gives eight dots for each of ten scans of a character row
 * ("the ROM contains data in only 10 out of 16 locations"), so it holds 128
 * codes × 16 locations × 8 bits = 2 KB. On the screen each character takes a
 * cell ten dots wide and ten scans high in 80-column mode (nine dots wide in
 * 132-column mode): "There are 800 dots in a scan and the raster is made of
 * 240 scans". The two or three dots after the ROM's eight are the last dot
 * repeated (only line-drawing characters reach that far), and every dot is
 * stretched by one dot time ("dot stretching": the video is delayed one dot
 * and ORed with itself), so a single dot in the ROM lights two on the screen.
 * Double-width lines show each dot twice across; double-height lines show
 * each ROM row on two scans, the top half of the letter on one line of the
 * screen and the bottom half on the next.
 *
 * The letter shapes are this bench's own design, drawn for the same grid
 * (capitals seven scans high on scans 1–7, small letters five, descenders on
 * scans 8–9), not copied from DEC's ROM. The line-drawing pieces sit at codes
 * 0–31, which never reach screen memory as characters.
 */
import { Bitmap } from './bitmap';

/** Dots per ROM row (one byte). */
export const ROM_COLUMNS = 8;
/** Scans of a character row that the ROM fills. */
export const ROM_ROWS = 10;
/** Locations set aside per character (the scan counter is four bits). */
export const ROM_SLOTS = 16;

export interface CharRom {
  readonly name: string;
  /** 128 × 16 bytes: byte (code × 16 + scan) is that scan's eight dots, the leftmost in bit 7. */
  readonly data: Uint8Array;
  readonly codes: number;
}

/**
 * Glyph sheet: each entry gives rows 1, 2, 3… of the glyph as seven-dot
 * strings ('#' a dot); '-' is a blank row; rows not given are blank. Row 0 is
 * the blank scan between text rows. Line-drawing pieces use all eight columns.
 */
const SHEET: Record<string, string> = {
  ' ': '',
  '!': '...#... ...#... ...#... ...#... ...#... - ...#...',
  '"': '.#..#.. .#..#.. .#..#..',
  '#': '.#..#.. .#..#.. ####### .#..#.. ####### .#..#.. .#..#..',
  $: '...#... .#####. #..#... .#####. ...#..# .#####. ...#...',
  '%': '##....# ##...#. ....#.. ...#... ..#.... .#...## #....##',
  '&': '.##.... #..#... #..#... .##.... #..#..# #...##. .###..#',
  "'": '...#... ...#... ..#....',
  '(': '....#.. ...#... ..#.... ..#.... ..#.... ...#... ....#..',
  ')': '..#.... ...#... ....#.. ....#.. ....#.. ...#... ..#....',
  '*': '- .#...#. ..#.#.. ####### ..#.#.. .#...#.',
  '+': '- ...#... ...#... ####### ...#... ...#...',
  ',': '- - - - - ...#... ...#... ..#....',
  '-': '- - - .#####.',
  '.': '- - - - - - ...#...',
  '/': '......# .....#. ....#.. ...#... ..#.... .#..... #......',
  '0': '.#####. #....## #...#.# #..#..# #.#...# ##....# .#####.',
  '1': '...#... ..##... .#.#... ...#... ...#... ...#... .#####.',
  '2': '.#####. #.....# ......# ..####. .#..... #...... #######',
  '3': '####### .....#. ....#.. ...###. ......# #.....# .#####.',
  '4': '....#.. ...##.. ..#.#.. .#..#.. ####### ....#.. ....#..',
  '5': '####### #...... ######. ......# ......# #.....# .#####.',
  '6': '..####. .#..... #...... ######. #.....# #.....# .#####.',
  '7': '####### ......# .....#. ....#.. ...#... ..#.... ..#....',
  '8': '.#####. #.....# #.....# .#####. #.....# #.....# .#####.',
  '9': '.#####. #.....# #.....# .###### ......# .....#. .####..',
  ':': '- - ...#... - - - ...#...',
  ';': '- - ...#... - - - ...#... ...#... ..#....',
  '<': '.....#. ....#.. ...#... ..#.... ...#... ....#.. .....#.',
  '=': '- - ####### - #######',
  '>': '.#..... ..#.... ...#... ....#.. ...#... ..#.... .#.....',
  '?': '.#####. #.....# ......# ....##. ...#... - ...#...',
  '@': '.#####. #.....# #..#### #.#...# #..#### #...... .#####.',
  A: '...#... ..#.#.. .#...#. #.....# ####### #.....# #.....#',
  B: '######. #.....# #.....# ######. #.....# #.....# ######.',
  C: '.#####. #.....# #...... #...... #...... #.....# .#####.',
  D: '#####.. #....#. #.....# #.....# #.....# #....#. #####..',
  E: '####### #...... #...... #####.. #...... #...... #######',
  F: '####### #...... #...... #####.. #...... #...... #......',
  G: '.#####. #.....# #...... #..#### #.....# #.....# .#####.',
  H: '#.....# #.....# #.....# ####### #.....# #.....# #.....#',
  I: '.#####. ...#... ...#... ...#... ...#... ...#... .#####.',
  J: '....### .....#. .....#. .....#. .....#. #....#. .####..',
  K: '#.....# #....#. #...#.. ####... #...#.. #....#. #.....#',
  L: '#...... #...... #...... #...... #...... #...... #######',
  M: '#.....# ##...## #.#.#.# #..#..# #.....# #.....# #.....#',
  N: '#.....# ##....# #.#...# #..#..# #...#.# #....## #.....#',
  O: '.#####. #.....# #.....# #.....# #.....# #.....# .#####.',
  P: '######. #.....# #.....# ######. #...... #...... #......',
  Q: '.#####. #.....# #.....# #.....# #...#.# #....#. .####.#',
  R: '######. #.....# #.....# ######. #...#.. #....#. #.....#',
  S: '.#####. #.....# #...... .#####. ......# #.....# .#####.',
  T: '####### ...#... ...#... ...#... ...#... ...#... ...#...',
  U: '#.....# #.....# #.....# #.....# #.....# #.....# .#####.',
  V: '#.....# #.....# #.....# .#...#. .#...#. ..#.#.. ...#...',
  W: '#.....# #.....# #.....# #..#..# #.#.#.# ##...## #.....#',
  X: '#.....# .#...#. ..#.#.. ...#... ..#.#.. .#...#. #.....#',
  Y: '#.....# .#...#. ..#.#.. ...#... ...#... ...#... ...#...',
  Z: '####### .....#. ....#.. ...#... ..#.... .#..... #######',
  '[': '.####.. .#..... .#..... .#..... .#..... .#..... .####..',
  '\\': '#...... .#..... ..#.... ...#... ....#.. .....#. ......#',
  ']': '..####. .....#. .....#. .....#. .....#. .....#. ..####.',
  '^': '...#... ..#.#.. .#...#. #.....#',
  _: '- - - - - - - #######',
  '`': '..#.... ...#... ....#..',
  a: '- - .####.. .....#. .#####. #....#. .####.#',
  b: '#...... #...... #.####. ##....# #.....# ##....# #.####.',
  c: '- - .#####. #...... #...... #...... .#####.',
  d: '......# ......# .####.# #....## #.....# #....## .####.#',
  e: '- - .#####. #.....# ####### #...... .#####.',
  f: '...###. ..#...# ..#.... #####.. ..#.... ..#.... ..#....',
  g: '- - .####.# #....## #.....# #....## .####.# ......# .#####.',
  h: '#...... #...... #.####. ##....# #.....# #.....# #.....#',
  i: '...#... - ..##... ...#... ...#... ...#... ..###..',
  j: '.....#. - ....##. .....#. .....#. .....#. .....#. #....#. .####..',
  k: '#...... #...... #...#.. #..#... ###.... #..#... #...#..',
  l: '..##... ...#... ...#... ...#... ...#... ...#... ..###..',
  m: '- - ######. #..#..# #..#..# #..#..# #..#..#',
  n: '- - #.####. ##....# #.....# #.....# #.....#',
  o: '- - .#####. #.....# #.....# #.....# .#####.',
  p: '- - #.####. ##....# #.....# ##....# #.####. #...... #......',
  q: '- - .####.# #....## #.....# #....## .####.# ......# ......#',
  r: '- - #.####. ##....# #...... #...... #......',
  s: '- - .#####. #...... .#####. ......# ######.',
  t: '..#.... ..#.... ######. ..#.... ..#.... ..#...# ...###.',
  u: '- - #.....# #.....# #.....# #....## .####.#',
  v: '- - #.....# #.....# .#...#. ..#.#.. ...#...',
  w: '- - #.....# #.....# #..#..# #..#..# .##.##.',
  x: '- - #.....# .#...#. ...#... .#...#. #.....#',
  y: '- - #.....# #.....# #.....# #....## .####.# ......# .#####.',
  z: '- - ####### ....#.. ...#... ..#.... #######',
  '{': '....##. ...#... ...#... .##.... ...#... ...#... ....##.',
  '|': '...#... ...#... ...#... ...#... ...#... ...#... ...#... ...#...',
  '}': '.##.... ...#... ...#... ....##. ...#... ...#... .##....',
  '~': '.##.... #..#..# ....##.',
};

/**
 * DEC's "special graphics" set (VT100 User Guide, Table 3-9), at ROM codes
 * 0–31: the character 0x5F + n of the set is ROM code n. The line-drawing
 * pieces run to the cell's edges so that neighbouring cells join: the eighth
 * column is lit, and the terminal repeats it across the gap. The horizontal
 * bars at scans 1, 3, 5, 7 and 9 (for plotting) stand on ROM rows 0, 2, 4,
 * 6 and 8, the line pieces crossing on row 4 (scan 5). The control pictures
 * (HT, FF, CR, LF, NL, VT) are two small capitals, one above and to the left
 * of the other, as on DEC's screens; every other glyph keeps to seven columns.
 * The shapes are the bench's own.
 */
const SPECIAL: [string, number, string][] = [
  // char, ROM code, rows 0–9 (eight dots wide)
  ['◆', 0x01, '- ...#.... ..###... .#####.. #######. .#####.. ..###... ...#....'],
  ['▒', 0x02, '#.#.#.#. .#.#.#.# #.#.#.#. .#.#.#.# #.#.#.#. .#.#.#.# #.#.#.#. .#.#.#.# #.#.#.#. .#.#.#.#'],
  ['␉', 0x03, '- #..#.... ####.... #..#.... #..#.... ...###.. ....#... ....#... ....#...'],
  ['␌', 0x04, '- ###..... #....... ##...... #....... ...###.. ...#.... ...##... ...#....'],
  ['␍', 0x05, '- .##..... #....... #....... .##..... ...###.. ...#..#. ...###.. ...#..#.'],
  ['␊', 0x06, '- #....... #....... #....... ###..... ...###.. ...#.... ...##... ...#....'],
  ['°', 0x07, '- ..##.... .#..#... ..##....'],
  ['±', 0x08, '- ...#.... ...#.... #######. ...#.... ...#.... - #######.'],
  ['␤', 0x09, '- #..#.... ##.#.... #.##.... #..#.... ...#.... ...#.... ...#.... ...###..'],
  ['␋', 0x0a, '- #..#.... #..#.... #..#.... .##..... ...###.. ....#... ....#... ....#...'],
  ['┘', 0x0b, '...#.... ...#.... ...#.... ...#.... ####.... - - - - -'],
  ['┐', 0x0c, '- - - - ####.... ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['┌', 0x0d, '- - - - ...##### ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['└', 0x0e, '...#.... ...#.... ...#.... ...#.... ...##### - - - - -'],
  ['┼', 0x0f, '...#.... ...#.... ...#.... ...#.... ######## ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['⎺', 0x10, '########'],
  ['⎻', 0x11, '- - ########'],
  ['─', 0x12, '- - - - ########'],
  ['⎼', 0x13, '- - - - - - ########'],
  ['⎽', 0x14, '- - - - - - - - ########'],
  ['├', 0x15, '...#.... ...#.... ...#.... ...#.... ...##### ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['┤', 0x16, '...#.... ...#.... ...#.... ...#.... ####.... ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['┴', 0x17, '...#.... ...#.... ...#.... ...#.... ######## - - - - -'],
  ['┬', 0x18, '- - - - ######## ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['│', 0x19, '...#.... ...#.... ...#.... ...#.... ...#.... ...#.... ...#.... ...#.... ...#.... ...#....'],
  ['≤', 0x1a, '- .....#.. ...##... .##..... ...##... .....#.. - .#####..'],
  ['≥', 0x1b, '- .#...... ..##.... ....##.. ..##.... .#...... - .#####..'],
  ['π', 0x1c, '- - - .######. ..#..#.. ..#..#.. ..#..#.. .#...#..'],
  ['≠', 0x1d, '- .....#.. ....#... #######. ...#.... #######. ..#..... .#......'],
  ['£', 0x1e, '- ..###... .#...#.. .#...... ####.... .#...... .#...... #######.'],
  ['·', 0x1f, '- - - - ...#....'],
];

function rowsOf(spec: string, firstRow: number): number[] {
  const out = new Array<number>(ROM_ROWS).fill(0);
  if (!spec.trim()) return out;
  spec
    .trim()
    .split(/\s+/)
    .forEach((tok, i) => {
      const r = firstRow + i;
      if (r >= ROM_ROWS || tok === '-') return;
      let byte = 0;
      for (let c = 0; c < Math.min(8, tok.length); c++) if (tok[c] === '#') byte |= 0x80 >> c;
      out[r] = byte;
    });
  return out;
}

/**
 * The VT52's graphics set (ESC F: DEC, DECscope User's Manual, EK-VT5X-OP-001,
 * 1975, Appendix B; the names as in xterm's vttests/vt52chars.pl): in
 * graphics mode the characters 0x5F–0x7E show these instead, at ROM codes
 * 0–31 of the VT52's ROM (0x5F + n is code n). 0x5F shows a blank and 0x60
 * is reserved (blank). The bars "at scan 0" to "at scan 7", for plotting
 * eight levels to a line, stand on ROM rows 0 to 7; the subscripts sit low in
 * the cell. The shapes are the bench's own.
 */
const VT52_SPECIAL: [string, number, string][] = [
  ['█', 0x02, '######## ######## ######## ######## ######## ######## ######## ######## ######## ########'],
  ['¹', 0x03, '- .#....#. ##....#. .#...#.. ###..#.. ....#... ....#... ...#....'],
  ['³', 0x04, '- ###...#. .##...#. ..#..#.. ###..#.. ....#... ....#... ...#....'],
  ['⁵', 0x05, '- ###...#. ##....#. ..#..#.. ##...#.. ....#... ....#... ...#....'],
  ['⁷', 0x06, '- ###...#. ..#...#. .#...#.. .#...#.. ....#... ....#... ...#....'],
  ['°', 0x07, '- ..##.... .#..#... ..##....'],
  ['±', 0x08, '- ...#.... ...#.... #######. ...#.... ...#.... - #######.'],
  ['→', 0x09, '- - ....#... .....#.. #######. .....#.. ....#...'],
  ['…', 0x0a, '- - - - - - #..#..#.'],
  ['÷', 0x0b, '- - ...#.... - #######. - ...#....'],
  ['↓', 0x0c, '- ...#.... ...#.... ...#.... ...#.... #..#..#. .#.#.#.. ..###... ...#....'],
  ['▔', 0x0d, '########'],
  ['🭶', 0x0e, '- ########'],
  ['🭷', 0x0f, '- - ########'],
  ['🭸', 0x10, '- - - ########'],
  ['🭹', 0x11, '- - - - ########'],
  ['🭺', 0x12, '- - - - - ########'],
  ['🭻', 0x13, '- - - - - - ########'],
  ['▁', 0x14, '- - - - - - - ########'],
  ['₀', 0x15, '- - - - - ..##.... .#..#... .#..#... .#..#... ..##....'],
  ['₁', 0x16, '- - - - - ...#.... ..##.... ...#.... ...#.... ..###...'],
  ['₂', 0x17, '- - - - - ..##.... .#..#... ...#.... ..#..... .####...'],
  ['₃', 0x18, '- - - - - .###.... ....#... ..##.... ....#... .###....'],
  ['₄', 0x19, '- - - - - .#..#... .#..#... .####... ....#... ....#...'],
  ['₅', 0x1a, '- - - - - .####... .#...... .###.... ....#... .###....'],
  ['₆', 0x1b, '- - - - - ..##.... .#...... .###.... .#..#... ..##....'],
  ['₇', 0x1c, '- - - - - .####... ....#... ...#.... ..#..... ..#.....'],
  ['₈', 0x1d, '- - - - - ..##.... .#..#... ..##.... .#..#... ..##....'],
  ['₉', 0x1e, '- - - - - ..##.... .#..#... ..###... ....#... ..##....'],
  ['¶', 0x1f, '- .#####.. ###..#.. ###..#.. .##..#.. ..#..#.. ..#..#.. ..#..#..'],
];

function buildRom(special: readonly [string, number, string][]): Uint8Array {
  const data = new Uint8Array(128 * ROM_SLOTS);
  for (const [ch, spec] of Object.entries(SHEET)) {
    const code = ch.charCodeAt(0);
    rowsOf(spec, 1).forEach((b, r) => (data[code * ROM_SLOTS + r] = b));
  }
  for (const [, code, spec] of special) rowsOf(spec, 0).forEach((b, r) => (data[code * ROM_SLOTS + r] = b));
  return data;
}

/** This bench's terminal character ROM: printable ASCII 0x20–0x7E, and the VT100's special graphics at 0–31. */
export const BENCH_ROM: CharRom = { name: 'the bench’s terminal ROM (8 × 10 dots)', data: buildRom(SPECIAL), codes: 128 };

/** The special graphics characters the ROM holds (the VT100's set), and their ROM codes. */
export const ROM_SPECIAL_GRAPHICS: ReadonlyMap<string, number> = new Map(SPECIAL.map(([ch, code]) => [ch, code]));

/** The VT52's ROM: the same letters, and the VT52's graphics set at 0–31 (shown in its graphics mode, ESC F). */
export const VT52_ROM: CharRom = { name: 'the bench’s VT52 ROM (8 × 10 dots)', data: buildRom(VT52_SPECIAL), codes: 128 };

/**
 * The VT52's graphics characters and their ROM codes in VT52_ROM. The
 * fractions read as their superscript numerals (¹ ³ ⁵ ⁷: "1/" …), the bars at
 * scans 1–6 as Unicode's horizontal eighth blocks (U+1FB76–1FB7B).
 */
export const VT52_GRAPHICS: ReadonlyMap<string, number> = new Map(VT52_SPECIAL.map(([ch, code]) => [ch, code]));

/** The eight dots (one byte, leftmost dot in bit 7) for a code on one scan (0–15; scans 10–15 are empty). */
export function romByte(rom: CharRom, code: number, scan: number): number {
  if (scan < 0 || scan >= ROM_SLOTS) return 0;
  return rom.data[(code & 0x7f) * ROM_SLOTS + scan];
}

/** The ROM address for a code and scan: what the video circuit puts on the chip's address pins. */
export function romAddress(code: number, scan: number): number {
  return (code & 0x7f) * ROM_SLOTS + (scan & 15);
}

/** The ROM code a character is drawn with (printable ASCII as itself, line-drawing pieces at 0–31), or null. */
export function romCodeFor(ch: string): number | null {
  const sp = ROM_SPECIAL_GRAPHICS.get(ch);
  if (sp !== undefined) return sp;
  const c = ch.codePointAt(0) ?? 0;
  return c >= 0x20 && c < 0x7f ? c : null;
}

/** A character's ROM picture as rows of text ('#'/'.'), ten rows of eight. */
export function romGlyphRows(rom: CharRom, code: number): string[] {
  const out: string[] = [];
  for (let r = 0; r < ROM_ROWS; r++) {
    const b = romByte(rom, code, r);
    let s = '';
    for (let c = 0; c < ROM_COLUMNS; c++) s += b & (0x80 >> c) ? '#' : '.';
    out.push(s);
  }
  return out;
}

export interface VideoOptions {
  /** Dots per cell on the screen: 10 in 80-column mode, 9 in 132-column mode. */
  cellDots?: 9 | 10;
  /** Stretch every dot by one dot time (the VT100 always did). Default true. */
  stretch?: boolean;
  /** Repeat the ROM's last (eighth) dot across the rest of the cell, so line-drawing pieces join. Default true. */
  repeatLast?: boolean;
}

/**
 * The dots one ROM byte puts on the screen across one character cell: the
 * eight dots shifted out, the last one repeated to fill the cell, then the
 * whole stream stretched by one dot (the dot after a lit dot is lit too). The
 * stretch of a cell's last dot spills into the next cell's first dot; pass the
 * previous cell's last stretched-out dot as `carryIn` to get that exactly.
 */
export function videoDots(byte: number, o: VideoOptions = {}, carryIn = 0): number[] {
  const cell = o.cellDots ?? 10;
  const raw: number[] = [];
  for (let c = 0; c < ROM_COLUMNS; c++) raw.push(byte & (0x80 >> c) ? 1 : 0);
  const last = o.repeatLast === false ? 0 : raw[ROM_COLUMNS - 1];
  while (raw.length < cell) raw.push(last);
  if (o.stretch === false) return raw;
  return raw.map((v, i) => (v || (i === 0 ? carryIn : raw[i - 1]) ? 1 : 0));
}

export type LineSize = 'normal' | 'double-width' | 'double-top' | 'double-bottom';

/** Which ROM row a scan of a text row shows (double-height lines show each ROM row on two scans). */
export function romRowForScan(scan: number, size: LineSize): number {
  if (size === 'double-top') return Math.floor(scan / 2);
  if (size === 'double-bottom') return Math.floor(scan / 2) + ROM_ROWS / 2;
  return scan;
}

/** One row of text on a character screen: its codes and its line size. */
export interface RomTextRow {
  codes: readonly number[];
  size?: LineSize;
  /**
   * Each cell's attribute bits (ROM_ATTR: bold 1, underline 2, blink 4,
   * reverse 8), as a VT100 with the Advanced Video Option kept them beside
   * the codes. Left out: none.
   */
  attrs?: readonly number[];
}

/** Character attributes (a VT100 with the Advanced Video Option; SGR 1, 4, 5, 7). */
export const ROM_ATTR = { bold: 1, underline: 2, blink: 4, reverse: 8 } as const;

/** The scan the underline lights: the ninth of a character row's ten (VT100 Technical Manual). */
export const UNDERLINE_SCAN = 8;

export interface RomScreenOptions extends VideoOptions {
  /** The blink phase: false draws blinking characters blank (their off half). Default true. */
  blinkOn?: boolean;
  /**
   * The cursor, drawn by the video as the beam passes its cell: 'block'
   * reverses the whole cell, 'underline' lights `scans` across it (default
   * [8]: the VT100's; the VT52's and VT05's also light scan 9). Its column is
   * kept inside a double-width row's half.
   */
  cursor?: { row: number; col: number; style?: 'block' | 'underline'; scans?: readonly number[] } | null;
  /**
   * A bit array the size of the screen to receive the bold dots (the lit dots
   * of bold cells, which the screen shows brighter). Cleared first.
   */
  bright?: Bitmap;
}

/**
 * The whole screen as dots: every scan of every text row read out of the ROM,
 * as the beam paints it (ten scans to a text row; `columns` cells across,
 * each `cellDots` wide). A double-width or double-height row shows only the
 * first half of its cells. Returns a bit array (columns × cellDots) wide and
 * (rows × 10) scans tall.
 *
 * With attributes and a cursor, as the VT100's video drew them: blink blanks
 * the character's ROM dots in the off phase; after the dot stretching,
 * underline lights the ninth scan across the cell (not on the top half of a
 * double-height line) and reverse inverts the whole cell, ten dots by ten
 * scans; the cursor reverses its cell or underlines it. Bold dots go to
 * `bright` (the screen shows them at a higher intensity).
 */
export function rasterRomScreen(rom: CharRom, rows: readonly RomTextRow[], columns: number, o: RomScreenOptions = {}): Bitmap {
  const cell = o.cellDots ?? 10;
  const b = new Bitmap(columns * cell, rows.length * ROM_ROWS);
  const bright = o.bright ?? null;
  bright?.clear();
  const cursor = o.cursor ?? null;
  rows.forEach((row, r) => {
    const size = row.size ?? 'normal';
    const n = size === 'normal' ? columns : Math.floor(columns / 2);
    const codes = row.codes.slice(0, n);
    const cur = cursor && cursor.row === r ? cursor : null;
    if (!row.attrs && !cur && !bright) {
      for (let s = 0; s < ROM_ROWS; s++) {
        const dots = scanLine(rom, codes, s, size, o);
        for (let x = 0; x < Math.min(dots.length, b.width); x++) if (dots[x]) b.set(x, r * ROM_ROWS + s, 1);
      }
      return;
    }
    const wide = size !== 'normal';
    const curCol = cur ? Math.max(0, Math.min(cur.col, codes.length - 1)) : -1;
    const curScans = cur?.scans ?? [UNDERLINE_SCAN];
    const block = cur?.style === 'block';
    // one cell's dots as shifted out: the ROM's eight, then the last repeated (as videoDots, without the garbage)
    const raw = new Uint8Array(cell);
    const repeat = o.repeatLast !== false;
    for (let s = 0; s < ROM_ROWS; s++) {
      const y = r * ROM_ROWS + s;
      const romRow = romRowForScan(s, size);
      let x = 0;
      // the last dot of a cell, before stretching: its stretch spills into the next cell's first dot
      let carry = 0;
      for (let c = 0; c < codes.length; c++) {
        const a = row.attrs?.[c] ?? 0;
        let byte = romByte(rom, codes[c], romRow);
        if (a & ROM_ATTR.blink && o.blinkOn === false) byte = 0;
        for (let i = 0; i < ROM_COLUMNS; i++) raw[i] = (byte >> (7 - i)) & 1;
        for (let i = ROM_COLUMNS; i < cell; i++) raw[i] = repeat ? raw[ROM_COLUMNS - 1] : 0;
        let inv = (a & ROM_ATTR.reverse) !== 0;
        let under = (a & ROM_ATTR.underline) !== 0 && s === UNDERLINE_SCAN && size !== 'double-top';
        if (c === curCol) {
          if (block) inv = !inv;
          else if (curScans.includes(s)) under = true;
        }
        const bold = (a & ROM_ATTR.bold) !== 0;
        for (let i = 0; i < raw.length; i++) {
          let d = o.stretch === false ? raw[i] : raw[i] || (i === 0 ? carry : raw[i - 1]) ? 1 : 0;
          if (under) d = 1;
          if (inv) d ^= 1;
          if (d) {
            b.set(x, y, 1);
            if (bold) bright?.set(x, y, 1);
            if (wide) {
              b.set(x + 1, y, 1);
              if (bold) bright?.set(x + 1, y, 1);
            }
          }
          x += wide ? 2 : 1;
        }
        carry = raw[raw.length - 1];
      }
    }
  });
  return b;
}

/**
 * The dots of one scan of a whole text row: what the beam draws across the
 * screen on that scan. Each code is looked up in the ROM, shifted out, and
 * stretched; double-width and double-height lines show each dot twice across.
 */
export function scanLine(rom: CharRom, codes: readonly number[], scan: number, size: LineSize = 'normal', o: VideoOptions = {}): number[] {
  const row = romRowForScan(scan, size);
  const wide = size !== 'normal';
  const out: number[] = [];
  // the last dot of a cell, before stretching: its stretch spills into the next cell's first dot
  let carry = 0;
  for (const code of codes) {
    const byte = romByte(rom, code, row);
    const raw = videoDots(byte, { ...o, stretch: false });
    const dots = o.stretch === false ? raw : raw.map((v, i) => (v || (i === 0 ? carry : raw[i - 1]) ? 1 : 0));
    carry = raw[raw.length - 1];
    // double width: the dot clock is halved, so every dot (stretched in time) is twice as wide
    if (wide) for (const d of dots) out.push(d, d);
    else for (const d of dots) out.push(d);
  }
  return out;
}
