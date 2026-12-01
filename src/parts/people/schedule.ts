/**
 * Where a carrier is on a journey at a given simulated time. Pure (no three.js),
 * so it can be tested headless.
 *
 * The MODEL decides when the journey departs and arrives (usually with
 * core/carry.ts `travelTime`); this only spreads the movement over that time
 * the way the carrier really travelled. Carriers that went on round the clock
 * (relay riders, ships, trains, a messenger boy in town) move steadily. Slow
 * carriers travel `HOURS_PER_DAY[mode]` hours a day in daylight, centred on
 * noon (a walker on the road 08:00–16:00), and rest at night. The time of day
 * comes from the sim clock (`sim.clockStart`) when there is one; without one,
 * a slow carrier sets out at the start of its travelling day.
 *
 * Whatever the times, the carrier reaches the far end exactly at `arrivesAt`:
 * if that falls in the night, it keeps going after dark to get there.
 */
import type { CarrierMode } from '../../contracts/view';
import { HOURS_PER_DAY } from '../../core/carry';
import type { Time } from '../../core/time';

const HOUR = 3.6e9;
const DAY = 8.64e10;

/** The hour of day a journey sets out when there is no sim clock. */
export function defaultStartHour(by: CarrierMode): number {
  const h = HOURS_PER_DAY[by];
  return h < 24 ? 12 - h / 2 : 8;
}

interface Plan {
  linear: boolean;
  /** Clock hours (counted from midnight of the departure day) at departure and arrival. */
  x0: number;
  x1: number;
  /** Travel window each day, clock hours [a, a + h]. */
  a: number;
  h: number;
  /** From this clock hour to arrival the carrier keeps going, day or night. */
  tail: number;
  /** Hours spent moving in all. */
  moving: number;
}

/** Hours of travel window between clock hour 0 and clock hour x. */
function windowHours(x: number, a: number, h: number): number {
  const d = Math.floor(x / 24);
  return d * h + Math.min(h, Math.max(0, x - 24 * d - a));
}

function plan(departsAt: Time, arrivesAt: Time, by: CarrierMode, startHour: number): Plan {
  const h = HOURS_PER_DAY[by];
  const a = 12 - h / 2;
  const x0 = ((startHour % 24) + 24) % 24;
  const x1 = x0 + Math.max(0, arrivesAt - departsAt) / HOUR;
  const p: Plan = { linear: true, x0, x1, a, h, tail: x1, moving: x1 - x0 };
  if (h >= 24 || x1 <= x0) return p;
  // arriving outside the day's travel window: keep going from the end of the last one
  const d = Math.floor(x1 / 24);
  const r = x1 - 24 * d;
  let tail = x1;
  if (r <= a + 1e-9) tail = 24 * (d - 1) + a + h;
  else if (r > a + h) tail = 24 * d + a + h;
  tail = Math.max(x0, tail);
  const moving = windowHours(tail, a, h) - windowHours(x0, a, h) + (x1 - tail);
  if (moving <= 1e-9) return p;
  return { linear: false, x0, x1, a, h, tail, moving };
}

function movedBy(p: Plan, x: number): number {
  if (x <= p.x0) return 0;
  if (x >= p.x1) return p.moving;
  if (p.linear) return x - p.x0;
  if (x <= p.tail) return windowHours(x, p.a, p.h) - windowHours(p.x0, p.a, p.h);
  return windowHours(p.tail, p.a, p.h) - windowHours(p.x0, p.a, p.h) + (x - p.tail);
}

/**
 * Fraction of the way (0 at departure, 1 at arrival). `startHour` is the time
 * of day at departure (from the sim clock); without it, `defaultStartHour`.
 */
export function journeyProgress(t: Time, departsAt: Time, arrivesAt: Time, by: CarrierMode, startHour = defaultStartHour(by)): number {
  if (arrivesAt <= departsAt) return t >= arrivesAt ? 1 : 0;
  const p = plan(departsAt, arrivesAt, by, startHour);
  const u = movedBy(p, p.x0 + (t - departsAt) / HOUR) / p.moving;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

export type JourneyPhase = 'waiting' | 'moving' | 'resting' | 'arrived';

export interface JourneyClock {
  phase: JourneyPhase;
  resting: boolean;
  /** Day of the journey, from 1. */
  day: number;
  /** How many days (or parts of days) the journey takes. */
  days: number;
  elapsed: Time;
  remaining: Time;
  progress: number;
}

export function journeyClock(t: Time, departsAt: Time, arrivesAt: Time, by: CarrierMode, startHour = defaultStartHour(by)): JourneyClock {
  const total = Math.max(0, arrivesAt - departsAt);
  const rel = t - departsAt;
  const days = Math.max(1, Math.ceil(total / DAY - 1e-9));
  const p = plan(departsAt, arrivesAt, by, startHour);
  const x = p.x0 + rel / HOUR;
  const progress = total > 0 ? Math.min(1, Math.max(0, movedBy(p, x) / p.moving)) : t >= arrivesAt ? 1 : 0;
  let phase: JourneyPhase;
  let resting = false;
  if (rel < 0) phase = 'waiting';
  else if (t >= arrivesAt) phase = 'arrived';
  else {
    const r = x - 24 * Math.floor(x / 24);
    resting = !p.linear && x < p.tail && (r < p.a || r > p.a + p.h);
    phase = resting ? 'resting' : 'moving';
  }
  return {
    phase,
    resting,
    day: Math.min(days, Math.max(1, Math.floor(Math.max(0, rel) / DAY) + 1)),
    days,
    elapsed: Math.min(total, Math.max(0, rel)),
    remaining: Math.max(0, Math.min(total, arrivesAt - t)),
    progress,
  };
}

/** Hour of the day (0–24) on the journey: from the time of day at departure. */
export function journeyHour(t: Time, departsAt: Time, startHour: number): number {
  const x = startHour + (t - departsAt) / HOUR;
  return ((x % 24) + 24) % 24;
}

/** 'on foot', 'by relay riders'… */
export const MODE_TEXT: Record<CarrierMode, string> = {
  foot: 'on foot',
  runner: 'by runner',
  donkey: 'by donkey',
  horse: 'on horseback',
  'relay-riders': 'by relay riders',
  coach: 'by mail coach',
  ship: 'by ship',
  train: 'by train',
  'messenger-boy': 'by messenger boy',
};

/** A coarse duration for journey readouts: '2 d 6 h', '3 h 10 min', '24 min'. */
export function roughDuration(t: Time): string {
  const m = Math.max(0, Math.round(t / 6e7));
  if (m < 60) return `${m} min`;
  const hTotal = Math.floor(m / 60);
  if (hTotal < 10) return `${hTotal} h ${String(m % 60).padStart(2, '0')} min`;
  if (hTotal < 24) return `${hTotal} h`;
  const d = Math.floor(hTotal / 24);
  const h = hTotal % 24;
  return h ? `${d} d ${h} h` : `${d} d`;
}

export function kmText(km: number): string {
  return km < 10 ? `${+km.toFixed(1)} km` : `${Math.round(km).toLocaleString('en-US')} km`;
}
