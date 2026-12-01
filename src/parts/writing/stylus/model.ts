/**
 * The reed stylus: a length of reed (most likely giant reed, Arundo donax)
 * cut square at the end. Pressed into wet clay at a slant it leaves a wedge,
 * a deep triangular head where the corner went in and a thin tail along the
 * edge; pressed with the corner alone it leaves a corner wedge (the
 * Winkelhaken). Every cuneiform sign is a few such impressions, in a fixed
 * order from the Old Babylonian period on. Headless.
 *
 * `press` is how far down the stylus is (0 lifted, 1 in the clay), for the
 * view and for a hand to follow.
 */
import { Emitter } from '../../../core/emitter';
import { Motion } from '../../../core/motion';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';

export interface StylusOptions {
  name?: string;
  /** One wedge: down into the clay and out again (µs). */
  wedgeTime?: Time;
}

export class ReedStylus {
  readonly name: string;
  readonly press: Motion;
  /** One wedge, µs. */
  wedgeTime: Time;
  /** Fires as each wedge is pressed home. */
  readonly pressed = new Emitter<number>();
  wedges = 0;
  heldBy = '';
  private busyUntil: Time = 0;

  constructor(
    private readonly sim: Sim,
    o: StylusOptions = {},
  ) {
    this.name = o.name ?? 'reed stylus';
    this.wedgeTime = o.wedgeTime ?? ms(500);
    this.press = new Motion(sim, 0);
  }

  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  /** Press one wedge: down, then lift. `done` runs as it lifts out of the clay. */
  wedge(done?: () => void): boolean {
    if (this.busy) return false;
    const t = this.wedgeTime;
    this.busyUntil = this.sim.now + t;
    this.press.go(1, t * 0.45, 'in');
    this.sim.after(
      t * 0.5,
      () => {
        this.wedges++;
        this.pressed.emit(this.wedges);
        this.press.go(0, t * 0.5, 'out');
      },
      'the stylus goes into the clay',
    );
    this.sim.after(t, () => done?.(), 'the stylus lifts');
    return true;
  }

  state(): Record<string, string | number | boolean> {
    return { stylus: this.busy ? 'pressing' : 'lifted', 'wedges pressed': this.wedges, 'held by': this.heldBy || 'nobody' };
  }

  dispose(): void {
    this.pressed.clear();
  }
}
