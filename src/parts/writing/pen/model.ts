/**
 * Pens and ink: the tools that put ink on papyrus, parchment and paper.
 *
 *  'brush'     the Egyptian scribe's rush (Juncus), its end chewed or cut into
 *              a brush, on a palette with cakes of black (soot) and red ink
 *  'reed-pen'  the Greek and Roman kalamos: a hard reed cut to a split nib
 *  'quill'     a goose or swan flight feather, hardened and cut to a split nib:
 *              the pen of the medieval scriptorium, with an ink horn or pot
 *
 * A pen holds a little ink in its slit (or its bristles), writes a few words,
 * and must be dipped again. Headless. The dip is part of the writing pace: it
 * adds no time of its own here.
 */
import { Emitter } from '../../../core/emitter';
import { Motion } from '../../../core/motion';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';

export type PenKind = 'brush' | 'reed-pen' | 'quill';

export const PEN_NAMES: Record<PenKind, string> = {
  brush: 'rush brush',
  'reed-pen': 'reed pen',
  quill: 'quill',
};

export interface PenOptions {
  kind?: PenKind;
  /** Letters written on one dip of ink (assumed). */
  lettersPerDip?: number;
}

export class Pen {
  readonly kind: PenKind;
  readonly lettersPerDip: number;
  /** Ink left in the nib, 0–1. */
  ink = 1;
  dips = 0;
  letters = 0;
  /** 0 lifted, 1 on the page: the view and a hand follow it. */
  readonly nib: Motion;
  /** Where the nib is along the current line, 0–1 (for the view). */
  along = 0;
  readonly dipped = new Emitter<number>();
  heldBy = '';

  constructor(
    private readonly sim: Sim,
    o: PenOptions = {},
  ) {
    this.kind = o.kind ?? 'quill';
    this.lettersPerDip = Math.max(1, o.lettersPerDip ?? (this.kind === 'brush' ? 30 : 18));
    this.nib = new Motion(sim, 0);
  }

  get name(): string {
    return PEN_NAMES[this.kind];
  }

  /** Write one letter taking `t` µs: the nib goes down, travels, lifts. Dips first if dry. */
  letter(t: Time, along: number): void {
    if (this.ink <= 1e-6) this.dip();
    this.along = along;
    this.nib.go(1, Math.min(ms(80), t * 0.2), 'out');
    this.sim.after(t * 0.8, () => this.nib.go(0, Math.min(ms(120), t * 0.2), 'in'), 'the pen lifts');
    this.letters++;
    this.ink = Math.max(0, this.ink - 1 / this.lettersPerDip);
  }

  /** Back to the ink. */
  dip(): void {
    this.ink = 1;
    this.dips++;
    this.dipped.emit(this.dips);
  }

  state(): Record<string, string | number | boolean> {
    return { pen: this.name, ink: `${Math.round(this.ink * 100)}% in the nib`, letters: this.letters, dips: this.dips, 'held by': this.heldBy || 'nobody' };
  }

  dispose(): void {
    this.dipped.clear();
  }
}
