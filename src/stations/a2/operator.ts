/**
 * The people at the two ends of a Morse circuit, headless. They are the
 * "computing" of the telegraph (spec: "the operator's ear and hands").
 *
 *  - Sender: the sending operator's own sense of what he has keyed. He hears
 *    his key (the codes library's ear, MorseKeyDecoder) and moves along the
 *    telegram form a letter at a time. A letter keyed that is not the next one
 *    on the form is a slip: it still goes down the wire, but the form doesn't
 *    move on.
 *  - AutoOperator: an operator who keys a text at a set speed with exact Morse
 *    timing (morseTiming), pressing the same key a person presses.
 *  - Clerk: the receiving operator. He hears the instrument (the sounder's click
 *    and clack, or reads the register's strip), decodes with the same tolerant
 *    ear at the set speed, and writes each letter down a moment later.
 *
 * Nothing here knows about the shared message: a TextSource is either the
 * courier (the message) or a LocalText (other people's traffic in v3).
 */
import {
  MorseKeyDecoder,
  formatMorse,
  encodeMorse,
  morseCodeFor,
  morseTiming,
  morseUnitUs,
  defaultTiming,
  isSpace,
  type KeyStep,
  type MorseInterval,
  type MorseVariant,
} from '../../codes';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import type { KeyHand, KeyStroke } from '../../parts/key/model';

/** The courier satisfies this; so does a LocalText. */
export interface TextSource {
  peek(): string | null;
  advance(n?: number): void;
  remaining(): string;
  readonly allSent: boolean;
}

/** Someone else's telegram (the other sides of the quadruplex). */
export class LocalText implements TextSource {
  sent = 0;
  private readonly cs: string[];
  constructor(readonly text: string) {
    this.cs = Array.from(text);
  }
  peek(): string | null {
    return this.sent < this.cs.length ? this.cs[this.sent] : null;
  }
  advance(n = 1): void {
    this.sent = Math.min(this.cs.length, this.sent + n);
  }
  remaining(): string {
    return this.cs.slice(this.sent).join('');
  }
  get allSent(): boolean {
    return this.sent >= this.cs.length;
  }
}

export interface MorseSettings {
  wpm: number;
  variant: MorseVariant;
}

/** Can this character go by Morse in this variant? (Whitespace goes as a word space.) */
export function transmittable(ch: string, variant: MorseVariant): boolean {
  return isSpace(ch) || morseCodeFor(ch, variant) !== null;
}

const ELEMENT: Partial<Record<MorseInterval, string>> = { dot: '·', dash: '–', 'long-dash': '—', 'zero-dash': '⸻' };

/** One finished letter as an ear heard it. */
export interface HeardLetter {
  ch: string;
  /** Start of its first mark and end of its last, µs. */
  t0: Time;
  t1: Time;
  /** Its elements as heard ('.-'). */
  code: string;
  /** A word space came before it. */
  afterSpace: boolean;
}

/**
 * An ear on a stream of marks and gaps: feeds a MorseKeyDecoder as the marks
 * come and go, finishes letters and words on silence, and labels the Wire lens.
 * Used by both the Sender (his own key) and the Clerk (the far instrument).
 */
export class Ear {
  decoder: MorseKeyDecoder;
  readonly letter = new Emitter<HeardLetter>();
  readonly word = new Emitter<{ t0: Time; t1: Time; text: string }>();
  /** When it started listening (the start of the visit). */
  readonly since: Time;
  /** Last mark's end (or the start of listening). */
  lastUp: Time;
  private downAt: Time | null = null;
  private timers: EventHandle[] = [];
  private marks: { t0: Time; t1: Time }[] = [];
  private labelled = 0;
  private letterT0: Time | null = null;
  private wordT0: Time | null = null;
  private wordText = '';
  private spaceBefore = false;
  private firstMark = true;
  /** Set by the owner: should a long silence before the first mark count as a word space? */
  hasPrior: () => boolean = () => false;

