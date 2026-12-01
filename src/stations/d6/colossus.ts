/**
 * Colossus Mark 2 (June 1944), headless, on the sim clock.
 *
 * What it does (General Report on Tunny, 1945, ch. 53; T. Sale; B. J. Copeland):
 *  - a loop of five-hole tape carrying the cipher text Z, with a start hole,
 *    a stop hole and 150 blanks, runs round the "bedstead" at 5,000 sprocket
 *    holes a second past eight photocells (five impulses, sprocket, start, stop);
 *  - the twelve wheels' patterns are "set in triggers" with U-shaped pins and
 *    generated electronically by thyratron rings, one thyratron per cam (501);
 *    from the start hole each ring steps one place per sprocket hole, as the
 *    German wheels moved (μ37 and the ψs motorised, the limitation switched in);
 *  - for each character the switches combine the tape and the wheels into a
 *    condition, and a counter counts the places where it holds; at the stop
 *    hole the five counters' scores go onto relays, are printed on the
 *    electric typewriter during the next pass if they pass the SET TOTAL, and
 *    the wheels being tried are stepped to the next setting in the blanks;
 *  - "multiple testing": a shift register lets five counters score five
 *    settings in one pass.
 *
 * A counter is four decades, each "a divide by two circuit followed by a ring
 * of five" (Wynn-Williams' scale), counting to 9,999 and round to 0.
 *
 * The bench's runs are the Newmanry's chi-setting runs:
 *  - '1+2': Tutte's "1+2 break in": χ1 and χ2 stepped together round all
 *    41 × 31 = 1,271 settings; count ΔZ1 + ΔZ2 + Δχ1 + Δχ2 = • (dot). At the
 *    right setting the sum is ΔP1 + ΔP2 + ΔΨ′1 + ΔΨ′2, which is a dot more
 *    often than not (the psis stand still, and the operators repeat letters
 *    and shifts); at a wrong one it is a dot half the time.
 *  - 'short': with χ1 and χ2 set, the "short runs" for χ3, χ4 and χ5 in
 *    parallel on three counters: the places where ΔD1, ΔD2 and ΔDi (ΔD = ΔZ +
 *    Δχ, the delta of the de-chi) are all dots, for i = 3, 4, 5.
 */
import { PaperTape } from '../../parts/paper-tape';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { WHEELS, settingText, type Patterns } from './lorenz';

/** Tape speed: 5,000 sprocket holes a second (about 40 feet a second). */
export const CHARS_PER_SECOND = 5000;
export const CHAR_US: Time = 1e6 / CHARS_PER_SECOND;
/** The start hole is punched 2½ places before the first character; the stop hole 1½ after the last; 150 blanks between. */
export const LOOP = { startBefore: 2.5, stopAfter: 1.5, blanks: 150 };
/** Below about 2,000 places a tape "doesn't work well" on the bedstead (GRT 53B). */
export const SHORTEST_TAPE = 2000;
export const COUNTERS = 5;
export const COUNTER_LETTERS = ['a', 'b', 'c', 'd', 'e'];
export const COUNTER_MAX = 9999;
/** The typewriter's pace, characters a second (assumed: an electric typewriter driven by relays). */
export const TYPEWRITER_CPS = 10;
/** Valves in a Mark 2 (Copeland; Wikipedia). */
export const VALVES_MK2 = 2400;

export type RunId = '1+2' | 'short';

export interface RunDef {
  id: RunId;
  name: string;
  /** The condition each counter counts, as Bletchley wrote it. */
  conditions: string[];
  /** Wheels stepped from pass to pass. */
  stepped: string;
  /** Settings tried, and passes needed. */
  settings: number;
  passes: number;
  /** The switches and plugs this run needs set (for the Code lens and the wall). */
  switches: { panel: string; switch: string; set: string }[];
}

