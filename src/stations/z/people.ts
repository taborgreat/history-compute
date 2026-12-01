/**
 * The people of the lab, headless: each one a list of steps run on the sim
 * clock (arrive, log in, type a line when the machine wants one, think, walk
 * for coffee or to the printer, go home). Typing goes through each person's
 * VT100 keyboard (the terminal system's GlassTypist), so it takes the time
 * it took and the VAX sees every key. The view reads `where` and `doing`
 * every frame to place and pose the figures.
 */
import type { EventHandle, Sim } from '../../core/sim';
import { hours, sec, type Time } from '../../core/time';
import type { GlassTerminal, GlassTypist } from '../../systems/terminal/glass';
import type { Tty } from '../../systems/unix';
import type { LabPerson } from './lab';

/** Places in the room (the view knows where each is). */
export type Place = 'away' | 'door' | 'desk' | 'coffee' | 'printer';
/** What a person is doing, for the view and the HUD. */
export type Doing = 'away' | 'walking' | 'typing' | 'waiting' | 'reading' | 'pen' | 'coffee' | 'thinking' | 'idle';

export type Step =
  /** Wait for a time of day (hours), on day `day` of the bench (0: Tuesday). */
  | { k: 'at'; hour: number; day?: number }
  /** Walk somewhere. */
  | { k: 'walk'; to: Place }
  /** Type a line (RETURN ends it) once the machine wants one. */
  | { k: 'line'; text: string }
  /** Type characters now (once the keys are free), with a callback after each character. */
  | { k: 'type'; text: string; each?: (ch: string, i: number) => void }
  /** Stay a while, doing something. */
  | { k: 'think'; secs: number; doing?: Doing }
  /** Wait until something is true (checked every half second), at most `max` seconds. */
  | { k: 'until'; pred: () => boolean; max?: number; doing?: Doing }
  | { k: 'do'; fn: () => void }
  | { k: 'hold'; what: 'paper' | 'cup' | null };

/** How long a walk takes between places, s (the room is about 9 m across; people walk about 1.2 m/s). */
export const WALK_S: Record<Place, number> = { away: 4, door: 6, desk: 6, coffee: 7, printer: 7 };

export interface ActorDeps {
  sim: Sim;
  /** The hour of the day and the bench's day number now. */
  clock: () => { hour: number; day: number };
  /** The person's VT100, typist and Unix tty (none for the Sun's user). */
  term: GlassTerminal | null;
  typist: GlassTypist | null;
  tty: (() => Tty) | null;
  changed: () => void;
}

export class Actor {
  where: Place = 'away';
  /** While walking: from where, to where, and when. */
  from: Place = 'away';
  walkT0: Time = 0;
  walkT1: Time = 0;
  doing: Doing = 'away';
  holding: 'paper' | 'cup' | null = null;
  /** Lines typed, and the last time a key was pressed by anyone at this terminal. */
  typedLines = 0;
  private queue: Step[] = [];
  /** Steps asked for now (interject), before the plan. */
  private urgent: Step[] = [];
  /** The step being done now, and whether it was one of those. */
  private cur: Step | null = null;
  private curUrgent = false;
  private handle: EventHandle | null = null;
  private running = false;
  private disposed = false;

  constructor(
    readonly person: LabPerson,
    private readonly d: ActorDeps,
  ) {}

  get id(): string {
    return this.person.id;
  }

  /** Walking now (the view eases between `from` and `where`). */
  get walking(): boolean {
    return this.d.sim.now < this.walkT1;
  }

  /** Steps waiting to be done. */
  get pending(): number {
    return this.urgent.length + this.queue.length + (this.running ? 1 : 0);
  }

  /** At the keys, and the machine wants a line: somebody (you) could type now. */
  get atPrompt(): boolean {
    const t = this.d.tty?.();
    return !!t && t.wantsLine && !this.d.typist?.busy && (this.d.term?.port.idle ?? true);
  }

  /** Add steps after those already queued. */
  run(steps: Step[]): void {
    this.queue.push(...steps);
    if (!this.running) this.next();
  }

  /** Drop everything queued (the person stops what they planned). */
  stop(): void {
    this.queue.length = 0;
    this.urgent.length = 0;
    this.d.sim.cancel(this.handle);
    this.handle = null;
    this.running = false;
  }

  /**
   * Do these steps next, before the rest of the plan. A person only waiting
   * (for an hour of the day, thinking, or for something to happen) breaks
   * off at once and takes the wait up again afterwards; one typing or
   * walking finishes that first.
   */
  interject(steps: Step[]): void {
    this.urgent.push(...steps);
    const cur = this.cur;
    if (this.running && cur && !this.curUrgent && (cur.k === 'at' || cur.k === 'think' || cur.k === 'until')) {
      this.d.sim.cancel(this.handle);
      this.handle = null;
      if (cur.k !== 'think') this.queue.unshift(cur);
      this.next();
      return;
    }
    if (!this.running) this.next();
  }

  private later(dt: Time, fn: () => void, label: string): void {
    this.d.sim.cancel(this.handle);
    this.handle = this.d.sim.after(Math.max(0, dt), () => {
      this.handle = null;
      if (!this.disposed) fn();
    }, label);
  }

