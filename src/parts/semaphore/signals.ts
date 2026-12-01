/**
 * The Chappe signals: which of the semaphore's shown positions are signals,
 * how they are numbered, and how each one is FORMED. Pure functions.
 *
 * What the sources give (Holzmann 1995; Dilhac 2001; Musée des arts et
 * métiers; Code Chappe):
 *  - a signal is shown with the regulator horizontal or vertical, so there
 *    are 2 × 7 × 7 = 98 signals;
 *  - from 1795, 92 of them were correspondence signals, numbered 1 to 92,
 *    whose meaning the stationnaires did not know; the other six were service
 *    signals that every stationnaire understood (start and end of a dispatch,
 *    error, suspensions for fog or absence, and the like);
 *  - the two "double-closed" positions (both indicators folded, the regulator
 *    horizontal or vertical) were outside the set of usable signals: they
 *    CLOSE a signal of the first division and, from 1799, announced the third
 *    and fourth divisions;
 *  - a signal is formed in "two steps and three movements": the regulator to
 *    an oblique with both indicators folded; the indicators set; the regulator
 *    carried to horizontal or vertical, which makes the signal count. Message
 *    signals are formed at the left oblique, service signals at the right.
 *
 * What the sources do NOT give, and the bench therefore sets out in its own
 * regular order (named in the Then panel): which position was number 1, 2, 3…
 * and which four positions besides the double-closed were the service signals.
 * The original tables are lost (the last known vocabulary was stolen at
 * Brûlon during the Second World War; Code Chappe, after mathsmagiques.fr).
 */
import { ALL_INDS, REG_ORIENT, indicatorDirection, norm360, shortestTurn, type Display, type Ind, type RegPos } from './model';

export type ServiceSignal = 'activity' | 'end' | 'error' | 'fog';

/** A service signal's meaning, as every stationnaire knew it. */
export const SERVICE_WORDS: Record<ServiceSignal, string> = {
  activity: 'activité: a dispatch begins',
  end: 'fin: end of the dispatch',
  error: 'erreur: cancel the last signal',
  fog: 'brumaire: suspended for fog',
};

/** The indicator position that points in a given direction (degrees) from a given end, or null if none of the seven does. */
function indPointing(regOrient: number, end: 'first' | 'second', dir: number): Ind | null {
  for (const i of ALL_INDS) if (i !== 0 && norm360(indicatorDirection(regOrient, end, i) - dir) < 1) return i;
  return null;
}

function svc(reg: RegPos, dirA: number, dirB: number): Display {
  const o = REG_ORIENT[reg];
  return { reg, a: indPointing(o, 'first', dirA)!, b: indPointing(o, 'second', dirB)! };
}

/**
 * The bench's four service signals (our choice of positions; see the header):
 * activity: horizontal, both indicators up; end: horizontal, both down;
 * error: vertical, both to the right; fog: vertical, both to the left.
 */
export const SERVICE: Record<ServiceSignal, Display> = {
  activity: svc('H', 90, 90),
  end: svc('H', 270, 270),
  error: svc('V', 0, 0),
  fog: svc('V', 180, 180),
};

/** Both indicators folded: closes a first-division signal (horizontal or vertical). Also the position of rest. */
export const CLOSED_H: Display = { reg: 'H', a: 0, b: 0 };
export const CLOSED_V: Display = { reg: 'V', a: 0, b: 0 };
/** The position the line rests in, morning and evening: vertical, both folded. */
export const REST: Display = CLOSED_V;

export function displayKey(d: Display): string {
  return `${d.reg}${d.a}${d.b}`;
}

const SERVICE_BY_KEY = new Map<string, ServiceSignal>((Object.keys(SERVICE) as ServiceSignal[]).map((k) => [displayKey(SERVICE[k]), k]));

/** Every shown position (98), numbered: correspondence signals 1–92 in a regular order, the rest service or closed. */
const NUMBERED: Display[] = [];
const NUMBER_BY_KEY = new Map<string, number>();
for (const reg of ['H', 'V'] as RegPos[]) {
  for (const a of ALL_INDS) {
    for (const b of ALL_INDS) {
      const d: Display = { reg, a, b };
      const k = displayKey(d);
      if (a === 0 && b === 0) continue; // double-closed
      if (SERVICE_BY_KEY.has(k)) continue;
      NUMBERED.push(d);
      NUMBER_BY_KEY.set(k, NUMBERED.length);
    }
  }
}

/** 92: the correspondence signals. */
export const SIGNAL_COUNT = NUMBERED.length;