/** One score: a counter's count for one setting. */
export interface Score {
  run: RunId;
  pass: number;
  counter: number;
  /** The settings tried (0-based) for the wheels this counter scores: { χ1, χ2 } or { χ3 }. */
  setting: Record<string, number>;
  count: number;
  /** Over the set total (printed). */
  printed: boolean;
}

export interface PrintLine {
  text: string;
  score: Score;
  /** When the typewriter finished the line (sim time), or null while still waiting or typing. */
  doneAt: Time | null;
}

/** Δ of each impulse of the tape (index t: Z(t) + Z(t−1); t = 0 has none). */
function deltaImpulses(z: Uint8Array): Uint8Array[] {
  return [0, 1, 2, 3, 4].map((b) => {
    const out = new Uint8Array(z.length);
    for (let t = 1; t < z.length; t++) out[t] = ((z[t] ^ z[t - 1]) >> b) & 1;
    return out;
  });
}

/** Δ of a wheel's pattern round the wheel: dp[k] = p[k] + p[k − 1]. */
function deltaPattern(p: readonly number[]): Uint8Array {
  const n = p.length;
  const out = new Uint8Array(n);
  for (let k = 0; k < n; k++) out[k] = p[k] ^ p[(k + n - 1) % n];
  return out;
}

/**
 * Count, over the tape, the places where ΔZa + ΔZb + Δχa + Δχb is a dot, with
 * wheel a at setting sa and wheel b at sb (impulses 1–5, wheels χ1–χ5).
 * `cumulative`, if given, receives the count after each place (for the display).
 */
export function pairCount(dz: Uint8Array[], patterns: Patterns, a: number, b: number, sa: number, sb: number, cumulative?: Uint16Array): number {
  const da = deltaPattern(patterns[a - 1]);
  const db = deltaPattern(patterns[b - 1]);
  const za = dz[a - 1];
  const zb = dz[b - 1];
  const na = da.length;
  const nb = db.length;
  let ia = (sa + 1) % na;
  let ib = (sb + 1) % nb;
  let c = 0;
  const n = za.length;
  if (cumulative) cumulative[0] = 0;
  for (let t = 1; t < n; t++) {
    if ((za[t] ^ zb[t] ^ da[ia] ^ db[ib]) === 0) c++;
    if (cumulative) cumulative[t] = c;
    if (++ia === na) ia = 0;
    if (++ib === nb) ib = 0;
  }
  return c;
}

/**
 * The short runs' count: the places where ΔZ1 + Δχ1, ΔZ2 + Δχ2 and ΔZw + Δχw
 * are all dots (χ1 and χ2 at their found settings, χw at sw): three impulses
 * of ΔD, the de-chi's delta, dotted together, which happens most where the
 * psis stood still over a repeated letter or shift.
 */
export function tripleCount(dz: Uint8Array[], patterns: Patterns, s1: number, s2: number, w: number, sw: number, cumulative?: Uint16Array): number {
  const d1 = deltaPattern(patterns[0]);
  const d2 = deltaPattern(patterns[1]);
  const dw = deltaPattern(patterns[w - 1]);
  const z1 = dz[0];
  const z2 = dz[1];
  const zw = dz[w - 1];
  let i1 = (s1 + 1) % d1.length;
  let i2 = (s2 + 1) % d2.length;
  let iw = (sw + 1) % dw.length;
  let c = 0;
  const n = z1.length;
  if (cumulative) cumulative[0] = 0;
  for (let t = 1; t < n; t++) {
    if ((z1[t] ^ d1[i1]) === 0 && (z2[t] ^ d2[i2]) === 0 && (zw[t] ^ dw[iw]) === 0) c++;
    if (cumulative) cumulative[t] = c;
    if (++i1 === d1.length) i1 = 0;
    if (++i2 === d2.length) i2 = 0;
    if (++iw === dw.length) iw = 0;
  }
  return c;
}

