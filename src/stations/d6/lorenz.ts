/**
 * The Lorenz SZ42 (Bletchley Park's "Tunny"), simplified only where named: the
 * real twelve wheels with their real sizes, the real motor and the χ2-one-back
 * limitation of the SZ42A, the real addition of key to the teleprinter code.
 * Headless and pure: no sim, no DOM.
 *
 * Bletchley's names and notation (General Report on Tunny, 1945):
 *  - five χ (chi) wheels of 41, 31, 29, 26, 23 cams, one for each impulse of
 *    the five-unit code: they all move one place at every character;
 *  - five ψ (psi) wheels of 43, 47, 51, 53, 59 cams, which move together, one
 *    place, only when the TOTAL MOTOR is a cross;
 *  - two motor (μ) wheels: μ61 moves at every character; μ37 moves one place
 *    when μ61's active cam is a cross; μ37's active cam is the BASIC MOTOR;
 *  - the LIMITATION (SZ42A, from February 1943): the χ2 character active one
 *    place back. "When there is a Basic Motor dot and a limitation cross in
 *    the active position there is a Total Motor dot and the psis do not move";
 *    everywhere else the total motor is a cross and every psi moves.
 *  - a cam raised is a cross (×, 1, mark), lowered a dot (•, 0, space); on the
 *    motor wheels a dot means STOP and a cross means GO.
 *  - the key is χ + ψ′ (ψ′, "extended psi", is the psi stream with its stops);
 *    the cipher Z = P + χ + ψ′, where + is the impulse-by-impulse addition
 *    (exclusive or). Adding the same key again gives back P: the receiving
 *    machine, set the same way, deciphers.
 *  - Δ (delta) of a stream is the sum of each character and the one before it.
 *
 * Bit numbering follows src/codes: a character is a number 0–31 whose bit 0
 * is impulse 1.
 */
import type { Rng } from '../../core/rng';

export type WheelName = 'χ1' | 'χ2' | 'χ3' | 'χ4' | 'χ5' | 'ψ1' | 'ψ2' | 'ψ3' | 'ψ4' | 'ψ5' | 'μ61' | 'μ37';

export interface WheelDef {
  name: WheelName;
  /** Cams round the wheel. */
  size: number;
  kind: 'chi' | 'psi' | 'motor';
  /** The impulse it works on (1–5), for χ and ψ. */
  impulse?: number;
  /** The OKW's letter for the wheel (Lorenz cipher, Wikipedia; GRT). */
  german: string;
}

/** The twelve wheels, in Bletchley's order. Sizes: General Report on Tunny. */
export const WHEELS: readonly WheelDef[] = [
  { name: 'χ1', size: 41, kind: 'chi', impulse: 1, german: 'H' },
  { name: 'χ2', size: 31, kind: 'chi', impulse: 2, german: 'I' },
  { name: 'χ3', size: 29, kind: 'chi', impulse: 3, german: 'K' },
  { name: 'χ4', size: 26, kind: 'chi', impulse: 4, german: 'L' },
  { name: 'χ5', size: 23, kind: 'chi', impulse: 5, german: 'M' },
  { name: 'ψ1', size: 43, kind: 'psi', impulse: 1, german: 'A' },
  { name: 'ψ2', size: 47, kind: 'psi', impulse: 2, german: 'B' },
  { name: 'ψ3', size: 51, kind: 'psi', impulse: 3, german: 'C' },
  { name: 'ψ4', size: 53, kind: 'psi', impulse: 4, german: 'D' },
  { name: 'ψ5', size: 59, kind: 'psi', impulse: 5, german: 'E' },
  { name: 'μ61', size: 61, kind: 'motor', german: 'G' },
  { name: 'μ37', size: 37, kind: 'motor', german: 'F' },
];

export const CHI = [0, 1, 2, 3, 4] as const;
export const PSI = [5, 6, 7, 8, 9] as const;
export const MU61 = 10;
export const MU37 = 11;

/** Cams on all twelve wheels: 501, one thyratron each on Colossus Mark 2. */
export const TOTAL_CAMS = WHEELS.reduce((s, w) => s + w.size, 0);

/** Each wheel's cam pattern: 1 = cross (cam raised), 0 = dot. */
export type Patterns = number[][];
/** Each wheel's setting: the cam (0-based) active at the first character. Shown 1-based, as Bletchley wrote them (01 …). */
export type Settings = number[];

