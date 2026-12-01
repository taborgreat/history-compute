/**
 * Calendar dates for the sim clock, in the calendar people used: Julian before
 * the Gregorian reform (1582 in Catholic Europe, 1752 in Britain and its
 * colonies), Gregorian after. Set `sim.calendar = { year: 1844, month: 5, day: 24 }`
 * and the time bar shows the date moving on as the days pass.
 *
 * Years are astronomical (0 = 1 BCE, −1 = 2 BCE); `formatDate` writes them as
 * BCE/CE the way the Reading does. Day numbers are Julian Day Numbers (the
 * standard Fliegel–Van Flandern arithmetic).
 */

export type CalendarKind = 'julian' | 'gregorian';

export interface CalendarDate {
  year: number;
  /** 1–12 */
  month: number;
  /** 1–31 */
  day: number;
  /** Default: Julian before 15 October 1582, Gregorian from then on. */
  calendar?: CalendarKind;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function kindOf(d: CalendarDate): CalendarKind {
  if (d.calendar) return d.calendar;
  return d.year > 1582 || (d.year === 1582 && (d.month > 10 || (d.month === 10 && d.day >= 15))) ? 'gregorian' : 'julian';
}

/** Julian Day Number of a date (noon-based integer day count). */
export function toJDN(d: CalendarDate): number {
  const a = Math.floor((14 - d.month) / 12);
  const y = d.year + 4800 - a;
  const m = d.month + 12 * a - 3;
  if (kindOf(d) === 'gregorian') {
    return d.day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  }
  return d.day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
}

/** The date of a Julian Day Number in the given calendar. */
export function fromJDN(jdn: number, calendar: CalendarKind): CalendarDate {
  let b: number;
  let c: number;
  if (calendar === 'gregorian') {
    const a = jdn + 32044;
    b = Math.floor((4 * a + 3) / 146097);
    c = a - Math.floor((146097 * b) / 4);
  } else {
    b = 0;
    c = jdn + 32082;
  }
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day, calendar };
}

/** The date `n` days later, in the same calendar as the start. */
export function addDays(d: CalendarDate, n: number): CalendarDate {
  return fromJDN(toJDN(d) + Math.floor(n), kindOf(d));
}

/** Day of the week, 0 = Sunday. */
export function weekday(d: CalendarDate): number {
  return (((toJDN(d) + 1) % 7) + 7) % 7;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** '24 May 1844', '11 November 725', '15 June 3200 BCE'. */
export function formatDate(d: CalendarDate, opts: { weekday?: boolean } = {}): string {
  const y = d.year <= 0 ? `${1 - d.year} BCE` : String(d.year);
  const core = `${d.day} ${MONTHS[d.month - 1]} ${y}`;
  return opts.weekday ? `${WEEKDAYS[weekday(d)]} ${core}` : core;
}
