/**
 * The Map's geometry, headless: where every station sits on the tree, the
 * curves between them, the time axis, and a carried part's path from where it
 * was born to the 1986 lab. No DOM here, so it can be tested.
 *
 * Shape (spec 1.2): Branch M is the roots at the bottom; the branches are
 * columns rising through the years; every branch joins at Z; then H8, H9 and N
 * at the top. Time runs upward on a non-linear axis: the ancient span is
 * compressed (a log scale) into the roots, and 1790–1986 is spread out,
 * widest where the stations are thickest.
 *
 * Columns: the calculation line on the left (C, D, E, J, F), the messages line
 * on the right (A, B, H), and where they meet in the middle (I, G): the
 * teletype becoming the terminal (A7 → G3, G5) sits on that seam.
 */
import type { PartSpec } from '../contracts/part';
import { BRANCH_NAMES, STATIONS, type StationMeta } from '../stations/catalog';

/** The two big lines (spec 1.2), where they meet, the roots, and the join. */
export type Line = 'messages' | 'calculation' | 'meeting' | 'roots' | 'join';

export const LINE_OF: Record<string, Line> = {
  A: 'messages',
  B: 'messages',
  H: 'messages',
  C: 'calculation',
  D: 'calculation',
  E: 'calculation',
  J: 'calculation',
  F: 'calculation',
  G: 'meeting',
  I: 'meeting',
  M: 'roots',
  Z: 'join',
  N: 'join',
};

export const LINE_NAMES: Record<Line, string> = {
  calculation: 'Calculation',
  messages: 'Messages',
  meeting: 'Where they meet',
  roots: 'Marks by hand',
  join: 'The join',
};

/** Left to right. */
export const COLUMNS = ['C', 'D', 'E', 'J', 'F', 'I', 'G', 'A', 'B', 'H'] as const;

/** Short names for the column heads. The full names are BRANCH_NAMES. */
export const COLUMN_SHORT: Record<string, string> = {
  C: 'Calculation',
  D: 'Logic',
  E: 'Memory',
  J: 'Chips',
  F: 'Programming',
  I: 'Screens & input',
  G: 'Interactive',
  A: 'Messages',
  B: 'Switching',
  H: 'Networks',
};

/** A name short enough for a node. The hover card has the full title. */
export const SHORT_NAME: Record<string, string> = {
  m1: 'Tally marks',
  m2: 'Clay, cuneiform',
  m3: 'Ink, the book',
  m4: 'Computus',
  m5: 'Abacus',
  m6: 'Printing press',
  m7: 'Logarithms',
  m8: 'Pascal, Leibniz',
  a1: 'Optical telegraph',
  a2: 'Morse telegraph',
  a3: 'Stock ticker',
  a3b: 'Typewriter',
  a4: "Baudot's code",
  a5: 'Teleprinter',
  a6: 'ASCII',
  a7: 'Teletype 33',
  b1: 'Telephone',
  b2: 'Switchboard',
  b3: 'Strowger dial',
  b4: 'Crossbar',
  c1: 'Jacquard loom',
  c2: 'Babbage engines',
  c3: 'Hollerith',
  c4: 'Plugboards',
  d1: "Boole's algebra",
  d1b: "Turing's machine",
  d2: 'Shannon: relays',
  d3: 'Relay adder',
  d4: 'Z3, Mark I',
  d5: 'Tubes, flip-flop',
  d6: 'Colossus',
  d7: 'ENIAC',
  e1: 'Stored program',
  e2: 'Memory',
  e3: 'Transistor, IC',
  e4: 'Tape and disk',
  f1: 'Front panels',
  f2: 'Assembler',
  f3: 'Batch, FORTRAN',
  f4: 'System/360',
  g1: 'Whirlwind, SAGE',
  g2: 'PDP-1, Spacewar',
  g3: 'CTSS',
  g4: 'Multics',
  g5: 'Unix',
  g6: 'SCCS',
  h1: 'Packet switching',
  h2: 'ARPANET',
  h3: 'Ethernet',
  h4: 'TCP/IP',
  h5: 'Modems',
  h6: 'Email, UUCP',
  h7: 'Sockets',
  h8: 'DNS',
  h9: 'The Web',
  i1: 'VT100',
  i2: 'Sketchpad',
  i3: 'The mouse',
  i4: 'Xerox Alto',
  i5: 'Sun',
  i6: 'Fonts, PostScript',
  j1: 'Intel 4004',
  j2: 'EPROM',
  j3: 'Altair 8800',
  z: 'The 1986 lab',
  n: 'Now: the stack today',
};

