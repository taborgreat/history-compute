/**
 * The notched bone: a count that outlasts the moment that made it. Each notch
 * is cut stroke by stroke until it is deep enough to see and feel; then it is
 * one more. The bone keeps only how many (and how they are grouped): never
 * what was counted, or who cut them. Headless.
 *
 * Grouping: 'none' (one even row, as on the Lebombo bone), 'fives' (a wider
 * gap after every fifth notch), or 'marked' (a gap wherever the cutter chose
 * to start a new group, like the groups on the Ishango bone).
 */
import { Emitter } from '../../../core/emitter';
import type { Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';

export type Grouping = 'none' | 'fives' | 'marked';

export interface Notch {
  /** 0-based position in the row. */
  index: number;
  /** 0 just begun, 1 cut through to a clean notch. */
  depth: number;
  /** Strokes of the blade it has taken so far. */
  strokes: number;
  /** Who cut it (the bone does not know: this is for the Inside card and the tests). */
  by: string;
  startedAt: Time;
  cutAt: Time | null;
  /** Starts a new group (grouping 'marked'). */
  groupStart: boolean;
}

export interface BoneOptions {
  name?: string;
  /** Length of the bone, m (the Lebombo bone is about 8 cm, the Ishango bone about 10 cm). */
  length?: number;
  /** Notch spacing along the bone, m. */
  spacing?: number;
  grouping?: Grouping;
  /** Strokes of the blade that cut one notch clean. */
  strokesPerNotch?: number;
}

export class NotchedBone {
  readonly name: string;
  readonly length: number;
  readonly spacing: number;
  grouping: Grouping;
  strokesPerNotch: number;
  readonly notches: Notch[] = [];
  /** Fires whenever a notch deepens or a new one is begun. */
  readonly changed = new Emitter<void>();
  /** Fires when a notch is cut clean. */
  readonly cut = new Emitter<Notch>();
  /** Who holds it now. */
  heldBy = '';

  constructor(
    private readonly sim: Sim,
    o: BoneOptions = {},
  ) {
    this.name = o.name ?? 'bone';
    this.length = o.length ?? 0.1;
    this.spacing = o.spacing ?? 0.0026;
    this.grouping = o.grouping ?? 'fives';
    this.strokesPerNotch = Math.max(1, Math.round(o.strokesPerNotch ?? 14));
  }

  /** Notches cut clean: the count anyone can read off the bone. */
  get count(): number {
    let n = 0;
    for (const k of this.notches) if (k.cutAt !== null) n++;
    return n;
  }

  /** The notch being cut, if one is begun and not finished. */
  get cutting(): Notch | null {
    const last = this.notches[this.notches.length - 1];
    return last && last.cutAt === null ? last : null;
  }

  /** How many notches still fit along the bone. */
  get room(): number {
    const used = this.notches.length ? this.offsetOf(this.notches.length - 1) + this.spacing : 0;
    return Math.max(0, Math.floor((this.length * 0.84 - used) / this.spacing));
  }

  /** Begin a new notch (or carry on with the one under way). */
  begin(by: string, groupStart = false): Notch {
    const cur = this.cutting;
    if (cur) return cur;
    const n: Notch = { index: this.notches.length, depth: 0, strokes: 0, by, startedAt: this.sim.now, cutAt: null, groupStart: groupStart && this.notches.length > 0 };
    this.notches.push(n);
    this.changed.emit();
    return n;
  }

  /** One stroke of the blade in the notch under way. Returns the notch when it is cut clean. */
  stroke(): Notch | null {
    const n = this.cutting;
    if (!n) return null;
    n.strokes++;
    n.depth = Math.min(1, n.strokes / this.strokesPerNotch);
    if (n.depth >= 1) {
      n.cutAt = this.sim.now;
      this.changed.emit();
      this.cut.emit(n);
      return n;
    }
    this.changed.emit();
    return null;
  }

  /** Distance of notch i from the first notch, m, with the gaps between groups. */
  offsetOf(i: number): number {
    let x = 0;
    for (let k = 1; k <= i; k++) {
      x += this.spacing;
      if (this.breakBefore(k)) x += this.spacing * 1.4;
    }
    return x;
  }

  /** Whether notch i starts a new group (a wider gap before it). */
  breakBefore(i: number): boolean {
    if (i <= 0) return false;
    if (this.grouping === 'fives') return i % 5 === 0;
    if (this.grouping === 'marked') return !!this.notches[i]?.groupStart;
    return false;
  }

  /** The bone read as a person reads it: bars, grouped as cut ('||||| |||'). */
  read(): string {
    let s = '';
    this.notches.forEach((n, i) => {
      if (n.cutAt === null) return;
      if (this.breakBefore(i)) s += ' ';
      s += '|';
    });
    return s;
  }

  state(): Record<string, string | number | boolean> {
    const c = this.cutting;
    return {
      notches: this.count,
      'notch under way': c ? `${Math.round(c.depth * 100)}% deep (${c.strokes} of ${this.strokesPerNotch} strokes)` : 'none',
      grouping: this.grouping === 'fives' ? 'a gap after every five' : this.grouping === 'marked' ? 'in groups as cut' : 'one even row',
      'held by': this.heldBy || 'nobody',
      'what it says': this.count ? `${this.count}, of something` : 'nothing yet',
    };
  }

  dispose(): void {
    this.changed.clear();
    this.cut.clear();
  }
}
