/**
 * A person at the PDP-8's console: sets the switch register a lever at a
 * time, presses LOAD ADD, lifts DEP, presses START, threads tapes into the
 * Teletype's reader and works its lever. Every action is an event on the sim
 * clock at a person's pace (assumed: a switch flicked in 0.35 s, a key in
 * 0.6 s, the next word read off the coding sheet in 1.5 s, a tape threaded in
 * 20 s). F1 and F2 use it for their auto-carry, the Done-when tests and the
 * "do it for me" buttons; your own clicks on the panel go to the same console.
 *
 *   const op = new Pdp8Operator(sim, console, tty);
 *   op.toggleIn(0o7756, rimWords);          // LOAD ADDRESS, then DEP for every word
 *   op.threadTape(tape); op.startAt(0o7756); op.readerLever('start');
 *   op.waitFor(() => !tty.readerRunning, 'the tape is read'); op.press('stop');
 */
import { Emitter } from '../../../core/emitter';
import type { EventHandle, Sim } from '../../../core/sim';
import { ms, sec, type Time } from '../../../core/time';
import type { PaperTape } from '../../../parts/paper-tape/model';
import type { Model33, ReaderLever } from '../../terminal/model33';
import { oct, PDP8_KEY_LABELS, type Pdp8Console, type Pdp8Key } from './pdp8';

export const PDP8_OPERATOR_TIMES = {
  /** One switch flicked. */
  switchUs: ms(350),
  /** A key pressed (or DEP lifted) and let go. */
  keyUs: ms(600),
  /** The next word read off the coding sheet. */
  readWordUs: ms(1500),
  /** A tape threaded into the reader (lever to FREE, the tape under the cover, lever to STOP). */
  threadTapeUs: sec(20),
  /** The reader's lever moved. */
  leverUs: ms(800),
  /** How often a waiting person looks again. */
  lookUs: ms(250),
};

export type OperatorHand =
  | { kind: 'switch'; i: number }
  | { kind: 'key'; key: Pdp8Key }
  | { kind: 'single'; which: 'step' | 'inst' }
  | { kind: 'reader' }
  | { kind: 'sheet' }
  | null;

interface Act {
  dur: Time;
  doing: string;
  hand: OperatorHand;
  run: () => void;
  /** A wait: repeat (after `dur`) until true. */
  until?: () => boolean;
}

export class Pdp8Operator {
  /** What the operator is doing now ('' when idle). */
  doing = '';
  hand: OperatorHand = null;
  readonly changed = new Emitter<void>();
  /** Words deposited by this operator, and switch flips. */
  deposited = 0;
  private queue: Act[] = [];
  private pending: EventHandle | null = null;
  private inRun = false;
  /** The switches as they will stand when the queue so far is done. */
  private plannedSR: number;

  constructor(
    readonly sim: Sim,
    readonly console: Pdp8Console,
    readonly tty: Model33 | null = null,
    readonly times = PDP8_OPERATOR_TIMES,
  ) {
    this.plannedSR = console.m.switches;
  }

  get busy(): boolean {
    return this.pending !== null || this.queue.length > 0;
  }

  /** Set the switch register to a word, a lever at a time, left to right (only the ones that need to move). */
  setSwitches(value: number): void {
    if (!this.busy) this.plannedSR = this.console.m.switches;
    for (let i = 0; i < 12; i++) {
      const want = ((value >> (11 - i)) & 1) === 1;
      const now = ((this.plannedSR >> (11 - i)) & 1) === 1;
      if (want === now) continue;
      this.act(this.times.switchUs, `switch ${i} ${want ? 'up' : 'down'}`, { kind: 'switch', i }, () => this.console.setSwitch(i, want));
    }
    this.plannedSR = value & 0o7777;
  }

  press(key: Pdp8Key): void {
    this.act(this.times.keyUs, key === 'dep' ? 'lifts DEP' : `presses ${PDP8_KEY_LABELS[key]}`, { kind: 'key', key }, () => this.console.key(key));
  }

