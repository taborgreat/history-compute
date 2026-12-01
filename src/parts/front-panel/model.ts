/**
 * The front panel's rule, headless: rows of latching toggle switches that
 * make a binary word (up = 1), momentary keys that spring back when let go,
 * and lamps that show a register's bits, each lamp's brightness following
 * its bit as a small lamp's filament (or an LED) does.
 *
 * Born at F1 (the PDP-8's console, 1965); the same part makes J3's Altair
 * 8800 panel (1975): its address/data toggles, its three-way spring-return
 * control switches (EXAMINE up, EXAMINE NEXT down), and its red LEDs.
 *
 *   const sr = new ToggleRow(12);                  // or bindToggles(...) onto a machine's own register
 *   sr.set(0, true);  sr.value === 0o4000           // switch 0, the leftmost, is the most significant bit
 *   const dep = new MomentaryKey('dep', { directions: ['up'] });   // DEC's DEPOSIT is lifted
 *   dep.pressed.on(({ dir }) => machine.deposit());
 *   const pc = new LampRow(12, () => machine.PC, { kind: 'incandescent' });
 *   pc.update(dtWall);  pc.brightness(11)            // 0–1
 */
import { Emitter } from '../../core/emitter';

/** Anything with on(fn) returning an unsubscribe (every Emitter). */
export interface Subscribable {
  on(fn: () => void): () => void;
}

/** A row of two-position switches, leftmost first. Anything that keeps the bits can stand behind it. */
export interface SwitchBank {
  readonly count: number;
  isUp(i: number): boolean;
  set(i: number, up: boolean): void;
  /** Fires on any change (from the panel, a program, a person). */
  readonly changed: Subscribable;
}

/** Latching toggle switches making a word: switch 0 (the leftmost) is the most significant bit. */
export class ToggleRow implements SwitchBank {
  readonly changed = new Emitter<{ i: number; up: boolean }>();
  private bits = 0;
  /** Times any lever has been thrown. */
  throws = 0;

  constructor(
    readonly count: number,
    initial = 0,
  ) {
    this.bits = initial & (2 ** count - 1);
  }

  get value(): number {
    return this.bits;
  }

  isUp(i: number): boolean {
    return ((this.bits >> (this.count - 1 - i)) & 1) === 1;
  }

  set(i: number, up: boolean): void {
    if (i < 0 || i >= this.count || this.isUp(i) === up) return;
    this.bits ^= 1 << (this.count - 1 - i);
    this.throws++;
    this.changed.emit({ i, up });
  }

  flip(i: number): void {
    this.set(i, !this.isUp(i));
  }

  /** Set every lever to make `v` (as a person would, one lever at a time, left to right). */
  setValue(v: number): void {
    for (let i = 0; i < this.count; i++) this.set(i, ((v >> (this.count - 1 - i)) & 1) === 1);
  }
}

/** Put the panel's levers onto a register a machine already keeps (the PDP-8's switch register, an Altair's sense switches). */
export function bindToggles(count: number, isUp: (i: number) => boolean, set: (i: number, up: boolean) => void, changed: Subscribable): SwitchBank {
  return { count, isUp, set, changed };
}

export type KeyDirection = 'up' | 'down';

export interface MomentaryKeyOptions {
  /** Which way(s) it is worked: DEC's keys are pressed down (DEPOSIT lifted up); an Altair's control switches go both ways. */
  directions: KeyDirection[];
  label?: string;
  /** The legend for the down position of a two-way switch ('EXAMINE NEXT'). */
  labelDown?: string;
}

/** A spring-return key: worked one way (or either way), it springs back when let go. */
export class MomentaryKey {
  position: 'rest' | KeyDirection = 'rest';
  readonly pressed = new Emitter<{ dir: KeyDirection }>();
  readonly released = new Emitter<{ dir: KeyDirection }>();
  /** Times it has been worked. */
  presses = 0;

  constructor(
    readonly id: string,
    readonly opts: MomentaryKeyOptions,
  ) {}

  get directions(): KeyDirection[] {
    return this.opts.directions;
  }

  /** Work the key (its own direction if not given). False if it doesn't go that way or is already held. */
  press(dir: KeyDirection = this.opts.directions[0]): boolean {
    if (!this.opts.directions.includes(dir) || this.position !== 'rest') return false;
    this.position = dir;
    this.presses++;
    this.pressed.emit({ dir });
    return true;
  }

  /** Let go: the spring brings it back. */
  release(): void {
    if (this.position === 'rest') return;
    const dir = this.position;
    this.position = 'rest';
    this.released.emit({ dir });
  }
}

export type LampKind = 'incandescent' | 'led';

export interface LampRowOptions {
  kind?: LampKind;
  /** The filament's heating and cooling time constants, seconds (incandescent: about 25 and 45 ms, assumed). */
  riseS?: number;
  fallS?: number;
}

/**
 * Lamps showing the bits of a value, leftmost the most significant. Each
 * lamp's brightness follows its bit through a first-order lag (a small
 * filament heats and cools in tens of milliseconds; an LED in well under one),
 * so a bit that flickers faster than the eye can follow glows at its average:
 * a running machine's lamps shimmer, a stopped one's stand still.
 */
export class LampRow {
  readonly kind: LampKind;
  private readonly level: Float32Array;
  private readonly rise: number;
  private readonly fall: number;

  constructor(
    readonly count: number,
    readonly source: () => number,
    opts: LampRowOptions = {},
  ) {
    this.kind = opts.kind ?? 'incandescent';
    this.rise = opts.riseS ?? (this.kind === 'led' ? 0.002 : 0.025);
    this.fall = opts.fallS ?? (this.kind === 'led' ? 0.002 : 0.045);
    this.level = new Float32Array(count);
  }

  /** Is bit i of the source on now? */
  on(i: number): boolean {
    return ((this.source() >> (this.count - 1 - i)) & 1) === 1;
  }

  /** Lamp i's brightness, 0–1. */
  brightness(i: number): number {
    return this.level[i];
  }

  /** Sample the source and let each lamp follow it for `dt` seconds of wall time. Pass `samples` to average several readings. */
  update(dt: number, samples?: readonly number[]): void {
    const vals = samples && samples.length ? samples : [this.source()];
    for (let i = 0; i < this.count; i++) {
      let on = 0;
      for (const v of vals) on += (v >> (this.count - 1 - i)) & 1;
      const target = on / vals.length;
      const cur = this.level[i];
      const tau = target > cur ? this.rise : this.fall;
      const k = dt <= 0 ? 0 : 1 - Math.exp(-dt / tau);
      this.level[i] = cur + (target - cur) * k;
    }
  }

  /** Jump every lamp to its bit (no lag). */
  settle(): void {
    for (let i = 0; i < this.count; i++) this.level[i] = this.on(i) ? 1 : 0;
  }
}
