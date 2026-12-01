/**
 * A person at a terminal of a time-sharing system: types each line when the
 * system is ready for one (at command level, or a program waiting to read),
 * after the terminal has stopped printing and they have read it. Typing goes
 * through the Model 33's keys by the terminal system's Typist, so it is held
 * to ten characters a second and its real spacing. Auto-carry, people who log
 * in later, the other users at a bench, and tests use it.
 *
 *   const op = new Operator(sim, tty, typist, session);
 *   op.run([line('LOGIN T0204 ADAMS'), line('ROSE'), think(sec(5)), line('LISTF')], () => …);
 */
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { strokesFor, type Model33, type Stroke, type Typist } from '../terminal';
import { Session } from './supervisor';

/**
 * Any system that can say whether it wants a line from this terminal now:
 * a Unix tty (src/systems/unix) wants one while a process sleeps reading it
 * with nothing typed ahead and nothing left to print. The supervisor's
 * Session is the other kind of target.
 */
export interface LineDemand {
  /** A program is waiting to read a line here, nothing has been typed ahead, and the output has drained. */
  readonly wantsLine: boolean;
}

/**
 * The SHIFT strokes for < = > ?: on the Model 33 they are SHIFT with , - . /
 * (bit-paired: SHIFT inverts the fifth unit, and the machine sends the right
 * codes), but the shared keyboard part's legends don't list them, so the
 * terminal system's strokesFor() finds no key for them. Typed here as the
 * strokes they are.
 */
const SHIFTED: Record<string, string> = { '<': 'comma', '=': 'hyphen', '>': 'period', '?': 'slash' };

/** The strokes that type a text on a Model 33 (strokesFor, plus SHIFT , - . / for < = > ?). */
export function model33Strokes(tty: Model33, text: string): Stroke[] {
  const out: Stroke[] = [];
  for (const ch of text) {
    const key = SHIFTED[ch];
    if (key && !strokesFor(tty, ch) && tty.keyboard.key(key)) out.push({ key, shift: true, ch });
    else out.push(...(strokesFor(tty, ch) ?? []));
  }
  return out;
}

export type Step =
  /** Type a line (RETURN and LINE FEED after it) when the system wants one. */
  | { kind: 'line'; text: string }
  /** Sit and think (or read) for a while. */
  | { kind: 'think'; time: Time }
  /** Do something (stand up, turn a page): runs at once. */
  | { kind: 'do'; fn: () => void }
  /** Wait until something is true (checked every 100 ms), for at most `limit`. */
  | { kind: 'until'; pred: () => boolean; limit?: Time };

export const line = (text: string): Step => ({ kind: 'line', text });
export const think = (time: Time): Step => ({ kind: 'think', time });
export const act = (fn: () => void): Step => ({ kind: 'do', fn });
export const until = (pred: () => boolean, limit?: Time): Step => ({ kind: 'until', pred, limit });

export class Operator {
  /** Time to read what printed before typing the next line. */
  reaction: Time;
  private readonly queue: { step: Step; done?: () => void }[] = [];
  private handle: EventHandle | null = null;
  private stepStart = 0;
  private _busy = false;
  /** Lines typed so far. */
  typedLines = 0;
  /** What ends a typed line: RETURN and LINE FEED ('\n', as CTSS's users typed), or RETURN alone ('\r': Unix's driver sends the line feed itself). */
  readonly newline: string;

  constructor(
    private readonly sim: Sim,
    readonly tty: Model33,
    readonly typist: Typist,
    /** The supervisor's session at this terminal, or any other system's LineDemand (a Unix tty). */
    readonly session: Session | LineDemand,
    opts: { reaction?: Time; newline?: string } = {},
  ) {
    this.reaction = opts.reaction ?? sec(1.2);
    this.newline = opts.newline ?? '\n';
  }

  get busy(): boolean {
    return this._busy || this.typist.busy;
  }

  /** Working through queued steps (not just typing what someone types on the keyboard). */
  get scripted(): boolean {
    return this._busy;
  }

  /** Does the system want a line from this terminal now, with nothing being typed or printed? */
  get systemWaiting(): boolean {
    const s = this.session;
    if (!(s instanceof Session)) return s.wantsLine && !this.typist.busy && this.tty.canType && this.tty.mode === 'line';
    const con = s.console;
    if (!con) return false;
    const wants = (s.atCommandLevel && !s.job) || (s.state === 'input-wait' && s.job?.op.op === 'read');
    const quiet = con.pending.length === 0 && con.typed === '' && con.lines.length === 0 && con.buffered === 0;
    return wants && quiet && !this.typist.busy && this.tty.canType && this.tty.mode === 'line';
  }

  /** Queue steps; `done` when the last has been done. */
  run(steps: Step[], done?: () => void): void {
    steps.forEach((step, i) => this.queue.push({ step, done: i === steps.length - 1 ? done : undefined }));
    if (!steps.length) done?.();
    if (!this._busy) this.next();
  }

  stop(): void {
    this.queue.length = 0;
    this.sim.cancel(this.handle);
    this.handle = null;
    this._busy = false;
    this.typist.stop();
  }

  dispose(): void {
    this.stop();
  }

  private later(dt: Time, fn: () => void, label: string): void {
    this.handle = this.sim.after(dt, () => {
      this.handle = null;
      fn();
    }, label);
  }

  private next(): void {
    const item = this.queue[0];
    if (!item) {
      this._busy = false;
      return;
    }
    this._busy = true;
    this.stepStart = this.sim.now;
    this.attempt();
  }

  private finishStep(): void {
    const item = this.queue.shift();
    item?.done?.();
    this.next();
  }

  private attempt(): void {
    const item = this.queue[0];
    if (!item) return this.next();
    const st = item.step;
    switch (st.kind) {
      case 'do':
        st.fn();
        return this.finishStep();
      case 'think':
        return this.later(st.time, () => this.finishStep(), 'the person thinks');
      case 'until':
        if (st.pred()) return this.finishStep();
        if (st.limit !== undefined && this.sim.now - this.stepStart > st.limit) return this.finishStep();
        return this.later(ms(100), () => this.attempt(), 'the person waits');
      case 'line':
        if (!this.systemWaiting) return this.later(ms(100), () => this.attempt(), 'the person waits for the terminal');
        // read what printed, then type
        return this.later(this.reaction, () => {
          if (!this.systemWaiting) return this.attempt();
          this.typedLines++;
          this.typist.strokes(model33Strokes(this.tty, `${st.text}${this.newline}`), () => this.later(ms(150), () => this.finishStep(), 'the person lifts the hands'));
        }, 'the person reads the paper');
    }
  }
}
