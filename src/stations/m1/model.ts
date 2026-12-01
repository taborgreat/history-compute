/**
 * M1 · Tally marks: the headless machine. A bone, two flint blades, two people
 * and the moon.
 *
 *  - You cut notches with your blade, stroke by stroke (hold the space bar):
 *    each notch takes `strokesPerNotch` passes of the edge, each `strokeTime`.
 *  - The days pass on the sim clock; the moon's phase follows the mean synodic
 *    month (29.530589 days) from a thin crescent on the first evening.
 *  - Hand the bone over and the second person carries on with their own blade,
 *    one notch at every nightfall until the night of the full moon, knowing
 *    nothing but what the bone shows.
 *  - Carrying the shared message, the bone holds the only thing it can: a
 *    count. One notch per letter, a gap between words; the second person reads
 *    back how many, never which.
 *
 * No perpetual timers: nightfall events are scheduled only while someone is
 * keeping count, so a test can run to idle.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { boolSignal, numSignal } from '../../core/signal';
import { days, hours, minutes, ms, sec, type Time } from '../../core/time';
import { FlintBlade } from '../../parts/writing/blade/model';
import { NotchedBone, type Grouping, type Notch } from '../../parts/writing/bone/model';

/** The mean synodic month, new moon to new moon (days). */
export const SYNODIC_MONTH = 29.530589;
/** The bench opens at half past five in the evening. */
export const START_HOUR = 17.5;
/** Nightfall, when the day's notch is due (the sun sets at six on the bench). */
export const NIGHTFALL_HOUR = 19;
/** Moon's age at the start (days since new moon): the first evening a thin crescent shows after sunset. */
export const MOON_AGE_AT_START = 1.5;
/** Handing the bone across, µs. */
export const HANDOVER_TIME = sec(4);

export type Purpose = 'days' | 'message';

export interface TallyConfig {
  /** Notches grouped in fives (the spec's build note), in one row, or as cut. */
  grouping: Grouping;
  /** Passes of the blade to cut one notch clean (assumed). */
  strokesPerNotch: number;
  /** One pass of the blade, µs (assumed). */
  strokeTime: Time;
}

export const DEFAULTS: TallyConfig = { grouping: 'fives', strokesPerNotch: 20, strokeTime: ms(500) };

/** The moon as seen from the bench, by its age in days. */
export class Moon {
  constructor(readonly ageAtStart = MOON_AGE_AT_START) {}
  /** Days since the last new moon, at sim time t. */
  age(t: Time): number {
    const a = this.ageAtStart + t / days(1);
    return ((a % SYNODIC_MONTH) + SYNODIC_MONTH) % SYNODIC_MONTH;
  }
  /** Fraction of the disc lit, 0 (new) to 1 (full). */
  lit(t: Time): number {
    return (1 - Math.cos((2 * Math.PI * this.age(t)) / SYNODIC_MONTH)) / 2;
  }
  waxing(t: Time): boolean {
    return this.age(t) < SYNODIC_MONTH / 2;
  }
  /** Sim time of the first full moon after the start. */
  get fullAt(): Time {
    let a = SYNODIC_MONTH / 2 - this.ageAtStart;
    while (a < 0) a += SYNODIC_MONTH;
    return days(a);
  }
  phaseName(t: Time): string {
    const a = this.age(t);
    const f = a / SYNODIC_MONTH;
    // within half a day of the exact moment
    const near = 0.5 / SYNODIC_MONTH;
    if (f < near || f > 1 - near) return 'new moon';
    if (Math.abs(f - 0.5) < near) return 'full moon';
    if (Math.abs(f - 0.25) < near) return 'first quarter';
    if (Math.abs(f - 0.75) < near) return 'last quarter';
    if (f < 0.25) return 'waxing crescent';
    if (f < 0.5) return 'waxing gibbous';
    if (f < 0.75) return 'waning gibbous';
    return 'waning crescent';
  }
}

