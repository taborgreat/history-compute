/**
 * The five-key handset (the "keyset"): one hand's keyboard. Five long keys
 * under the five fingers of the left hand; a letter is a chord, several keys
 * down together, read when they are all let go. "The keystroke codes for the
 * letters A to Z are the binary combinations for 1 to 26" (Engelbart, NASA
 * CR-1270, 1969): the thumb is 1, the index finger 2, the middle finger 4,
 * the ring finger 8, the little finger 16, so a is the thumb alone, b the
 * index finger, c both, d the middle finger.
 *
 * Laid out for the left hand, the little finger's key is on the left and the
 * thumb's on the right: reading the keys left to right gives the letter's
 * number in binary.
 */
import type { Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';

/** The fingers, left to right, and the value of each key. */
export const KEYSET_KEYS = [
  { finger: 'little', value: 16 },
  { finger: 'ring', value: 8 },
  { finger: 'middle', value: 4 },
  { finger: 'index', value: 2 },
  { finger: 'thumb', value: 1 },
] as const;

/** The chord (1–26) for a letter, or null. */
export function chordFor(ch: string): number | null {
  const c = ch.toLowerCase();
  return /^[a-z]$/.test(c) ? c.charCodeAt(0) - 96 : null;
}

/** The letter a chord types (lower case), or null for the chords that are not letters. */
export function letterFor(chord: number): string | null {
  return chord >= 1 && chord <= 26 ? String.fromCharCode(96 + chord) : null;
}

/** Which keys are down in a chord, left (little finger) to right (thumb). */
export function chordKeys(chord: number): boolean[] {
  return KEYSET_KEYS.map((k) => (chord & k.value) !== 0);
}

/** A chord as the keys show it, left to right: 'c' (3) is ...## (index and thumb). */
export function chordPicture(chord: number): string {
  return chordKeys(chord)
    .map((d) => (d ? '█' : '·'))
    .join('');
}

export interface ChordEvent {
  chord: number;
  letter: string | null;
  t: Time;
  /** Held with the middle mouse button: the capital (see then.ts). */
  upper: boolean;
}

export class Keyset {
  readonly down = [false, false, false, false, false];
  /** Fires when a chord is complete: every key that went down has come up. */
  readonly chord = new Emitter<ChordEvent>();
  readonly changed = new Emitter<void>();
  private gathering = 0;
  /** The last chord typed. */
  last: ChordEvent | null = null;
  /** Ask whether the capitals case is held (the station answers from the mouse buttons). */
  upper: () => boolean = () => false;

  constructor(private readonly sim: Sim) {}

  /** Press (true) or let go (false) one key: 0 is the little finger's (left), 4 the thumb's (right). */
  press(i: number, d: boolean): void {
    if (i < 0 || i > 4 || this.down[i] === d) return;
    this.down[i] = d;
    if (d) this.gathering |= KEYSET_KEYS[i].value;
    this.changed.emit();
    // a chord is read when every key is up again
    if (!d && this.down.every((x) => !x) && this.gathering) {
      const chord = this.gathering;
      this.gathering = 0;
      const e: ChordEvent = { chord, letter: letterFor(chord), t: this.sim.now, upper: this.upper() };
      this.last = e;
      this.chord.emit(e);
    }
  }

  /** The chord being held now (keys down so far). */
  get holding(): number {
    return this.gathering;
  }
}

/** The keyset's code as units: letters as five-key chords, anything else typed on the keyboard. */
export function encodeKeyset(text: string): Unit[] {
  return Array.from(text).map((ch) => {
    const chord = chordFor(ch);
    if (chord === null) return { char: ch, code: 'keyboard', kind: 'char' };
    const bits = chordKeys(chord).map((b) => (b ? 1 : 0));
    const upper = ch !== ch.toLowerCase();
    return { char: ch, code: `${bits.join('')}${upper ? ' + capitals' : ''}`, bits, kind: 'char' };
  });
}

export function decodeKeyset(units: readonly Unit[]): string {
  return units
    .map((u) => {
      if (!u.bits) return u.char;
      const chord = u.bits.reduce((n, b, i) => n + (b ? KEYSET_KEYS[i].value : 0), 0);
      const l = letterFor(chord) ?? '';
      return u.code.includes('capitals') ? l.toUpperCase() : l;
    })
    .join('');
}
