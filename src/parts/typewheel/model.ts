/**
 * The type wheel (born at A3, the printing telegraph): a wheel with the type
 * cut round its rim, turned step by step until the wanted character faces the
 * paper, when a platen or hammer presses the paper against it. And the tape it
 * prints on. Headless.
 *
 * A wheel knows only its characters in order round the rim and which one is
 * at the printing point; what turns it (a ratchet counting pulses, a clockwork
 * escapement, a motor kept in step) is up to the machine. A blank place on the
 * rim ('') prints nothing: Calahan's two wheels each had one, turned to the
 * paper while the other wheel printed (US patent 76,993, 1868).
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

/** The blank place on a wheel's rim. */
export const BLANK = '';

export class TypeWheel {
  constructor(
    readonly name: string,
    /** The characters round the rim, in the order the wheel brings them to the printing point. */
    readonly chars: readonly string[],
  ) {
    if (!chars.length) throw new Error('a type wheel needs characters');
  }

  get size(): number {
    return this.chars.length;
  }

  /** The character at the printing point when the wheel is at `position` (wraps). */
  charAt(position: number): string {
    const n = this.chars.length;
    return this.chars[((Math.round(position) % n) + n) % n];
  }

  /** Where a character is on the rim (−1 if it is not on this wheel). */
  indexOf(ch: string): number {
    return this.chars.indexOf(ch);
  }

  has(ch: string): boolean {
    return this.chars.includes(ch);
  }

  /** Steps forward from position `from` to bring index `to` to the printing point. */
  stepsTo(from: number, to: number): number {
    const n = this.chars.length;
    return (((to - from) % n) + n) % n;
  }
}

export interface TapeMark {
  /** Character space along the tape (0 = the first). */
  cell: number;
  /** Track across the tape (0 = the upper edge). */
  track: number;
  ch: string;
  t: Time;
}

/**
 * A narrow strip of paper, printed one character space at a time, in one or
 * more tracks across its width (a two-wheel ticker prints letters along one
 * edge and figures along the other), and fed on one space after each
 * impression.
 */
export class PrintedTape {
  readonly marks: TapeMark[] = [];
  /** The space the next impression lands on. */
  cell = 0;
  /** How far the paper has moved, in character spaces (for the view: it slides). */
  readonly fed: Motion;
  readonly printed = new Emitter<TapeMark[]>();

  constructor(
    private readonly sim: Sim,
    readonly tracks = 1,
    /** Time the feed takes to move the paper one space, µs. */
    private readonly feedTime: Time = ms(40),
  ) {
    this.fed = new Motion(sim, 0);
  }

  /** Press the paper against the type: `chars[i]` on track i (blank prints nothing). */
  impress(chars: readonly string[]): TapeMark[] {
    const t = this.sim.now;
    const out: TapeMark[] = [];
    chars.forEach((ch, track) => {
      if (ch && track < this.tracks) out.push({ cell: this.cell, track, ch, t });
    });
    this.marks.push(...out);
    if (this.marks.length > 20000) this.marks.splice(0, this.marks.length - 20000);
    this.printed.emit(out);
    return out;
  }

  /** Feed the paper on by n spaces. */
  feed(n = 1): void {
    this.cell += n;
    this.fed.go(this.cell, this.feedTime * n, 'out');
  }

  /** What one track reads, a space for every empty cell (from `fromCell`). */
  text(track = 0, fromCell = 0): string {
    const out: string[] = [];
    for (let c = fromCell; c < this.cell; c++) out.push(' ');
    for (const m of this.marks) if (m.track === track && m.cell >= fromCell && m.cell < this.cell) out[m.cell - fromCell] = m.ch;
    return out.join('');
  }

  /** The tape read straight along, every track's character in its cell (the upper track first where both printed). */
  reading(fromCell = 0): string {
    const out: string[] = [];
    for (let c = fromCell; c < this.cell; c++) out.push(' ');
    for (let tr = this.tracks - 1; tr >= 0; tr--) for (const m of this.marks) if (m.track === tr && m.cell >= fromCell && m.cell < this.cell) out[m.cell - fromCell] = m.ch;
    return out.join('');
  }

  state(): Record<string, string | number | boolean> {
    return { 'spaces fed': this.cell, impressions: this.marks.length, 'reads (last 24)': this.reading(Math.max(0, this.cell - 24)) };
  }
}
