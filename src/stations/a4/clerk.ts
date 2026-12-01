/**
 * The clerks at the Paris keyboards, headless. They are A4's "computing" on
 * the sending side: a person reads the telegram and turns each letter into a
 * chord of the five keys, in time with the cadence.
 *
 *  - TelegramForm: a clerk's telegram and his sense of where he is in it. He
 *    knows which chord comes next and which case (letters or figures) the far
 *    printer is in, so he puts in a blank where the case must change. When the
 *    brushes sweep his sector, the chord that went out either is the next one
 *    on the form (the form moves on) or is a slip (it still goes down the
 *    line, and prints).
 *  - AutoClerk: a trained clerk who keeps the cadence: he strikes each chord
 *    just before the beat, holds it through the beat (the latch then holds the
 *    keys while the brushes pass) and lifts his fingers. One letter a turn.
 *
 * A TextSource is either the shared message (through the courier) or a
 * LocalText (the other clerks' telegrams).
 */
import { BAUDOT, combinationOf, FiveUnitEncoder, type Case, type Unit } from '../../codes';
import type { Courier } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { CHORD_HOLD, CHORD_LEAD, unitsOf } from './common';
import type { BaudotKeyboard } from './keyboard';

export interface TextSource {
  remaining(): string;
  advance(n?: number): void;
  readonly allSent: boolean;
  /** Changes when it is a different telegram. */
  key(): string;
}

/** Someone else's telegram. */
export class LocalText implements TextSource {
  sent = 0;
  private readonly cs: string[];
  constructor(readonly text: string) {
    this.cs = Array.from(text);
  }
  remaining(): string {
    return this.cs.slice(this.sent).join('');
  }
  advance(n = 1): void {
    this.sent = Math.min(this.cs.length, this.sent + n);
  }
  get allSent(): boolean {
    return this.sent >= this.cs.length;
  }
  key(): string {
    return this.text;
  }
}

/** The shared message, as one more telegram on the pile. */
export class CourierText implements TextSource {
  constructor(private readonly courier: Courier) {}
  remaining(): string {
    return this.courier.remaining();
  }
  advance(n = 1): void {
    this.courier.advance(n);
  }
  get allSent(): boolean {
    return this.courier.allSent;
  }
  key(): string {
    return this.courier.message?.id ?? '';
  }
}

export interface Stroke {
  /** The chord, bit 0 = key I. */
  combination: number;
  /** Characters of the text this stroke finishes (0 for a blank put in only to change case). */
  src: number;
  /** The text it carries ('' for a shift). */
  text: string;
  kind: Unit['kind'];
}

/**
 * The chords for a text, with the printer starting in case `shift`. Characters
 * Baudot cannot send are dropped (the codes library says how), and counted in
 * the stroke after them (or the last one) so the form moves past them.
 */
export function planStrokes(text: string, shift: Case): { strokes: Stroke[]; skip: number } {
  const units = new FiveUnitEncoder(BAUDOT, { shift }).encode(text);
  const src = Array.from(text);
  const strokes: Stroke[] = [];
  let i = 0;
  for (const u of units) {
    const c = combinationOf(u);
    if (u.char === '') {
      strokes.push({ combination: c, src: 0, text: '', kind: u.kind });
      continue;
    }
    const tok = Array.from(u.char);
    let j = i;
    while (j < src.length && !matchAt(src, j, tok)) j++;
    if (j >= src.length) j = i; // not found (cannot happen): count nothing skipped
    strokes.push({ combination: c, src: j - i + tok.length, text: u.char, kind: u.kind });
    i = j + tok.length;
  }
  const rest = Math.max(0, src.length - i);
  if (rest && strokes.length) {
    const last = strokes[strokes.length - 1];
    strokes[strokes.length - 1] = { ...last, src: last.src + rest };
    return { strokes, skip: 0 };
  }
  return { strokes, skip: rest };
}

function matchAt(src: string[], j: number, tok: string[]): boolean {
  for (let k = 0; k < tok.length; k++) if (src[j + k] !== tok[k]) return false;
  return true;
}

export class TelegramForm {
  /** The case the far printer is in, as this clerk believes. */
  case: Case;
  /** The first chord of this telegram went out / the last one did (sweep times). */
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  slips = 0;
  strokesSent = 0;
  /** Unit strings of the chords sent for this telegram ('10000'), in order. */
  readonly codes: string[] = [];
  /** A stroke on the form went out. */
  readonly advanced = new Emitter<{ stroke: Stroke; t: Time }>();
  /** The whole telegram has gone out. */
  readonly finished = new Emitter<Time>();
  /** A new telegram was put in front of the clerk. */
  readonly reset = new Emitter<void>();

  private plan: Stroke[] = [];
  private next = 0;
  private expect: string | null = null;
  private telegram: string | null = null;

  constructor(
    private readonly sim: Sim,
    public source: TextSource,
    startCase: Case = 'letters',
  ) {
    this.case = startCase;
  }

