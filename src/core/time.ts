/**
 * Simulated time. One unit is one MICROSECOND. Times are plain numbers.
 * Prefer whole microseconds; fractions are allowed where the physics needs
 * them (a 10 Mbit/s Ethernet bit is 0.1 µs). Ordering is always deterministic:
 * the event queue breaks ties by scheduling order.
 */
export type Time = number;

export const ns = (n: number): Time => n / 1000;
export const us = (n: number): Time => n;
export const ms = (n: number): Time => n * 1e3;
export const sec = (n: number): Time => n * 1e6;
export const minutes = (n: number): Time => n * 6e7;
export const hours = (n: number): Time => n * 3.6e9;
export const days = (n: number): Time => n * 8.64e10;

export const toSec = (t: Time): number => t / 1e6;
export const toMs = (t: Time): number => t / 1e3;

/** A compact duration for readouts: '850 µs', '12.5 ms', '3.20 s', '4 min 05 s', '2 h 10 min', '3 d 4 h'. */
export function formatDuration(t: Time): string {
  const a = Math.abs(t);
  const sign = t < 0 ? '−' : '';
  if (a < 1) return `${sign}${(a * 1000).toFixed(0)} ns`;
  if (a < 1e3) return `${sign}${round(a, 1)} µs`;
  if (a < 1e6) return `${sign}${round(a / 1e3, 2)} ms`;
  if (a < 6e7) return `${sign}${(a / 1e6).toFixed(2)} s`;
  if (a < 3.6e9) {
    const m = Math.floor(a / 6e7);
    const s = Math.floor((a - m * 6e7) / 1e6);
    return `${sign}${m} min ${String(s).padStart(2, '0')} s`;
  }
  if (a < 8.64e10) {
    const h = Math.floor(a / 3.6e9);
    const m = Math.floor((a - h * 3.6e9) / 6e7);
    return `${sign}${h} h ${String(m).padStart(2, '0')} min`;
  }
  const d = Math.floor(a / 8.64e10);
  const h = Math.floor((a - d * 8.64e10) / 3.6e9);
  return `${sign}${d} d ${h} h`;
}

/** A clock readout 'HH:MM:SS.mmm' (days prefixed as 'd2 '). */
export function formatClock(t: Time): string {
  const totalMs = Math.floor(t / 1e3);
  const d = Math.floor(totalMs / 86400000);
  const h = Math.floor((totalMs % 86400000) / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const msx = totalMs % 1000;
  const core = `${pad2(h)}:${pad2(m)}:${pad2(s)}.${String(msx).padStart(3, '0')}`;
  return d > 0 ? `d${d} ${core}` : core;
}

/** Time of day 'HH:MM' from fractional hours (9.5 -> '09:30'). */
export function formatTimeOfDay(hoursOfDay: number): string {
  const h = Math.floor(hoursOfDay) % 24;
  const m = Math.floor((hoursOfDay - Math.floor(hoursOfDay)) * 60);
  return `${pad2(h)}:${pad2(m)}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
function round(n: number, digits: number): string {
  const s = n.toFixed(digits);
  return s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
