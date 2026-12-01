/**
 * What A4's machine is made of, in numbers: Baudot's quadruple, as the British
 * Post Office described it (Herbert 1920, after A. C. Booth 1907) and as the
 * Indian Telegraph Department ran it (Hodge and D'Rozario), with the figures
 * the French service gave (Montoriol 1916).
 *
 *  - 24 equal segments on the sending ring: the four keyboards take the first
 *    twenty (five each), two are left for the time the currents take on the
 *    line, and the last two carry the correcting currents, + then −.
 *  - 180 turns a minute: each keyboard gets one letter a turn, 180 letters a
 *    minute, "thirty words per minute" (Encyclopaedia Britannica 1911); the line
 *    carries 24 × 3 = 72 units a second.
 *  - The cadence: each keyboard's time-tapper beats once a turn, two segments
 *    before its sector (Herbert: "for keyboard 1 segment 23 is used").
 *  - The corrected end is set a little fast: 181 turns a minute against 180
 *    (Hodge: "from 181 to 182 turns per minute"); its corrector should work
 *    "once in two revolutions".
 */
import { BAUDOT, type Case } from '../../codes';
import type { Time } from '../../core/time';

export const SECTORS = 4;
export const UNITS = 5;
export const SEGMENTS = SECTORS * UNITS + 4; // 24
/** Segments 21 and 22 (0-based 20, 21): no current; they allow for the time the currents take on the line. */
export const SPARE = [20, 21] as const;
/** Segment 23: the correcting current, positive. */
export const CORR_PLUS = 22;
/** Segment 24: negative, to put the far relay back. */
export const CORR_MINUS = 23;

export const NOMINAL_RPM = 180;
/** Bordeaux's regulator is set this much fast, turns a minute (Hodge: 181–182 against 180). */
export const FAR_FAST = 1;
/**
 * One stroke of the corrector holds the brushes back by this much of a turn (4°).
 * Assumed: no figure found. Chosen so that, at 181 turns a minute against 180,
 * the corrector works once in two turns, as Hodge and D'Rozario say it should.
 */
export const CORRECTION_STEP = 1 / 90;
/** The cadence beats this many segments before each keyboard's first segment (Herbert). */
export const CADENCE_LEAD = 2;
/** Receiving contacts are shortened to the middle of each segment (Herbert: "to cut out the uncertain portion"). Assumed: 60%. */
export const CONTACT_FROM = 0.2;
export const CONTACT_TO = 0.8;
/** The movable contact covers the last 90% of the far ring's last segment. Assumed. */
export const MOVABLE_FROM = 0.1;
/** The receiver prints during the next half-turn, as its typewheel brings the letter round. Assumed: half a turn. */
export const PRINT_AFTER_TURNS = 0.5;

// --- the circuits (Hodge and D'Rozario, Baudot double installation, Indian Telegraphs) ---------------
/** "With lines requiring a voltage ranging from 90 to 140 volts ... The working current for a Baudot relay is fixed at 15 milliamperes". */
export const MAIN_VOLTS = 120;
export const WORKING_CURRENT = 0.015;
/** The Baudot relay: two coils of 100 Ω; "the figure of merit of the relay is 0.5 milliampere". */
export const RELAY_OHMS = 200;
export const RELAY_PULL_IN = 0.0005;
/** The main batteries' own resistance, Ω (assumed). */
export const MAIN_R_INTERNAL = 2;
/** The line's resistance: what gives the working current at Bordeaux from the main battery. */
export const LINE_OHMS = MAIN_VOLTS / WORKING_CURRENT - RELAY_OHMS - MAIN_R_INTERNAL;
/** The local ("PA") battery, 10 V: "This battery works the electro-magnets of the receiver and the electro corrector". */
export const LOCAL_VOLTS = 10;
/** Receiver magnets: 50 Ω, with a 200 Ω shunt wound over them, "about 40 ohms" together. */
export const MAGNET_OHMS = 40;
/** The electro-corrector: "two coils ... wound to a resistance of 20 ohms each ... joined in series". */
export const CORRECTOR_OHMS = 40;
/** Assumed (no figure found): the magnets pull in at 0.1 A of the 0.25 A available, with a 2 ms time constant and 2 ms flight. */
export const MAGNET_PULL_IN = 0.1;
export const MAGNET_TAU: Time = 2_000;
export const MAGNET_TRAVEL: Time = 2_000;
/** Assumed: the polarized relay's time constant and tongue flight ("the play of the tongue ... should be very small"). */
export const RELAY_TAU: Time = 1_000;
export const RELAY_TRAVEL: Time = 1_000;
/** The combination is read off the levers this long after the fifth contact opens (a magnet may still be in flight). */
export const TAKE_AFTER: Time = MAGNET_TRAVEL + 500;

