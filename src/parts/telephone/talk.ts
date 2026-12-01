/**
 * People talking on telephones, headless.
 *
 *  - Talker: a person speaking into a mouthpiece, word by word (speech.ts gives
 *    each word its length and its voice-like wave). The station's model asks
 *    for the sound pressure at every sample (`pressure(n)`) while it computes
 *    the line, adds what each listener's receiver got during each word
 *    (`voicing(n)?.heard`), then, after each block, takes the finished words
 *    (`finished()`), judges them, and hands them back (`deliver`), which calls
 *    the utterance's `onWord` and, after its last word, `onDone`.
 *  - SoundFifo: sound arriving at a mouthpiece from outside the model (a
 *    microphone), consumed one sample at a time as the model's clock runs.
 *  - SoundRing: what came out of an earpiece, for the view to play.
 *
 * Time: samples are numbered from t = 0 at VOICE_RATE (sample n is at
 * n × 125 µs), so a talker, a block of line samples and the sim clock agree
 * exactly.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { SAMPLE_US, VOICE_RATE } from './dsp';
import { planWords, renderWord, SYLLABLES_PER_SECOND, type SpokenWord, type Voice } from './speech';

/** The sample number at sim time t (the sample at or before it). */
export function sampleAt(t: Time): number {
  return Math.floor(t / SAMPLE_US + 1e-9);
}

/** Sim time of sample n, µs. */
export function timeOfSample(n: number): Time {
  return n * SAMPLE_US;
}

/** What one listener's receiver got during one word: sums of squared currents (A²) over its samples. */
export interface Heard {
  voice: number;
  noise: number;
  n: number;
}

export interface Utterance {
  readonly text: string;
  /** Whitespace before the first word (it moves the message on as soon as speaking starts). */
  readonly lead: string;
  readonly words: SpokenWord[];
  /** What it is, for the station ('message', 'hello', 'number'). */
  readonly tag: string;
  /** What it means, for a listener who catches it (a number asked for). */
  readonly meaning?: unknown;
  startedAt: Time | null;
  finishedAt: Time | null;
  cancelled: boolean;
  onStart?(u: Utterance): void;
  onWord?(e: WordEvent): void;
  onDone?(u: Utterance): void;
}

export interface WordEvent {
  readonly word: SpokenWord;
  readonly utterance: Utterance;
  /** Its index in utterance.words. */
  readonly index: number;
  /** 0 the first time; 1, 2 when said again because the listener asked. */
  readonly repeat: number;
  /** Absolute samples [s0, s1) of the voiced word. */
  readonly s0: number;
  readonly s1: number;
  readonly talker: Talker;
  /** Filled by the station: per listener id, what their receiver got. */
  readonly heard: Map<string, Heard>;
  /** Set by the station when it judges the word. */
  wentOut?: boolean;
  caught?: Map<string, boolean>;
}

export interface SayOptions {
  tag?: string;
  meaning?: unknown;
  /** Wait this long before starting (after anything already queued), µs. */
  delay?: Time;
  onStart?(u: Utterance): void;
  onWord?(e: WordEvent): void;
  onDone?(u: Utterance): void;
}

interface Queued {
  u: Utterance;
  index: number;
  repeat: number;
}

export class Talker {
  /** Every word after the station has judged it. */
  readonly said = new Emitter<WordEvent>();
  /** Syllables a second. */
  rate: number;
  private queue: Queued[] = [];
  private current: { ev: WordEvent; samples: Float32Array } | null = null;
  private nextStart = 0;
  private done: WordEvent[] = [];
  private seq = 0;
  /** Words voiced so far (for the Paper lens and missions). */
  wordsSaid = 0;

  constructor(
    readonly sim: Sim,
    /** Who is speaking ('you', 'your friend'). */
    readonly who: string,
    public voice: Voice,
    opts: { rate?: number } = {},
  ) {
    this.rate = opts.rate ?? SYLLABLES_PER_SECOND;
  }

  /** Queue something to say. Words start when the model's clock reaches them. */
  say(text: string, opts: SayOptions = {}): Utterance {
    const { lead, words } = planWords(text, this.rate);
    const u: Utterance = {
      text,
      lead,
      words,
      tag: opts.tag ?? '',
      meaning: opts.meaning,
      startedAt: null,
      finishedAt: null,
      cancelled: false,
      onStart: opts.onStart,
      onWord: opts.onWord,
      onDone: opts.onDone,
    };
    const now = sampleAt(this.sim.now);
    const delay = Math.round((opts.delay ?? 0) / SAMPLE_US);
    if (!this.busy) this.nextStart = Math.max(this.nextStart, now) + delay;
    else this.nextStart += delay;
    for (let i = 0; i < words.length; i++) this.queue.push({ u, index: i, repeat: 0 });
    if (!words.length) {
      this.sim.after(0, () => {
        u.startedAt = u.finishedAt = this.sim.now;
        u.onStart?.(u);
        u.onDone?.(u);
      });
    }
    return u;
  }

  /** Say a word again next, after `gap` µs (the listener asked "What was that?"). */
  repeat(ev: WordEvent, gap: Time): void {
    if (ev.utterance.cancelled) return;
    this.queue.unshift({ u: ev.utterance, index: ev.index, repeat: ev.repeat + 1 });
    this.nextStart = Math.max(this.nextStart, sampleAt(this.sim.now)) + Math.round(gap / SAMPLE_US);
  }

  /** Stop talking: drop everything queued (the current word is cut off). */
  stop(): void {
    const all = new Set<Utterance>(this.queue.map((q) => q.u));
    if (this.current) all.add(this.current.ev.utterance);
    for (const u of all) u.cancelled = true;
    this.queue = [];
    this.current = null;
    this.done = [];
  }

