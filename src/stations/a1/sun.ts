/**
 * Daylight on the line. France kept true (apparent) solar time until Paris
 * changed to mean time in 1816, so the bench's clock is Paris apparent solar
 * time: noon is when the sun is due south. Sunrise and sunset are computed for
 * each tower's latitude, and shifted by its longitude to Paris time.
 *
 * Declination: the NOAA "General Solar Position Calculations" series (after
 * Spencer 1971); the sun counts as risen when its upper edge clears the horizon
 * with refraction (a centre 0.833° below the horizon). Good to a minute or two.
 */

/** Day of the year (1 = 1 January). */
export function dayOfYear(year: number, month: number, day: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const before = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][month - 1];
  return before + day + (leap && month > 2 ? 1 : 0);
}

/** The sun's declination at local noon on day n of the year, degrees. */
export function declination(n: number): number {
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const d =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  return (d * 180) / Math.PI;
}

/** Sunrise and sunset, hours of local apparent solar time, at a latitude on day n. */
export function sunTimes(latDeg: number, n: number): { rise: number; set: number } {
  const rad = Math.PI / 180;
  const phi = latDeg * rad;
  const dec = declination(n) * rad;
  const cosH = Math.cos(90.833 * rad) / (Math.cos(phi) * Math.cos(dec)) - Math.tan(phi) * Math.tan(dec);
  const H = Math.acos(Math.min(1, Math.max(-1, cosH))) / rad;
  return { rise: 12 - H / 15, set: 12 + H / 15 };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

/** '1 December 1794' */
export function formatDate(d: CalendarDate): string {
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
}

/** The date n days after d. */
export function addDays(d: CalendarDate, n: number): CalendarDate {
  const t = Date.UTC(d.year, d.month - 1, d.day) + n * 86400000;
  const x = new Date(t);
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() };
}

/**
 * The Republican calendar date (in force from late 1793), for the period's
 * own dating: Year III began on 22 September 1794 (1 Vendémiaire). Valid for
 * Years II–III (September 1793 to September 1795), which is all the bench needs.
 */
export function republicanDate(d: CalendarDate): string | null {
  const months = ['Vendémiaire', 'Brumaire', 'Frimaire', 'Nivôse', 'Pluviôse', 'Ventôse', 'Germinal', 'Floréal', 'Prairial', 'Messidor', 'Thermidor', 'Fructidor'];
  const starts: [number, number][] = [
    [Date.UTC(1793, 8, 22), 2],
    [Date.UTC(1794, 8, 22), 3],
  ];
  const t = Date.UTC(d.year, d.month - 1, d.day);
  for (let i = starts.length - 1; i >= 0; i--) {
    const [t0, year] = starts[i];
    if (t >= t0) {
      const k = Math.round((t - t0) / 86400000);
      if (k >= 365) return null;
      if (k >= 360) return `jour complémentaire ${k - 359}, Year ${roman(year)}`;
      return `${(k % 30) + 1} ${months[Math.floor(k / 30)]}, Year ${roman(year)}`;
    }
  }
  return null;
}

function roman(n: number): string {
  return ['', 'I', 'II', 'III', 'IV'][n] ?? String(n);
}
