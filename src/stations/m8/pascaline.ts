/**
 * The Pascaline (Blaise Pascal, 1642–1645), headless. A row of spoked input
 * wheels; you put a stylus between two spokes, at the number on the fixed rim,
 * and turn the wheel clockwise until the stylus meets the stop, like a rotary
 * telephone dial. Each wheel turns a drum seen through a window, and between
 * each pair of wheels lies a sautoir, the weighted carry lever (parts/gear).
 *
 * Each drum carries two rows of numbers: the sum, and its complement (9 − d,
 * or 19 − d for sols, 11 − d for deniers). A sliding bar covers one row. The
 * wheels only turn forward, so to subtract you work in the complement row:
 * set the minuend there, dial the subtrahend as an addition, and read the
 * difference in the complement row.
 *
 * Pascal zeroed the machine by setting every wheel to its highest digit (two
 * marked spokes show where) and adding one to the units: the carry runs
 * through every wheel and all read 0. It tests every sautoir before each sum.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { DigitWheels, PASCAL_TIMING, type CarryEvent } from '../../parts/gear/model';
import { group } from './arith';

export type PascalineLayout = 'decimal' | 'livres' | 'toises';

export interface LayoutDef {
  label: string;
  /** Radix of each wheel, units first, for 8 wheels. */
  radix: number[];
  names: string[];
  /** Lowest units in one of the main unit (240 deniers in a livre). */
  perMain: number;
  main: string;
}

/** Pascal built machines for money, for surveying, and for plain numbers (Wikipedia, "Pascal's calculator"). */
export const LAYOUTS: Record<PascalineLayout, LayoutDef> = {
  decimal: {
    label: 'decimal (for numbers)',
    radix: [10, 10, 10, 10, 10, 10, 10, 10],
    names: ['units', 'tens', 'hundreds', 'thousands', 'ten thousands', 'hundred thousands', 'millions', 'ten millions'],
    perMain: 1,
    main: '',
  },
  livres: {
    label: 'money: livres, sols, deniers',
    radix: [12, 20, 10, 10, 10, 10, 10, 10],
    names: ['deniers', 'sols', 'livres', 'tens of livres', 'hundreds of livres', 'thousands of livres', 'ten thousands of livres', 'hundred thousands of livres'],
    perMain: 240,
    main: 'livres',
  },
  toises: {
    label: 'surveying: toises, pieds, pouces, lignes',
    radix: [12, 12, 6, 10, 10, 10, 10, 10],
    names: ['lignes', 'pouces', 'pieds', 'toises', 'tens of toises', 'hundreds of toises', 'thousands of toises', 'ten thousands of toises'],
    perMain: 864,
    main: 'toises',
  },
};

/** The operator's stylus. ASSUMED (no period figure): a practised hand. */
export const STYLUS = {
  /** Finding the number on the rim and putting the stylus in. */
  place: ms(600),
  /** Turning one step (a tenth of a turn on a decimal wheel). */
  step: ms(120),
  /** Lifting it out. */
  lift: ms(250),
  /** Looking at the next figure to dial. */
  between: ms(300),
};

export interface StylusState {
  wheel: number;
  steps: number;
  placeAt: Time;
  turnAt: Time;
  turnEnd: Time;
  liftEnd: Time;
  /** The wheel's position (steps) when the turn began. */
  fromPos: number;
}

type Action =
  | { kind: 'dial'; wheel: number; steps: number; doing: string }
  | { kind: 'bar'; to: 'sums' | 'complements'; doing: string }
  | { kind: 'mark'; doing: string; fn: () => void };

export interface PascalineStats {
  dials: number;
  steps: number;
  carries: number;
  longestRipple: number;
  stylusTime: Time;
}

export class Pascaline {
  wheels!: DigitWheels;
  layout: PascalineLayout;
  bar: 'sums' | 'complements' = 'sums';
  stylus: StylusState | null = null;
  /** What the operator is doing now (for the HUD and the figure). */
  doing = '';
  readonly rebuilt = new Emitter<void>();
  readonly changed = new Emitter<void>();
  /** Fires when the queue empties and the wheels are still. */
  readonly idle = new Emitter<void>();
  stats: PascalineStats = { dials: 0, steps: 0, carries: 0, longestRipple: 0, stylusTime: 0 };

