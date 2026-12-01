/**
 * The line of towers from Lille to Paris and the stationnaires who work it.
 * Headless, on the sim clock.
 *
 * The rule each stationnaire follows (Dilhac 2001, from the instructions and a
 * code table in the Musée de la Poste; "reproduces, without understanding
 * them, the signals observed": Musée des arts et métiers):
 *  1. He watches the station BEFORE him (toward Lille) through one telescope
 *     and copies every position it comes to rest in, one movement at a time:
 *     the regulator to the oblique with both indicators folded; the indicators
 *     set; the regulator carried to horizontal or vertical (the signal counts);
 *     and, after a first-division sign, the indicators folded again (closing).
 *  2. Through his other telescope he watches the station AFTER him: before any
 *     turn of the regulator (and before closing), it must have copied what he
 *     shows now. Only the setting of the indicators at the oblique needs no
 *     such check. So nothing is ever lost between two towers, and the line
 *     works as a pipeline: every tower holds one signal on its way.
 *  3. He works only by daylight: the stationnaires might rest from a quarter of
 *     an hour after sunset until a quarter of an hour before sunrise (French
 *     Wikipedia, Télégraphe Chappe). In fog he can see neither neighbour, and
 *     neither can see him: the line stops there, and everything beyond waits.
 *
 * Times (calibrated, assumed): a stationnaire takes 2–4 seconds after a
 * neighbour's arms come to rest to read the new position and be sure of it;
 * the arms take the semaphore part's times to move. With these, one signal
 * crosses the fifteen towers in about two minutes (Belloc 1894, via Dilhac:
 * "at Paris, signals were received from Lille in two minutes") and each tower
 * passes a signal every 25 seconds or so (Dilhac: "at best about 20 to 30 s per
 * symbol per station"; two to three signals a minute).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { hours, sec, type Time } from '../../core/time';
import { Semaphore, isOblique, isShown, sameDisplay, type Display, type SemaphoreTiming } from '../../parts/semaphore/model';
import { REST, isClosed, serviceSignal, signalNumber, type ServiceSignal } from '../../parts/semaphore/signals';
import { addDays, dayOfYear, sunTimes, type CalendarDate } from './sun';

/** The ends of the 1794 line, for daylight: Lille's station on the collegiate church of Saint-Pierre, Paris's on the Louvre. */
export const LILLE = { name: 'Lille', lat: 50.639, lon: 3.062 };
export const PARIS = { name: 'Paris', lat: 48.861, lon: 2.336 };

export interface LineConfig {
  /** Towers from Lille to Paris inclusive (1794: fifteen). */
  stations: number;
  /** Length of the line, km (about 230). */
  km: number;
  /** The first day on the bench. */
  date: CalendarDate;
  /** A stationnaire's time to read a neighbour's new position, seconds (uniform between the two). */
  readSec: [number, number];
  /** The arms' times. */
  timing?: Partial<SemaphoreTiming>;
  /** How long after sunset the stationnaires stay at their posts, and how long before sunrise they are there, hours. */
  margin: number;
}

/** A movement a tower completed, and what it was. */
export type MoveKind = 'form' | 'set' | 'complete' | 'close' | 'other';

export interface TowerMove {
  k: number;
  t: Time;
  display: Display;
  kind: MoveKind;
  /** For a completion: the correspondence number or the service signal shown. */
  number: number | null;
  service: ServiceSignal | null;
}

export class Tower {
  readonly sem: Semaphore;
  fog = false;
  /** The stationnaire's register: every signal he completed, with the time. */
  readonly register: TowerMove[] = [];
  /** Completed signals so far. */
  completions = 0;
  /** Why the tower is waiting, for the HUD and the Inside cards. */
  waitingFor: string = 'nothing to do';
  /** Last movement finished at. */
  lastMoveAt: Time | null = null;
  wakeAt: EventHandle | null = null;

  constructor(
    sim: Sim,
    readonly index: number,
    readonly name: string,
    readonly km: number,
    readonly lat: number,
    readonly lon: number,
    timing: Partial<SemaphoreTiming> | undefined,
  ) {
    this.sem = new Semaphore(sim, name, { initial: REST, timing });
  }
}

export class Line {
  readonly towers: Tower[];
  /** Every movement any tower finished (the Wire and Paper lenses, the view). */
  readonly moved = new Emitter<TowerMove>();
  /** Fog came or went somewhere. */
  readonly weather = new Emitter<{ k: number; fog: boolean }>();
  /** Fires when the Lille queue empties (everything handed over has been shown). */
  readonly drained = new Emitter<void>();