/** Time of the k-th nightfall (k = 0 is the first evening). */
export function nightfall(k: number): Time {
  return hours(NIGHTFALL_HOUR - START_HOUR) + days(k);
}

/** Nightfalls that have come by time t: the days passed, as the count should stand. */
export function nightsPassed(t: Time): number {
  if (t < nightfall(0)) return 0;
  return Math.floor((t - nightfall(0)) / days(1)) + 1;
}

/** Someone who cuts notches with their own blade. */
export class Cutter {
  readonly blade: FlintBlade;
  /** Strokes made, all told. */
  strokes = 0;
  /** Time spent sawing, µs. */
  sawing: Time = 0;
  private job: { onDone: (n: Notch) => void } | null = null;

  constructor(
    private readonly model: { sim: ModelContext['sim']; bone: () => NotchedBone; config: TallyConfig; sawingSignal: ReturnType<typeof boolSignal> },
    readonly who: string,
  ) {
    this.blade = new FlintBlade(model.sim, { name: `${who}'s blade`, strokeTime: model.config.strokeTime });
    this.blade.heldBy = who;
  }

  get busy(): boolean {
    return this.blade.busy || this.job !== null;
  }

  /** One pass of the blade in the notch under way (begun if need be). Resolves the notch when cut. */
  stroke(groupStart = false, after?: (cut: Notch | null) => void): boolean {
    const bone = this.model.bone();
    if (bone.heldBy !== this.who || this.blade.busy) return false;
    if (!bone.cutting) {
      if (bone.room <= 0) return false;
      bone.begin(this.who, groupStart);
    }
    const t0 = this.model.sim.now;
    this.model.sawingSignal.set(true);
    return this.blade.stroke(() => {
      this.strokes++;
      this.sawing += this.model.sim.now - t0;
      const cut = bone.stroke();
      if (!this.blade.busy && !this.job) this.model.sawingSignal.set(false);
      after?.(cut);
    });
  }

  /** Cut a whole notch, stroke after stroke, then call onDone. */
  cutNotch(groupStart: boolean, onDone: (n: Notch) => void): boolean {
    if (this.job) return false;
    this.job = { onDone };
    const go = () => {
      const ok = this.stroke(groupStart, (cut) => {
        if (cut) {
          const j = this.job;
          this.job = null;
          this.model.sawingSignal.set(false);
          j?.onDone(cut);
        } else go();
      });
      if (!ok) {
        this.job = null;
        this.model.sawingSignal.set(false);
      }
    };
    go();
    return this.job !== null;
  }

  dispose(): void {
    this.blade.dispose();
  }
}

export interface TallyStats {
  notches: number;
  byYou: number;
  bySecond: number;
  strokes: number;
  /** Time spent sawing, µs, all told. */
  sawing: Time;
  /** Average time to cut one notch, µs. */
  perNotch: Time | null;
}

export interface TallyModel extends StationModel {
  readonly config: Readonly<TallyConfig>;
  configure(patch: Partial<TallyConfig>): void;
  readonly moon: Moon;
  readonly bone: NotchedBone;
  /** A bone set aside (the day count, when the message took a fresh one). */
  readonly spare: NotchedBone | null;
  readonly you: Cutter;
  readonly second: Cutter;
  readonly purpose: Purpose;
  /** Who holds the bone: you, the second person, or it is crossing between you. */
  readonly holder: 'you' | 'second' | 'passing';
  readonly sawing: ReturnType<typeof boolSignal>;
  readonly changed: Emitter<void>;
  /** Your hand on the blade: down starts sawing (one stroke at least), up stops after the stroke. */
  press(down: boolean): void;
  /** Let your figure cut a notch at every nightfall by itself (until the full moon). */
  keepCount(on: boolean): void;
  readonly keepingCount: boolean;
  /** Hand the bone to the second person, who carries on from it alone. */
  handOver(): boolean;
  readonly handedOverAt: Time | null;
  /** The count, and the nights passed, when it was handed over. */
  readonly atHandOver: { count: number; nights: number } | null;
  /** The second person's own reading of the bone when they took it. */
  readonly secondRead: number | null;
  /** The second person has seen the full moon and stopped. */
  readonly secondDone: boolean;
  /** Nights passed by time t (default now). */
  nights(t?: Time): number;
  /** The nightfall index whose night holds the full moon, and its time. */
  readonly fullMoonNight: number;
  readonly fullMoonAt: Time;
  /** Whether the count on the bone matches the nights passed. */
  countMatches(): boolean;
  stats(): TallyStats;
}

