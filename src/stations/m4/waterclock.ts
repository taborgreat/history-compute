/**
 * The water clock: a pot that empties through a small hole in its bottom, and
 * the night it measures. Pure functions, no state.
 *
 * TORRICELLI (De motu gravium, 1644): water leaves a hole at the speed a body
 * would reach falling from the surface, v = √(2gh). The flow out is Cd·a·√(2gh)
 * (a the hole's area, Cd ≈ 0.6 for a small sharp-edged hole), so as the pot
 * empties the flow falls with the square root of the head of water: the level
 * drops fast at first and slower and slower. A pot marked in even steps, as if
 * the water fell steadily, keeps short hours at first and long ones at the end.
 * The oldest surviving water clock (Karnak, about 1400 BCE) is wider at the top
 * than the bottom, which evens the fall out a little.
 *
 * For a pot whose radius grows evenly from r0 at the bottom (a cone frustum),
 *   A(h) dh/dt = −Cd·a·√(2gh),  so the time to fall from h0 to h is
 *   t = [F(h0) − F(h)] / (Cd·a·√(2g)),
 *   F(h) = π(2·r0²·√h + (4/3)·r0·k·h^(3/2) + (2/5)·k²·h^(5/2)),  k = (r1 − r0)/H.
 *
 * THE NIGHT. The Rule of St Benedict (ch. 8) has monks rise in winter "at the
 * eighth hour of the night": the night from sunset to sunrise divided into
 * twelve equal hours, longer in winter than in summer (temporal hours).
 */

export const G = 9.81;
/** Discharge coefficient of a small sharp-edged hole. */
export const CD = 0.6;

export interface Vessel {
  id: 'straight' | 'tapered';
  name: string;
  /** Inner radius at the bottom and at the brim, m. */
  r0: number;
  r1: number;
  /** Inner depth, m. */
  H: number;
  /** Filled to this height, m (the top mark). */
  fill: number;
}

export const VESSELS: Record<Vessel['id'], Vessel> = {
  straight: { id: 'straight', name: 'a straight-sided pot', r0: 0.15, r1: 0.15, H: 0.3, fill: 0.28 },
  tapered: { id: 'tapered', name: 'a pot wider at the top (as at Karnak)', r0: 0.1, r1: 0.2, H: 0.3, fill: 0.28 },
};

export function radiusAt(v: Vessel, h: number): number {
  return v.r0 + ((v.r1 - v.r0) * h) / v.H;
}

/** Water in the pot at level h, m³. */
export function volumeAt(v: Vessel, h: number): number {
  const r = radiusAt(v, h);
  return (Math.PI * h * (v.r0 * v.r0 + v.r0 * r + r * r)) / 3;
}

function F(v: Vessel, h: number): number {
  const k = (v.r1 - v.r0) / v.H;
  const s = Math.sqrt(Math.max(0, h));
  return Math.PI * (2 * v.r0 * v.r0 * s + (4 / 3) * v.r0 * k * s * s * s + (2 / 5) * k * k * s * s * s * s * s);
}

/** Area of a round hole of diameter d (m). */
export function holeArea(d: number): number {
  return (Math.PI * d * d) / 4;
}

/** Seconds for the level to fall from h0 to h through a hole of area a. */
export function timeToFall(v: Vessel, a: number, h0: number, h: number): number {
  return (F(v, h0) - F(v, Math.max(0, h))) / (CD * a * Math.sqrt(2 * G));
}

/** Seconds for a full pot to run dry. */
export function emptyTime(v: Vessel, a: number): number {
  return timeToFall(v, a, v.fill, 0);
}

