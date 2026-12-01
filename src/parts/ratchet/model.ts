/**
 * The ratchet and pawl (born at A3, the printing telegraph; the stepping
 * selector of B3 is built on it): a toothed wheel that a pawl on a lever
 * pushes on by one tooth at every stroke, and a check pawl that stops it
 * turning back. Headless, on the sim clock.
 *
 * As in Calahan's printing telegraph (US patent 76,993, 1868): a pawl on the
 * armature's arm "turns ratchet wheel p on the type-wheel shaft one tooth each
 * time the magnet is charged", and a second pawl prevents backward movement.
 * So the wheel's position is a COUNT of the strokes it has been given: lose one
 * stroke and every position after it is one short, until someone sets it.
 *
 * Drive it from any Lever (an electromagnet's armature, a key: see
 * ../relay/contacts.ts): the pawl pushes while the lever travels from its back
 * stop to its front stop, and the tooth is home when the lever strikes the
 * front stop. On the way back the pawl rides over the next tooth (click) and
 * the check pawl holds the wheel.
 *
 * Faults and stops, for the stations that need them:
 *  - slip(): the pawl fails to catch on the next stroke(s): a worn tip, dirt,
 *    a weak pawl spring; the lever moves, the wheel does not;
 *  - holdAt(tooth): a stop (a unison arm, a selector's top level) blocks the
 *    wheel at that tooth; strokes there move the lever but not the wheel;
 *  - set(position): someone turns the wheel by hand; release(): a spring
 *    returns it to zero (a selector's release).
 */
import { Emitter, type Unsub } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { Lever } from '../relay/contacts';

export interface RatchetOptions {
  /** Teeth on the wheel. */
  teeth: number;
  /** How long the wheel takes to move one tooth when pushed by hand (stroke() with no lever), µs. */
  strokeTime?: Time;
  /** Starting position (teeth). */
  initial?: number;
}

export interface RatchetStep {
  /** Position after the stroke (teeth from zero, not wrapped). */
  position: number;
  t: Time;
  /** True if the pawl missed this stroke (the wheel did not move). */
  slipped: boolean;
  /** True if a stop held the wheel. */
  held: boolean;
}

export class Ratchet {
  /** The wheel's angle in teeth (continuous, for the view): a full turn is `teeth`. */
  readonly wheel: Motion;
  /** Fires after every stroke, whether the wheel moved or not. */
  readonly stepped = new Emitter<RatchetStep>();
  /** Strokes given, wheel moves made, strokes missed. */
  strokes = 0;
  advances = 0;
  misses = 0;

  private pos: number;
  private slips = 0;
  private stop: number | null = null;
  private pending: { slipped: boolean; held: boolean } | null = null;
  private readonly offs: Unsub[] = [];

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    private readonly o: RatchetOptions,
  ) {
    this.pos = o.initial ?? 0;
    this.wheel = new Motion(sim, this.pos);
  }

  get teeth(): number {
    return this.o.teeth;
  }

  /** Teeth moved since zero (not wrapped). */
  get position(): number {
    return this.pos;
  }

  /** The tooth now at the pawl: position modulo the number of teeth. */
  get tooth(): number {
    return ((this.pos % this.o.teeth) + this.o.teeth) % this.o.teeth;
  }

  /** The pawl will miss the next `n` strokes. */
  slip(n = 1): void {
    this.slips += Math.max(0, Math.round(n));
  }

  /** Strokes still to be missed. */
  get slipping(): number {
    return this.slips;
  }

  /** Put a stop at a tooth (null to take it away): when the wheel reaches it, strokes no longer move it. */
  holdAt(tooth: number | null): void {
    this.stop = tooth === null ? null : ((tooth % this.o.teeth) + this.o.teeth) % this.o.teeth;
  }

  get heldAt(): number | null {
    return this.stop;
  }

  /** Drive the wheel from a lever: one tooth for each stroke from the back stop to the front. */
  driveFrom(lever: Lever, travel?: () => Time): Unsub {
    const offLeft = lever.left.on((from) => {
      if (from !== 'back') return;
      this.begin(travel?.() ?? ms(5));
    });
    const offStruck = lever.struck.on((to) => {
      if (to !== 'front') return;
      this.finish();
    });
    this.offs.push(offLeft, offStruck);
    return () => {
      offLeft();
      offStruck();
    };
  }

  /** One stroke of the pawl, given directly (no lever): the wheel moves one tooth over `strokeTime`. */
  stroke(): void {
    const dur = this.o.strokeTime ?? ms(5);
    this.begin(dur);
    this.sim.after(dur, () => this.finish(), `${this.name}: pawl home`);
  }

  /** Turn the wheel by hand to a position (an inspector setting it). */
  set(position: number, duration: Time = 0): void {
    this.pos = Math.round(position);
    if (duration > 0) this.wheel.go(this.pos, duration, 'inOut');
    else this.wheel.set(this.pos);
  }

  /** Let it spring back to zero (a selector's release). */
  release(duration: Time = ms(60)): void {
    this.set(0, duration);
  }

  state(): Record<string, string | number | boolean> {
    return {
      teeth: this.o.teeth,
      'at tooth': this.tooth,
      'strokes given': this.strokes,
      'teeth moved': this.advances,
      'strokes missed': this.misses,
      pawl: this.slips > 0 ? 'slipping' : 'catching',
      stop: this.stop === null ? 'none' : `at tooth ${this.stop}`,
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.stepped.clear();
  }

  private begin(travel: Time): void {
    const held = this.stop !== null && this.tooth === this.stop;
    const slipped = !held && this.slips > 0;
    if (slipped) this.slips--;
    this.pending = { slipped, held };
    if (!slipped && !held) this.wheel.go(this.pos + 1, travel, 'in');
  }

  private finish(): void {
    const p = this.pending ?? { slipped: false, held: false };
    this.pending = null;
    this.strokes++;
    if (p.slipped || p.held) {
      if (p.slipped) this.misses++;
    } else {
      this.pos++;
      this.advances++;
      this.wheel.set(this.pos);
    }
    this.stepped.emit({ position: this.pos, t: this.sim.now, slipped: p.slipped, held: p.held });
  }
}

export function createRatchet(sim: Sim, name: string, o: RatchetOptions): Ratchet {
  return new Ratchet(sim, name, o);
}