/** The 1+2 run's setting number k (0 … 1270) round the long cycle: χ1 and χ2 step together. */
export function longCycle(k: number): { chi1: number; chi2: number } {
  return { chi1: k % 41, chi2: k % 31 };
}

/** Which counter scores which wheel in the short runs, and the condition. */
export const SHORT_WHEELS = [3, 4, 5];

export const RUNS: Record<RunId, RunDef> = {
  '1+2': {
    id: '1+2',
    name: 'The 1+2 break in: χ1 and χ2',
    conditions: ['ΔZ1 + ΔZ2 + Δχ1 + Δχ2 = •', '… the same, tape one place on', '… two places on', '… three places on', '… four places on'],
    stepped: 'χ1 and χ2 together, five settings a pass (multiple testing)',
    settings: 41 * 31,
    passes: Math.ceil((41 * 31) / COUNTERS),
    switches: [
      { panel: 'selection', switch: 'Tape', set: 'near bedstead, Z' },
      { panel: 'selection', switch: 'χ trigger', set: 'a (this month’s patterns)' },
      { panel: 'Q panel', switch: 'Z impulses', set: '1 and 2, Δ' },
      { panel: 'Q panel', switch: 'χ impulses', set: '1 and 2, Δ' },
      { panel: 'Q panel', switch: 'count', set: '• (dot)' },
      { panel: 'stepping', switch: 'χ1', set: 'step' },
      { panel: 'stepping', switch: 'χ2', set: 'step' },
      { panel: 'stepping', switch: 'χ3 χ4 χ5 ψ μ', set: 'stop' },
      { panel: 'multiple test', switch: 'shift register', set: '5 places, counters a–e' },
      { panel: 'counters', switch: 'set total', set: '> (the set total, below)' },
      { panel: 'setting jacks', switch: 'χ1 χ2', set: '01 01' },
    ],
  },
  short: {
    id: 'short',
    name: 'Short runs: χ3, χ4 and χ5',
    conditions: ['ΔZ1+Δχ1 = •, ΔZ2+Δχ2 = •, ΔZ3+Δχ3 = •', 'ΔZ1+Δχ1 = •, ΔZ2+Δχ2 = •, ΔZ4+Δχ4 = •', 'ΔZ1+Δχ1 = •, ΔZ2+Δχ2 = •, ΔZ5+Δχ5 = •', '(not used)', '(not used)'],
    stepped: 'χ3, χ4 and χ5 together, one setting a pass',
    settings: 29,
    passes: 29,
    switches: [
      { panel: 'selection', switch: 'Tape', set: 'near bedstead, Z' },
      { panel: 'Q panel', switch: 'counter a', set: 'ΔD1 • ΔD2 • ΔD3 •' },
      { panel: 'Q panel', switch: 'counter b', set: 'ΔD1 • ΔD2 • ΔD4 •' },
      { panel: 'Q panel', switch: 'counter c', set: 'ΔD1 • ΔD2 • ΔD5 •' },
      { panel: 'stepping', switch: 'χ3 χ4 χ5', set: 'step' },
      { panel: 'stepping', switch: 'χ1 χ2', set: 'stop (set as found)' },
      { panel: 'setting jacks', switch: 'χ1 χ2', set: 'the 1+2 run’s best' },
      { panel: 'counters', switch: 'set total', set: '> (the set total, below)' },
    ],
  },
};

/** The Newmanry's set total: 2½ standard deviations above the half the count should be by chance. */
export function standardSetTotal(places: number): number {
  return Math.round(places / 2 + 2.5 * (Math.sqrt(places) / 2));
}

/** A decade as Colossus's counters held it: the scale of two and the ring of five. */
export function decadeState(digit: number): { two: 0 | 1; ring: number } {
  return { two: (digit % 2) as 0 | 1, ring: Math.floor(digit / 2) };
}

export type ColossusPhase = 'empty' | 'loaded' | 'running' | 'done';