  private queue: Action[] = [];
  private running = false;
  private tracks: WireTrack[] = [];
  private stylusTrack: WireTrack | null = null;
  private rowCarries: string[] = [];
  private offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    layout: PascalineLayout = 'decimal',
    private readonly paper: PaperRecorder | null = null,
    private readonly wire: WireRecorder | null = null,
  ) {
    this.layout = layout;
    this.build();
  }

  get def(): LayoutDef {
    return LAYOUTS[this.layout];
  }

  /** Change the wheels (from the Code lens). Only when idle. */
  setLayout(l: PascalineLayout): void {
    if (l === this.layout || this.busy) return;
    this.layout = l;
    this.build();
    this.rebuilt.emit();
  }

  private build(): void {
    for (const off of this.offs) off();
    this.offs = [];
    const d = this.def;
    this.wheels = new DigitWheels(this.sim, { name: 'the Pascaline', wheels: 8, radix: d.radix, carry: 'sautoir', labels: d.names, timing: PASCAL_TIMING });
    this.offs.push(
      this.wheels.carried.on((c) => this.onCarry(c)),
      this.wheels.stepped.on((s) => this.tracks[s.wheel]?.push(this.wheels.wheels[s.wheel].digit)),
      this.wheels.changed.on(() => this.changed.emit()),
    );
    this.stats = { dials: 0, steps: 0, carries: 0, longestRipple: 0, stylusTime: 0 };
    if (this.wire) this.bindWire(this.wire);
  }

  private bindWire(wire: WireRecorder): void {
    // keep the tracks across rebuilds; just follow the new wheels
    if (!this.tracks.length) {
      this.stylusTrack = wire.track({ id: 'stylus', label: 'Stylus in a wheel', kind: 'digital', high: 'turning', low: 'out' });
      for (let i = 0; i < 6; i++) this.tracks.push(wire.track({ id: `wheel${i}`, label: `Wheel: ${this.def.names[i]}`, kind: 'analog', min: 0, max: this.def.radix[i] - 1 }));
    }
    this.tracks.forEach((t, i) => t.push(this.wheels.wheels[i]?.digit ?? 0));
  }

  get busy(): boolean {
    return this.running || this.queue.length > 0 || this.wheels.busy;
  }

  /** The number showing in the uncovered row, in the lowest unit. */
  shownBig(): bigint {
    return this.bar === 'sums' ? this.wheels.valueBig() : this.wheels.complementBig();
  }

  /** The windows as text, highest wheel first ('00016921'; money wheels in brackets). */
  windows(row: 'sums' | 'complements' = this.bar): string {
    const ds = row === 'sums' ? this.wheels.digits() : this.wheels.complement();
    return ds
      .map((d, i) => (this.def.radix[i] > 10 ? `(${d})` : String(d)))
      .reverse()
      .join('');
  }

  /** A value in the lowest unit, written out ('16 921', '16 921 l. 13 s. 6 d.'). */
  format(v: bigint | number): string {
    const ds = this.wheels.toDigits(v);
    if (this.layout === 'decimal') return group(BigInt(v));
    const main = this.wheels.toDigits(v).slice(this.layout === 'livres' ? 2 : 3);
    let m = 0n;
    for (let i = main.length - 1; i >= 0; i--) m = m * 10n + BigInt(main[i]);
    if (this.layout === 'livres') return `${group(m)} l. ${ds[1]} s. ${ds[0]} d.`;
    return `${group(m)} t. ${ds[2]} pi. ${ds[1]} po. ${ds[0]} li.`;
  }

  // --- what the operator does ------------------------------------------------------------

  /** Put the stylus at `digit` on wheel i's rim and turn to the stop. */
  dial(wheel: number, digit: number, doing = `dial ${digit} on the ${this.def.names[wheel]} wheel`): void {
    const r = this.def.radix[wheel];
    const steps = Math.max(0, Math.min(r - 1, Math.round(digit)));
    if (steps === 0) return;
    this.queue.push({ kind: 'dial', wheel, steps, doing });
    this.pump();
  }

  /** Dial a whole amount (in the lowest unit), the highest wheel first, as it is written. */
  enter(value: number | bigint, doing?: string): void {
    const ds = this.wheels.toDigits(value);
    for (let i = ds.length - 1; i >= 0; i--) if (ds[i]) this.queue.push({ kind: 'dial', wheel: i, steps: ds[i], doing: doing ?? `enter ${this.format(value)}` });
    this.pump();
  }

  /** Enter whole livres (or plain numbers on a decimal machine). */
  enterMain(n: number, doing?: string): void {
    this.enter(BigInt(n) * BigInt(this.def.perMain), doing);
  }

  /** Pascal's zeroing: every wheel to its highest digit by the marked spokes, then one into the units. */
  zero(): void {
    this.queue.push({ kind: 'mark', doing: 'zero: set every wheel to its highest digit', fn: () => {} });
    // the wheel's digit is only known when its turn comes: plan each one then
    for (let i = this.def.radix.length - 1; i >= 0; i--) {
      this.queue.push({
        kind: 'mark',
        doing: 'zero',
        fn: () => {
          const w = this.wheels.wheels[i];
          const steps = w.radix - 1 - w.digit;
          if (steps > 0) this.queue.unshift({ kind: 'dial', wheel: i, steps, doing: `zero: the ${w.label} wheel to ${w.radix - 1}` });
        },
      });
    }
    this.queue.push({ kind: 'dial', wheel: 0, steps: 1, doing: 'zero: add one to the units; the carry runs through every wheel' });
    this.pump();
  }

  /** Slide the bar to show the sums or the complements. */
  setBar(to: 'sums' | 'complements'): void {
    this.queue.push({ kind: 'bar', to, doing: to === 'sums' ? 'slide the bar to show the sums' : 'slide the bar to show the complements' });
    this.pump();
  }

  /**
   * Subtract b from a by the nines' complement: zero, show the complement row,
   * set a there (by dialing its complement), dial b, read a − b in the complement row.
   */
  subtract(a: number | bigint, b: number | bigint): void {
    this.zero();
    this.setBar('complements');
    this.queue.push({
      kind: 'mark',
      doing: 'set the minuend in the complement row',
      fn: () => {
        const comp = this.wheels.maxBig() - BigInt(a);
        const ds = this.wheels.toDigits(comp);
        const acts: Action[] = [];
        for (let i = ds.length - 1; i >= 0; i--) if (ds[i]) acts.push({ kind: 'dial', wheel: i, steps: ds[i], doing: `set ${this.format(a)} in the complement row` });
        this.queue.unshift(...acts);
      },
    });
    this.enter(b, `dial ${this.format(b)} to take it away`);
  }

  /** Run `fn` when the operator reaches this point (after the dials before it have settled). */
  then(fn: () => void, doing = ''): void {
    this.queue.push({ kind: 'mark', doing, fn });
    this.pump();
  }

  /** Forget anything queued (a reset of the hand, not of the wheels). */
  cancel(): void {
    this.queue = [];
  }

  // --- the queue -----------------------------------------------------------------------------

  private pump(): void {
    if (this.running) return;
    const a = this.queue.shift();
    if (!a) {
      if (!this.wheels.busy) {
        this.doing = '';
        this.idle.emit();
      }
      return;
    }
    this.running = true;
    this.doing = a.doing;
    const done = () => {
      this.running = false;
      this.wheels.afterSettled(() => this.sim.after(STYLUS.between, () => this.pump(), 'the operator looks at the next figure'));
    };
    switch (a.kind) {
      case 'mark':
        a.fn();
        this.running = false;
        this.sim.after(0, () => this.pump());
        return;
      case 'bar':
        this.sim.after(ms(500), () => {
          this.bar = a.to;
          this.changed.emit();
          this.paper?.row({ doing: a.doing, wheel: '', dial: '', windows: this.windows(), carries: '' });
          done();
        }, 'the bar slides');
        return;
      case 'dial': {
        const t0 = this.sim.now;
        const turnAt = t0 + STYLUS.place;
        const turnEnd = turnAt + a.steps * STYLUS.step;
        const liftEnd = turnEnd + STYLUS.lift;
        const w = this.wheels.wheels[a.wheel];
        this.stylus = { wheel: a.wheel, steps: a.steps, placeAt: t0, turnAt, turnEnd, liftEnd, fromPos: w.pos.target };
        this.rowCarries = [];
        this.sim.at(turnAt, () => {
          if (this.stylus) this.stylus.fromPos = w.pos.target;
          this.stylusTrack?.push(true);
          this.stylusTrack?.mark(turnAt, turnEnd, `${a.steps}`, 1);
          this.wheels.dial(a.wheel, a.steps, a.steps * STYLUS.step);
        }, 'the stylus turns the wheel');
        this.sim.at(turnEnd, () => this.stylusTrack?.push(false), 'the stylus meets the stop');
        this.sim.at(liftEnd, () => {
          this.stats.dials++;
          this.stats.steps += a.steps;
          this.stats.stylusTime += liftEnd - t0;
          this.wheels.afterSettled(() => {
            this.paper?.row({
              doing: a.doing,
              wheel: w.label,
              dial: a.steps,
              windows: this.windows(),
              carries: this.rowCarries.length ? this.rowCarries.join(' ') : '–',
            });
          });
          done();
        }, 'the stylus comes out');
        return;
      }
    }
  }

  private onCarry(c: CarryEvent): void {
    if (c.to < 0) {
      this.rowCarries.push('off the top');
      return;
    }
    this.stats.carries++;
    this.stats.longestRipple = Math.max(this.stats.longestRipple, this.wheels.longestRipple);
    this.rowCarries.push(`→${this.def.names[c.to]}`);
    this.tracks[c.to]?.mark(c.t0, c.t1, 'carry', 0);
  }

  static paperColumns() {
    return [
      { key: 'doing', label: 'Doing', predict: false },
      { key: 'wheel', label: 'Wheel', predict: false },
      { key: 'dial', label: 'Dialled', predict: false },
      { key: 'windows', label: 'Windows', hint: 'What the windows show after the carries land (highest wheel first)' },
      { key: 'carries', label: 'Carries', hint: 'Which wheels a sautoir kicked on' },
    ];
  }

  state(): Record<string, string | number> {
    return {
      windows: this.windows(),
      showing: this.bar,
      ...this.wheels.state(),
      'dials made': this.stats.dials,
    };
  }
}