  private queue: Display[] = [];
  private qpos = 0;
  /** While you work Lille's manipulator by hand, the stationnaire there stands back. */
  handAtLille = false;
  private offs: (() => void)[] = [];

  constructor(
    private readonly sim: Sim,
    private cfg: LineConfig,
  ) {
    const n = Math.max(2, Math.round(cfg.stations));
    this.towers = Array.from({ length: n }, (_, k) => {
      const f = n === 1 ? 0 : k / (n - 1);
      const name = k === 0 ? LILLE.name : k === n - 1 ? PARIS.name : `Tower ${k + 1}`;
      return new Tower(sim, k, name, f * cfg.km, LILLE.lat + (PARIS.lat - LILLE.lat) * f, LILLE.lon + (PARIS.lon - LILLE.lon) * f, cfg.timing);
    });
    for (const t of this.towers) {
      let prev: Display = t.sem.display;
      this.offs.push(
        t.sem.rested.on((d) => {
          const kind = classify(prev, d);
          prev = d;
          t.lastMoveAt = this.sim.now;
          const move: TowerMove = { k: t.index, t: this.sim.now, display: d, kind, number: kind === 'complete' ? signalNumber(d) : null, service: kind === 'complete' ? serviceSignal(d) : null };
          if (kind === 'complete') {
            t.completions++;
            t.register.push(move);
            if (t.register.length > 2000) t.register.splice(0, t.register.length - 2000);
          }
          this.moved.emit(move);
          // the neighbours see it come to rest; and this tower looks for its next move
          this.wake(t.index - 1);
          this.wake(t.index + 1);
          this.wake(t.index);
        }),
      );
    }
  }

  get config(): Readonly<LineConfig> {
    return this.cfg;
  }

  get length(): number {
    return this.towers.length;
  }

  // --- what the director hands over at Lille -----------------------------------------------

  /** Positions for the Lille stationnaire to show, in order (each movement of each signal). */
  enqueue(moves: Display[]): void {
    if (this.qpos > 0 && this.qpos >= this.queue.length) {
      this.queue = [];
      this.qpos = 0;
    }
    this.queue.push(...moves);
    this.wake(0);
  }

  /** Movements handed over but not yet made at Lille. */
  get queued(): number {
    return this.queue.length - this.qpos;
  }

  /** Throw away what is not yet shown at Lille. */
  clearQueue(): void {
    this.queue = this.queue.slice(0, this.qpos);
  }

  // --- weather and daylight ------------------------------------------------------------------

  setFog(k: number, on: boolean): void {
    const t = this.towers[k];
    if (!t || t.fog === on) return;
    t.fog = on;
    this.weather.emit({ k, fog: on });
    if (!on) for (const j of [k - 1, k, k + 1]) this.wake(j);
  }

  /** Working hours of a tower on the day containing time t: [open, close] in sim µs, Paris apparent time. */
  hoursOf(k: number, t: Time = this.sim.now): { open: Time; close: Time; sunrise: Time; sunset: Time } {
    const tower = this.towers[k];
    const sim = this.sim;
    const startH = sim.clockStart ?? 0;
    const day = sim.dayNumber(t);
    const date = addDays(this.cfg.date, day - Math.floor(startH / 24));
    const { rise, set } = sunTimes(tower.lat, dayOfYear(date.year, date.month, date.day));
    // local apparent time is ahead of Paris's by 4 minutes a degree east
    const shift = (tower.lon - PARIS.lon) / 15;
    const midnight = hours(day * 24 - startH);
    const sunrise = midnight + hours(rise - shift);
    const sunset = midnight + hours(set - shift);
    return { open: sunrise - hours(this.cfg.margin), close: sunset + hours(this.cfg.margin), sunrise, sunset };
  }

  /** Are the stationnaires of tower k at their posts at time t? */
  working(k: number, t: Time = this.sim.now): boolean {
    if (this.sim.clockStart === null) return true;
    const h = this.hoursOf(k, t);
    return t >= h.open && t < h.close;
  }

  /** When tower k's working day next begins (now, if it is working). */
  nextOpen(k: number, t: Time = this.sim.now): Time {
    if (this.working(k, t)) return t;
    const h = this.hoursOf(k, t);
    if (t < h.open) return h.open;
    return this.hoursOf(k, t + hours(24)).open;
  }