/**
 * The machine: one tape loop on the near bedstead, a run, five counters and
 * the typewriter, on the sim clock. The counts of a pass are worked out at
 * its start (they follow from the tape and the settings); the view reads the
 * count up to the place under the photocells at any moment.
 */
export class Colossus {
  phase: ColossusPhase = 'empty';
  /** The loop of tape on the bedstead (the carried part), and its characters. */
  tape: PaperTape | null = null;
  z: Uint8Array = new Uint8Array(0);
  private dz: Uint8Array[] = [];
  run: RunDef | null = null;
  /** The settings already found (0-based), used by the short runs and set in the setting jacks. */
  found: { chi1: number | null; chi2: number | null; chi3: number | null; chi4: number | null; chi5: number | null } = { chi1: null, chi2: null, chi3: null, chi4: null, chi5: null };
  setTotal = 0;
  /** The pass under way (0-based), when it began, and when its text ends. */
  pass = -1;
  passStart: Time = 0;
  /** Scores of the run so far, and the typewriter's output. */
  scores: Score[] = [];
  printout: PrintLine[] = [];
  /** Switches and plugs set for runs so far (the wall counts them). */
  switchesSet = 0;
  runsDone: { run: RunId; t0: Time; t1: Time; passes: number }[] = [];
  readonly passed = new Emitter<{ pass: number; scores: Score[] }>();
  readonly finished = new Emitter<RunId>();
  readonly printed = new Emitter<PrintLine>();
  readonly changed = new Emitter<void>();
  /** The settings each counter scores in the pass under way. */
  passSettings: (Record<string, number> | null)[] = [];
  private passCounts: number[] = [];
  private cumulative: Uint16Array[] | null = null;
  private cumulativeFor = -1;
  private timers = new Set<EventHandle>();
  private typing = false;
  private runT0: Time = 0;

  constructor(
    private readonly sim: Sim,
    readonly patterns: Patterns,
  ) {}

  /** Places on the loop: the text, the start and stop holes' room, and the blanks. */
  get loopPlaces(): number {
    return this.z.length + LOOP.startBefore + LOOP.stopAfter + LOOP.blanks;
  }
  /** One pass round the loop, µs. */
  get passUs(): Time {
    return this.loopPlaces * CHAR_US;
  }
  /** Places Δ is counted over (every place but the first). */
  get places(): number {
    return Math.max(0, this.z.length - 1);
  }

  /** The Wrens put a tape loop on the near bedstead. */
  load(codes: ArrayLike<number>, label = 'Z'): void {
    this.stop();
    this.z = Uint8Array.from(codes);
    this.dz = deltaImpulses(this.z);
    const t = new PaperTape(5, label);
    t.blank(3);
    for (const c of this.z) t.append(c);
    t.blank(LOOP.blanks - 3);
    this.tape = t;
    this.phase = 'loaded';
    this.scores = [];
    this.printout = [];
    this.found = { chi1: null, chi2: null, chi3: null, chi4: null, chi5: null };
    this.setTotal = standardSetTotal(this.places);
    this.changed.emit();
  }

  /**
   * Set up a run on the switches (counts the switches and plugs set) and start
   * the tape. The set total defaults to the Newmanry's 2½σ for the 1+2 run,
   * and to off (every score printed) for the short runs.
   */
  start(id: RunId, setTotal?: number): boolean {
    if (!this.tape || this.phase === 'running') return false;
    if (id === 'short' && (this.found.chi1 === null || this.found.chi2 === null)) return false;
    this.run = RUNS[id];
    this.setTotal = setTotal ?? (id === '1+2' ? standardSetTotal(this.places) : 0);
    this.switchesSet += this.run.switches.length;
    this.phase = 'running';
    this.runT0 = this.sim.now;
    this.scores = this.scores.filter((s) => s.run !== id);
    this.beginPass(0);
    this.changed.emit();
    return true;
  }

