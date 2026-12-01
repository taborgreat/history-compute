/**
 * v2 · the computer at the slide rule (headless). The same product as at the
 * tables, on a 25 cm rule:
 *
 *   1. set the slide: the 1 of C over a on D (the right-hand 1 if the product runs off the end)
 *   2. move the cursor's hairline to b on C
 *   3. read D under the hairline, to a fraction of the smallest division
 *   4. place the decimal point by estimate
 *
 * Seconds instead of minutes, three or four figures instead of seven. You can
 * also take the slide and the cursor in your own hands (the view drags them).
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { normalize, SlideRule, type Reading } from '../../parts/slide-rule/model';
import { fmt } from './tables';

/** ASSUMED times for a practised hand (no period figure found). */
export const RULE_TIMES = {
  slide: sec(5),
  cursor: sec(4),
  read: sec(3),
  point: sec(4),
};

/** How exactly a hand sets the slide or the hairline on a mark: ASSUMED, a twentieth of a millimetre (one standard deviation). */
export const SETTING_SD = 0.00005;

export type RuleStepId = 'slide' | 'cursor' | 'read' | 'point';

export const RULE_STEPS: { id: RuleStepId; label: string; time: Time }[] = [
  { id: 'slide', label: 'set the 1 of C over a on D', time: RULE_TIMES.slide },
  { id: 'cursor', label: 'move the hairline to b on C', time: RULE_TIMES.cursor },
  { id: 'read', label: 'read D under the hairline', time: RULE_TIMES.read },
  { id: 'point', label: 'place the decimal point', time: RULE_TIMES.point },
];

export interface RuleJob {
  a: number;
  b: number;
  index: 'left' | 'right';
  done: number;
  reading: Reading | null;
  product: number | null;
  startedAt: Time;
  finishedAt: Time | null;
}

export class RuleComputer {
  readonly rule: SlideRule;
  job: RuleJob | null = null;
  doing = '';
  current: { step: RuleStepId; from: Time; to: Time } | null = null;
  readonly changed = new Emitter<void>();
  readonly finished = new Emitter<RuleJob>();
  /** Who moved the rule last: the computer, or you. */
  hand: 'computer' | 'you' = 'computer';
  private queued = 0;
  private slideTrack: WireTrack | null = null;
  private cursorTrack: WireTrack | null = null;

  constructor(
    readonly sim: Sim,
    private readonly paper: PaperRecorder | null,
    wire: WireRecorder | null,
    length = 0.25,
  ) {
    this.rule = new SlideRule(sim, { length });
    if (wire) {
      this.slideTrack = wire.track({ id: 'slide', label: 'Slide (mm)', kind: 'analog', unit: 'mm', min: -length * 1000, max: length * 1000 });
      this.cursorTrack = wire.track({ id: 'cursor', label: 'Cursor (mm)', kind: 'analog', unit: 'mm', min: 0, max: length * 1000 });
      this.slideTrack.push(0);
      this.cursorTrack.push(0);
    }
  }

  get busy(): boolean {
    return this.current !== null;
  }

  start(a: number, b: number): RuleJob {
    const na = normalize(a);
    const nb = normalize(b);
    const index = Math.log10(na.m) + Math.log10(nb.m) >= 1 ? 'right' : 'left';
    this.job = { a, b, index, done: 0, reading: null, product: null, startedAt: this.sim.now, finishedAt: null };
    this.queued = 0;
    this.changed.emit();
    return this.job;
  }

  next(): void {
    if (!this.job || this.job.done + this.queued >= RULE_STEPS.length) return;
    this.queued++;
    if (!this.current) this.run();
  }

  all(): void {
    if (!this.job) return;
    this.queued = RULE_STEPS.length - this.job.done - (this.current ? 1 : 0);
    if (!this.current) this.run();
  }

  /** You take the slide (offset in m). */
  moveSlide(offset: number): void {
    if (this.current) return;
    this.hand = 'you';
    const L = this.rule.length;
    this.rule.slide.set(Math.max(-L, Math.min(L, offset)));
    this.slideTrack?.push(Math.round(this.rule.slide.at() * 1e4) / 10);
    this.changed.emit();
  }