/** The clerk's hand: chord down this long before the beat, fingers off this long after it. Assumed. */
export const CHORD_LEAD: Time = 45_000;
export const CHORD_HOLD: Time = 90_000;

/** The Bordeaux clerk cuts the printed tape and gums it onto a telegram form (assumed: a minute). */
export const GUM_TIME: Time = 60e6;
/** From the Bordeaux telegraph office to your friend's door, km (assumed). */
export const DELIVER_KM = 1.2;

/** Colours for the four sectors (yours first), the correcting currents and the spare segments. */
export const SECTOR_COLORS = ['#ffb347', '#6fd3ff', '#7ee081', '#ff8fb1'] as const;
export const CORR_COLOR = '#c9a2ff';
export const SPARE_COLOR = '#8d877c';
export const KEY_NAMES = ['I', 'II', 'III', 'IV', 'V'] as const;

export type SegmentRole =
  | { kind: 'key'; sector: number; unit: number }
  | { kind: 'spare' }
  | { kind: 'correct'; sign: 1 | -1 };

export function roleOf(segment: number): SegmentRole {
  const s = ((segment % SEGMENTS) + SEGMENTS) % SEGMENTS;
  if (s < SECTORS * UNITS) return { kind: 'key', sector: Math.floor(s / UNITS), unit: s % UNITS };
  if (s === CORR_PLUS) return { kind: 'correct', sign: 1 };
  if (s === CORR_MINUS) return { kind: 'correct', sign: -1 };
  return { kind: 'spare' };
}

/** The segment (0-based) at which keyboard `sector`'s cadence beats. */
export function cadenceSegment(sector: number): number {
  return (((sector * UNITS - CADENCE_LEAD) % SEGMENTS) + SEGMENTS) % SEGMENTS;
}

export function segmentLabel(segment: number): string {
  const r = roleOf(segment);
  if (r.kind === 'key') return `clerk ${r.sector + 1}, key ${KEY_NAMES[r.unit]}`;
  if (r.kind === 'correct') return r.sign > 0 ? 'correcting current +' : 'correcting current −';
  return 'spare (no current)';
}

export interface BaudotConfig {
  /** Paris's distributor (the correcting end), turns a minute. */
  rpm: number;
  /** Bordeaux's regulator against Paris's, turns a minute (+1: set a little fast, as it should be). */
  farOffset: number;
  /** Bordeaux's corrector works (off: the jockey roller has worked loose). */
  correction: boolean;
  /** How many of the other three clerks are at work (0–3). */
  others: number;
  /** Bordeaux's governor losing speed, turns a minute per minute (the mission's drift; 0 normally). */
  sag: number;
}

export const DEFAULTS: BaudotConfig = { rpm: NOMINAL_RPM, farOffset: FAR_FAST, correction: true, others: 3, sag: 0 };

/** The other three clerks' telegrams (made up for the bench), three each: Paris to Bordeaux business. */
export const TRAFFIC: readonly (readonly string[])[] = [
  ['VIN EXPÉDIÉ HIER, 40 BARRIQUES. ARRIVERA LUNDI.', 'BARRIQUES CHARGÉES SUR LE NAVIRE ÉTOILE. FACTURE SUIT.', 'PAYEZ 3200 FRANCS A LA MAISON DUPRAT. MERCI.'],
  ['RENTE 3% 76,50. ACHETEZ 200 ACTIONS NORD.', 'CLÔTURE: RENTE 3% 76,45. NORD 1580.', 'VENDEZ 50 ACTIONS ORLÉANS AU MIEUX.'],
  ['ARRIVONS MARDI SOIR. RETENEZ DEUX CHAMBRES.', 'RÉPONSE PAYÉE. ATTENDONS VOTRE TÉLÉGRAMME.', 'MÈRE VA MIEUX. LETTRE SUIT. BAISERS.'],
];

/** The letters each sector's printer case starts in. */
export const START_CASE: Case = 'letters';

/** Gray-code position: Baudot's own order of the combinations (codes/baudot.ts BAUDOT_ORDER). */
export function combinationName(c: number, inCase: Case = 'letters'): string {
  if (c === 0) return 'no keys';
  if (c === BAUDOT.ltrs) return 'letter blank';
  if (c === BAUDOT.figs) return 'figure blank';
  const ch = (inCase === 'letters' ? BAUDOT.letters : BAUDOT.figures)[c];
  return ch ?? '?';
}

/** Keys of a combination, as Baudot numbered them: 'I III V'. */
export function keysOf(c: number): string {
  const ks = KEY_NAMES.filter((_, i) => (c >> i) & 1);
  return ks.length ? ks.join(' ') : '—';
}

/** Unit string, key I first: '10100'. */
export function unitsOf(c: number): string {
  let s = '';
  for (let i = 0; i < UNITS; i++) s += (c >> i) & 1 ? '1' : '0';
  return s;
}

/** Edit distance (characters wrong on a printed tape). */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