  /** The address on the switches, then LOAD ADD. */
  loadAddress(addr: number): void {
    this.setSwitches(addr);
    this.press('load-add');
  }

  /** Each word on the switches, then DEP (the PC steps on by itself). */
  deposit(values: readonly number[]): void {
    for (const v of values) {
      this.act(this.times.readWordUs, `reads ${oct(v)} off the coding sheet`, { kind: 'sheet' }, () => {});
      this.setSwitches(v);
      this.act(this.times.keyUs, `lifts DEP: ${oct(v)}`, { kind: 'key', key: 'dep' }, () => {
        if (this.console.key('dep')) this.deposited++;
      });
    }
  }

  /** LOAD ADDRESS at `at`, then every word by the switches and DEP. */
  toggleIn(at: number, values: readonly number[]): void {
    this.loadAddress(at);
    this.deposit(values);
  }

  /** Several runs of words, each with its own LOAD ADDRESS. */
  toggleRuns(runs: readonly { at: number; values: readonly number[] }[]): void {
    for (const r of runs) this.toggleIn(r.at, r.values);
  }

  /** The start address on the switches, LOAD ADD, START. */
  startAt(addr: number): void {
    this.loadAddress(addr);
    this.press('start');
  }

  /** STOP if it is running. */
  stop(): void {
    this.act(this.times.keyUs, 'presses STOP', { kind: 'key', key: 'stop' }, () => {
      if (this.console.m.run) this.console.key('stop');
    });
  }

  singleStep(on: boolean): void {
    this.act(this.times.switchUs, `SING STEP ${on ? 'up' : 'down'}`, { kind: 'single', which: 'step' }, () => this.console.setSingleStep(on));
  }

  singleInst(on: boolean): void {
    this.act(this.times.switchUs, `SING INST ${on ? 'up' : 'down'}`, { kind: 'single', which: 'inst' }, () => this.console.setSingleInst(on));
  }

  /** Thread a tape into the Teletype's reader (lever to FREE, tape in, lever to STOP). */
  threadTape(tape: PaperTape): void {
    this.act(this.times.threadTapeUs, `threads ${tape.label || 'a tape'} into the reader`, { kind: 'reader' }, () => {
      this.tty?.setReaderLever('free');
      this.tty?.loadReader(tape);
      this.tty?.setReaderLever('stop');
    });
  }

  readerLever(l: ReaderLever): void {
    this.act(this.times.leverUs, `the reader lever to ${l.toUpperCase()}`, { kind: 'reader' }, () => this.tty?.setReaderLever(l));
  }

  /** Wait (looking every quarter second) until `pred` is true. */
  waitFor(pred: () => boolean, what: string): void {
    this.queue.push({ dur: this.times.lookUs, doing: `waits: ${what}`, hand: null, run: () => {}, until: pred });
    if (!this.pending && !this.inRun) this.next();
  }

  /** Do something once everything queued so far is done. */
  then(fn: () => void): void {
    this.act(0, '', null, fn);
  }

  /** Drop everything still to do. */
  cancel(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.queue = [];
    this.doing = '';
    this.hand = null;
    this.plannedSR = this.console.m.switches;
    this.changed.emit();
  }

  dispose(): void {
    this.cancel();
    this.changed.clear();
  }

  private act(dur: Time, doing: string, hand: OperatorHand, run: () => void): void {
    this.queue.push({ dur, doing, hand, run });
    if (!this.pending && !this.inRun) this.next();
  }

  private next(): void {
    const a = this.queue[0];
    if (!a) {
      this.pending = null;
      this.doing = '';
      this.hand = null;
      this.changed.emit();
      return;
    }
    if (a.until && a.until()) {
      this.queue.shift();
      this.next();
      return;
    }
    this.doing = a.doing;
    this.hand = a.hand;
    this.changed.emit();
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
      a.doing || 'the operator',
    );
  }
}
