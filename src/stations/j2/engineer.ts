/**
 * The engineer at the bench: carries the chip between the programmer, the
 * eraser and the board, sets the eraser's timer, presses BURN and RESET. Every
 * action is an event on the sim clock at a person's pace (assumed: a chip out
 * of a socket or the drawer in 3 s, carried across the bench in 4 s, into a
 * socket in 3 s; a timer set in 4 s; a button in 1 s).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';

export const ENGINEER_TIMES = {
  takeOut: sec(3),
  carry: sec(4),
  putIn: sec(3),
  setTimer: sec(4),
  button: sec(1),
  look: sec(0.5),
};

export type Place = 'programmer' | 'eraser' | 'board' | 'bench';

interface Act {
  dur: Time;
  doing: string;
  /** Where the engineer's hands are while doing it (for the view). */
  at: Place | null;
  run: () => void;
  until?: () => boolean;
}

export class Engineer {
  doing = '';
  at: Place | null = null;
  /** When the action under way began and will end (for the view's animation). */
  startedAt = 0;
  endsAt = 0;
  readonly changed = new Emitter<void>();
  private queue: Act[] = [];
  private pending: EventHandle | null = null;
  private inRun = false;

  constructor(readonly sim: Sim) {}

  get busy(): boolean {
    return this.pending !== null || this.queue.length > 0;
  }

  act(dur: Time, doing: string, at: Place | null, run: () => void = () => {}): void {
    this.queue.push({ dur, doing, at, run });
    if (!this.pending && !this.inRun) this.next();
  }

  /** Wait (looking every half second) until `pred` holds. */
  waitFor(pred: () => boolean, doing: string, at: Place | null = null): void {
    this.queue.push({ dur: ENGINEER_TIMES.look, doing, at, run: () => {}, until: pred });
    if (!this.pending && !this.inRun) this.next();
  }

  then(fn: () => void): void {
    this.act(0, '', null, fn);
  }

  cancel(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.queue = [];
    this.doing = '';
    this.at = null;
    this.changed.emit();
  }

  dispose(): void {
    this.cancel();
    this.changed.clear();
  }

  private next(): void {
    const a = this.queue[0];
    if (!a) {
      this.pending = null;
      this.doing = '';
      this.at = null;
      this.changed.emit();
      return;
    }
    if (a.until && a.until()) {
      this.queue.shift();
      this.next();
      return;
    }
    if (a.doing) {
      this.doing = a.doing;
      this.at = a.at;
      this.startedAt = this.sim.now;
      this.endsAt = this.sim.now + a.dur;
      this.changed.emit();
    }
    this.pending = this.sim.after(
      a.dur,
      () => {
        this.pending = null;
        if (!a.until) this.queue.shift();
        this.inRun = true;
        try {
          a.run();
        } finally {
          this.inRun = false;
        }
        this.next();
      },
      a.doing || 'the engineer',
    );
  }
}