/** Where a plain year would mislead. */
const YEAR_TEXT: Record<string, string> = {
  m1: '40,000 yrs ago',
  h8: '1983–87',
  h9: '1989–93',
  n: 'now',
};

export function yearText(s: StationMeta): string {
  return YEAR_TEXT[s.id] ?? (s.year < 0 ? `${-s.year} BCE` : String(s.year));
}

export function shortName(s: StationMeta): string {
  return SHORT_NAME[s.id] ?? s.name;
}

// ---- geometry -------------------------------------------------------------------

export const GEO = {
  /** Left margin for the year labels. */
  gutter: 62,
  colW: 110,
  nodeW: 98,
  nodeH: 34,
  /** Least space between two nodes stacked in one column. */
  minGap: 7,
  /** Room at the top for the sticky column heads. */
  padTop: 50,
  padRight: 8,
};

/** Pixels per year, from 1986 down to 1790: tight where few stations are, wide where many are. */
const SCALE: [year: number, pxPerYear: number][] = [
  [1986, 13],
  [1975, 16],
  [1935, 4.5],
  [1900, 5],
  [1850, 3],
  [1790, 0],
];

/** Distance below the 1986 line for a year between 1790 and 1986. */
export function mainOffset(year: number): number {
  const y = Math.min(SCALE[0][0], Math.max(SCALE[SCALE.length - 1][0], year));
  let off = 0;
  for (let i = 0; i < SCALE.length - 1; i++) {
    const [top, px] = SCALE[i];
    const bottom = SCALE[i + 1][0];
    if (y >= bottom) return off + (top - y) * px;
    off += (top - bottom) * px;
  }
  return off;
}

/** Year labels on the axis: [year, major]. Every 5 years where the stations are thick, wider apart before. */
const MAIN_TICKS: [number, boolean][] = [
  [1985, false],
  [1980, true],
  [1975, false],
  [1970, true],
  [1965, false],
  [1960, true],
  [1955, false],
  [1950, true],
  [1945, false],
  [1940, true],
  [1930, true],
  [1920, false],
  [1910, false],
  [1900, true],
  [1875, false],
  [1850, true],
  [1825, false],
  [1800, true],
];

/** Below the ground line, the ancient span on a log scale of years before 1800. */
const ROOT_K = 120;
const ROOT_LOG0 = Math.log10(80);
export function rootOffset(year: number): number {
  return ROOT_K * (Math.log10(Math.max(81, 1800 - year)) - ROOT_LOG0);
}

/** The roots, placed by hand (in column widths across the tree): they converge on M1, the notch on a bone. */
const ROOT_U: Record<string, number> = { m1: 5, m2: 5, m3: 6.1, m4: 3.5, m5: 2, m6: 5, m7: 3.5, m8: 2 };

/** The top of the tree: the join, then the line to the present. */
const TOP_ROWS = ['n', 'h9', 'h8', 'z'] as const;
const TOP_SIZE: Record<string, [number, number]> = { z: [250, 44], n: [230, 40] };
/** Axis labels for the top rows. */
const TOP_LABEL: Record<string, string> = { z: '1986', h8: '1987', h9: '1991', n: 'now' };

export interface MapNode {
  id: string;
  meta: StationMeta;
  line: Line;
  /** Column index, or null for the roots and the top of the tree. */
  col: number | null;
  /** Centre. */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  yearText: string;
}

export interface MapEdge {
  from: string;
  to: string;
  d: string;
  /** Joins two lines (messages and calculation…): drawn with both colours. */
  cross: boolean;
  /** Not on a Leads-to line, but drawn so the tree reaches the top (Z → H8, spec 1.2). */
  implied: boolean;
  /** Start and end points (for a gradient along it). */
  p0: [number, number];
  p1: [number, number];
}

export interface MapColumn {
  branch: string;
  x: number;
  line: Line;
  name: string;
  short: string;
  /** The lowest and highest node centres. */
  y1: number;
  y2: number;
}

export interface AxisTick {
  y: number;
  label: string;
  major: boolean;
  /** Draw a rule across the tree. */
  rule: boolean;
}

