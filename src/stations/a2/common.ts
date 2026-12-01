/**
 * What every version of the A2 telegraph shares: its settings, its adapter to
 * the shared message, the figures for the people's work, and the model surface
 * the view, the Code lens and the missions use.
 */
import { decodeMorse, encodeMorse, type MorseVariant } from '../../codes';
import type { StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import type { Emitter } from '../../core/emitter';
import { sec, type Time } from '../../core/time';
import type { TelegraphKey } from '../../parts/key/model';
import type { Sender } from './operator';

export type A2Version = 'v1' | 'v2' | 'v3';

export interface TelegraphConfig {
  /** The code both ends share. */
  variant: MorseVariant;
  /** The speed the operators key at and the clerks expect, words a minute (PARIS), 5–25. */
  wpm: number;
  /** Length of the line, miles. */
  miles: number;
  /** v1, v2: the relay at Baltimore, working the instrument from a local battery. Out: the instrument is in the line. */
  relay: boolean;
  /** v1, v2: repeaters along the line, each a relay with a fresh battery (0–3). */
  repeaters: number;
  /** Grove cells in each line battery (v3: in the short end; the long end has three times as many). */
  cells: number;
  /** v3: the artificial line as a fraction of the value that balances the real one (1 = balanced). */
  balance: number;
}

/**
 * The machine as it stood in each version's year.
 *  v1: 1844, 40 miles of copper, the register straight in the line, "eighty cups" of Grove battery
 *      (Vail 1845), keyed at about thirty letters a minute (about 6 wpm; Vail 1845).
 *  v2: the 1850s, iron wire, a relay and a local sounder; six Grove cells (one per 150 Ω of
 *      circuit, Pope 1881); 15 wpm, the mission's speed.
 *  v3: 1874, Edison's quadruplex on the same line.
 */
export const DEFAULTS: Record<A2Version, TelegraphConfig> = {
  v1: { variant: 'american', wpm: 6, miles: 40, relay: false, repeaters: 0, cells: 80, balance: 1 },
  v2: { variant: 'american', wpm: 15, miles: 40, relay: true, repeaters: 0, cells: 6, balance: 1 },
  v3: { variant: 'american', wpm: 15, miles: 40, relay: true, repeaters: 0, cells: 6, balance: 1 },
};

/** The clerk counts the words, enters the time and envelopes the telegram (assumed: a minute). */
export const CLERK_FINISH: Time = sec(60);
/** From the Baltimore office to your friend's door, km (assumed: about three-quarters of a mile). */
export const DELIVER_KM = 1.2;

export interface KeyingStats {
  /** From the first letter of the telegram to the last, µs (null until it is all sent). */
  keyingTime: Time | null;
  /** Words a minute, by the telegram's own words. */
  wpm: number | null;
  /** Letters keyed that were not the next on the form. */
  slips: number;
}

export function keyingStats(sender: Sender, words: number): KeyingStats {
  const t = sender.startedAt !== null && sender.finishedAt !== null ? sender.finishedAt - sender.startedAt : null;
  return { keyingTime: t, wpm: t && t > 0 ? words / (t / 60e6) : null, slips: sender.slips };
}

/** The model surface every version gives the view, the Code lens and the missions. */
export interface TelegraphCommon extends StationModel {
  readonly kind: 'simplex' | 'quadruplex';
  readonly version: A2Version;
  readonly config: Readonly<TelegraphConfig>;
  configure(patch: Partial<TelegraphConfig>): void;
  /** Fires when a setting changes. */
  readonly changed: Emitter<void>;
  /** Your hand on your key (Washington; in v3 the polar side's key). */
  press(down: boolean): void;
  /** The key you work. */
  keyFor(): TelegraphKey;
  /** Let the operator send the rest of the telegram (auto-carry). */
  sendAll(): void;
  stopAuto(): void;
  readonly autoRunning: boolean;
  stats(): KeyingStats;
}

/**
 * The adapter (spec 2.2b): who does each step on the telegraph. A person encodes
 * and decodes; the machine sends and carries; a person delivers. v1's register
 * holds the message on its strip; later the clerk's pencilled blank does.
 */
export function buildAdapter(
  variant: () => MorseVariant,
  carry: (opts?: { maxChars?: number }) => void,
  holdDoer: () => Doer,
): StationAdapter {
  const does: Record<Step, Doer> = {
    write: 'none', // the telegram was written before it came to the counter
    encode: 'person', // the operator's hand
    send: 'machine', // the key and battery
    carry: 'machine', // the line, repeated by the relay
    route: 'none', // one line, one far office: nothing to choose
    hold: holdDoer(),
    deliver: 'person', // a messenger boy
    decode: 'person', // the clerk, by ear or from the strip
    understand: 'person', // your friend reads it
    reply: 'none', // a reply would be a new telegram, sent the same way back
  };
  return {
    does,
    get code() {
      return variant() === 'american' ? 'Morse (American)' : 'Morse (International)';
    },
    encode: (text) => encodeMorse(text, { variant: variant() }),
    decode: (units) => decodeMorse(units, { variant: variant() }),
    carry,
  };
}

export function fmtMa(a: number): string {
  const m = Math.abs(a) * 1000;
  const s = a < 0 ? '−' : '';
  return m >= 100 ? `${s}${Math.round(m)} mA` : `${s}${m.toFixed(1)} mA`;
}

export function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/** Words in a text. */
export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Edit distance (for counting the clerk's errors on the wall). */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