  private set(doing: Doing): void {
    if (this.doing !== doing) {
      this.doing = doing;
      this.d.changed();
    }
  }

  private next(): void {
    // what was asked for now comes first, in the order it was asked; then the day's plan
    this.curUrgent = this.urgent.length > 0;
    const s = this.urgent.length ? this.urgent.shift() : this.queue.shift();
    this.cur = s ?? null;
    if (!s) {
      this.running = false;
      if (this.where === 'desk' && this.doing !== 'pen' && this.doing !== 'reading') this.set('idle');
      return;
    }
    this.running = true;
    this.exec(s);
  }

  private exec(s: Step): void {
    const sim = this.d.sim;
    switch (s.k) {
      case 'at': {
        const c = this.d.clock();
        const day = s.day ?? c.day;
        const dt = hours(24 * (day - c.day)) + hours(s.hour - c.hour);
        if (dt > 0) this.later(dt, () => this.next(), `${this.id} waits for ${s.hour}h`);
        else this.next();
        return;
      }
      case 'walk': {
        this.from = this.where;
        const dur = sec(WALK_S[s.to] + (this.from === 'away' ? 4 : 0));
        this.walkT0 = sim.now;
        this.walkT1 = sim.now + dur;
        this.where = s.to;
        this.set('walking');
        this.later(dur, () => {
          this.set(s.to === 'away' ? 'away' : s.to === 'desk' ? 'idle' : s.to === 'coffee' ? 'coffee' : 'waiting');
          this.next();
        }, `${this.id} walks to the ${s.to}`);
        return;
      }
      case 'line':
        this.whenPrompt(() => {
          this.set('typing');
          this.d.typist!.type(s.text + '\r', () => {
            this.typedLines++;
            this.set('waiting');
            // give the machine a moment to take the line before looking for the next prompt
            this.later(sec(0.4), () => this.next(), `${this.id} has typed a line`);
          });
        });
        return;
      case 'type': {
        const t = this.d.typist;
        if (!t) return this.next();
        const go = () => {
          if (t.busy) return this.later(sec(0.3), go, `${this.id} waits for the keys`);
          this.set('typing');
          const chars = Array.from(s.text);
          if (!chars.length) return this.next();
          chars.forEach((ch, i) =>
            t.type(ch, () => {
              s.each?.(ch, i);
              if (i === chars.length - 1) {
                this.set('waiting');
                this.later(sec(0.3), () => this.next(), `${this.id} has typed`);
              }
            }),
          );
        };
        go();
        return;
      }
      case 'think':
        this.set(s.doing ?? 'thinking');
        this.later(sec(s.secs), () => this.next(), `${this.id} thinks`);
        return;
      case 'until': {
        const t0 = sim.now;
        const max = sec(s.max ?? 3600);
        if (s.doing) this.set(s.doing);
        const poll = () => {
          if (s.pred() || sim.now - t0 >= max) return this.next();
          this.later(sec(0.5), poll, `${this.id} waits`);
        };
        poll();
        return;
      }
      case 'do':
        s.fn();
        this.next();
        return;
      case 'hold':
        this.holding = s.what;
        this.d.changed();
        this.next();
        return;
    }
  }

  /** Run `fn` once the machine wants a line from this terminal and the keys are free (checked every quarter second). */
  private whenPrompt(fn: () => void): void {
    if (!this.d.tty || !this.d.typist) {
      this.next();
      return;
    }
    const check = () => {
      if (this.atPrompt) fn();
      else this.later(sec(0.25), check, `${this.id} waits for the prompt`);
    };
    check();
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }
}

// ---- the day, person by person ------------------------------------------------------------------------------------------

const line = (text: string): Step => ({ k: 'line', text });
const think = (secs: number, doing?: Doing): Step => ({ k: 'think', secs, doing });
const at = (hour: number, day = 0): Step => ({ k: 'at', hour, day });
const walk = (to: Place): Step => ({ k: 'walk', to });

/** Sit down at the desk and log in. */
export function arrive(name: string): Step[] {
  return [walk('desk'), think(20, 'idle'), line(name), think(3, 'reading')];
}

/** Check a file out of SCCS, change one line with ed, and compile it with make. */
export function editAndMake(prog: string, file: string, edit: string): Step[] {
  return [
    line(`sccs edit ${file}`),
    think(30, 'reading'),
    line(`ed ${file}`),
    line(edit),
    line('w'),
    line('q'),
    line(`make ${prog}`),
    line(prog),
    think(40, 'reading'),
  ];
}

/** Check the change back in, with a comment, and get a read-only copy back to build from (sccs delget: delta, which removes the edited copy, then get). */
export function deltaIn(file: string, comment: string): Step[] {
  return [line(`sccs delget ${file}`), line(comment), think(10, 'reading')];
}

/** Go home: log out, walk out. */
export function leave(): Step[] {
  return [{ k: 'type', text: '\u0004' }, think(5, 'idle'), walk('door'), walk('away')];
}

/** A cup of coffee while the machine is slow. */
export function coffee(mins: number): Step[] {
  return [walk('coffee'), { k: 'hold', what: 'cup' }, think(mins * 60, 'coffee'), walk('desk')];
}

export { at, line, think, walk };