export interface MapLayout {
  width: number;
  height: number;
  nodes: MapNode[];
  byId: Map<string, MapNode>;
  edges: MapEdge[];
  columns: MapColumn[];
  ticks: AxisTick[];
  /** Key heights. */
  rows: { mainTop: number; groundY: number; rootsBottom: number; z: number; n: number };
  /** Centre x of the tree's trunk (Z, H8, H9, N). */
  trunkX: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Spread positions (sorted ascending) so neighbours are at least `gap` apart,
 * moving them as little as possible (least squares): pool adjacent violators.
 */
export function spread(desired: number[], gap: number): number[] {
  const blocks: { sum: number; n: number }[] = [];
  desired.forEach((y, i) => {
    blocks.push({ sum: y - i * gap, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  });
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.sum / b.n + out.length * gap);
  return out;
}

export function buildLayout(stations: StationMeta[] = STATIONS): MapLayout {
  const { gutter, colW, nodeW, nodeH, minGap, padTop, padRight } = GEO;
  const width = gutter + COLUMNS.length * colW + padRight;
  const trunkX = gutter + (COLUMNS.length / 2) * colW;

  // rows, top to bottom
  const rowY: Record<string, number> = {};
  let y = padTop + 26;
  for (const id of TOP_ROWS) {
    rowY[id] = y;
    y += id === 'h9' ? 64 : 70;
  }
  const mainTop = rowY.z + 96;
  const mainBottom = mainTop + mainOffset(1790);
  const groundY = mainBottom + 48;

  const nodes: MapNode[] = [];
  const mk = (s: StationMeta, col: number | null, x: number, yy: number, w = nodeW, h = nodeH): MapNode => ({
    id: s.id,
    meta: s,
    line: LINE_OF[s.branch] ?? 'join',
    col,
    x,
    y: yy,
    w,
    h,
    label: shortName(s),
    yearText: yearText(s),
  });

  // the top of the tree
  for (const id of TOP_ROWS) {
    const s = stations.find((x) => x.id === id);
    if (!s) continue;
    const [w, h] = TOP_SIZE[id] ?? [nodeW, nodeH];
    nodes.push(mk(s, null, trunkX, rowY[id], w, h));
  }
  const onTop = new Set<string>(TOP_ROWS);

  // the roots
  for (const s of stations) {
    if (s.branch !== 'M') continue;
    const u = ROOT_U[s.id] ?? 5;
    nodes.push(mk(s, null, gutter + u * colW, groundY + rootOffset(s.year)));
  }

  // the columns
  const columns: MapColumn[] = [];
  COLUMNS.forEach((b, col) => {
    const x = gutter + (col + 0.5) * colW;
    const list = stations
      .filter((s) => s.branch === b && !onTop.has(s.id))
      .map((s) => ({ s, want: mainTop + mainOffset(s.year) }))
      // ascending y (later years first); in a tie, the one later in the story sits higher
      .sort((p, q) => p.want - q.want || q.s.order - p.s.order);
    if (!list.length) return;
    const ys = spread(
      list.map((p) => p.want),
      nodeH + minGap,
    );
    // keep clear of the top rows
    const shift = Math.max(0, mainTop + nodeH / 2 - 2 - ys[0]);
    list.forEach((p, i) => nodes.push(mk(p.s, col, x, ys[i] + shift)));
    columns.push({
      branch: b,
      x,
      line: LINE_OF[b],
      name: BRANCH_NAMES[b] ?? b,
      short: COLUMN_SHORT[b] ?? b,
      y1: ys[ys.length - 1] + shift,
      y2: ys[0] + shift,
    });
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rootsBottom = Math.max(...nodes.filter((n) => n.line === 'roots').map((n) => n.y + n.h / 2), groundY + 60);
  const height = rootsBottom + 64;

  // ---- the time axis ----
  const ticks: AxisTick[] = [];
  for (const id of TOP_ROWS) if (byId.has(id)) ticks.push({ y: rowY[id], label: TOP_LABEL[id], major: true, rule: id === 'z' || id === 'n' });
  for (const [yr, major] of MAIN_TICKS) ticks.push({ y: mainTop + mainOffset(yr), label: String(yr), major, rule: true });
  ticks.push({ y: groundY, label: '1790s', major: true, rule: true });
  for (const [yr, label] of [
    [1500, '1500'],
    [1000, '1000'],
    [1, '1 CE'],
    [-1000, '1000 BCE'],
    [-3000, '3000 BCE'],
    [-10000, '10,000 BCE'],
    [-40000, '40,000 BCE'],
  ] as const) {
    ticks.push({ y: groundY + rootOffset(yr), label, major: false, rule: false });
  }

  const edges = buildEdges(stations, byId, trunkX);
  return {
    width,
    height,
    nodes,
    byId,
    edges,
    columns,
    ticks,
    rows: { mainTop, groundY, rootsBottom, z: rowY.z, n: rowY.n },
    trunkX,
  };
}

// ---- routing ----------------------------------------------------------------------
//
// Every line leaves and enters a node through a PORT: its top, bottom, left or
// right side. A line uses a node's top or bottom only where there's room before
// the next node above or below; otherwise it leaves or arrives from the side
// facing the other end. That keeps a curve from running behind a column-mate
// and seeming to end there (A2 → D2 arrives beside D2, not through D5 and D1b).

type Port = 'top' | 'bottom' | 'left' | 'right';
const DIR: Record<Port, [number, number]> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

interface Plan {
  kind: 'line' | 'curve' | 'arc' | 'corridor';
  pa: Port;
  pb: Port;
}

const top = (n: MapNode) => n.y - n.h / 2;
const bottom = (n: MapNode) => n.y + n.h / 2;
const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Nodes in the same column strictly between a and b. */
function between(a: MapNode, b: MapNode, nodes: MapNode[]): MapNode[] {
  if (a.col === null || a.col !== b.col) return [];
  const lo = Math.min(a.y, b.y);
  const hi = Math.max(a.y, b.y);
  return nodes.filter((n) => n.col === a.col && n !== a && n !== b && n.y > lo && n.y < hi);
}

/** Which side of a column has more room between two heights: +1 right, -1 left. */
function freeSide(a: MapNode, b: MapNode, nodes: MapNode[]): 1 | -1 {
  const lo = Math.min(top(a), top(b));
  const hi = Math.max(bottom(a), bottom(b));
  const busy = (col: number) => nodes.filter((n) => n.col === col && bottom(n) > lo && top(n) < hi).length;
  const col = a.col ?? 0;
  const right = col + 1 < COLUMNS.length ? busy(col + 1) : 0;
  const left = col > 0 ? busy(col - 1) : 0;
  return right <= left ? 1 : -1;
}

/** Free space straight above (-1) or below (+1) a node before another node is in the way. */
function clearance(n: MapNode, dir: -1 | 1, nodes: MapNode[]): number {
  let best = Infinity;
  for (const m of nodes) {
    if (m === n || Math.abs(m.x - n.x) >= (m.w + n.w) / 2) continue;
    const gap = dir < 0 ? top(n) - bottom(m) : top(m) - bottom(n);
    if (gap >= 0 && gap < best) best = gap;
  }
  return best;
}

/** Room a line needs to leave through a node's top or bottom. */
const ROOM = 46;

function plan(a: MapNode, b: MapNode, nodes: MapNode[]): Plan {
  if (b.id === 'n' && a.id !== 'h9') {
    const z = nodes.find((n) => n.id === 'z');
    return { kind: 'corridor', pa: z && a.y > z.y + 30 ? 'top' : 'right', pb: 'right' };
  }
  const stacked = Math.abs(a.x - b.x) < Math.min(a.w, b.w) / 2;
  if ((a.col !== null && a.col === b.col) || (stacked && a.col === null && b.col === null)) {
    if (!between(a, b, nodes).length) return b.y < a.y ? { kind: 'line', pa: 'top', pb: 'bottom' } : { kind: 'line', pa: 'bottom', pb: 'top' };
    const side: Port = freeSide(a, b, nodes) > 0 ? 'right' : 'left';
    return { kind: 'arc', pa: side, pb: side };
  }
  const right = b.x >= a.x;
  const facingA: Port = right ? 'right' : 'left';
  const facingB: Port = right ? 'left' : 'right';
  if (bottom(b) < top(a) - 4) {
    return {
      kind: 'curve',
      pa: clearance(a, -1, nodes) >= ROOM ? 'top' : facingA,
      pb: clearance(b, 1, nodes) >= ROOM ? 'bottom' : facingB,
    };
  }
  if (top(b) > bottom(a) + 4) {
    return {
      kind: 'curve',
      pa: clearance(a, 1, nodes) >= ROOM ? 'bottom' : facingA,
      pb: clearance(b, -1, nodes) >= ROOM ? 'top' : facingB,
    };
  }
  return { kind: 'curve', pa: facingA, pb: facingB };
}

function portPoint(n: MapNode, p: Port, off: number): [number, number] {
  switch (p) {
    case 'top':
      return [n.x + off, top(n)];
    case 'bottom':
      return [n.x + off, bottom(n)];
    case 'left':
      return [n.x - n.w / 2, n.y + off];
    case 'right':
      return [n.x + n.w / 2, n.y + off];
  }
}

const vertical = (p: Port) => p === 'top' || p === 'bottom';

interface Drawn {
  d: string;
  p0: [number, number];
  p1: [number, number];
}

function draw(a: MapNode, b: MapNode, pl: Plan, offA: number, offB: number, nodes: MapNode[], opts: { bulge: number; corridorX: number }): Drawn {
  const p0 = portPoint(a, pl.pa, offA);
  const p1 = portPoint(b, pl.pb, offB);
  const P = (p: [number, number]) => `${r1(p[0])} ${r1(p[1])}`;
  if (pl.kind === 'line') return { d: `M${P(p0)}L${P(p1)}`, p0, p1 };
  if (pl.kind === 'arc') {
    const s = pl.pa === 'right' ? 1 : -1;
    const c0: [number, number] = [p0[0] + s * opts.bulge, p0[1]];
    const c1: [number, number] = [p1[0] + s * opts.bulge, p1[1]];
    return { d: `M${P(p0)}C${P(c0)} ${P(c1)} ${P(p1)}`, p0, p1 };
  }
  if (pl.kind === 'corridor') {
    // round the right of the trunk, so it doesn't run through Z, H8 and H9
    const x = opts.corridorX;
    const c = 10;
    const z = nodes.find((n) => n.id === 'z');
    let d = `M${P(p0)}`;
    if (pl.pa === 'top') {
      const turnY = z ? bottom(z) + 14 : p0[1] - 20;
      d += `L${r1(p0[0])} ${r1(turnY + c)}Q${r1(p0[0])} ${r1(turnY)} ${r1(p0[0] + c)} ${r1(turnY)}`;
      d += `L${r1(x - c)} ${r1(turnY)}Q${r1(x)} ${r1(turnY)} ${r1(x)} ${r1(turnY - c)}`;
    } else {
      d += `L${r1(x - c)} ${r1(p0[1])}Q${r1(x)} ${r1(p0[1])} ${r1(x)} ${r1(p0[1] - c)}`;
    }
    d += `L${r1(x)} ${r1(p1[1] + c)}Q${r1(x)} ${r1(p1[1])} ${r1(x - c)} ${r1(p1[1])}L${P(p1)}`;
    return { d, p0, p1 };
  }
  const dx = Math.abs(p1[0] - p0[0]);
  const dy = Math.abs(p1[1] - p0[1]);
  const k = (p: Port, n: MapNode) => {
    if (!vertical(p)) return clampN(dx * 0.45, 14, 170);
    const room = clearance(n, p === 'top' ? -1 : 1, nodes);
    return clampN(dy * 0.5, 14, Math.max(14, Math.min(420, room * 0.85)));
  };
  const ka = k(pl.pa, a);
  const kb = k(pl.pb, b);
  const c0: [number, number] = [p0[0] + DIR[pl.pa][0] * ka, p0[1] + DIR[pl.pa][1] * ka];
  const c1: [number, number] = [p1[0] + DIR[pl.pb][0] * kb, p1[1] + DIR[pl.pb][1] * kb];
  return { d: `M${P(p0)}C${P(c0)} ${P(c1)} ${P(p1)}`, p0, p1 };
}

function buildEdges(stations: StationMeta[], byId: Map<string, MapNode>, trunkX: number): MapEdge[] {
  const nodes = [...byId.values()];
  interface Raw {
    a: MapNode;
    b: MapNode;
    implied: boolean;
    pl: Plan;
    offA: number;
    offB: number;
  }
  const raw: Raw[] = [];
  const seen = new Set<string>();
  const add = (fromId: string, toId: string, implied: boolean) => {
    const a = byId.get(fromId);
    const b = byId.get(toId);
    const key = fromId + '>' + toId;
    if (!a || !b || a === b || seen.has(key)) return;
    seen.add(key);
    raw.push({ a, b, implied, pl: plan(a, b, nodes), offA: 0, offB: 0 });
  };
  for (const s of stations) for (const t of s.leadsTo) add(s.id, t, false);
  // spec 1.2: the lab's wall points at DNS and the Web, and the line runs on to now
  add('z', 'h8', true);

  // spread the ends that share one side of a node, in the order of their other ends
  const ports = new Map<string, { e: Raw; end: 'a' | 'b' }[]>();
  for (const e of raw) {
    if (e.pl.kind === 'corridor') continue;
    for (const end of ['a', 'b'] as const) {
      const n = end === 'a' ? e.a : e.b;
      const key = n.id + ':' + (end === 'a' ? e.pl.pa : e.pl.pb);
      if (!ports.has(key)) ports.set(key, []);
      ports.get(key)!.push({ e, end });
    }
  }
  for (const [key, list] of ports) {
    const [id, port] = key.split(':') as [string, Port];
    const n = byId.get(id)!;
    const other = (x: { e: Raw; end: 'a' | 'b' }) => (x.end === 'a' ? x.e.b : x.e.a);
    const along = vertical(port);
    list.sort((p, q) => (along ? other(p).x - other(q).x || other(p).y - other(q).y : other(p).y - other(q).y || other(p).x - other(q).x));
    const k = list.length;
    const span = along ? Math.min(n.w * 0.72, (k - 1) * 16) : Math.min(n.h * 0.56, (k - 1) * 7);
    list.forEach((x, i) => {
      const off = k === 1 ? 0 : -span / 2 + (i * span) / (k - 1);
      if (x.end === 'a') x.e.offA = off;
      else x.e.offB = off;
    });
  }

  return raw.map((e) => {
    const n = between(e.a, e.b, nodes).length;
    const dr = draw(e.a, e.b, e.pl, e.offA, e.offB, nodes, { bulge: Math.min(16, 9 + 3 * n), corridorX: trunkX + 155 });
    return { from: e.a.id, to: e.b.id, d: dr.d, cross: e.a.line !== e.b.line, implied: e.implied, p0: dr.p0, p1: dr.p1 };
  });
}

// ---- carried parts ---------------------------------------------------------------

export interface TraceStop {
  id: string;
  /** born: where it was made; again: a Bench it shows up at; end: carried on into the 1986 lab. */
  role: 'born' | 'again' | 'end';
  n: number;
}

export interface TraceLeg {
  from: string;
  to: string;
  d: string;
  /** The last leg into Z when Z isn't one of the part's own Benches: drawn dashed. */
  onward: boolean;
}

export interface Trace {
  part: PartSpec;
  /** The message is at every Bench (spec 1.5): nothing dims. */
  everywhere: boolean;
  stops: TraceStop[];
  legs: TraceLeg[];
}

/**
 * A carried part's path (spec 1.3): born at → every Bench it shows up at again,
 * in order of time → the 1986 lab. For the message, the path is your message's
 * own trail, if it has one.
 */
export function traceOf(part: PartSpec, layout: MapLayout, trail: string[] = []): Trace {
  const has = (id: string) => layout.byId.has(id);
  const stops: TraceStop[] = [];
  const push = (id: string, role: TraceStop['role']) => {
    if (has(id) && !stops.some((s) => s.id === id)) stops.push({ id, role, n: stops.length + 1 });
  };
  const everywhere = part.id === 'message';
  push(part.bornAt, 'born');
  if (everywhere) {
    for (const id of trail) push(id, 'again');
  } else {
    const yearOf = (id: string) => (id === 'n' ? Infinity : (layout.byId.get(id)?.meta.year ?? 0));
    const again = part.showsUpAt
      .filter((id) => has(id) && id !== part.bornAt)
      .map((id, i) => ({ id, i }))
      .sort((p, q) => yearOf(p.id) - yearOf(q.id) || p.i - q.i)
      .map((p) => p.id);
    for (const id of again) {
      if (id === 'n' && !stops.some((s) => s.id === 'z')) push('z', 'end');
      push(id, 'again');
    }
    push('z', 'end');
  }
  const nodes = layout.nodes;
  const legs: TraceLeg[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = layout.byId.get(stops[i - 1].id)!;
    const b = layout.byId.get(stops[i].id)!;
    const dr = draw(a, b, plan(a, b, nodes), 0, 0, nodes, { bulge: 24, corridorX: layout.trunkX + 169 });
    legs.push({ from: a.id, to: b.id, d: dr.d, onward: stops[i].role === 'end' });
  }
  return { part, everywhere, stops, legs };
}

/** Parts born at, and showing up at, one station (for the hover card). */
export function partsAt(id: string, parts: PartSpec[]): { born: PartSpec[]; again: PartSpec[] } {
  const carried = parts.filter((p) => p.carried && p.id !== 'message');
  return {
    born: carried.filter((p) => p.bornAt === id),
    again: carried.filter((p) => p.showsUpAt.includes(id)),
  };
}