  constructor(
    private readonly sim: Sim,
    private settings: MorseSettings,
    private readonly track: WireTrack | null,
    private readonly colors: { element?: string; letter?: string } = {},
  ) {
    this.decoder = new MorseKeyDecoder({ wpm: settings.wpm, variant: settings.variant });
    this.since = sim.now;
    this.lastUp = sim.now;
  }

  /** Change the expected speed or code (takes effect from the next letter). */
  retune(s: MorseSettings): void {
    if (s.wpm === this.settings.wpm && s.variant === this.settings.variant) return;
    this.settings = s;
    this.flushAll();
    this.decoder = new MorseKeyDecoder({ wpm: s.wpm, variant: s.variant });
    this.labelled = 0;
    this.marks = [];
  }

  get wpm(): number {
    return this.decoder.wpm;
  }

  /** The letter being heard now, as elements ('.-'), '' between letters. */
  get pending(): string {
    return this.decoder.pending;
  }

  /** A mark began (key down, armature down). */
  down(t: Time = this.sim.now): void {
    if (this.downAt !== null) return;
    this.cancelTimers();
    const gap = t - this.lastUp;
    if (this.firstMark) {
      this.firstMark = false;
      // the silence before the very first mark: a word space if something was written before it
      if (gap >= this.decoder.flushDelays.wordUs && this.hasPrior()) this.spaceBefore = true;
    } else if (gap > 0) this.take(this.decoder.push(false, gap), t);
    this.downAt = t;
    if (this.letterT0 === null) this.letterT0 = t;
    if (this.wordT0 === null) this.wordT0 = t;
  }

  /** The mark ended. */
  up(t: Time = this.sim.now): void {
    if (this.downAt === null) return;
    const t0 = this.downAt;
    this.downAt = null;
    this.lastUp = t;
    this.marks.push({ t0, t1: t });
    this.take(this.decoder.push(true, t - t0), t);
    this.armTimers(t);
  }

  /** Finish anything in progress now (end of input). */
  flushAll(): void {
    this.cancelTimers();
    this.take(this.decoder.flush(), this.sim.now);
  }

  dispose(): void {
    this.cancelTimers();
    this.letter.clear();
    this.word.clear();
  }

  private armTimers(upAt: Time): void {
    const d = this.decoder.flushDelays;
    const tLetter = upAt + d.letterUs + 1;
    this.timers.push(
      this.sim.at(
        tLetter,
        () => {
          this.take(this.decoder.idle(this.sim.now - upAt), upAt);
          // the word boundary, judged at the speed the finished letter taught
          const tWord = upAt + this.decoder.flushDelays.wordUs + 1;
          this.timers.push(this.sim.at(tWord, () => this.take(this.decoder.idle(this.sim.now - upAt), upAt), 'ear: end of word'));
        },
        'ear: end of letter',
      ),
    );
  }

  private cancelTimers(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
  }

  /** Decoder output: letters and word spaces. `tEnd` is the end of the last mark. */
  private take(out: string, _t: Time): void {
    if (!out) return;
    for (const ch of out) {
      if (ch === ' ') {
        if (this.wordT0 !== null && this.wordText) {
          this.track?.mark(this.wordT0, this.lastUp, this.wordText, 2);
          this.word.emit({ t0: this.wordT0, t1: this.lastUp, text: this.wordText });
        }
        this.wordT0 = null;
        this.wordText = '';
        this.spaceBefore = true;
        continue;
      }
      // label the finished letter's elements on the Wire lens (labels are final once a letter ends);
      // one call can finish two letters (a spaced-letter run split in two), so take only this letter's marks
      const heard = this.decoder.heard;
      const known = morseCodeFor(ch, this.settings.variant);
      const need = known ? Array.from(known).filter((c) => c !== ' ').length : Infinity;
      let code = '';
      let first: Time | null = null;
      let last: Time | null = null;
      let got = 0;
      let i = this.labelled;
      for (; i < heard.length && got < need; i++) {
        const h = heard[i];
        if (!h.down) continue;
        const m = this.marks.shift();
        if (!m) break;
        got++;
        first ??= m.t0;
        last = m.t1;
        code += h.as === 'dot' ? '.' : h.as === 'dash' ? '-' : h.as === 'long-dash' ? '⸺' : '⸻';
        this.track?.mark(m.t0, m.t1, ELEMENT[h.as] ?? '?', 0, this.colors.element);
      }
      this.labelled = i;
      const t0 = first ?? this.letterT0 ?? this.lastUp;
      const t1 = last ?? this.lastUp;
      this.track?.mark(t0, t1, ch, 1, this.colors.letter);
      this.wordText += ch;
      this.letter.emit({ ch, t0, t1, code, afterSpace: this.spaceBefore });
      this.spaceBefore = false;
      this.letterT0 = null;
    }
  }
}

