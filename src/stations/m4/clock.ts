/**
 * The night watch at Jarrow: the water clock filled at sunset, its twelve
 * marks passing through the night, the alarm that wakes the sacristan, and the
 * brothers rising for the night office. Headless, on the sim clock.
 *
 * The sacristan fills the pot to its top mark as the sun sets. The level then
 * falls by Torricelli's law (waterclock.ts) and passes the marks one by one.
 * The alarm is a float on the water with a cord to a catch: when the level
 * falls to the mark the sacristan set it at, the catch lets a weight fall on a
 * bell. He wakes, rings the house bell, and the brothers rise and go to the
 * church for the night office (Vigils), which the Rule of St Benedict (ch. 8)
 * sets in winter at "the eighth hour of the night". After it they study until
 * dawn, and the next evening he fills the pot again.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { formatTimeOfDay, hours, minutes, type Time } from '../../core/time';
import type { PaperRecorder } from '../../core/paper';
import type { WireRecorder, WireTrack } from '../../core/wire';
import {
  emptyTime,
  holeArea,
  holeFor,
  JARROW_LAT,
  levelAt,
  markLevels,
  nightOf,
  timeToFall,
  VESSELS,
  type MarkStyle,
  type Night,
  type Vessel,
} from './waterclock';

export interface ClockConfig {
  vessel: Vessel['id'];
  marks: MarkStyle;
  /** The mark the float's catch is set at, 1–12. */
  alarm: number;
}

export interface JulianDay {
  year: number;
  month: number;
  day: number;
}

export type HouseState = 'day' | 'filling' | 'evening' | 'asleep' | 'bell' | 'vigils' | 'study';

export interface MarkPassing {
  night: number;
  k: number;
  t: Time;
  /** The true hour of the night when the level reached it (hours since sunset ÷ the night's hour). */
  hour: number;
}

export interface Rising {
  night: number;
  /** When the brothers rose. */
  t: Time;
  /** The true hour of the night then. */
  hour: number;
  /** The mark the alarm was set at. */
  mark: number;
  marks: MarkStyle;
  vessel: Vessel['id'];
}

const LENGTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function addDays(d: JulianDay, n: number): JulianDay {
  let { year, month, day } = d;
  day += n;
  for (;;) {
    const len = month === 2 && year % 4 === 0 ? 29 : LENGTH[month];
    if (day <= len) break;
    day -= len;
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return { year, month, day };
}

const MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function dayText(d: JulianDay): string {
  return `${d.day} ${MONTHS[d.month]} ${d.year}`;
}

/** The house wakes this long after the alarm: the sacristan rises and rings the bell (assumed). */
export const WAKE_DELAY: Time = minutes(3);
/** From the house bell to the church (assumed). */
export const TO_CHURCH: Time = minutes(5);
/** The winter night office: twelve psalms and readings in two nocturns (assumed: 75 minutes). */
export const VIGILS: Time = minutes(75);
/** The sacristan fills the pot over the last minutes before sunset. */
export const FILL_TIME: Time = minutes(2);

export class WaterClockRun {
  vessel: Vessel;
  /** The hole's diameter, m: bored by trial so the full pot runs dry at dawn on the first night. */
  hole: number;
  area: number;
  marks: number[];
  /** The config the pot is filled to now (vessel and marks change at the next filling). */
  current: ClockConfig;
  /** What the next filling will use. */
  pending: ClockConfig;
  nightIndex = -1;
  night: Night;
  /** The evening's date. */
  date: JulianDay;
  /** Sim times of this night's sunset and sunrise. */
  sunsetAt: Time = 0;
  sunriseAt: Time = 0;
  /** When the pot was last full, and to what height (m). */
  filledAt: Time | null = null;
  h0 = 0;
  filling: { t0: Time; t1: Time; from: number } | null = null;
  house: HouseState = 'day';
  bellAt: Time | null = null;
  readonly passings: MarkPassing[] = [];
  readonly risings: Rising[] = [];
  readonly changed = new Emitter<string>();
  private alarmEvt: EventHandle | null = null;
  private levelTrack: WireTrack | null = null;
  private hoursTrack: WireTrack | null = null;
  private bellTrack: WireTrack | null = null;

  constructor(
    private readonly sim: Sim,
    readonly start: JulianDay & { hour: number },
    config: ClockConfig,
    private readonly paper: PaperRecorder | null,
    wire: WireRecorder | null,
    readonly lat = JARROW_LAT,
  ) {
    this.current = { ...config };
    this.pending = { ...config };
    this.date = { year: start.year, month: start.month, day: start.day };
    this.night = nightOf(start.year, start.month, start.day, lat);
    this.vessel = VESSELS[config.vessel];
    this.hole = holeFor(this.vessel, this.night.length * 3600);
    this.area = holeArea(this.hole);
    this.marks = markLevels(this.vessel, this.area, config.marks);
    if (wire) {
      this.levelTrack = wire.track({ id: 'level', label: 'Water in the pot', kind: 'analog', interp: 'linear', unit: 'cm', min: 0, max: 30 });
      this.hoursTrack = wire.track({ id: 'hours', label: 'Hours of the night', kind: 'digital', high: 'odd hour', low: 'even hour' });
      this.bellTrack = wire.track({ id: 'bell', label: 'The bell', kind: 'digital', high: 'ringing', low: 'quiet' });
      this.levelTrack.push(0);
      this.hoursTrack.push(0);
      this.bellTrack.push(0);
      sim.every(minutes(10), () => this.levelTrack?.push(+(this.level() * 100).toFixed(2)), 'the level, sampled for the Wire lens');
    }
    this.planNight(0);
  }

  /** Sim time at an hour of the day, `day` days after the start. */
  at(day: number, hourOfDay: number): Time {
    return hours(24 * day + hourOfDay - this.start.hour);
  }

  /** The water's height in the pot, m. */
  level(t: Time = this.sim.now): number {
    const f = this.filling;
    if (f && t < f.t1) {
      if (t <= f.t0) return f.from;
      return f.from + ((this.vessel.fill - f.from) * (t - f.t0)) / (f.t1 - f.t0);
    }
    if (this.filledAt === null || t < this.filledAt) return this.filledAt === null ? 0 : this.h0;
    return levelAt(this.vessel, this.area, this.h0, (t - this.filledAt) / 1e6);
  }

  /** The true hour of the night at t (0 at sunset, 12 at sunrise), or null by day. */
  hourOfNight(t: Time = this.sim.now): number | null {
    if (t < this.sunsetAt || t > this.sunriseAt) return null;
    return (12 * (t - this.sunsetAt)) / (this.sunriseAt - this.sunsetAt);
  }

  /** The last mark the water has passed tonight (0 before the first). */
  markReached(t: Time = this.sim.now): number {
    if (this.filledAt === null || t < this.filledAt) return 0;
    const h = this.level(t);
    let k = 0;
    for (let i = 0; i < 12; i++) if (h <= this.marks[i] + 1e-9) k = i + 1;
    return k;
  }

  /** How long the full pot runs, s. */
  get runSeconds(): number {
    return emptyTime(this.vessel, this.area);
  }

  /** When mark k is reached after a filling, seconds. */
  markSeconds(k: number): number {
    return timeToFall(this.vessel, this.area, this.vessel.fill, this.marks[k - 1]);
  }

  /** The true hour of the night at which each mark is reached, for tonight's night length. */
  markHours(): number[] {
    return this.marks.map((_, i) => (this.markSeconds(i + 1) / 3600) / this.night.hour);
  }

  /** Move the alarm's catch to another mark: it takes effect at once if tonight's bell has not rung. */
  setAlarm(k: number): void {
    const mark = Math.max(1, Math.min(12, Math.round(k)));
    this.pending.alarm = mark;
    this.current.alarm = mark;
    if (this.filledAt !== null && this.house !== 'bell' && this.house !== 'vigils' && this.house !== 'study' && this.house !== 'day') this.armAlarm();
    this.changed.emit('alarm');
  }

  /** Another vessel or other marks: the sacristan uses them from the next filling. */
  configure(patch: Partial<Omit<ClockConfig, 'alarm'>>): void {
    Object.assign(this.pending, patch);
    if (this.house === 'day') this.applyPending();
    this.changed.emit('config');
  }

  private applyPending(): void {
    this.current = { ...this.pending };
    this.vessel = VESSELS[this.current.vessel];
    // the hole was bored for the first night's length
    const first = nightOf(this.start.year, this.start.month, this.start.day, this.lat);
    this.hole = holeFor(this.vessel, first.length * 3600);
    this.area = holeArea(this.hole);
    this.marks = markLevels(this.vessel, this.area, this.current.marks);
  }

  private setHouse(h: HouseState): void {
    this.house = h;
    this.changed.emit(h);
  }

  /** Lay out night `d`: filling at sunset, the marks, the alarm, the office, and dawn. */
  private planNight(d: number): void {
    const sim = this.sim;
    const date = addDays(this.start, d);
    const night = nightOf(date.year, date.month, date.day, this.lat);
    const sunsetAt = this.at(d, night.sunset);
    const sunriseAt = this.at(d, night.sunrise);
    const fillAt = sunsetAt - FILL_TIME;
    sim.at(Math.max(sim.now, fillAt), () => {
      this.applyPending();
      this.nightIndex = d;
      this.date = date;
      this.night = night;
      this.sunsetAt = sunsetAt;
      this.sunriseAt = sunriseAt;
      this.filling = { t0: sim.now, t1: sunsetAt, from: this.level() };
      this.setHouse('filling');
    }, 'the sacristan fills the water clock');
    sim.at(Math.max(sim.now, sunsetAt), () => {
      this.filling = null;
      this.filledAt = sim.now;
      this.h0 = this.vessel.fill;
      this.bellAt = null;
      this.levelTrack?.push(+(this.h0 * 100).toFixed(2));
      this.setHouse('evening');
      this.paper?.row({ what: 'Water clock filled', rule: `${this.vessel.name}, ${this.current.marks === 'even' ? 'twelve even marks' : 'marks set by the sundial'}`, working: `to the top mark at sunset, ${formatTimeOfDay(night.sunset)}`, result: `the night: ${(night.length).toFixed(1)} h, hours of ${Math.round(night.hour * 60)} min` });
      for (let k = 1; k <= 12; k++) this.planMark(k);
      for (let k = 1; k <= 12; k++) {
        const t = this.sunsetAt + ((this.sunriseAt - this.sunsetAt) * k) / 12;
        sim.at(t, () => {
          this.hoursTrack?.push(k % 2);
          this.hoursTrack?.mark(t - (this.sunriseAt - this.sunsetAt) / 12, t, `hour ${k}`, 1);
        }, `the end of hour ${k} of the night`);
      }
      this.armAlarm();
    }, 'sunset: the pot is full');
    sim.at(Math.max(sim.now, sunsetAt + hours(night.hour)), () => {
      if (this.house === 'evening') this.setHouse('asleep');
    }, 'after Compline the brothers sleep');
    sim.at(Math.max(sim.now, sunriseAt), () => {
      this.setHouse('day');
      this.hoursTrack?.push(0);
      this.planNight(d + 1);
    }, 'dawn: Lauds');
  }

  private planMark(k: number): void {
    const t = this.filledAt! + this.markSeconds(k) * 1e6;
    this.sim.at(t, () => {
      const hour = this.hourOfNight(t) ?? 12 + (t - this.sunriseAt) / hours(this.night.hour);
      this.passings.push({ night: this.nightIndex, k, t, hour });
      this.levelTrack?.push(+(this.marks[k - 1] * 100).toFixed(2), t);
      this.levelTrack?.mark(t - minutes(6), t + minutes(6), `mark ${k}`, 1);
      const drift = Math.round((hour - k) * this.night.hour * 60);
      this.paper?.row({
        what: `Water clock: mark ${k}`,
        rule: `the pot says ${k} hour${k > 1 ? 's' : ''} of the night`,
        working: `level ${(this.marks[k - 1] * 100).toFixed(1)} cm at ${formatTimeOfDay(this.sim.timeOfDay(t) ?? 0)}`,
        result: `true hour ${hour.toFixed(1)} (${drift === 0 ? 'on time' : drift < 0 ? `${-drift} min early` : `${drift} min late`})`,
      });
      this.changed.emit('mark');
    }, `the water reaches mark ${k}`);
  }

  private armAlarm(): void {
    this.sim.cancel(this.alarmEvt);
    if (this.filledAt === null) return;
    const k = this.current.alarm;
    const t = this.filledAt + this.markSeconds(k) * 1e6;
    if (t < this.sim.now) return;
    const night = this.nightIndex;
    this.alarmEvt = this.sim.at(t, () => this.ring(night, k), `the float reaches mark ${k}: the alarm`);
  }

  private ring(night: number, mark: number): void {
    const sim = this.sim;
    this.alarmEvt = null;
    this.bellAt = sim.now;
    this.setHouse('bell');
    this.bellTrack?.push(1);
    this.bellTrack?.mark(sim.now, sim.now + minutes(3), 'alarm', 1);
    sim.after(minutes(1), () => this.bellTrack?.push(0), 'the alarm bell stops');
    sim.after(WAKE_DELAY, () => {
      const t = sim.now;
      const hour = this.hourOfNight(t) ?? 12;
      const r: Rising = { night, t, hour, mark, marks: this.current.marks, vessel: this.current.vessel };
      this.risings.push(r);
      this.bellTrack?.push(1);
      this.bellTrack?.mark(t, t + minutes(3), 'house bell', 1);
      sim.after(minutes(1), () => this.bellTrack?.push(0), 'the house bell stops');
      this.paper?.row({
        what: 'The brothers rise',
        rule: 'Rule of St Benedict, ch. 8: in winter, at the eighth hour of the night',
        working: `alarm at mark ${mark}; rose at ${formatTimeOfDay(sim.timeOfDay(t) ?? 0)}`,
        result: `true hour ${hour.toFixed(1)}: ${inEighth(hour) ? 'in the eighth hour' : hour < 7 ? 'too early' : 'too late'}`,
      });
      this.setHouse('vigils');
      sim.after(TO_CHURCH + VIGILS, () => {
        if (this.house === 'vigils') this.setHouse('study');
      }, 'the night office ends: study until dawn');
    }, 'the sacristan rings the house bell');
  }

  /** The brothers rose in the eighth hour of the night on some night. */
  get roseInEighth(): boolean {
    return this.risings.some((r) => inEighth(r.hour));
  }

  get lastRising(): Rising | null {
    return this.risings[this.risings.length - 1] ?? null;
  }
}

/** The eighth hour of the night: after seven hours have passed, before eight. */
export function inEighth(hour: number): boolean {
  return hour >= 7 && hour < 8;
}