  /** Put a different telegram in front of the clerk. */
  setSource(source: TextSource): void {
    this.source = source;
    this.expect = null;
  }

  get done(): boolean {
    this.sync();
    return this.source.allSent && this.next >= this.plan.length;
  }

  /** The chord to strike next, or null if the telegram is all sent. */
  peek(): Stroke | null {
    this.sync();
    return this.plan[this.next] ?? null;
  }

  /** The brushes have just swept the sector: this chord went out. */
  swept(combination: number): 'stroke' | 'slip' | 'nothing' {
    if (combination === 0) return 'nothing';
    const s = this.peek();
    const t = this.sim.now;
    const caseBefore = this.case;
    if (combination === BAUDOT.ltrs) this.case = 'letters';
    else if (combination === BAUDOT.figs) this.case = 'figures';
    if (s && s.combination === combination) {
      this.startedAt ??= t;
      this.next++;
      this.strokesSent++;
      this.codes.push(unitsOf(combination));
      if (s.src > 0) {
        this.source.advance(s.src);
        this.expect = this.expect !== null ? Array.from(this.expect).slice(s.src).join('') : null;
      }
      this.advanced.emit({ stroke: s, t });
      if (this.source.allSent && this.next >= this.plan.length && this.finishedAt === null) {
        this.finishedAt = t;
        this.finished.emit(t);
      }
      return 'stroke';
    }
    this.slips++;
    // a slip that changed the case spoils the rest of the plan: plan again from here
    if (this.case !== caseBefore) this.expect = null;
    return 'slip';
  }

  private sync(): void {
    const key = this.source.key();
    if (key !== this.telegram) {
      this.telegram = key;
      this.startedAt = null;
      this.finishedAt = null;
      this.slips = 0;
      this.strokesSent = 0;
      this.codes.length = 0;
      this.expect = null;
      this.reset.emit();
    }
    const rem = this.source.remaining();
    if (this.expect === rem) return;
    // a fresh telegram, or the text moved on somewhere else: plan the chords from here
    const p = planStrokes(rem, this.case);
    this.plan = p.strokes;
    this.next = 0;
    if (p.skip > 0) {
      // nothing Baudot can send: the clerk passes over it
      this.source.advance(p.skip);
    }
    this.expect = this.source.remaining();
    if (p.skip > 0 && this.source.allSent && this.finishedAt === null && this.startedAt !== null) {
      this.finishedAt = this.sim.now;
      this.finished.emit(this.sim.now);
    }
  }
}

/** A clerk who strikes every chord on the beat. */
export class AutoClerk {
  running = false;
  /** Characters of the text still to send in this carry. */
  private budget = Infinity;
  private pressAt: EventHandle | null = null;
  private liftAt: EventHandle | null = null;
  /** The fingers on the keys are this clerk's (not yours). */
  private pressed = false;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly sim: Sim,
    readonly keyboard: BaudotKeyboard,
    readonly form: TelegramForm,
    /** When the cadence next beats for this keyboard, after time t. */
    private readonly nextBeat: (after: Time) => Time,
    readonly who: string,
  ) {
    this.offs.push(
      form.advanced.on(({ stroke }) => {
        if (stroke.src > 0) this.budget -= stroke.src;
      }),
      keyboard.beat.on(() => this.onBeat()),
    );
  }

  /** Send the telegram (or `maxChars` more characters of it). */
  start(maxChars?: number): void {
    this.budget = maxChars ?? Infinity;
    this.running = true;
    this.schedulePress();
  }

  stop(): void {
    this.running = false;
    this.sim.cancel(this.pressAt);
    this.sim.cancel(this.liftAt);
    this.pressAt = this.liftAt = null;
    if (this.pressed) this.keyboard.lift();
    this.pressed = false;
  }

  dispose(): void {
    this.stop();
    for (const off of this.offs) off();
  }

  private wants(): boolean {
    if (!this.running) return false;
    if (this.budget <= 0 || !this.form.peek()) {
      this.running = false;
      return false;
    }
    return true;
  }

  private schedulePress(): void {
    this.sim.cancel(this.pressAt);
    this.pressAt = null;
    if (!this.wants()) return;
    const beat = this.nextBeat(this.sim.now + CHORD_LEAD + 1_000);
    this.pressAt = this.sim.at(
      beat - CHORD_LEAD,
      () => {
        this.pressAt = null;
        const s = this.form.peek();
        if (!this.wants() || !s) return;
        this.keyboard.press(s.combination);
        this.pressed = true;
      },
      `${this.who} strikes a chord`,
    );
  }

  private onBeat(): void {
    if (!this.pressed) return;
    // hold through the beat, then lift: the latch keeps the keys down while the brushes pass
    this.sim.cancel(this.liftAt);
    this.liftAt = this.sim.after(
      CHORD_HOLD,
      () => {
        this.liftAt = null;
        if (this.pressed) this.keyboard.lift();
        this.pressed = false;
        this.schedulePress();
      },
      `${this.who} lifts his fingers`,
    );
  }
}