  /** Can towers a and b see each other now? Both clear of fog, both at work. */
  sees(a: number, b: number): boolean {
    const A = this.towers[a];
    const B = this.towers[b];
    if (!A || !B) return false;
    return !A.fog && !B.fog && this.working(a) && this.working(b);
  }

  // --- the stationnaires ----------------------------------------------------------------------

  private readDelay(): Time {
    const [lo, hi] = this.cfg.readSec;
    return sec(this.sim.rng.range(lo, hi));
  }

  /** Let tower k look again after he has had time to read what changed. */
  wake(k: number, at?: Time): void {
    const t = this.towers[k];
    if (!t) return;
    const when = at ?? this.sim.now + this.readDelay();
    if (t.wakeAt && !t.wakeAt.cancelled && t.wakeAt.t <= when) return;
    this.sim.cancel(t.wakeAt);
    t.wakeAt = this.sim.at(
      when,
      () => {
        t.wakeAt = null;
        this.consider(k);
      },
      `${t.name}: the stationnaire looks`,
    );
  }

  private consider(k: number): void {
    const t = this.towers[k];
    const now = this.sim.now;
    if (t.sem.moving) return; // he is still at the handles; he looks again when the arms stop
    if (!this.working(k, now)) {
      t.waitingFor = 'night: the post is closed';
      this.wake(k, this.nextOpen(k, now) + 1);
      return;
    }
    // what is he to show next?
    let target: Display | null;
    if (k === 0) {
      if (this.handAtLille) {
        t.waitingFor = 'you have the handles';
        return;
      }
      target = this.queue[this.qpos] ?? null;
      if (!target) {
        t.waitingFor = 'nothing to send';
        return;
      }
    } else {
      const up = this.towers[k - 1];
      if (!this.sees(k - 1, k)) {
        t.waitingFor = up.fog || t.fog ? `fog: cannot see ${up.name}` : `${up.name} is closed for the night`;
        if (!up.fog && !t.fog) this.wake(k, this.nextOpen(k - 1, now) + 1);
        return;
      }
      target = up.sem.reading();
      if (!target) {
        t.waitingFor = `${up.name}'s arms are moving`;
        return;
      }
    }
    const shown = t.sem.display;
    if (sameDisplay(target, shown)) {
      if (k === 0) {
        this.qpos++;
        this.wake(0, now);
        return;
      }
      t.waitingFor = k === 1 ? 'Lille' : `${this.towers[k - 1].name}`;
      return;
    }
    // before turning the regulator (or closing), the next tower must have copied what he shows
    const indicatorsAtOblique = isOblique(target) && target.reg === shown.reg;
    if (k < this.towers.length - 1 && !indicatorsAtOblique) {
      const down = this.towers[k + 1];
      if (!this.sees(k, k + 1)) {
        t.waitingFor = down.fog || t.fog ? `fog: cannot see ${down.name}` : `${down.name} is closed for the night`;
        if (!down.fog && !t.fog) this.wake(k, this.nextOpen(k + 1, now) + 1);
        return;
      }
      const dr = down.sem.reading();
      if (!dr || !sameDisplay(dr, shown)) {
        t.waitingFor = `${down.name} to copy`;
        return;
      }
    }
    t.waitingFor = 'working the manipulator';
    t.sem.set(target);
    if (k === 0) {
      this.qpos++;
      if (this.qpos >= this.queue.length) this.sim.at(t.sem.restsAt, () => this.drained.emit(), 'Lille has shown everything');
    }
  }

  // --- your hands on Lille's manipulator -------------------------------------------------------

  /** Take the handles at Lille (the stationnaire stands back) or give them back. */
  takeHandles(on: boolean): void {
    this.handAtLille = on;
    if (!on) this.wake(0);
  }

  /** Work Lille's manipulator by hand: show this position. */
  handSet(d: Display): void {
    this.handAtLille = true;
    const t = this.towers[0];
    if (sameDisplay(t.sem.display, d)) return;
    t.sem.set(d);
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const t of this.towers) {
      this.sim.cancel(t.wakeAt);
      t.sem.dispose();
    }
    this.moved.clear();
    this.weather.clear();
    this.drained.clear();
  }
}

/** What a movement was, from the position before and after. */
export function classify(prev: Display, d: Display): MoveKind {
  if (isOblique(d)) return isOblique(prev) && prev.reg === d.reg ? 'set' : 'form';
  if (isShown(d) && isOblique(prev) && !isClosed(d)) return 'complete';
  if (isClosed(d) && isShown(prev) && prev.reg === d.reg && !isClosed(prev)) return 'close';
  return 'other';
}
