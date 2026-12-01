/**
 * Turing's clerk: the person who works the machine, on the sim clock. Turing
 * (1936, §9) pictured "a man in the process of computing a real number": he
 * observes one square, and what he does depends only on that symbol and his
 * "state of mind". Each step here takes the clerk's pace:
 *
 *   reading   about half the step: read the square, find the line for his
 *             state and that symbol in the table
 *   writing   write the new symbol over it (skipped if it is the same one)
 *   moving    slide the paper one square under his pencil, take the new state
 *
 * The machine (tm.ts) changes only at two events per step: the symbol is
 * written at the end of the writing, and the head moves and the state changes
 * at the end of the step. The view reads `phase()` and `at` every frame.
 *
 * The pace is assumed (Turing gives none): about 5 seconds a step for a
 * careful clerk, and 2 seconds a square to copy a message onto the tape by hand.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { MachineStatus, Rule, StepRecord, TuringMachine } from './tm';

export const CLERK_PACE: Time = sec(5);
export const HAND_PACE: Time = sec(2);

/** Shares of one step. */
const READ = 0.5;
const WRITE = 0.3;

export type ClerkPhase = 'idle' | 'reading' | 'writing' | 'moving' | 'inscribing';

export class Clerk {
  /** The square under the pencil (fractional while the paper slides), for the view. */
  readonly at: Motion;
  readonly stepped = new Emitter<StepRecord>();
  /** The clerk stopped working: the machine halted or stuck, or he was told to stop. */
  readonly stopped = new Emitter<MachineStatus | 'paused'>();
  /** A square was written by hand (inscribing a message). */
  readonly inscribed = new Emitter<{ pos: number; sym: string }>();
  /** The rule being worked now (from reading to the end of the step). */
  rule: Rule | null = null;
  /** Steps worked by hand since the bench was set up, and the time they took. */
  workedSteps = 0;
  workedTime: Time = 0;
  /** Squares written by hand (inscribing). */
  handSquares = 0;

  private events: EventHandle[] = [];
  private continuous = false;
  private wantStop = false;
  private busy = false;
  private stepT0 = 0;
  private stepWrites = false;
  private stepPace: Time;
  private inscribe: { t0: Time; t1: Time } | null = null;

  constructor(
    private readonly sim: Sim,
    private _machine: TuringMachine,
    public pace: Time = CLERK_PACE,
    public handPace: Time = HAND_PACE,
  ) {
    this.at = new Motion(sim, _machine.head);
    this.stepPace = pace;
  }

  get machine(): TuringMachine {
    return this._machine;
  }

  /** True while he is working steps (or writing squares by hand). */
  get working(): boolean {
    return this.busy;
  }

  /** True while he will go on to the next step by himself. */
  get running(): boolean {
    return this.busy && this.continuous && !this.wantStop;
  }

  /** What the clerk is doing at time t (default now). */
  phase(t: Time = this.sim.now): ClerkPhase {
    if (this.inscribe && t < this.inscribe.t1) return 'inscribing';
    if (!this.busy || !this.rule) return 'idle';
    const P = this.stepPace;
    const u = (t - this.stepT0) / P;
    if (u < READ) return 'reading';
    if (u < READ + WRITE) return this.stepWrites ? 'writing' : 'reading';
    return 'moving';
  }

  /** How far through the current step he is, 0–1. */
  progress(t: Time = this.sim.now): number {
    if (!this.busy || !this.rule) return 0;
    return Math.min(1, Math.max(0, (t - this.stepT0) / this.stepPace));
  }

  /** Work step after step until the machine stops. */
  start(): void {
    this.continuous = true;
    this.wantStop = false;
    if (!this.busy) this.beginStep();
  }

  /** Work one step. */
  stepOnce(): void {
    if (this.busy) return;
    this.continuous = false;
    this.wantStop = false;
    this.beginStep();
  }

  /** Stop after the step he is on. */
  pause(): void {
    this.wantStop = true;
    if (!this.busy) this.stopped.emit('paused');
  }

  /** Stop at once, mid-step if need be (the bench is being reset). */
  halt(): void {
    for (const e of this.events) this.sim.cancel(e);
    this.events = [];
    this.busy = false;
    this.rule = null;
    this.inscribe = null;
    this.continuous = false;
    this.wantStop = false;
    this.at.set(this._machine.head);
  }

  /** Work another machine (a reset or a new table). */
  setMachine(m: TuringMachine): void {
    this.halt();
    this._machine = m;
    this.at.set(m.head);
  }

  /**
   * Write squares onto the tape by hand, one every `handPace`, sliding the
   * paper to each in turn; then `done()`.
   */
  writeSquares(cells: { pos: number; sym: string }[], done: () => void): void {
    this.halt();
    this.busy = true;
    const t0 = this.sim.now;
    const P = this.handPace;
    this.inscribe = { t0, t1: t0 + P * cells.length };
    cells.forEach((c, i) => {
      // slide the paper to the square, then write it
      this.events.push(
        this.sim.at(t0 + P * i, () => this.at.go(c.pos, P * 0.3, 'inOut'), 'the clerk moves his pencil'),
        this.sim.at(
          t0 + P * (i + 1),
          () => {
            this._machine.tape.set(c.pos, c.sym);
            this.handSquares++;
            this.workedTime += P;
            this.inscribed.emit(c);
          },
          `the clerk writes ${c.sym}`,
        ),
      );
    });
    this.events.push(
      this.sim.at(
        t0 + P * cells.length,
        () => {
          this.events = [];
          this.busy = false;
          this.inscribe = null;
          this.at.go(this._machine.head, P * 0.3, 'inOut');
          done();
        },
        'the message is on the tape',
      ),
    );
  }

  private beginStep(): void {
    const m = this._machine;
    const r = m.begin();
    if (!r) {
      this.busy = false;
      this.rule = null;
      this.stopped.emit(m.status);
      return;
    }
    this.busy = true;
    const sim = this.sim;
    const P = (this.stepPace = this.pace);
    const t0 = (this.stepT0 = sim.now);
    const square = m.head;
    const read = m.tape.get(square);
    this.rule = r;
    this.stepWrites = r.write !== read;
    this.events = [
      sim.at(
        t0 + (READ + WRITE) * P,
        () => {
          m.writeFor(r);
          const to = square + (r.move === 'R' ? 1 : r.move === 'L' ? -1 : 0);
          this.at.go(to, (1 - READ - WRITE) * P, 'inOut');
        },
        `${r.state}: reads ${read}, writes ${r.write}`,
      ),
      sim.at(
        t0 + P,
        () => {
          const rec = m.finish(r, read, square);
          this.events = [];
          this.rule = null;
          this.workedSteps++;
          this.workedTime += P;
          this.stepped.emit(rec);
          if (this.continuous && !this.wantStop && !m.stopped && this._machine === m) this.beginStep();
          else {
            this.busy = false;
            const why: MachineStatus | 'paused' = m.stopped ? m.status : 'paused';
            // a machine that has just walked into a state with no rule for its square is stuck now
            if (!m.stopped && !m.peek()) m.begin();
            this.stopped.emit(m.stopped ? m.status : why);
          }
        },
        `${r.state} → ${r.next}`,
      ),
    ];
  }

  dispose(): void {
    this.halt();
    this.stepped.clear();
    this.stopped.clear();
    this.inscribed.clear();
  }
}
