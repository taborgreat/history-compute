/**
 * A person at a glass terminal (a VT100) on a Unix machine's line: types a
 * line when the machine wants one (a shell's prompt, or a program reading
 * the terminal) and they have read what printed, or keys straight away.
 * Auto-carry, the benches' people and tests use it (timeshare's Operator is
 * the same for a Model 33).
 *
 *   const desk = new Desk(sim, { unix, typist });          // typist: a GlassTypist on the terminal
 *   desk.run([{ kind: 'line', text: 'you' }, { kind: 'line', text: 'rlogin birch' }]);
 */
import type { EventHandle, Sim } from '../../../core/sim';
import { ms, sec, type Time } from '../../../core/time';
import type { GlassTypist } from '../../terminal/glass';
import type { UnixSystem } from '../system';

export type DeskStep =
  /** Type a line (RETURN after it) when the terminal's line wants one: a program sleeps reading it, nothing typed ahead, everything printed. */
  | { kind: 'line'; text: string }
  /** Type keys now. */
  | { kind: 'keys'; text: string }
  /** Wait until something is true (checked every 100 ms), for at most `limit`. */
  | { kind: 'until'; pred: () => boolean; limit?: Time }
  | { kind: 'do'; fn: () => void }
  | { kind: 'think'; time: Time };

export class Desk {
  private readonly queue: DeskStep[] = [];
  private handle: EventHandle | null = null;
  private _busy = false;

  constructor(
    private readonly sim: Sim,
    private readonly host: { unix: UnixSystem; typist: GlassTypist; line?: number },
    /** Time to read what printed before typing. */
    readonly reaction: Time = ms(700),
  ) {}

  get busy(): boolean {
    return this._busy || this.host.typist.busy;
  }

  run(steps: DeskStep[]): void {
    this.queue.push(...steps);
    if (!this._busy) this.next();
  }

  stop(): void {
    this.queue.length = 0;
    this.sim.cancel(this.handle);
    this.handle = null;
    this._busy = false;
  }

  private wait(pred: () => boolean, then: () => void, limit?: Time): void {
    const t0 = this.sim.now;
    const tick = () => {
      this.handle = null;
      if (pred() || (limit !== undefined && this.sim.now - t0 >= limit)) then();
      else this.handle = this.sim.after(ms(100), tick, 'a person waits for the machine');
    };
    tick();
  }

  private next(): void {
    const step = this.queue.shift();
    if (!step) {
      this._busy = false;
      return;
    }
    this._busy = true;
    const tty = this.host.unix.tty(this.host.line ?? 0);
    const typist = this.host.typist;
    switch (step.kind) {
      case 'line':
        this.wait(
          () => tty.wantsLine && !typist.busy,
          () => (this.handle = this.sim.after(this.reaction, () => typist.type(`${step.text}\r`, () => this.next()), 'a person reads, then types')),
          sec(120),
        );
        return;
      case 'keys':
        typist.type(step.text, () => this.next());
        return;
      case 'until':
        this.wait(step.pred, () => this.next(), step.limit);
        return;
      case 'think':
        this.handle = this.sim.after(step.time, () => this.next(), 'a person thinks');
        return;
      case 'do':
        step.fn();
        this.next();
        return;
    }
  }
}