  /** Stop the tape (the run is abandoned). */
  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    if (this.phase === 'running') this.phase = 'loaded';
    this.pass = -1;
    this.cumulative = null;
  }

  /** The place under the photocells now (index into the loop's places: 0 is the start hole's place). */
  placeNow(t: Time = this.sim.now): number {
    if (this.phase !== 'running' || this.pass < 0) return 0;
    return Math.max(0, (t - this.passStart) / CHAR_US);
  }

  /** The character of the text under the photocells now (−1 in the blanks). */
  charIndexNow(t: Time = this.sim.now): number {
    const p = this.placeNow(t) - LOOP.startBefore;
    const i = Math.floor(p);
    return i >= 0 && i < this.z.length ? i : -1;
  }

  /** The count on a counter now: what it has counted so far in this pass. */
  counterNow(k: number, t: Time = this.sim.now): number {
    if (this.phase !== 'running' || this.pass < 0 || !this.passSettings[k]) return this.lastCounts[k] ?? 0;
    const i = this.charIndexNow(t);
    const p = this.placeNow(t) - LOOP.startBefore;
    if (p < 0) return 0;
    if (i < 0) return this.passCounts[k];
    const cum = this.cumulativeArrays();
    return cum[k][i] % (COUNTER_MAX + 1);
  }
  /** The last pass's scores (shown after it). */
  lastCounts: number[] = [0, 0, 0, 0, 0];

  /** Whether counter k counted at character i of this pass (the condition held), for the Wire lens. */
  conditionAt(k: number, i: number): boolean {
    if (i < 1) return false;
    const cum = this.cumulativeArrays();
    return !!cum[k] && cum[k][i] > cum[k][i - 1];
  }

  private cumulativeArrays(): Uint16Array[] {
    if (this.cumulative && this.cumulativeFor === this.pass) return this.cumulative;
    const n = this.z.length;
    const out: Uint16Array[] = [];
    for (let k = 0; k < COUNTERS; k++) {
      const arr = new Uint16Array(n);
      const s = this.passSettings[k];
      if (s) this.countFor(k, s, arr);
      out.push(arr);
    }
    this.cumulative = out;
    this.cumulativeFor = this.pass;
    return out;
  }

  /** The count a counter makes for its settings (and its running count, if asked). */
  private countFor(k: number, s: Record<string, number>, cum?: Uint16Array): number {
    if (!this.run) return 0;
    if (this.run.id === '1+2') return pairCount(this.dz, this.patterns, 1, 2, s.chi1, s.chi2, cum);
    const w = SHORT_WHEELS[k];
    return tripleCount(this.dz, this.patterns, this.found.chi1!, this.found.chi2!, w, s[`chi${w}`], cum);
  }

  private settingsForPass(pass: number): (Record<string, number> | null)[] {
    const run = this.run!;
    if (run.id === '1+2') {
      return COUNTER_LETTERS.map((_, k) => {
        const n = pass * COUNTERS + k;
        if (n >= run.settings) return null;
        const { chi1, chi2 } = longCycle(n);
        return { chi1, chi2 };
      });
    }
    return COUNTER_LETTERS.map((_, k) => {
      if (k >= SHORT_WHEELS.length) return null;
      const w = SHORT_WHEELS[k];
      const size = WHEELS[w - 1].size;
      return pass < size ? { [`chi${w}`]: pass } : null;
    });
  }

  private beginPass(pass: number): void {
    const run = this.run!;
    this.pass = pass;
    this.passStart = this.sim.now;
    this.passSettings = this.settingsForPass(pass);
    this.passCounts = this.passSettings.map((s, k) => (s ? this.countFor(k, s) : 0));
    this.cumulative = null;
    // the stop hole: 1½ places after the text
    const stopAt = (this.z.length + LOOP.startBefore + LOOP.stopAfter) * CHAR_US;
    this.later(stopAt, () => this.endPass(), `Colossus: the stop hole (pass ${pass + 1} of ${run.passes})`);
  }

  private endPass(): void {
    const run = this.run!;
    const pass = this.pass;
    const scores: Score[] = [];
    this.passSettings.forEach((s, k) => {
      if (!s) return;
      const count = this.passCounts[k] % (COUNTER_MAX + 1);
      const sc: Score = { run: run.id, pass, counter: k, setting: s, count, printed: count > this.setTotal };
      scores.push(sc);
      this.scores.push(sc);
      if (sc.printed) this.queuePrint(sc);
    });
    this.lastCounts = this.passCounts.map((c) => c % (COUNTER_MAX + 1));
    this.passed.emit({ pass, scores });
    // the blanks go by: the rings are cleared and stepped, and struck again at the next start hole
    const rest = this.passUs - (this.z.length + LOOP.startBefore + LOOP.stopAfter) * CHAR_US;
    if (pass + 1 < run.passes) this.later(rest, () => this.beginPass(pass + 1), 'Colossus: the next pass starts');
    else
      this.later(rest, () => {
        this.phase = 'done';
        this.pass = -1;
        this.runsDone.push({ run: run.id, t0: this.runT0, t1: this.sim.now, passes: run.passes });
        this.finished.emit(run.id);
        this.changed.emit();
      }, 'Colossus: the run ends');
    this.changed.emit();
  }

  /** The line the typewriter prints for a score: counter, the settings, the count. */
  static lineFor(sc: Score): string {
    const sets = Object.entries(sc.setting)
      .map(([w, v]) => `${w.replace('chi', 'χ')} ${settingText(v)}`)
      .join('  ');
    return `${COUNTER_LETTERS[sc.counter]}  ${sets}  ${String(sc.count).padStart(4, ' ')}`;
  }

  private queuePrint(sc: Score): void {
    this.printout.push({ text: Colossus.lineFor(sc), score: sc, doneAt: null });
    this.typeNext();
  }

  private typeNext(): void {
    if (this.typing) return;
    const next = this.printout.find((p) => p.doneAt === null);
    if (!next) return;
    this.typing = true;
    const dur = sec((next.text.length + 2) / TYPEWRITER_CPS);
    this.later(dur, () => {
      next.doneAt = this.sim.now;
      this.typing = false;
      this.printed.emit(next);
      this.changed.emit();
      this.typeNext();
    }, 'the typewriter prints a score');
  }

  /** Is the typewriter still printing? */
  get printing(): boolean {
    return this.typing || this.printout.some((p) => p.doneAt === null);
  }

  /** The best score of a run (or, for the short runs, for one wheel). */
  best(run: RunId, wheel?: number): Score | null {
    let best: Score | null = null;
    for (const s of this.scores) {
      if (s.run !== run) continue;
      if (wheel !== undefined && s.setting[`chi${wheel}`] === undefined) continue;
      if (!best || s.count > best.count) best = s;
    }
    return best;
  }

  /** How far a score stands above chance, in standard deviations. */
  sigma(count: number): number {
    const n = this.places;
    return n > 0 ? (count - n / 2) / (Math.sqrt(n) / 2) : 0;
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(dt, () => {
      this.timers.delete(h);
      fn();
    }, label);
    this.timers.add(h);
  }

  dispose(): void {
    this.stop();
    this.passed.clear();
    this.finished.clear();
    this.printed.clear();
    this.changed.clear();
  }
}

/** Time for a whole run on a tape of `chars` characters. */
export function runTime(run: RunDef, chars: number): Time {
  return run.passes * (chars + LOOP.startBefore + LOOP.stopAfter + LOOP.blanks) * CHAR_US;
}

/** For the Then panel and the wall: the minutes a 1+2 run took on this tape. */
export function minutesFor(run: RunDef, chars: number): number {
  return runTime(run, chars) / ms(60_000);
}