  /** You take the cursor (hairline position in m). */
  moveCursor(x: number): void {
    if (this.current) return;
    this.hand = 'you';
    this.rule.cursor.set(Math.max(0, Math.min(this.rule.length, x)));
    this.cursorTrack?.push(Math.round(this.rule.cursor.at() * 1e4) / 10);
    this.changed.emit();
  }

  /** What a person reads now on a scale under the hairline. */
  read(scale: 'A' | 'B' | 'C' | 'D' | 'CI' | 'K' | 'L'): Reading {
    return this.rule.read(scale);
  }

  private run(): void {
    const job = this.job;
    if (!job || this.queued <= 0 || job.done >= RULE_STEPS.length) return;
    this.queued--;
    this.hand = 'computer';
    const s = RULE_STEPS[job.done];
    const t0 = this.sim.now;
    this.current = { step: s.id, from: t0, to: t0 + s.time };
    this.doing = s.label;
    const r = this.rule;
    const na = normalize(job.a);
    const nb = normalize(job.b);
    if (s.id === 'slide') r.setSlide(r.indexOver(na.m, job.index) + this.sim.rng.normal(0, SETTING_SD), s.time * 0.8);
    if (s.id === 'cursor') r.setCursor(r.xOf('C', nb.m, r.slide.target) + this.sim.rng.normal(0, SETTING_SD), s.time * 0.8);
    this.changed.emit();
    this.sim.at(t0 + s.time, () => {
      job.done++;
      this.slideTrack?.push(Math.round(r.slide.at() * 1e4) / 10);
      this.cursorTrack?.push(Math.round(r.cursor.at() * 1e4) / 10);
      this.cursorTrack?.mark(t0, t0 + s.time, s.id, 1);
      if (s.id === 'read') job.reading = r.read('D');
      if (s.id === 'point' && job.reading) {
        const e = na.e + nb.e + (job.index === 'right' ? 1 : 0);
        job.product = Number((job.reading.value * 10 ** e).toPrecision(6));
        job.finishedAt = this.sim.now;
        this.finished.emit(job);
      }
      this.writeRow(job, s.id);
      this.current = null;
      this.doing = '';
      this.changed.emit();
      this.run();
    }, s.label);
  }

  private writeRow(job: RuleJob, id: RuleStepId): void {
    const r = this.rule;
    const na = normalize(job.a);
    const nb = normalize(job.b);
    const mm = (m: number) => `${(m * 1000).toFixed(1)} mm`;
    if (id === 'slide') this.paper?.row({ step: `${job.index} index of C over a`, scale: 'D', set: na.m.toFixed(4), at: mm(r.slide.at() + (job.index === 'right' ? r.length : 0)), reading: '' });
    if (id === 'cursor') this.paper?.row({ step: 'hairline to b', scale: 'C', set: nb.m.toFixed(4), at: mm(r.cursor.at()), reading: '' });
    if (id === 'read' && job.reading) this.paper?.row({ step: 'read under the hairline', scale: 'D', set: '', at: mm(r.cursor.at()), reading: job.reading.shown });
    if (id === 'point' && job.product !== null) this.paper?.row({ step: `point: 10^${na.e} × 10^${nb.e}${job.index === 'right' ? ' × 10' : ''}`, scale: '', set: '', at: '', reading: fmt(job.product) });
  }

  static paperColumns() {
    return [
      { key: 'step', label: 'Step', predict: false },
      { key: 'scale', label: 'Scale', predict: false },
      { key: 'set', label: 'Set to', predict: false },
      { key: 'at', label: 'Along the rule', hint: 'From the left 1 of D: 250 mm × log of the number', predict: false },
      { key: 'reading', label: 'Reading', hint: 'What a person reads: to a fifth of the smallest division' },
    ];
  }

  state(): Record<string, string | number> {
    const j = this.job;
    return {
      ...this.rule.state(),
      job: j ? `${fmt(j.a)} × ${fmt(j.b)}` : 'none',
      product: j?.product ? fmt(j.product) : '',
      'set by': this.hand,
    };
  }
}