/**
 * The sending operator. Watches his own key, and moves the telegram form
 * along: a letter keyed that is the next letter of the text advances the
 * source; a word space advances past a space; anything else is a slip.
 */
export class Sender {
  readonly ear: Ear;
  /** Characters of the text sent so far at this visit (for the 'encode' record). */
  sentText = '';
  /** The first letter of the text keyed at this visit started here (null: not yet). */
  startedAt: Time | null = null;
  /** When the last character went out (null: not yet). */
  finishedAt: Time | null = null;
  /** Letters keyed that weren't the next on the form. */
  slips = 0;
  /** Each letter keyed: ok = it was the next on the form. */
  readonly keyed = new Emitter<HeardLetter & { ok: boolean }>();
  /** The text moved forward by these characters. */
  readonly advanced = new Emitter<string>();
  private offs: (() => void)[] = [];

  constructor(
    sim: Sim,
    key: { pressed: Emitter<KeyStroke>; released: Emitter<KeyStroke> },
    readonly source: TextSource,
    private settings: MorseSettings,
    track: WireTrack | null,
  ) {
    this.ear = new Ear(sim, settings, track, { letter: '#ffb347' });
    this.offs.push(
      key.pressed.on((s) => this.ear.down(s.t)),
      key.released.on(() => this.ear.up(sim.now)),
    );
    this.ear.letter.on((l) => this.onLetter(l));
    this.ear.word.on(() => this.onWordSpace());
  }

  retune(s: MorseSettings): void {
    this.settings = s;
    this.ear.retune(s);
  }

  get variant(): MorseVariant {
    return this.settings.variant;
  }

  /** The keyed Morse of what has gone out at this visit. */
  get form(): string {
    return formatMorse(encodeMorse(this.sentText, { variant: this.settings.variant }), this.settings.variant);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.ear.dispose();
    this.keyed.clear();
    this.advanced.clear();
  }

  private onLetter(l: HeardLetter): void {
    const v = this.settings.variant;
    const rest = Array.from(this.source.remaining());
    let i = 0;
    while (i < rest.length && (isSpace(rest[i]) || !transmittable(rest[i], v))) i++;
    const ok = i < rest.length && morseCodeFor(rest[i], v) === morseCodeFor(l.ch, v);
    if (ok) {
      if (this.startedAt === null) this.startedAt = l.t0;
      this.move(rest.slice(0, i + 1).join(''), l.t1);
      this.skipTail();
    } else this.slips++;
    this.keyed.emit({ ...l, ok });
  }

  private onWordSpace(): void {
    if (this.startedAt === null) return;
    const rest = Array.from(this.source.remaining());
    let i = 0;
    while (i < rest.length && isSpace(rest[i])) i++;
    if (i > 0) this.move(rest.slice(0, i).join(''), this.ear.lastUp);
    this.skipTail();
  }

  /** If nothing left can be keyed (only spaces or signs the code lacks), it has all gone. */
  private skipTail(): void {
    const rest = Array.from(this.source.remaining());
    if (rest.length && rest.every((c) => isSpace(c) || !transmittable(c, this.settings.variant))) this.move(rest.join(''), this.ear.lastUp);
  }