/** The proportion of crosses the generated patterns aim for (assumed; see the Then panel). */
export const PATTERN_RULES = {
  chi: { crosses: 0.5, longestRun: 4 },
  psi: { crosses: 0.5, longestRun: 4 },
  mu61: { crosses: 0.5, longestRun: 4 },
  mu37: { crosses: 0.35, longestRun: 6 },
};

/** A random pattern of `n` cams with about `crosses` of them raised, no run of like cams longer than `longestRun` (round the wheel). */
export function randomPattern(rng: Rng, n: number, crosses: number, longestRun: number): number[] {
  for (let tries = 0; tries < 2000; tries++) {
    const want = Math.round(n * crosses);
    const p = new Array<number>(n).fill(0);
    const idx = rng.shuffle(Array.from({ length: n }, (_, i) => i));
    for (let k = 0; k < want; k++) p[idx[k]] = 1;
    if (longestRunOf(p) <= longestRun) return p;
  }
  // give up on the run rule (never happens with these sizes): alternate
  return Array.from({ length: n }, (_, i) => i % 2);
}

/** The longest run of like cams, going round the wheel. */
export function longestRunOf(p: readonly number[]): number {
  const n = p.length;
  if (p.every((x) => x === p[0])) return n;
  let best = 0;
  let run = 0;
  // start just after a change, so a run across the join is counted whole
  let start = 0;
  while (p[start] === p[(start + n - 1) % n]) start++;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    run = k > 0 && p[i] === p[(i + n - 1) % n] ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

/** A month's wheel patterns (all twelve), from a seeded generator. */
export function makePatterns(rng: Rng): Patterns {
  return WHEELS.map((w) => {
    const r = w.kind === 'chi' ? PATTERN_RULES.chi : w.kind === 'psi' ? PATTERN_RULES.psi : w.name === 'μ61' ? PATTERN_RULES.mu61 : PATTERN_RULES.mu37;
    return randomPattern(rng, w.size, r.crosses, r.longestRun);
  });
}

/** One message's settings: a start position for each wheel (from the QEP book, in 1944). */
export function makeSettings(rng: Rng): Settings {
  return WHEELS.map((w) => rng.int(w.size));
}

/** The five-unit character made of five wheels' active cams (bit 0 = impulse 1). */
function charOf(bits: readonly number[]): number {
  return bits[0] | (bits[1] << 1) | (bits[2] << 2) | (bits[3] << 3) | (bits[4] << 4);
}

/** The streams the machine makes for `n` characters from a setting: χ, ψ′, the motors, and the key. */
export interface KeyStreams {
  /** χ character at each position (bit 0 = impulse 1). */
  chi: Uint8Array;
  /** ψ′ character at each position. */
  psi: Uint8Array;
  /** χ + ψ′. */
  key: Uint8Array;
  /** Basic motor (μ37's active cam), limitation (χ2 one back) and total motor at each position: 1 = cross. */
  bm: Uint8Array;
  lim: Uint8Array;
  tm: Uint8Array;
  /** The psi wheels' position count at each character (how many times they have moved since the start). */
  psiSteps: Uint32Array;
  /** μ61 and μ37 positions at each character (0-based cam). */
  mu61: Uint16Array;
  mu37: Uint16Array;
}

export interface MachineOptions {
  /** The SZ42A's limitation: χ2 one back (default true). False: the SZ40, total motor = basic motor. */
  limitation?: boolean;
}

/**
 * Run the machine for `n` characters from `settings`. At each character the
 * active cams make the key; then the wheels move: every χ and μ61 one place;
 * μ37 if μ61's active cam was a cross; the ψs if the total motor was a cross.
 */
export function keyStreams(patterns: Patterns, settings: Settings, n: number, o: MachineOptions = {}): KeyStreams {
  const lim = o.limitation ?? true;
  const pos = settings.slice();
  const out: KeyStreams = {
    chi: new Uint8Array(n),
    psi: new Uint8Array(n),
    key: new Uint8Array(n),
    bm: new Uint8Array(n),
    lim: new Uint8Array(n),
    tm: new Uint8Array(n),
    psiSteps: new Uint32Array(n),
    mu61: new Uint16Array(n),
    mu37: new Uint16Array(n),
  };
  const size = WHEELS.map((w) => w.size);
  // χ2 one back: the χ2 cam active at the position before (before the first character: the cam behind the setting)
  let chi2Back = patterns[1][(pos[1] + size[1] - 1) % size[1]];
  let steps = 0;
  for (let t = 0; t < n; t++) {
    const chi = charOf(CHI.map((w) => patterns[w][pos[w]]));
    const psi = charOf(PSI.map((w) => patterns[w][pos[w]]));
    const bm = patterns[MU37][pos[MU37]];
    const l = lim ? chi2Back : 1;
    const tm = bm === 0 && l === 1 ? 0 : 1;
    out.chi[t] = chi;
    out.psi[t] = psi;
    out.key[t] = chi ^ psi;
    out.bm[t] = bm;
    out.lim[t] = l;
    out.tm[t] = tm;
    out.psiSteps[t] = steps;
    out.mu61[t] = pos[MU61];
    out.mu37[t] = pos[MU37];
    // the wheels move
    chi2Back = patterns[1][pos[1]];
    for (const w of CHI) pos[w] = (pos[w] + 1) % size[w];
    if (tm === 1) {
      for (const w of PSI) pos[w] = (pos[w] + 1) % size[w];
      steps++;
    }
    if (patterns[MU61][pos[MU61]] === 1) pos[MU37] = (pos[MU37] + 1) % size[MU37];
    pos[MU61] = (pos[MU61] + 1) % size[MU61];
  }
  return out;
}

/** Add a key to a stream of characters (encipher, or decipher: the same addition). */
export function addKey(chars: ArrayLike<number>, key: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(chars.length);
  for (let i = 0; i < chars.length; i++) out[i] = (chars[i] ^ key[i]) & 31;
  return out;
}

/** The χ character of one wheel's pattern at a setting, for each position (an impulse stream, 0/1). */
export function wheelStream(pattern: readonly number[], setting: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  const s = pattern.length;
  for (let t = 0; t < n; t++) out[t] = pattern[(setting + t) % s];
  return out;
}

/** Δ of an impulse stream (each bit added to the one before; position 0 has no Δ and is 0). */
export function delta(bits: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(bits.length);
  for (let t = 1; t < bits.length; t++) out[t] = (bits[t] ^ bits[t - 1]) & 31;
  return out;
}

/** One impulse (1–5) of a character stream, as 0/1. */
export function impulse(chars: ArrayLike<number>, i: number): Uint8Array {
  const out = new Uint8Array(chars.length);
  const b = i - 1;
  for (let t = 0; t < chars.length; t++) out[t] = (chars[t] >> b) & 1;
  return out;
}

/** '×' or '•' for a bit, as Bletchley wrote them. */
export function dotCross(bit: number): string {
  return bit ? '×' : '•';
}

/** A pattern as Bletchley wrote it: ×ו•×… */
export function patternText(p: readonly number[]): string {
  return p.map(dotCross).join('');
}

/** A setting as Bletchley wrote it: '01' … '61' (1-based). */
export function settingText(s: number): string {
  return String(s + 1).padStart(2, '0');
}

/**
 * Bletchley's teleprinter alphabet: the 26 letters as themselves, and the six
 * other combinations as figures and signs: / null (•••••), 9 space, 4 line
 * feed (•×•••), 3 carriage return (•••×•), 5 figure shift (+), 8 letter shift (−).
 * (General Report on Tunny; Wikipedia, "Cryptanalysis of the Lorenz cipher".)
 */
const BP_LETTERS = '/E4A9SIU3DRJNFCKTZLWHYPQOBG5MXV8';
export function bpChar(c: number): string {
  // ITA2 letter case for letters; Bletchley's figures for the six non-letters
  const ita2 = [null, 'E', '\n', 'A', ' ', 'S', 'I', 'U', '\r', 'D', 'R', 'J', 'N', 'F', 'C', 'K', 'T', 'Z', 'L', 'W', 'H', 'Y', 'P', 'Q', 'O', 'B', 'G', null, 'M', 'X', 'V', null];
  const ch = ita2[c & 31];
  if (ch && /[A-Z]/.test(ch)) return ch;
  return BP_LETTERS[c & 31];
}
