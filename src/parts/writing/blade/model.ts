/**
 * The flint blade: a flake struck from a flint core, its edge thinner than a
 * steel knife's. A notch in bone is cut by drawing the edge to and fro in the
 * same groove (d'Errico et al. 2012 describe the Border Cave notches as made
 * by "the to-and-fro movement of a lithic cutting edge"); every stroke takes
 * the groove a little deeper. Headless.
 *
 * `edge` is where the edge is along its stroke, −1 (drawn back) to +1 (pushed
 * away): the view poses the blade from it and a hand can follow it.
 */
import { Emitter } from '../../../core/emitter';
import { Motion } from '../../../core/motion';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';

export interface BladeOptions {
  name?: string;
  /** One pass of the edge, one way (µs). */
  strokeTime?: Time;
}

export class FlintBlade {
  readonly name: string;
  readonly edge: Motion;
  /** One pass of the edge, µs. */
  strokeTime: Time;
  /** Fires at the end of every pass. */
  readonly stroked = new Emitter<number>();
  /** Passes made so far. */
  strokes = 0;
  /** Who is holding it ('' when it lies on the table). */
  heldBy = '';
  private dir = 1;
  private busyUntil: Time = 0;

  constructor(
    private readonly sim: Sim,
    o: BladeOptions = {},
  ) {
    this.name = o.name ?? 'flint blade';
    this.strokeTime = o.strokeTime ?? ms(600);
    this.edge = new Motion(sim, -1);
  }

  /** Whether a pass is under way. */
  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  /** Draw the edge once across (the other way from last time). Calls `done` when the pass ends. */
  stroke(done?: () => void): boolean {
    if (this.busy) return false;
    this.edge.go(this.dir, this.strokeTime, 'inOut');
    this.dir = -this.dir;
    this.busyUntil = this.sim.now + this.strokeTime;
    this.sim.after(
      this.strokeTime,
      () => {
        this.strokes++;
        this.stroked.emit(this.strokes);
        done?.();
      },
      'the blade finishes a stroke',
    );
    return true;
  }

  /** 0–1 for a hand following the edge (drawn back 0, pushed away 1). */
  drive(): number {
    return (this.edge.at() + 1) / 2;
  }

  state(): Record<string, string | number | boolean> {
    return { edge: this.busy ? 'cutting' : 'at rest', strokes: this.strokes, 'held by': this.heldBy || 'nobody' };
  }

  dispose(): void {
    this.stroked.clear();
  }
}