  /** Move the form on; the moment the last character goes, the telegram is finished (at tEnd, the end of its last mark). */
  private move(chars: string, tEnd: Time): void {
    if (!chars) return;
    this.source.advance(Array.from(chars).length);
    this.sentText += chars;
    if (this.source.allSent && this.finishedAt === null) this.finishedAt = tEnd;
    this.advanced.emit(chars);
  }
}

/**
 * An operator who keys a text at a set speed with exact Morse timing, through
 * the real key. One event pending at a time, so it can be stopped at once.
 */
export class AutoOperator {
  running = false;
  readonly done = new Emitter<void>();
  private steps: KeyStep[] = [];
  private i = 0;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly key: { press(down: boolean, by?: KeyHand): void; readonly isDown: boolean },
    private settings: MorseSettings,
    readonly name = 'the auto-operator',
  ) {}

  retune(s: MorseSettings): void {
    this.settings = s;
  }

  /** One dot at the set speed, µs. */
  get unitUs(): number {
    return morseUnitUs(this.settings.wpm, this.settings.variant);
  }

  /** The word space at the set speed, µs. */
  get wordGapUs(): number {
    return defaultTiming(this.settings.variant).wordGap * this.unitUs;
  }

  /** Key `text` after `lead` µs of silence. */
  send(text: string, lead: Time): void {
    this.stop();
    this.steps = morseTiming(text, this.settings.wpm, this.settings.variant);
    this.i = 0;
    if (!this.steps.length) return;
    this.running = true;
    this.pending = this.sim.after(lead, () => this.next(), `${this.name} starts keying`);
  }

  stop(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    if (this.running && this.key.isDown) this.key.press(false, 'auto');
    this.running = false;
  }

  private next(): void {
    this.pending = null;
    if (this.i >= this.steps.length) {
      if (this.key.isDown) this.key.press(false, 'auto');
      this.running = false;
      this.done.emit();
      return;
    }
    const s = this.steps[this.i++];
    this.key.press(s.down, 'auto');
    this.pending = this.sim.after(s.us, () => this.next(), s.down ? `${this.name}: ${s.what} (${s.char ?? ''})` : `${this.name}: ${s.what}`);
  }
}

/**
 * The receiving clerk: listens to an instrument (or reads a strip), decodes at
 * the set speed, and writes each letter down `lag` after hearing it.
 */
export class Clerk {
  readonly ear: Ear;
  /** Everything he has written, including line chatter. */
  copy = '';
  /** Fires as each letter is written (with a leading space if a word ended before it). */
  readonly wrote = new Emitter<{ text: string; t0: Time; t1: Time }>();
  /** Letters heard but not yet written. */
  queued = 0;
  /** Last time the instrument moved. */
  lastHeard: Time;
  private offs: (() => void)[] = [];

  constructor(
    sim: Sim,
    settings: MorseSettings,
    track: WireTrack | null,
    /** How long after a letter is over it is written down, µs (the pencil; or the strip reaching his eye). */
    private lag: Time,
    readonly who = 'the clerk',
  ) {
    this.ear = new Ear(sim, settings, track, { letter: '#7ee081' });
    this.lastHeard = sim.now;
    this.ear.letter.on((l) => {
      const text = (l.afterSpace ? ' ' : '') + l.ch;
      this.queued++;
      sim.after(this.lag, () => {
        this.queued--;
        this.copy += text;
        this.wrote.emit({ text, t0: l.t0, t1: l.t1 });
      }, `${who} writes ${l.ch}`);
    });
  }

  /** Listen to an instrument: true when its armature comes down (click), false when it goes back (clack). */
  listen(signal: { on(fn: (c: { value: boolean; t: Time }) => void): () => void }): void {
    this.offs.push(
      signal.on((c) => {
        this.lastHeard = c.t;
        if (c.value) this.ear.down(c.t);
        else this.ear.up(c.t);
      }),
    );
  }

  /** Stop listening (the instrument is being replaced). */
  unlisten(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  retune(s: MorseSettings, lag?: Time): void {
    this.ear.retune(s);
    if (lag !== undefined) this.lag = lag;
  }

  dispose(): void {
    this.unlisten();
    this.ear.dispose();
    this.wrote.clear();
  }
}
