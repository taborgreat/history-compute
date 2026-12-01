/**
 * How long a person takes to carry something a distance: the pace of every
 * step a machine can't do. Models use these to schedule arrivals; views show
 * the journey (PersonDirector.journey). Name the figure used in the Then panel.
 *
 * Figures are typical sustained paces, not records:
 *  - foot 30 km/day: Herodotus (Histories 5.53) gives 150 stades, about 27 km,
 *    a day: 90 days from Sardis to Susa.
 *  - donkey 25 km/day: Old Assyrian caravans, Assur to Kanesh (about
 *    1,000–1,200 km) in about six weeks.
 *  - relay riders 300 km/day: the Pony Express, 1,966 miles in about 10 days
 *    (about 316 km/day), and the Persian royal road's mounted relays.
 *  - coach: a MAIL coach ran day and night with changes of horses. Palmer's
 *    trial of 2 August 1784 ran Bristol to London (116 miles) in about 16 hours,
 *    against 38 by post-boys; by the 1830s mail coaches averaged about 9–10 mph
 *    with changes. A stagecoach that stopped overnight made about 100–130 km/day.
 *  - ship and train are plausible period figures, not yet sourced to a timetable.
 */
import type { CarrierMode } from '../contracts/view';
import { days, hours, type Time } from './time';

/** Typical distance covered in one day of travel, km. */
export const KM_PER_DAY: Record<CarrierMode, number> = {
  foot: 30, // a messenger walking, day after day
  runner: 60, // a trained courier on foot
  donkey: 25, // a pack animal with a driver
  horse: 60, // one rider, one horse, sustained
  'relay-riders': 300, // fresh horses at stations
  coach: 300, // a mail coach, day and night, about 12.5 km/h with changes of horses
  ship: 150, // a sailing vessel in fair weather
  train: 600, // an early railway, 25 km/h around the clock
  'messenger-boy': 120, // a boy delivering telegrams in town, 5 km/h
};

/** Hours of travel in a day for each mode (the rest is rest). */
export const HOURS_PER_DAY: Record<CarrierMode, number> = {
  foot: 8,
  runner: 8,
  donkey: 8,
  horse: 10,
  'relay-riders': 24,
  coach: 24,
  ship: 24,
  train: 24,
  'messenger-boy': 24,
};

/**
 * Simulated time to carry something `km` by `mode`. Slow modes travel their
 * hours each day and rest overnight: a journey of exactly one day's distance
 * arrives the same day, and every further day's travel costs a night's rest.
 */
export function travelTime(km: number, mode: CarrierMode): Time {
  if (km <= 0) return 0;
  const perDay = KM_PER_DAY[mode];
  const speedKmH = perDay / HOURS_PER_DAY[mode];
  const nights = Math.max(0, Math.ceil(km / perDay) - 1);
  return days(nights) + hours((km - nights * perDay) / speedKmH);
}
