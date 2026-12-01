/**
 * The office's count of the day's messages, kept on the relay adder (headless).
 *
 * The adder adds; it does not remember and it does not count by itself. So a
 * clerk keeps a day sheet: each hour's count of messages, added one line at a
 * time to the running total. For every line the clerk sets the running total
 * on the A switches and the line's count on the B switches, waits for the
 * relays, reads the lamps, and writes the new total down: the next line starts
 * by copying it back onto A. Your telegram is one more line: +1. Then the
 * operator sends it on.
 */
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { RippleAdder } from './adder';
import type { LineSender } from '../../parts/office';

/** Messages counted in each hour of the morning (made up for the bench). */
export const BATCHES = [3, 5, 4, 2];
export const BATCH_HOURS = ['9 o’clock', '10 o’clock', '11 o’clock', '12 o’clock'];
/** The clerk's pace (assumed): each switch thrown, looking at the lamps, writing the total down. */
export const CLERK = { perSwitch: sec(1.2), look: sec(1.5), write: sec(2.5), handOver: sec(2) };

export interface SheetLine {
  label: string;
  /** What this line adds. */
  add: number;
  done: boolean;
  /** The total after it, once done. */
  total: number | null;
  /** How long the relays took on it (ms), and when it was done. */
  settleMs: number | null;
  at: Time | null;
  /** Who did it: the person at the bench, or the clerk (auto). */
  by: 'you' | 'the clerk' | null;
}

export class DaySheet {
  lines: SheetLine[] = [];
  running = 0;
  readonly changed = new Emitter<void>();

  constructor(prefilled: boolean) {
    this.reset(prefilled);
  }

  /** A fresh sheet: the morning's batches, then your telegram. Prefilled: the batches already counted. */
  reset(prefilled: boolean): void {
    this.running = 0;
    this.lines = BATCHES.map((n, i) => ({ label: `${BATCH_HOURS[i]}: ${n} messages`, add: n, done: false, total: null, settleMs: null, at: null, by: null }));
    this.lines.push({ label: 'your telegram', add: 1, done: false, total: null, settleMs: null, at: null, by: null });
    if (prefilled) {
      for (let i = 0; i < BATCHES.length; i++) {
        this.running += BATCHES[i];
        Object.assign(this.lines[i], { done: true, total: this.running, by: null });
      }
    }
    this.changed.emit();
  }

  /** The next line to add, or null when the sheet is done. */
  get next(): SheetLine | null {
    return this.lines.find((l) => !l.done) ?? null;
  }

  get batchesDone(): boolean {
    return this.lines.slice(0, BATCHES.length).every((l) => l.done);
  }

  /** A new telegram: one more line on the sheet. */
  addTelegram(label: string): SheetLine {
    const l: SheetLine = { label, add: 1, done: false, total: null, settleMs: null, at: null, by: null };
    this.lines.push(l);
    this.changed.emit();
    return l;
  }

  /** The adder settled showing `sum` for a + b: if that is the next line done right, tick it. */
  offer(a: number, b: number, sum: number, settleMs: number, at: Time, by: 'you' | 'the clerk'): boolean {
    const l = this.next;
    if (!l || a !== this.running || b !== l.add || sum !== a + b) return false;
    this.running = sum;
    Object.assign(l, { done: true, total: sum, settleMs, at, by });
    this.changed.emit();
    return true;
  }
}

export type OfficePhase = 'waiting' | 'counting' | 'writing' | 'sending' | 'sent' | 'full';

export class CountingOffice {
  phase: OfficePhase = 'waiting';
  /** True while the clerk's own hands are on the switches (so the sheet credits him). */
  clerkWorking = false;
  readonly changed = new Emitter<void>();
  private timers: EventHandle[] = [];
  private pendingChars: number | undefined;
  private settledWaiter: (() => void) | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    private readonly adder: RippleAdder,
    readonly sheet: DaySheet,
    private readonly sender: LineSender,
  ) {
    sender.done.on(() => {
      if (this.phase === 'sending') this.setPhase('sent');
    });
  }

  get busy(): boolean {
    return this.phase === 'counting' || this.phase === 'writing' || this.phase === 'sending';
  }

  private setPhase(p: OfficePhase): void {
    this.phase = p;
    this.changed.emit();
  }

  private after(dt: Time, fn: () => void, label: string): void {
    this.timers.push(this.sim.after(dt, fn, label));
  }

  /** The model calls this each time the adder settles. */
  settled(): void {
    const w = this.settledWaiter;
    this.settledWaiter = null;
    w?.();
  }

  /** Auto-carry: the clerk finishes the sheet on the adder (your telegram's +1 last), then the operator sends it. */
  handle(maxChars?: number): void {
    if (this.busy) return;
    this.pendingChars = maxChars;
    if (this.sheet.lines.every((l) => l.done)) this.sheet.addTelegram('your telegram');
    this.setPhase('counting');
    this.workNext();
  }

  /** Set one line on the switches, as a person does: only the switches that must change, one at a time. */
  private workNext(): void {
    const line = this.sheet.next;
    if (!line) {
      this.handOver();
      return;
    }
    if (this.sheet.running > 15) {
      // four switches hold at most 15: the clerk carries the total over to a fresh page
      this.courier.record('hold', 'person', 'the clerk', `day sheet full at ${this.sheet.running}: a new page`);
      this.sheet.running = 0;
    }
    const a = this.sheet.running;
    const b = line.add;
    const flips: ['A' | 'B', number, boolean][] = [];
    for (let i = 0; i < 4; i++) {
      const wa = ((a >> i) & 1) === 1;
      if (this.adder.switchesA[i].closed !== wa) flips.push(['A', i, wa]);
    }
    for (let i = 0; i < 4; i++) {
      const wb = ((b >> i) & 1) === 1;
      if (this.adder.switchesB[i].closed !== wb) flips.push(['B', i, wb]);
    }
    this.clerkWorking = true;
    let t = 0;
    for (const [w, i, v] of flips) {
      t += CLERK.perSwitch;
      this.after(t, () => this.adder.setSwitch(w, i, v), `the clerk sets ${w}${i}`);
    }
    this.after(t + ms(1), () => {
      const look = () => {
        this.after(CLERK.look, () => {
          this.clerkWorking = false;
          // the switches were already right: the clerk reads the lamps all the same
          if (!line.done) this.sheet.offer(this.adder.a, this.adder.b, this.adder.value(), 0, this.sim.now, 'the clerk');
          if (!line.done) {
            // the lamps do not show the sum (a board rewired, a relay stuck): the clerk stops
            this.setPhase('waiting');
            return;
          }
          this.setPhase('writing');
          this.after(CLERK.write, () => {
            this.setPhase('counting');
            this.workNext();
          }, 'the clerk writes the total on the day sheet');
        }, 'the clerk reads the lamps');
      };
      if (this.adder.settled) look();
      else this.settledWaiter = look;
    }, 'the relays settle');
  }

  private handOver(): void {
    const total = this.sheet.running;
    this.courier.record('hold', 'person', 'the clerk', `logged and counted: message ${total} of the day (${total.toString(2).padStart(5, '0')} on the relay adder's lamps)`);
    this.after(CLERK.handOver, () => {
      this.setPhase('sending');
      this.sender.send('the line', this.pendingChars);
      if (!this.sender.sending) this.setPhase('sent');
    }, 'the clerk hands the telegram to the operator');
  }

  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    this.sender.stop();
    this.clerkWorking = false;
    if (this.busy) this.setPhase('waiting');
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.changed.clear();
  }
}