/** The correspondence number (1–92) a shown position stands for, or null (service, closed, or not shown). */
export function signalNumber(d: Display): number | null {
  return NUMBER_BY_KEY.get(displayKey(d)) ?? null;
}

/** The position of correspondence signal n (1–92). */
export function displayFor(n: number): Display {
  const d = NUMBERED[n - 1];
  if (!d) throw new Error(`no Chappe signal ${n}`);
  return { ...d };
}

/** The service signal a shown position stands for, or null. */
export function serviceSignal(d: Display): ServiceSignal | null {
  return SERVICE_BY_KEY.get(displayKey(d)) ?? null;
}

export function isClosed(d: Display): boolean {
  return (d.reg === 'H' || d.reg === 'V') && d.a === 0 && d.b === 0;
}

/**
 * The position at the oblique from which the shown position `final` is
 * carried to completion by a 45° turn of the regulator. Message signals are
 * formed at the left oblique, service signals at the right. (Turning the beam
 * from the left oblique down to horizontal carries its upper end to the LEFT:
 * the observer's first and second indicators change places.)
 */
export function formationFor(final: Display, oblique: 'OL' | 'OR'): Display {
  const o1 = REG_ORIENT[oblique];
  const o2 = REG_ORIENT[final.reg];
  // the 45° turn from the oblique reaches either o2 or o2 + 180 (the beam end for end)
  const near = Math.abs(shortestTurn(o1, o2)) <= 45.5 ? o2 : o2 + 180;
  const firstStaysFirst = norm360(near - o2) < 1;
  return firstStaysFirst ? { reg: oblique, a: final.a, b: final.b } : { reg: oblique, a: final.b, b: final.a };
}

/** The three movements that form and complete a signal, plus the closing for a first-division sign. */
export function movementsFor(final: Display, kind: 'message' | 'service', close: boolean): Display[] {
  const ob: 'OL' | 'OR' = kind === 'message' ? 'OL' : 'OR';
  const formed = formationFor(final, ob);
  const steps: Display[] = [{ reg: ob, a: 0, b: 0 }, formed, { ...final }];
  if (close) steps.push({ reg: final.reg, a: 0, b: 0 });
  return steps;
}

/** For the Code lens: every numbered signal. */
export function allSignals(): { n: number; d: Display }[] {
  return NUMBERED.map((d, i) => ({ n: i + 1, d: { ...d } }));
}

// --- a small drawing of a position, for panels, tables and the Paper lens ---------------------

export interface GlyphStyle {
  beam?: string;
  arm?: string;
  mast?: string;
  /** Draw the mast below the regulator. */
  withMast?: boolean;
}

/** Draw a semaphore position centred at (cx, cy), `size` pixels across. */
export function drawGlyph(g: CanvasRenderingContext2D, d: Display, cx: number, cy: number, size: number, style: GlyphStyle = {}): void {
  const o = (REG_ORIENT[d.reg] * Math.PI) / 180;
  const L = size * 0.42; // half the regulator
  const l = size * 0.22; // an indicator
  g.save();
  g.lineCap = 'round';
  if (style.withMast) {
    g.strokeStyle = style.mast ?? '#7c99b5';
    g.lineWidth = Math.max(1, size * 0.035);
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx, cy + size * 0.5);
    g.stroke();
  }
  const ex = Math.cos(o) * L;
  const ey = -Math.sin(o) * L;
  g.strokeStyle = style.beam ?? '#1b1b1b';
  g.lineWidth = Math.max(2, size * 0.09);
  g.beginPath();
  g.moveTo(cx - ex, cy - ey);
  g.lineTo(cx + ex, cy + ey);
  g.stroke();
  g.strokeStyle = style.arm ?? style.beam ?? '#1b1b1b';
  g.lineWidth = Math.max(1.5, size * 0.07);
  for (const [end, ind] of [
    ['first', d.a],
    ['second', d.b],
  ] as ['first' | 'second', Ind][]) {
    const sx = end === 'first' ? cx + ex : cx - ex;
    const sy = end === 'first' ? cy + ey : cy - ey;
    const dir = (indicatorDirection(REG_ORIENT[d.reg], end, ind) * Math.PI) / 180;
    const len = ind === 0 ? l * 0.85 : l;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(dir) * len, sy - Math.sin(dir) * len);
    g.stroke();
  }
  g.restore();
}

/** The angle (degrees) between an indicator and the regulator it folds onto: 0 folded, then 45, 90, 135 on either side. */
export function indicatorAngleFromBeam(i: Ind): number {
  return [0, 45, 90, 135, 135, 90, 45][i];
}
