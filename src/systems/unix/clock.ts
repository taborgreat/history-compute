/**
 * The machine's idea of the time: seconds since 00:00 GMT, 1 January 1970,
 * kept from the sim's calendar and time of day (a bench sets
 * `sim.calendar` and `sim.clockStart` to its local time, New Jersey's for
 * Bell Labs), and ctime's "Tue Feb 13 10:21:49 1979" with the US daylight
 * saving rules of the day: the last Sunday in April to the last Sunday in
 * October, and the emergency years 1974 (from 6 January) and 1975 (from
 * 23 February).
 */
import type { Sim } from '../../core/sim';

const DAY = 86400;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Days since 1970-01-01 of a civil date. */
export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): { year: number; month: number; day: number } {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { year: m <= 2 ? y + 1 : y, month: m, day: d };
}

/** The day (days since 1970) of the last Sunday of a month. */
function lastSunday(year: number, month: number): number {
  const next = month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, month + 1, 1);
  let d = next - 1;
  while ((d + 4) % 7 !== 0) d--; // 1970-01-01 was a Thursday (weekday 4)
  return d;
}

/** Is daylight saving time in force at this local standard time (seconds since 1970, local standard)? */
export function isDst(localStd: number): boolean {
  const days = Math.floor(localStd / DAY);
  const { year } = civilFromDays(days);
  let from: number;
  if (year === 1974) from = daysFromCivil(1974, 1, 6);
  else if (year === 1975) from = daysFromCivil(1975, 2, 23);
  else from = lastSunday(year, 4);
  const to = lastSunday(year, 10);
  const t = localStd;
  return t >= from * DAY + 2 * 3600 && t < to * DAY + 1 * 3600;
}

export interface Tz {
  std: string;
  dst: string;
  /** Hours west of Greenwich. */
  west: number;
}

/** Unix time now on a machine whose sim clock runs on local time (calendar + time of day). */
export function unixTimeOf(sim: Sim, tz: Tz): number {
  const cal = sim.calendar ?? { year: 1970, month: 1, day: 1 };
  const tod = sim.timeOfDay() ?? sim.now / 3.6e9;
  const days = daysFromCivil(cal.year, cal.month, cal.day) + sim.dayNumber();
  const local = days * DAY + Math.floor(tod * 3600);
  // the local clock reads daylight time in summer: one hour less of standard time has passed
  const std = isDst(local - 3600) ? local - 3600 : local;
  return std + tz.west * 3600;
}

export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
  dst: boolean;
}

export function localtime(t: number, tz: Tz): LocalTime {
  const std = t - tz.west * 3600;
  const dst = isDst(std);
  const loc = std + (dst ? 3600 : 0);
  const days = Math.floor(loc / DAY);
  const secs = loc - days * DAY;
  const { year, month, day } = civilFromDays(days);
  return { year, month, day, hour: Math.floor(secs / 3600), minute: Math.floor((secs % 3600) / 60), second: secs % 60, weekday: (((days + 4) % 7) + 7) % 7, dst };
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** ctime(3): 'Tue Feb 13 10:21:49 1979\n'. */
export function ctime(t: number, tz: Tz): string {
  const l = localtime(t, tz);
  return `${WEEKDAYS[l.weekday]} ${MONTHS[l.month - 1]} ${String(l.day).padStart(2, ' ')} ${p2(l.hour)}:${p2(l.minute)}:${p2(l.second)} ${l.year}\n`;
}

/** The zone's name at a time ('EST' or 'EDT'). */
export function zoneName(t: number, tz: Tz): string {
  return localtime(t, tz).dst ? tz.dst : tz.std;
}

/** 'YY/MM/DD HH:MM:SS' (SCCS's dates). */
export function sccsDate(t: number, tz: Tz): string {
  const l = localtime(t, tz);
  return `${p2(l.year % 100)}/${p2(l.month)}/${p2(l.day)} ${p2(l.hour)}:${p2(l.minute)}:${p2(l.second)}`;
}
