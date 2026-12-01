/**
 * A person at the Altair: sets the address/data switches a lever at a time,
 * works the control switches, threads a tape into the Teletype's reader and
 * types on its keys. Every action is an event on the sim clock at a person's
 * pace (assumed, as F1's operator: a switch in 0.35 s, a control switch in 0.6
 * s, the next byte read off the listing in 1.5 s, a tape threaded in 20 s;
 * typing at about 3 characters a second).
 *
 *   const op = new AltairOperator(sim, altair);
 *   op.toggleIn(0, bytes);   // the address on the switches, EXAMINE; each byte on A7–A0, DEPOSIT / DEPOSIT NEXT
 *   op.press('reset-clr', 'up'); op.press('stop-run', 'down');
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { PaperTape } from '../../parts/paper-tape/model';
import { Typist } from '../../systems/terminal/typist';
import type { Altair, AltairKeyId } from './altair';
import { oct } from './programs';

export const ALTAIR_OPERATOR_TIMES = {
  switchUs: ms(350),
  keyUs: ms(600),
  readByteUs: ms(1500),
  threadTapeUs: sec(20),
  leverUs: ms(800),
  lookUs: ms(250),
};

export type OperatorHand = { kind: 'switch'; i: number } | { kind: 'key'; id: AltairKeyId } | { kind: 'listing' } | { kind: 'teletype' } | null;

interface Act {
  dur: Time;
  doing: string;
  hand: OperatorHand;
  run: () => void;
  until?: () => boolean;
}

export class AltairOperator {
  doing = '';
  hand: OperatorHand = null;
  readonly changed = new Emitter<void>();
  readonly typist: Typist;
  private queue: Act[] = [];
  private pending: EventHandle | null = null;
  private inRun = false;
  private planned: number;

  constructor(
    readonly sim: Sim,
    readonly altair: Altair,
    readonly times = ALTAIR_OPERATOR_TIMES,
  ) {
    this.planned = altair.switches.value;
    this.typist = new Typist(sim, altair.tty, { cps: 3.3 });
  }

  get busy(): boolean {
    return this.pending !== null || this.queue.length > 0 || this.typist.busy;
  }

  /** Set some of the switches to a value: `from`–`to` are switch numbers (0 = A15 … 15 = A0); only the levers that must move. */
  setSwitches(value: number, from = 0, to = 15): void {
    if (!this.busy) this.planned = this.altair.switches.value;
    for (let i = from; i <= to; i++) {
      const want = ((value >> (15 - i)) & 1) === 1;
      const now = ((this.planned >> (15 - i)) & 1) === 1;
      if (want === now) continue;
      this.act(this.times.switchUs, `A${15 - i} ${want ? 'up' : 'down'}`, { kind: 'switch', i }, () => this.altair.switches.set(i, want));
      this.planned ^= 1 << (15 - i);
    }
  }

  press(id: AltairKeyId, dir: 'up' | 'down'): void {
    const k = this.altair.keys[id];
    const name = dir === 'up' ? k.opts.label : k.opts.labelDown;
    this.act(this.times.keyUs, `${name}`, { kind: 'key', id }, () => {
      if (k.press(dir)) this.sim.after(ms(150), () => k.release(), 'the switch springs back');
    });
  }

  /** The address on all sixteen switches, EXAMINE; then each byte on A7–A0 and DEPOSIT (the first) or DEPOSIT NEXT. */
  toggleIn(at: number, bytes: readonly number[]): void {
    this.setSwitches(at);
    this.press('examine', 'up');
    bytes.forEach((b, i) => {
      this.act(this.times.readByteUs, `reads ${oct(b)} off the listing`, { kind: 'listing' }, () => {});
      this.setSwitches((this.planned & 0xff00) | b, 8, 15);
      this.press('deposit', i === 0 ? 'up' : 'down');
    });
  }

  /** EXAMINE an address, then each byte on A7–A0 and DEPOSIT / DEPOSIT NEXT, calling `after(i)` once byte i is in. */
  depositAt(at: number, bytes: readonly number[], after?: (i: number) => void): void {
    this.setSwitches(at);
    this.press('examine', 'up');
    bytes.forEach((b, i) => {
      this.act(this.times.readByteUs, `reads ${oct(b)} off the coding sheet`, { kind: 'listing' }, () => {});
      this.setSwitches((this.planned & 0xff00) | b, 8, 15);
      this.press('deposit', i === 0 ? 'up' : 'down');
      if (after) this.then(() => after(i));
    });
  }

  /** RESET (the program counter to 0) and RUN. */
  resetAndRun(): void {
    this.press('stop-run', 'up');
    this.press('reset-clr', 'up');
    this.press('stop-run', 'down');
  }

  /** Thread a tape into the Teletype's reader (lever to FREE, the tape in, lever to STOP). */
  threadTape(tape: PaperTape): void {
    this.act(this.times.threadTapeUs, `threads ${tape.label || 'a tape'} into the reader`, { kind: 'teletype' }, () => {
      this.altair.tty.setReaderLever('free');
      this.altair.tty.loadReader(tape);
      this.altair.tty.setReaderLever('stop');
    });
  }

  readerLever(l: 'start' | 'stop' | 'free'): void {
    this.act(this.times.leverUs, `the reader’s lever to ${l.toUpperCase()}`, { kind: 'teletype' }, () => this.altair.tty.setReaderLever(l));
  }

  /** Type on the Teletype's keys (capitals; '\n' is RETURN then LINE FEED; BASIC ignores the LINE FEED). */
  type(text: string): void {
    this.queue.push({
      dur: 0,
      doing: `types ${JSON.stringify(text.replace(/\n/g, '⏎'))}`,
      hand: { kind: 'teletype' },
      run: () => {},
      until: undefined,
    });
    // the typing itself runs on the Typist; the queue waits for it to finish
    this.queue.push({ dur: this.times.lookUs, doing: 'types', hand: { kind: 'teletype' }, run: () => {}, until: () => !this.typist.busy && this.typingDone });
    const start = this.queue[this.queue.length - 2];
    start.run = () => {
      this.typingDone = false;
      this.typist.type(text, () => (this.typingDone = true));
    };
    if (!this.pending && !this.inRun) this.next();
  }
  private typingDone = true;

  waitFor(pred: () => boolean, what: string): void {
    this.queue.push({ dur: this.times.lookUs, doing: `waits: ${what}`, hand: null, run: () => {}, until: pred });
    if (!this.pending && !this.inRun) this.next();
  }

  then(fn: () => void): void {
    this.act(0, '', null, fn);
  }

  cancel(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.queue = [];
    this.typist.stop();
    this.doing = '';
    this.hand = null;
    this.planned = this.altair.switches.value;
    this.changed.emit();
  }

  dispose(): void {
    this.cancel();
    this.typist.dispose();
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
