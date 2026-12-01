/**
 * Baudot's five-key keyboard (the manipulator), headless.
 *
 * Five keys like a piano's, two for the left hand and three for the right
 * (Hodge and D'Rozario: keys I, II, III "worked by the first, second and third
 * fingers of the right hand", IV and V "by the first and second fingers of the
 * left hand"); from 1879 they sat in a row numbered from the left V IV · I II
 * III, with the send/receive switch between the two groups (Montoriol). A key
 * at rest connects its segment of the distributor to the negative battery; a
 * key pressed, to the positive.
 *
 * The keys latch. Operators let the keys rise before the brushes had passed
 * their last segment, so from 1881 the last keys were held down until the
 * next beat of the cadence; from 1903 all five were (Bobichon's keyboard;
 * Herbert: "held down mechanically by five separate hooks until they are
 * released by the passage of the cadence current"). The cadence current beats
 * once a turn, just before the brushes reach the keyboard's sector: it strikes
 * the time-tapper the operator keeps time to, and frees the keys. A key still
 * held down by a finger at the beat stays down for this turn.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { UNITS } from './common';

/** How long a key takes to go down or come up, µs (assumed). */
const KEY_TRAVEL: Time = 8_000;

export class BaudotKeyboard {
  /** Fingers on the keys, key I first. */
  readonly fingers: boolean[] = Array(UNITS).fill(false);
  /** Keys held down by the latch. */
  readonly latched: boolean[] = Array(UNITS).fill(false);
  /** Each key's travel, 0 up – 1 down, for the view. */
  readonly travel: Motion[];
  /** Fires whenever a key goes down or up. */
  readonly changed = new Emitter<{ unit: number; down: boolean }>();
  /** Fires at each beat of the cadence (the time-tapper strikes). */
  readonly beat = new Emitter<Time>();
  lastBeat: Time | null = null;
  beats = 0;

  constructor(
    readonly sim: Sim,
    readonly sector: number,
  ) {
    this.travel = Array.from({ length: UNITS }, () => new Motion(sim, 0));
  }

  isDown(unit: number): boolean {
    return this.fingers[unit] || this.latched[unit];
  }

  /** The keys down now, as a combination (bit 0 = key I). */
  chord(): number {
    let c = 0;
    for (let u = 0; u < UNITS; u++) if (this.isDown(u)) c |= 1 << u;
    return c;
  }

  /** A finger presses or lifts key `unit` (0 = key I). */
  finger(unit: number, down: boolean): void {
    if (unit < 0 || unit >= UNITS) return;
    const was = this.isDown(unit);
    this.fingers[unit] = down;
    if (down) this.latched[unit] = true;
    this.after(unit, was);
  }

  /** Press a whole chord at once (the fingers of both hands together). */
  press(chord: number): void {
    for (let u = 0; u < UNITS; u++) if ((chord >> u) & 1) this.finger(u, true);
  }

  /** Lift every finger. */
  lift(): void {
    for (let u = 0; u < UNITS; u++) if (this.fingers[u]) this.finger(u, false);
  }

  /** The cadence current: the time-tapper strikes, and keys not held by a finger are freed. */
  cadence(): void {
    this.lastBeat = this.sim.now;
    this.beats++;
    for (let u = 0; u < UNITS; u++) {
      const was = this.isDown(u);
      this.latched[u] = this.fingers[u];
      this.after(u, was);
    }
    this.beat.emit(this.sim.now);
  }

  state(): Record<string, string | number | boolean> {
    const names = ['I', 'II', 'III', 'IV', 'V'];
    const down = names.filter((_, u) => this.isDown(u));
    return {
      'keys down': down.length ? down.join(' ') : 'none',
      'held by the latch': names.filter((_, u) => this.latched[u] && !this.fingers[u]).join(' ') || 'none',
      'cadence beats': this.beats,
    };
  }

  dispose(): void {
    this.changed.clear();
    this.beat.clear();
  }

  private after(unit: number, was: boolean): void {
    const now = this.isDown(unit);
    if (now === was) return;
    this.travel[unit].go(now ? 1 : 0, KEY_TRAVEL, now ? 'in' : 'out');
    this.changed.emit({ unit, down: now });
  }
}
