/**
 * The shapes of the punched card: where its holes may be, how big it is, what
 * is printed on it. Three families, one part:
 *
 *   jacquardFormat({ hooks })  a loom card: rows of eight hole positions, one per
 *                              hook, laced into a chain; peg holes at the ends
 *   hollerithFormat({ … })     Hollerith's census card: round holes, each
 *                              position a meaning (sex, age group, birthplace …)
 *   IBM_80                     IBM's 80-column card (1928): twelve rows of
 *                              rectangular holes; a column is a character
 *
 * Positions are (row, col): `row` runs across the card's short side (row 0 at
 * the top edge), `col` along its long side (col 0 at the left). On a Jacquard
 * card a column is one "short row" of eight hooks, and position index
 * `col * rows + row` is the hook number; on an IBM card a column is one
 * character and the rows are 12, 11, 0, 1 … 9.
 *
 * Sizes are millimetres on the card face, from its top-left corner, long side
 * horizontal. Sources are given on each format (`source`).
 */

export type CardKind = 'jacquard' | 'hollerith' | 'ibm';

export interface ExtraHole {
  x: number;
  y: number;
  /** Diameter, mm. */
  d: number;
  what: 'peg' | 'lace';
}

export interface CardFormat {
  kind: CardKind;
  /** 'Jacquard card, 16 hooks (French index)', 'IBM 80-column card'. */
  name: string;
  /** Hole positions across the short side (Jacquard: the eight of a short row; IBM: twelve punching rows). */
  rows: number;
  /** Hole positions along the long side (Jacquard: short rows; IBM: 80 columns). */
  cols: number;
  /** Card length (long side) and width (short side), mm. */
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  hole: { shape: 'round' | 'rect'; /** along the long side */ alongMm: number; /** across */ acrossMm: number };
  /** Centre of hole position (row, col), mm from the top-left corner. */
  holeAt(row: number, col: number): { x: number; y: number };
  /** One label per row ('12', '11', '0' … '9' on an IBM card; '1' … '8' on a loom card). */
  rowLabels: string[];
  /** Holes that are not data: a Jacquard card's peg holes (the cylinder's pegs hold it square) and lacing holes. */
  extraHoles: ExtraHole[];
  cornerCut: 'top-left' | 'top-right' | null;
  /** Digits printed on the face in each position (IBM's general-purpose card face). */
  printed: boolean;
  /** Card stock colour (CSS). */
  stock: string;
  /** Where the figures come from. */
  source: string;
}

const INCH = 25.4;

/**
 * A Jacquard card for a machine of `hooks` hooks, in rows of `depth` (eight in
 * every machine since Jacquard's: "Jacquard's machine contained eight rows of
 * needles and uprights, where Vaucanson had a double row").
 *
 * Cut to the French index as Posselt gives it for a 200 machine (1888): a card
 * 2 5/16 in wide, holes about a quarter-inch apart, a 3/8 in peg hole near
 * each end for the cylinder's brass pegs, and small holes for the lacing that
 * ties the cards into a chain. A 200 card is 9 5/8 in long for 26 short rows;
 * a card for fewer hooks is shorter by the same pitch.
 */
export function jacquardFormat(opts: { hooks: number; depth?: number; name?: string }): CardFormat {
  const depth = Math.max(1, Math.round(opts.depth ?? 8));
  const cols = Math.max(1, Math.ceil(opts.hooks / depth));
  const width = (2 + 5 / 16) * INCH; // 58.7 mm
  const pitchAlong = 6.6;
  const end = 27; // from each end to the first and last short row: peg hole and lacing
  const margin = 7.4;
  const pitchAcross = (width - 2 * margin) / Math.max(1, depth - 1);
  const length = 2 * end + pitchAlong * (cols - 1);
  const extra: ExtraHole[] = [];
  for (const x of [13, length - 13]) extra.push({ x, y: width / 2, d: (3 / 8) * INCH, what: 'peg' });
  for (const x of [4.5, length - 4.5]) for (const f of [0.18, 0.5, 0.82]) extra.push({ x, y: width * f, d: 2.4, what: 'lace' });
  return {
    kind: 'jacquard',
    name: opts.name ?? `Jacquard card, ${opts.hooks} hooks (French index)`,
    rows: depth,
    cols,
    lengthMm: length,
    widthMm: width,
    thicknessMm: 1.2,
    hole: { shape: 'round', alongMm: 4.2, acrossMm: 4.2 },
    holeAt: (r, c) => ({ x: end + c * pitchAlong, y: margin + r * pitchAcross }),
    rowLabels: Array.from({ length: depth }, (_, i) => String(i + 1)),
    extraHoles: extra,
    cornerCut: null,
    printed: false,
    stock: '#d9c9a3',
    source:
      'E. A. Posselt, The Jacquard Machine Analyzed and Explained (Philadelphia, 1888): cards of a 200 machine 2 5/16 in wide and 9 5/8 in long, 26 rows of 8 holes, peg holes 3/8 in, and lacing; H. W. Nelson, Jacquard Machines (1909): hooks and needles in rows of eight.',
  };
}

