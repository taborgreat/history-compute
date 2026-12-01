/**
 * The Baby's operator: a person at the panel who enters words bit by bit, the
 * only way there was. To key a line: Man on the Stat switch, the five line
 * switches set to the line's number, KLC to clear it, then one typewriter
 * button for every 1 in the word. Then the switches back to Auto, all on.
 * Also reads lines back off the monitor tube (dots 0, dashes 1).
 *
 * Every action is an event on the sim clock at a person's pace (assumed: a
 * switch flicked in 0.6 s, a button pressed in 0.45 s, a key in 0.5 s, a
 * line read and looked up in 3 s).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { Baby, BabyPanel } from '../../systems/cpu/machines/baby';

export const OPERATOR_TIMES = {
  switchUs: ms(600),
  buttonUs: ms(450),
  keyUs: ms(500),
  readLineUs: sec(3),
};

export type Hand =
  | { kind: 'button'; k: number }
  | { kind: 'line-switch'; k: number }
  | { kind: 'func-switch'; k: number }
  | { kind: 'key'; name: 'KLC' | 'KSC' | 'KCC' | 'KAC' | 'KC' | 'CS' | 'STAT' | 'MONITOR' }
  | { kind: 'reading'; line: number };

interface Act {
  dur: Time;
  doing: string;
  hand: Hand | null;
  run: () => void;
}

export class BabyOperator {
  /** What the operator is doing now ('' when idle). */
  doing = '';
  /** Where the hand is (the view moves the figure's hand there). */
  hand: Hand | null = null;
  /** Words keyed so far in the current job, and in all. */
  linesDone = 0;
  linesToDo = 0;
  readonly changed = new Emitter<void>();
  private queue: Act[] = [];
  private pending: EventHandle | null = null;

  constructor(
    readonly sim: Sim,
    readonly baby: Baby,
    readonly panel: BabyPanel,
  ) {}

  get busy(): boolean {
    return this.pending !== null || this.queue.length > 0;
  }

  /** Stop the machine if it is running (CS to Stop). */
  stopMachine(): void {
    if (this.panel.cs === 'run' || this.panel.runner.running) this.act(OPERATOR_TIMES.switchUs, 'CS to Stop', { kind: 'key', name: 'CS' }, () => this.panel.setCS('stop'));
  }

  /** Clear the whole store (KSC). */
  clearStore(): void {
    this.act(OPERATOR_TIMES.keyUs, 'KSC: clear the store', { kind: 'key', name: 'KSC' }, () => this.baby.ksc());
  }

  /** Key these words into these lines, bit by bit. */
  keyLines(lines: readonly { line: number; value: number }[], opts: { clearFirst?: boolean } = {}): void {
    this.stopMachine();
    this.setMonitor('S');
    if (this.baby.stat !== 'man') this.act(OPERATOR_TIMES.switchUs, 'Stat to Man', { kind: 'key', name: 'STAT' }, () => this.baby.setStat('man'));
    this.linesToDo += lines.length;
    let lsw = this.baby.lineSwitches;
    for (const { line, value } of lines) {
      for (let k = 0; k < 5; k++) {
        const want = (line >> k) & 1;
        if (((lsw >> k) & 1) !== want) {
          lsw ^= 1 << k;
          this.act(OPERATOR_TIMES.switchUs, `line switch ${k} ${want ? 'on' : 'off'} (line ${line})`, { kind: 'line-switch', k }, () => this.baby.setLineSwitch(k, want === 1));
        }
      }
      if (opts.clearFirst !== false) this.act(OPERATOR_TIMES.keyUs, `KLC: clear line ${line}`, { kind: 'key', name: 'KLC' }, () => this.baby.klc());
      for (let k = 0; k < 32; k++) {
        if (Math.floor(value / 2 ** k) % 2 === 1)
          this.act(OPERATOR_TIMES.buttonUs, `line ${line}: button ${k}`, { kind: 'button', k }, () => {
            if (this.baby.writeErase !== 'write') this.baby.setWriteErase('write');
            this.panel.press(k);
            this.panel.release(k);
          });
      }
      this.act(0, `line ${line} keyed`, null, () => {
        this.linesDone++;
      });
    }
    // back to automatic: every switch on
    for (let k = 0; k < 5; k++)
      if (!((lsw >> k) & 1)) {
        lsw |= 1 << k;
        this.act(OPERATOR_TIMES.switchUs, `line switch ${k} on`, { kind: 'line-switch', k }, () => this.baby.setLineSwitch(k, true));
      }
    this.act(OPERATOR_TIMES.switchUs, 'Stat to Auto', { kind: 'key', name: 'STAT' }, () => this.baby.setStat('auto'));
  }

  /** Key a whole store image: KSC, then every line that is not all dots. */
  keyImage(image: readonly number[]): void {
    this.stopMachine();
    this.clearStore();
    this.keyLines(image.map((value, line) => ({ line, value })).filter((x) => x.value !== 0), { clearFirst: false });
  }

  /** KCC (control and accumulator cleared: start from line 1), then CS to Run. */
  start(): void {
    this.act(OPERATOR_TIMES.keyUs, 'KCC: clear control and accumulator', { kind: 'key', name: 'KCC' }, () => this.baby.kcc());
    this.act(OPERATOR_TIMES.switchUs, 'CS to Run', { kind: 'key', name: 'CS' }, () => {
      this.panel.setCS('run');
    });
  }

  /** Carry on running from where it stopped (CS to Run; after a Stop order, KC first). */
  carryOn(): void {
    this.act(OPERATOR_TIMES.switchUs, 'CS to Run', { kind: 'key', name: 'CS' }, () => {
      if (this.baby.stopFF) this.panel.kc();
      this.panel.setCS('run');
    });
  }

  /** Read a line off the monitor tube: its dots and dashes, as a number. */
  readLine(line: number, done: (value: number) => void): void {
    this.setMonitor('S');
    this.act(OPERATOR_TIMES.readLineUs, `reading line ${line} off the monitor`, { kind: 'reading', line }, () => done(this.baby.store.read(line)));
  }

  /** Do something when everything queued so far is done. */
  then(fn: () => void): void {
    this.act(0, '', null, fn);
  }

  private setMonitor(m: 'S' | 'A' | 'C'): void {
    if (this.panel.monitor !== m) this.act(OPERATOR_TIMES.keyUs, `monitor: ${m}`, { kind: 'key', name: 'MONITOR' }, () => this.panel.setMonitor(m));
  }

  /** Drop everything still to do. */
  cancel(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.queue = [];
    this.doing = '';
    this.hand = null;
    this.linesDone = this.linesToDo = 0;
    this.changed.emit();
  }

  private inRun = false;

  private act(dur: Time, doing: string, hand: Hand | null, run: () => void): void {
    this.queue.push({ dur, doing, hand, run });
    if (!this.pending && !this.inRun) this.next();
  }

  private next(): void {
    const a = this.queue.shift();
    if (!a) {
      this.pending = null;
      this.doing = '';
      this.hand = null;
      if (this.linesDone >= this.linesToDo) this.linesDone = this.linesToDo = 0;
      this.changed.emit();
      return;
    }
    this.doing = a.doing;
    this.hand = a.hand;
    this.changed.emit();
    this.pending = this.sim.after(
      a.dur,
      () => {
        this.pending = null;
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