export function createTally(ctx: ModelContext): TallyModel {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = START_HOUR;
  const cfg: TallyConfig = { ...DEFAULTS };
  const p = ctx.params;
  if (p.grouping === 'none' || p.grouping === 'fives' || p.grouping === 'marked') cfg.grouping = p.grouping as Grouping;
  if (typeof p.strokesPerNotch === 'number') cfg.strokesPerNotch = p.strokesPerNotch;
  if (typeof p.strokeTime === 'number') cfg.strokeTime = p.strokeTime;

  const changed = new Emitter<void>();
  const moon = new Moon();
  const sawing = boolSignal(sim, 'blade cutting', false);
  const newBone = () => new NotchedBone(sim, { name: 'bone', length: 0.1, grouping: cfg.grouping, strokesPerNotch: cfg.strokesPerNotch });
  let bone = newBone();
  bone.heldBy = 'you';
  let spare: NotchedBone | null = null;
  let purpose: Purpose = 'days';
  let holder: 'you' | 'second' | 'passing' = 'you';
  const env = { sim, bone: () => bone, config: cfg, sawingSignal: sawing };
  const you = new Cutter(env, 'you');
  const second = new Cutter(env, 'the second person');
  const fullMoonAt = moon.fullAt;
  const fullMoonNight = Math.max(0, Math.round((fullMoonAt - nightfall(0)) / days(1)));

  // ---- Wire lens: the blade, the moon, daylight -------------------------------------------------------
  wire.span = hours(36);
  const bladeTrack = wire.track({ id: 'blade', label: 'Blade in the notch', kind: 'digital', high: 'cutting', low: 'still', color: '#c9a2ff' });
  bladeTrack.bind(sawing);
  const moonSig = numSignal(sim, 'moon lit', moon.lit(0) * 100);
  const moonTrack = wire.track({ id: 'moon', label: 'Moon, % of the disc lit', kind: 'analog', unit: '%', min: 0, max: 100, color: '#f3ecdc', interp: 'linear' });
  moonTrack.bind(moonSig);
  const daySig = boolSignal(sim, 'daylight', isDay(0));
  const dayTrack = wire.track({ id: 'sun', label: 'Daylight', kind: 'digital', high: 'day', low: 'night', color: '#ffe066' });
  dayTrack.bind(daySig);
  let lastSample = -Infinity;
  const sample = () => {
    if (sim.now - lastSample < minutes(20)) return;
    lastSample = sim.now;
    moonSig.set(Math.round(moon.lit(sim.now) * 1000) / 10);
    daySig.set(isDay(sim.now));
  };
  sim.onAdvance(sample);
  sim.onEvent(sample);

  // ---- Paper lens: one row per notch -------------------------------------------------------------------------
  paper.define('Notches', [
    { key: 'n', label: 'Notch', hint: 'its place in the row' },
    { key: 'night', label: 'Night', hint: 'nightfalls since the count began', predict: false },
    { key: 'moon', label: 'Moon', hint: 'the phase that evening', predict: false },
    { key: 'by', label: 'Cut by', predict: false },
    { key: 'strokes', label: 'Strokes', hint: 'passes of the blade it took' },
    { key: 'count', label: 'Bone reads', hint: 'what anyone counting the bone now gets' },
    { key: 'match', label: 'Matches', hint: 'does the count equal the nights passed? (days only)' },
  ]);
  const rowFor = (n: Notch) => {
    paper.row({
      n: n.index + 1,
      night: purpose === 'days' ? nightsPassed(sim.now) : '',
      moon: `${moon.phaseName(sim.now)} (${Math.round(moon.lit(sim.now) * 100)}%)`,
      by: n.by,
      strokes: n.strokes,
      count: bone.read() || '0',
      match: purpose === 'days' ? (bone.count === nightsPassed(sim.now) ? 'yes' : bone.count < nightsPassed(sim.now) ? 'behind' : 'ahead') : 'a letter',
    });
  };
  const watchBone = (b: NotchedBone) =>
    b.cut.on((n) => {
      bladeTrack.mark(n.startedAt, sim.now, `${n.index + 1}`, 1);
      rowFor(n);
      changed.emit();
    });
  let offBone = watchBone(bone);

  // ---- your hand -----------------------------------------------------------------------------------------------------
  let pressed = false;
  const strokeOn = () => {
    if (holder !== 'you' || you.busy) return;
    const startedFresh = !bone.cutting;
    if (startedFresh && bone.room <= 0) return;
    you.stroke(false, (cut) => {
      changed.emit();
      // keep sawing while the hand is down, but stop once a notch is cut clean
      if (pressed && !cut) strokeOn();
    });
    changed.emit();
  };

  // ---- keeping count each night ------------------------------------------------------------------------------------
  let keeping = false;
  let nightly: EventHandle | null = null;
  const scheduleNight = (who: Cutter, onNight: () => boolean) => {
    const k = nightsPassed(sim.now); // the next nightfall's index
    return sim.at(nightfall(k), () => {
      if (onNight()) nightly = scheduleNight(who, onNight);
    }, `nightfall ${k + 1}: ${who.who} cuts the day's notch`);
  };
  /**
   * Tonight's notch; true while counting should go on. You know your own count,
   * so you cut only if tonight's is not cut yet; the second person knows only
   * the bone, and simply cuts one at every nightfall after taking it, until the
   * night of the full moon.
   */
  const nightlyCut = (who: Cutter, opts: { onlyIfDue: boolean; stopAtFull: boolean }): boolean => {
    if (bone.heldBy !== who.who) return false;
    if (!opts.onlyIfDue || bone.count < nightsPassed(sim.now)) who.cutNotch(false, () => changed.emit());
    const k = nightsPassed(sim.now) - 1;
    if (opts.stopAtFull && k >= fullMoonNight) return false;
    return bone.room > 1;
  };

  const keepCount = (on: boolean) => {
    keeping = on;
    sim.cancel(nightly);
    nightly = null;
    if (on && holder === 'you') {
      // tonight's notch first, if it is due and not cut
      if (bone.count < nightsPassed(sim.now) && !you.busy) you.cutNotch(false, () => changed.emit());
      nightly = scheduleNight(you, () => keeping && nightlyCut(you, { onlyIfDue: true, stopAtFull: false }));
    }
    changed.emit();
  };

  // ---- handing over ------------------------------------------------------------------------------------------------------
  let handedOverAt: Time | null = null;
  let atHandOver: { count: number; nights: number } | null = null;
  let secondRead: number | null = null;
  let secondDone = false;
  let handOverDone: (() => void) | null = null;
  const handOver = (): boolean => {
    if (holder !== 'you' || you.busy) return false;
    keeping = false;
    sim.cancel(nightly);
    nightly = null;
    holder = 'passing';
    handedOverAt = sim.now;
    atHandOver = { count: bone.count, nights: nightsPassed(sim.now) };
    bone.heldBy = '';
    changed.emit();
    sim.after(
      HANDOVER_TIME,
      () => {
        holder = 'second';
        bone.heldBy = second.who;
        const done = handOverDone;
        handOverDone = null;
        if (done) done();
        else startSecond();
        changed.emit();
      },
      'the second person takes the bone',
    );
    return true;
  };

  /** The second person: reads the bone, and from then on cuts one notch at every nightfall until the full moon. */
  const startSecond = () => {
    secondRead = bone.count; // all they know: the notches they can count
    if (purpose !== 'days') return;
    if (sim.now > nightfall(fullMoonNight) + days(1)) {
      secondDone = true;
      return;
    }
    nightly = scheduleNight(second, () => {
      const goOn = nightlyCut(second, { onlyIfDue: false, stopAtFull: true });
      if (!goOn) {
        secondDone = true;
        changed.emit();
      }
      return goOn;
    });
  };

  // ---- the shared message: a count, one notch per letter -----------------------------------------------------------
  let carrying = false;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const text = courier.remaining();
    const cs = Array.from(text).slice(0, opts.maxChars ?? Infinity);
    if (!cs.length) return;
    carrying = true;
    keeping = false;
    sim.cancel(nightly);
    nightly = null;
    // the message needs a bone of its own: set the day count aside
    if (bone.notches.length > 0 || holder !== 'you') {
      offBone();
      spare = bone;
      spare.heldBy = '';
      bone = newBone();
      offBone = watchBone(bone);
    }
    purpose = 'message';
    bone.grouping = 'marked';
    bone.heldBy = 'you';
    holder = 'you';
    changed.emit();
    let i = 0;
    let newGroup = bone.notches.length > 0;
    let form = '';
    const next = () => {
      // pass over spaces and signs a notch can't stand for, advancing the message past them
      while (i < cs.length && !isCountable(cs[i])) {
        if (/\s/.test(cs[i])) newGroup = bone.notches.length > 0;
        courier.advance(1);
        i++;
      }
      if (i >= cs.length || bone.room <= 0) {
        // skip whatever is left that the bone has no room for
        if (i < cs.length) {
          courier.advance(cs.length - i);
          i = cs.length;
        }
        finish();
        return;
      }
      const g = newGroup;
      newGroup = false;
      const started = you.cutNotch(g, () => {
        courier.advance(1);
        i++;
        form = bone.read();
        courier.record('encode', 'person', 'you, with a flint blade', form);
        courier.record('hold', 'person', 'you, holding the bone', `${bone.count} notch${bone.count === 1 ? '' : 'es'} on a bone`);
        changed.emit();
        next();
      });
      // your hand is busy (sawing by hand): try again in a moment
      if (!started) {
        newGroup = g;
        sim.after(ms(600), next, 'waiting for the blade');
      }
    };
    const finish = () => {
      courier.record('carry', 'person', 'you, carrying the bone', 'a notched bone, in the hand');
      handOverDone = () => {
        courier.record('deliver', 'person', 'you', 'the bone, handed over');
        sim.after(
          sec(2) + sec(0.6) * bone.count,
          () => {
            const reading = bone.read();
            const before = courier.message?.received ?? '';
            const sep = before && !before.endsWith(' ') ? ' ' : '';
            courier.receive(sep + reading);
            courier.record('decode', 'person', 'the second person, counting', reading);
            courier.record('understand', 'person', 'the second person', `${bone.count}: but ${bone.count === 1 ? 'one' : bone.count} of what?`);
            carrying = false;
            changed.emit();
          },
          'the second person counts the notches',
        );
      };
      handOver();
    };
    next();
  };

  const does: Record<Step, Doer> = {
    write: 'none', // the message was written before it came to the bone
    encode: 'person', // your hand cuts one notch per letter
    send: 'none', // nothing is sent: the bone goes from hand to hand
    carry: 'person', // whoever holds the bone carries it
    route: 'none', // one hand to the next: nothing to choose
    hold: 'person', // the bone, in someone's keeping
    deliver: 'person', // handed over
    decode: 'person', // the second person counts the notches
    understand: 'person', // ...and gets how many, never of what
    reply: 'none', // a bone carries no answer back
  };
  const adapter: StationAdapter = {
    does,
    code: 'tally marks: one notch per letter (how many, never which)',
    encode: encodeTally,
    decode: decodeTally,
    carry,
  };

  const stats = (): TallyStats => {
    const all = [...(spare?.notches ?? []), ...bone.notches].filter((n) => n.cutAt !== null);
    const strokes = you.strokes + second.strokes;
    const saw = you.sawing + second.sawing;
    return {
      notches: bone.count,
      byYou: bone.notches.filter((n) => n.cutAt !== null && n.by === 'you').length,
      bySecond: bone.notches.filter((n) => n.cutAt !== null && n.by === second.who).length,
      strokes,
      sawing: saw,
      perNotch: all.length ? saw / all.length : null,
    };
  };

  return {
    adapter,
    get config() {
      return cfg;
    },
    configure(patch) {
      Object.assign(cfg, patch);
      if (patch.grouping && purpose === 'days') bone.grouping = patch.grouping;
      if (patch.strokesPerNotch) bone.strokesPerNotch = Math.max(1, Math.round(patch.strokesPerNotch));
      if (patch.strokeTime) you.blade.strokeTime = second.blade.strokeTime = patch.strokeTime;
      changed.emit();
    },
    moon,
    get bone() {
      return bone;
    },
    get spare() {
      return spare;
    },
    you,
    second,
    get purpose() {
      return purpose;
    },
    get holder() {
      return holder;
    },
    sawing,
    changed,
    press(down) {
      pressed = down;
      if (down) strokeOn();
    },
    keepCount,
    get keepingCount() {
      return keeping;
    },
    handOver,
    get handedOverAt() {
      return handedOverAt;
    },
    get atHandOver() {
      return atHandOver;
    },
    get secondRead() {
      return secondRead;
    },
    get secondDone() {
      return secondDone;
    },
    nights: (t = sim.now) => nightsPassed(t),
    fullMoonNight,
    fullMoonAt,
    countMatches: () => bone.count === nightsPassed(sim.now),
    stats,
    state: () => ({
      notches: bone.count,
      'bone reads': bone.read() || '(no notches)',
      'nights passed': nightsPassed(sim.now),
      moon: `${moon.phaseName(sim.now)}, ${Math.round(moon.lit(sim.now) * 100)}% lit`,
      counting: purpose === 'days' ? 'days' : 'the letters of the message',
      holder: holder === 'you' ? 'you' : holder === 'second' ? 'the second person' : 'passing it over',
      'count matches the nights': purpose === 'days' ? bone.count === nightsPassed(sim.now) : 'n/a',
    }),
    dispose() {
      offBone();
      sim.cancel(nightly);
      you.dispose();
      second.dispose();
      bone.dispose();
      spare?.dispose();
      changed.clear();
    },
  };
}

/** The sun is up from six to six on the bench. */
export function isDay(t: Time): boolean {
  const h = (((START_HOUR + t / hours(1)) % 24) + 24) % 24;
  return h >= 6 && h < 18;
}

/** Letters and digits each get a notch (and a tally mark read back is one again). */
export function isCountable(ch: string): boolean {
  return /[\p{L}\p{N}|]/u.test(ch);
}

export function encodeTally(text: string): Unit[] {
  const out: Unit[] = [];
  let gap = false;
  for (const ch of Array.from(text)) {
    if (isCountable(ch)) {
      if (gap && out.length) out.push({ char: '', code: ' ', kind: 'gap' });
      gap = false;
      out.push({ char: ch, code: '|', kind: 'char' });
    } else if (/\s/.test(ch)) gap = true;
  }
  return out;
}

export function decodeTally(units: readonly Unit[]): string {
  return units.map((u) => (u.kind === 'gap' ? ' ' : u.code === '|' ? '|' : '')).join('');
}