  /** Something is said, queued, or waiting to be judged. */
  get busy(): boolean {
    return !!this.current || this.done.length > 0 || this.queue.some((q) => !q.u.cancelled);
  }

  /** The utterance being said now (or next), if any. */
  get saying(): Utterance | null {
    return this.current?.ev.utterance ?? this.queue.find((q) => !q.u.cancelled)?.u ?? null;
  }

  /** Sound pressure at the mouthpiece at absolute sample n, Pa. Call with n increasing. */
  pressure(n: number): number {
    if (this.current && n >= this.current.ev.s1) this.finishCurrent();
    if (!this.current) this.startNext(n);
    const c = this.current;
    if (!c || n < c.ev.s0) return 0;
    return c.samples[n - c.ev.s0] ?? 0;
  }

  /** The word being voiced at sample n (after pressure(n)), or null. */
  voicing(n: number): WordEvent | null {
    const c = this.current;
    return c && n >= c.ev.s0 && n < c.ev.s1 ? c.ev : null;
  }

  /** Words that have ended since the last call, in order, for the station to judge. */
  finished(): WordEvent[] {
    const d = this.done;
    this.done = [];
    return d;
  }

  /** Hand back a judged word: its utterance hears of it, and finishes after its last word. */
  deliver(ev: WordEvent): void {
    const u = ev.utterance;
    if (u.cancelled) return;
    u.onWord?.(ev);
    this.said.emit(ev);
    const more = this.queue.some((q) => q.u === u) || this.current?.ev.utterance === u;
    if (!more && u.finishedAt === null) {
      u.finishedAt = timeOfSample(ev.s1);
      u.onDone?.(u);
    }
  }

  dispose(): void {
    this.stop();
    this.said.clear();
  }

  private startNext(n: number): void {
    while (!this.current && this.queue.length && n >= this.nextStart) {
      const q = this.queue.shift()!;
      if (q.u.cancelled) continue;
      const w = q.u.words[q.index];
      const s0 = Math.max(n, this.nextStart);
      // where the word sits in its sentence, for the pitch
      let first = q.index;
      while (first > 0 && !/[.!?]$/.test(q.u.words[first - 1].text)) first--;
      let last = q.index;
      while (last < q.u.words.length - 1 && !/[.!?]$/.test(q.u.words[last].text)) last++;
      const contour = w.question ? 'rise' : q.index === last && /[.!]$/.test(w.text) ? 'fall' : 'level';
      const samples = renderWord(w.text, this.voice, {
        dur: w.dur,
        contour,
        seed: this.seq++ * 7919,
        sentencePos: last > first ? (q.index - first) / (last - first) : 0,
      });
      const ev: WordEvent = { word: w, utterance: q.u, index: q.index, repeat: q.repeat, s0, s1: s0 + samples.length, talker: this, heard: new Map() };
      if (q.u.startedAt === null) {
        q.u.startedAt = timeOfSample(s0);
        q.u.onStart?.(q.u);
      }
      this.current = { ev, samples };
      if (w.syllables > 0) this.wordsSaid++;
      if (samples.length === 0) this.finishCurrent();
    }
  }

  private finishCurrent(): void {
    const ev = this.current!.ev;
    this.current = null;
    this.nextStart = ev.s1 + Math.round(ev.word.pause / SAMPLE_US);
    this.done.push(ev);
  }
}

/** Add one sample's currents to what a listener got during a word. */
export function addHeard(ev: WordEvent, listener: string, voice: number, noise: number): void {
  let h = ev.heard.get(listener);
  if (!h) ev.heard.set(listener, (h = { voice: 0, noise: 0, n: 0 }));
  h.voice += voice * voice;
  h.noise += noise * noise;
  h.n++;
}

/** Sound arriving at a mouthpiece from outside the model (a microphone), at VOICE_RATE. */
export class SoundFifo {
  private buf: Float32Array;
  private head = 0;
  private size = 0;
  /** Samples dropped because the buffer was full. */
  dropped = 0;

  /** @param seconds the most it holds (older sound waits; newer is dropped when full) */
  constructor(seconds = 3) {
    this.buf = new Float32Array(Math.round(seconds * VOICE_RATE));
  }

  get length(): number {
    return this.size;
  }

  push(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      if (this.size >= this.buf.length) {
        this.dropped += samples.length - i;
        return;
      }
      this.buf[(this.head + this.size) % this.buf.length] = samples[i];
      this.size++;
    }
  }

  /** The next sample, or 0 when nothing is waiting. */
  next(): number {
    if (!this.size) return 0;
    const v = this.buf[this.head];
    this.head = (this.head + 1) % this.buf.length;
    this.size--;
    return v;
  }

  clear(): void {
    this.head = this.size = 0;
  }
}

/** What came out of an earpiece, kept for a while so the view can play it. */
export class SoundRing {
  private buf: Float32Array;
  /** Samples written so far (the next sample's number). */
  written = 0;

  constructor(seconds = 2) {
    this.buf = new Float32Array(Math.round(seconds * VOICE_RATE));
  }

  write(v: number): void {
    this.buf[this.written % this.buf.length] = v;
    this.written++;
  }

  /** Samples from number `from` up to now (at most the ring's length), and where to read next. */
  read(from: number): { samples: Float32Array; next: number } {
    const start = Math.max(from, this.written - this.buf.length);
    const n = Math.max(0, this.written - start);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.buf[(start + i) % this.buf.length];
    return { samples: out, next: this.written };
  }
}