/** The level (m) `t` seconds after filling to h0. */
export function levelAt(v: Vessel, a: number, h0: number, t: number): number {
  if (t <= 0) return h0;
  const target = F(v, h0) - t * CD * a * Math.sqrt(2 * G);
  if (target <= 0) return 0;
  // F rises with h: bisect
  let lo = 0;
  let hi = h0;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (F(v, mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Flow out of the hole at level h, litres a minute. */
export function flowLpm(a: number, h: number): number {
  return CD * a * Math.sqrt(2 * G * Math.max(0, h)) * 1000 * 60;
}

/** Speed of the jet at level h, m/s (Torricelli). */
export function jetSpeed(h: number): number {
  return Math.sqrt(2 * G * Math.max(0, h));
}

/** The hole diameter (m) that empties a full pot in `seconds`. */
export function holeFor(v: Vessel, seconds: number): number {
  const a = F(v, v.fill) / (CD * Math.sqrt(2 * G) * seconds);
  return Math.sqrt((4 * a) / Math.PI);
}

export type MarkStyle = 'even' | 'sundial';

/**
 * The twelve hour marks, from the top: mark k (1–12) is where the water should
 * stand when k hours of the night have passed. Even marks split the depth into
 * twelve equal steps; marks set "by the sundial" are where the level really
 * stood after each twelfth of the run, found by trial.
 */
export function markLevels(v: Vessel, a: number, style: MarkStyle): number[] {
  const out: number[] = [];
  const T = emptyTime(v, a);
  for (let k = 1; k <= 12; k++) out.push(style === 'even' ? v.fill * (1 - k / 12) : levelAt(v, a, v.fill, (k * T) / 12));
  return out;
}

// --- the night -----------------------------------------------------------------------------

/** Jarrow, on the Tyne: Bede's monastery. */
export const JARROW_LAT = 54.98;

export interface Night {
  /** Hours after the midnight that begins the evening's date, local solar time. */
  sunset: number;
  /** Hours after the same midnight (so past 24). */
  sunrise: number;
  /** Hours from sunset to sunrise. */
  length: number;
  /** One hour of the night, in hours. */
  hour: number;
}

/** Days the Julian calendar runs behind the proleptic Gregorian at a date (10 in 1582, 4 in 725). */
export function julianLag(year: number, month: number): number {
  const y = month <= 2 ? year - 1 : year;
  return Math.floor(y / 100) - Math.floor(y / 400) - 2;
}

const CUM = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** Day of the year (1–365) in the sun's reckoning, for a Julian calendar date. */
export function solarDayOfYear(year: number, month: number, day: number): number {
  const doy = CUM[month] + day + julianLag(year, month);
  return ((doy - 1 + 365) % 365) + 1;
}

/** The sun's declination, degrees, on a day of the year (a simple cosine; good to about a degree). */
export function declination(doy: number): number {
  return -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
}

/** Sunset (hours, local solar time) at a latitude on a day of the year, with the usual 50′ for refraction and the sun's half-width. */
export function sunsetHour(lat: number, doy: number): number {
  const phi = (lat * Math.PI) / 180;
  const dec = (declination(doy) * Math.PI) / 180;
  const h0 = (-0.833 * Math.PI) / 180;
  const c = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  const H = Math.acos(Math.max(-1, Math.min(1, c)));
  return 12 + (H * 180) / Math.PI / 15;
}

/** The night that begins on the evening of a Julian date. */
export function nightOf(year: number, month: number, day: number, lat = JARROW_LAT): Night {
  const doy = solarDayOfYear(year, month, day);
  const sunset = sunsetHour(lat, doy);
  // in solar time the morning mirrors the evening about noon: sunrise = 24 − sunset (next day's)
  const sunrise = 24 + (24 - sunsetHour(lat, (doy % 365) + 1));
  return { sunset, sunrise, length: sunrise - sunset, hour: (sunrise - sunset) / 12 };
}

/** Which hour of the night (1–12) a clock time falls in, and how far into it (hours since sunset ÷ hour length). */
export function hourOfNight(n: Night, hoursAfterMidnight: number): number {
  return (hoursAfterMidnight - n.sunset) / n.hour;
}