export interface HollerithOptions {
  /** Places across the short side and along the long side (default 12 and 24: Hollerith's 288). */
  rows?: number;
  cols?: number;
  /** Card length (long side) and width (short side), mm (default 6 5/8 × 3 1/4 in). */
  lengthMm?: number;
  widthMm?: number;
  /**
   * The places' pitch, mm: each place a square this size, hole centre to hole centre (default
   * 1/4 in). If the places don't fit on the card at this pitch, it shrinks to fit.
   */
  pitchMm?: number;
  /** From the card's left and top edges to the first place's edge, mm (default: the places centred on the card). */
  marginMm?: { left?: number; top?: number };
  /** Hole diameter, mm (default 3/16 in, assumed). */
  holeMm?: number;
  name?: string;
}

/**
 * Hollerith's round-hole census card. Every position has its own meaning: the
 * card records answers, not characters.
 *
 * Hollerith's own account of the 1890 census card (1894, p. 679): "In the
 * United States Census we used cards of 3 1/4 inches by 6 5/8 inches, the
 * surface of which was divided into 288 imaginary spaces 1/4 inch square. To
 * each of these spaces some particular value or meaning is assigned." The
 * defaults are that card: 288 places of 1/4 in in 12 rows of 24 (the only
 * arrangement of 288 quarter-inch places that fits it), a 6 × 3 in field of
 * places centred on the 6 5/8 × 3 1/4 in card, so 5/16 in from each end and
 * 1/8 in from the top and bottom edges to the first places, and hole centres
 * 7/16 in and 1/4 in from the left and top edges. Where the field sits on the
 * card (centred), the hole size (3/16 in) and the stock's colour are ASSUMED:
 * pass `marginMm` and `holeMm` when you know better. (The later 7 3/8 × 3 1/4
 * in card is IBM_80's size.)
 */
export function hollerithFormat(opts: HollerithOptions = {}): CardFormat {
  const rows = Math.max(1, Math.round(opts.rows ?? 12));
  const cols = Math.max(1, Math.round(opts.cols ?? 24));
  const length = opts.lengthMm ?? 6.625 * INCH;
  const width = opts.widthMm ?? 3.25 * INCH;
  const pitch = opts.pitchMm ?? 0.25 * INCH;
  const holeD = opts.holeMm ?? (3 / 16) * INCH;
  const px = Math.min(pitch, length / cols);
  const py = Math.min(pitch, width / rows);
  // from the card's edges to the first place's centre
  const x0 = (opts.marginMm?.left ?? (length - cols * px) / 2) + px / 2;
  const y0 = (opts.marginMm?.top ?? (width - rows * py) / 2) + py / 2;
  return {
    kind: 'hollerith',
    name: opts.name ?? `Hollerith census card (${rows} × ${cols}, round holes)`,
    rows,
    cols,
    lengthMm: length,
    widthMm: width,
    thicknessMm: 0.18,
    hole: { shape: 'round', alongMm: holeD, acrossMm: holeD },
    holeAt: (r, c) => ({ x: x0 + c * px, y: y0 + r * py }),
    rowLabels: Array.from({ length: rows }, (_, i) => String(i + 1)),
    extraHoles: [],
    cornerCut: 'top-left',
    printed: false,
    stock: '#e8dcba',
    source:
      'H. Hollerith, "The Electrical Tabulating Machine", Journal of the Royal Statistical Society 57:4 (Dec. 1894), 678–689, p. 679: cards of 3 1/4 × 6 5/8 in, "divided into 288 imaginary spaces 1/4 inch square", each with its own meaning; D. W. Jones, "Punched Cards" (University of Iowa): 0.007 in stock. The field of places centred on the card, the 3/16 in holes and the colour are assumed.',
  };
}

/** The 1890 census card (Hollerith 1894): 288 places 1/4 in square, 12 × 24, on a 6 5/8 × 3 1/4 in card. */
export const HOLLERITH_1890: CardFormat = hollerithFormat();

/**
 * IBM's 80-column card (1928; twelve rows from 1930): 7 3/8 × 3 1/4 in, 0.007
 * in stock; columns 0.087 in apart, the first 0.251 in from the left edge;
 * rows 0.25 in apart, the 12 row 0.25 in from the top edge; rectangular holes
 * 0.055 in wide and 0.125 in tall (ANSI X3.21). Rows top to bottom: 12, 11, 0,
 * 1 … 9 (see src/codes/card.ts for what each column's punches mean).
 */
export const IBM_80: CardFormat = {
  kind: 'ibm',
  name: 'IBM 80-column card',
  rows: 12,
  cols: 80,
  lengthMm: 7.375 * INCH,
  widthMm: 3.25 * INCH,
  thicknessMm: 0.007 * INCH,
  hole: { shape: 'rect', alongMm: 0.055 * INCH, acrossMm: 0.125 * INCH },
  holeAt: (r, c) => ({ x: (0.251 + c * 0.087) * INCH, y: (0.25 + r * 0.25) * INCH }),
  rowLabels: ['12', '11', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
  extraHoles: [],
  cornerCut: 'top-left',
  printed: true,
  stock: '#efe4c4',
  source:
    'D. W. Jones, "Punched Cards" (University of Iowa): 7 3/8 × 3 1/4 × 0.007 in, rectangular-hole 80-column format from 1928; ANSI X3.21-1967 (rectangular holes in twelve-row punched cards): 0.087 in column pitch, 0.25 in row pitch, 0.055 × 0.125 in holes; Wikipedia, "Punched card": twelve rows from 1930.',
};

/** The IBM rows by their punch names, top to bottom. */
export const IBM_ROWS = [12, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** IBM readers fed the card face down, 9 edge first: rows pass the brushes 9, 8 … 1, 0, 11, 12 (as row indices). */
export const IBM_NINE_EDGE_FIRST: number[] = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
