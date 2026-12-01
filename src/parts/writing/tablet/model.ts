/**
 * The clay tablet: a pillow of clay that takes a wedge while it is wet and
 * keeps it. Left in the air it stiffens (leather-hard), then dries hard; then
 * it takes no new signs, and the signs on it last for years. Fired in a kiln
 * it is baked: then it lasts for millennia. Headless.
 *
 * Signs go on in reading order (left to right, line by line); the tablet
 * remembers which word each sign belongs to, so it can be read back.
 */
import { decodeCuneiform, type CuneiformWord, type SignUse } from '../../../codes/cuneiform';
import type { Unit } from '../../../contracts/thread';
import { Emitter } from '../../../core/emitter';
import type { Sim } from '../../../core/sim';
import { days, hours, type Time } from '../../../core/time';

export type ClayState = 'wet' | 'leather-hard' | 'dry' | 'baked';

export interface TabletOptions {
  name?: string;
  /** Width, height and thickness, m. A small letter tablet is about 5 × 7 cm. */
  width?: number;
  height?: number;
  thickness?: number;
  /** How long after it is made the clay still takes a clean wedge (µs). */
  workable?: Time;
  /** How long until it is dry right through (µs). */
  driesIn?: Time;
}

export interface PressedSign extends SignUse {
  /** Which word of the text it belongs to (0-based). */
  word: number;
  /** Wedges pressed so far (it is finished when this reaches sign.wedges). */
  done: number;
  at: Time;
}

export class ClayTablet {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly workable: Time;
  readonly driesIn: Time;
  readonly madeAt: Time;
  bakedAt: Time | null = null;
  readonly signs: PressedSign[] = [];
  /** The words written, in order (for reading back and for the Inside card). */
  readonly words: CuneiformWord[] = [];
  readonly changed = new Emitter<void>();
  /** Kept moist under a damp cloth: the clock on drying stops while it is covered. */
  covered = false;
  private dryClock = 0;
  private lastTick: Time;

  constructor(
    private readonly sim: Sim,
    o: TabletOptions = {},
  ) {
    this.name = o.name ?? 'clay tablet';
    this.width = o.width ?? 0.052;
    this.height = o.height ?? 0.07;
    this.thickness = o.thickness ?? 0.02;
    this.workable = o.workable ?? hours(6);
    this.driesIn = o.driesIn ?? days(2);
    this.madeAt = sim.now;
    this.lastTick = sim.now;
  }

  /** How long it has been drying in the air (µs). */
  age(t: Time = this.sim.now): Time {
    return this.dryClock + (this.covered ? 0 : Math.max(0, t - this.lastTick));
  }

  /** Put a damp cloth over it (true) or take it off. */
  cover(on: boolean): void {
    this.dryClock = this.age();
    this.lastTick = this.sim.now;
    this.covered = on;
  }

  state(t: Time = this.sim.now): ClayState {
    if (this.bakedAt !== null && t >= this.bakedAt) return 'baked';
    const a = this.age(t);
    if (a < this.workable) return 'wet';
    if (a < this.driesIn) return 'leather-hard';
    return 'dry';
  }

  /** 0 fresh and wet, 1 dry right through. */
  dryness(t: Time = this.sim.now): number {
    if (this.state(t) === 'baked') return 1;
    return Math.min(1, this.age(t) / this.driesIn);
  }

  /** Whether a wedge pressed now would take. */
  get takesSigns(): boolean {
    return this.state() === 'wet';
  }

  /** Start a word: its signs will be pressed one wedge at a time. */
  beginWord(word: CuneiformWord): number {
    this.words.push(word);
    return this.words.length - 1;
  }

  /** Begin the next sign of a word. */
  beginSign(use: SignUse, word: number): PressedSign {
    const s: PressedSign = { ...use, word, done: 0, at: this.sim.now };
    this.signs.push(s);
    this.changed.emit();
    return s;
  }

  /** One wedge into the sign under way. False if the clay no longer takes it. */
  wedge(): boolean {
    const s = this.signs[this.signs.length - 1];
    if (!s || s.done >= s.sign.wedges || !this.takesSigns) return false;
    s.done++;
    this.changed.emit();
    return true;
  }

  /** Fire it in a kiln. */
  bake(): void {
    if (this.bakedAt === null) this.bakedAt = this.sim.now;
    this.changed.emit();
  }

  /** Finished signs, as units of the code (a gap between words). */
  units(): Unit[] {
    const out: Unit[] = [];
    let word = -1;
    for (const s of this.signs) {
      if (s.done < s.sign.wedges) continue;
      if (word !== -1 && s.word !== word) out.push({ char: '', code: ' ', kind: 'gap' });
      word = s.word;
      out.push({ char: '', code: s.value, kind: 'char' });
    }
    return out;
  }

  /** What a reader makes of the signs on it. */
  readBack(): string {
    return decodeCuneiform(this.units());
  }

  /** Transliteration line, as an Assyriologist would write it: '10 UDU UR5.RA'. */
  translit(): string {
    const parts: string[] = [];
    this.words.forEach((w, i) => {
      const done = this.signs.filter((s) => s.word === i && s.done >= s.sign.wedges);
      if (!done.length) return;
      if (done.length === w.signs.length) parts.push(w.translit);
      else parts.push(done.map((s) => s.value).join(w.kind === 'logogram' ? '.' : '-') + '…');
    });
    return parts.join(' ');
  }

  get wedgesPressed(): number {
    return this.signs.reduce((n, s) => n + s.done, 0);
  }

  inspect(): Record<string, string | number | boolean> {
    const st = this.state();
    return {
      clay: st === 'wet' ? 'wet: takes a wedge' : st === 'leather-hard' ? 'leather-hard: too stiff for new signs' : st === 'dry' ? 'dry: the signs are fixed' : 'baked hard',
      signs: this.signs.filter((s) => s.done >= s.sign.wedges).length,
      wedges: this.wedgesPressed,
      reads: this.readBack() || '(nothing yet)',
      size: `${Math.round(this.width * 100)} × ${Math.round(this.height * 100)} cm`,
    };
  }

  dispose(): void {
    this.changed.clear();
  }
}
