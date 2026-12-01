/**
 * The message as a voice: the telephone's "code" is the spoken language, and
 * the line carries the sound itself. Words are timed by the telephone part's
 * speech plan (planWords: about four syllables a second, pauses after commas
 * and full stops), and each word reaches your friend's ear as it is said.
 *
 * Simplification: on this bench the voice is carried word by word, not as a
 * sampled wave (B1 shows the wave itself); a local line through the switch is
 * short and quiet, so every word is heard.
 */
import type { Courier, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { planWords } from '../../parts/telephone/speech';

/** Text into spoken words: one unit a word, keeping the space after it. Nothing is lost: the voice carries it all. */
export function encodeVoice(text: string): Unit[] {
  const { lead, words } = planWords(text);
  const units: Unit[] = [];
  if (lead) units.push({ char: lead, code: '(a breath)', kind: 'gap' });
  for (const w of words) units.push({ char: w.text + w.sep, code: w.text ? `“${w.text}”` : '(pause)', kind: 'char' });
  return units;
}

export function decodeVoice(units: Unit[]): string {
  return units.map((u) => u.char).join('');
}

export interface SpokenWordEvent {
  text: string;
  /** When the word began and ended, µs. */
  t0: Time;
  t1: Time;
}

/**
 * A person speaking into a telephone, word by word. `say` queues text; each
 * word fires `word` as it ends. `canHear()` says whether the far end can hear
 * now (the call is through and answered); words said when it cannot are lost.
 */
export class Speaker {
  readonly word = new Emitter<SpokenWordEvent & { heard: boolean; chars: number }>();
  readonly done = new Emitter<void>();
  /** The word being said now, or null. */
  current: string | null = null;
  /** Words said so far, and how long the talking took. */
  wordsSaid = 0;
  talkingSince: Time | null = null;
  private queue: { text: string; chars: number; dur: Time; pause: Time }[] = [];
  private handle: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    readonly who: string,
    private readonly canHear: () => boolean,
  ) {}

  get speaking(): boolean {
    return this.handle !== null || this.queue.length > 0;
  }

  /** Say some text (after anything already queued). The whitespace before the first word goes with it. */
  say(text: string): void {
    const { lead, words } = planWords(text);
    const leadChars = Array.from(lead).length;
    words.forEach((w, i) => {
      const chars = w.chars + (i === 0 ? leadChars : 0);
      this.queue.push({ text: (i === 0 ? lead : '') + w.text + w.sep, chars, dur: w.dur, pause: w.pause });
    });
    if (!words.length && leadChars) this.queue.push({ text: lead, chars: leadChars, dur: 0, pause: 0 });
    if (!this.handle) this.next();
  }

  /** Stop talking: what is queued is not said. */
  stop(): void {
    this.queue = [];
    this.sim.cancel(this.handle);
    this.handle = null;
    this.current = null;
  }

  private next(): void {
    const w = this.queue.shift();
    if (!w) {
      this.handle = null;
      this.current = null;
      this.done.emit();
      return;
    }
    const t0 = this.sim.now;
    this.talkingSince ??= t0;
    this.current = w.text.trim();
    this.handle = this.sim.after(
      w.dur,
      () => {
        const heard = this.canHear();
        if (w.text.trim()) this.wordsSaid++;
        this.word.emit({ text: w.text, t0, t1: this.sim.now, heard, chars: w.chars });
        this.current = null;
        this.handle = this.sim.after(w.pause, () => this.next(), `${this.who}: the next word`);
      },
      `${this.who}: “${w.text.trim()}”`,
    );
  }

  dispose(): void {
    this.stop();
    this.word.clear();
    this.done.clear();
  }
}

/** Move the shared message on as words are heard at the far end. */
export function carryWords(courier: Courier, speaker: Speaker, opts: { route: () => { who: string; form: string } }): () => void {
  let said = '';
  let heard = '';
  return speaker.word.on((w) => {
    courier.advance(w.chars);
    said += w.text;
    courier.record('send', 'person', `${speaker.who}, speaking into the mouthpiece`, said.trim());
    courier.record('encode', 'machine', 'your telephone’s carbon transmitter', 'your voice as a current that rises and falls with it');
    const r = opts.route();
    courier.record('route', 'machine', r.who, r.form);
    if (!w.heard) return;
    courier.receive(w.text);
    heard += w.text;
    courier.record('carry', 'machine', 'the line, through the switch’s wipers', 'a varying current');
    courier.record('decode', 'machine', 'your friend’s receiver', 'the current back into sound');
    courier.record('deliver', 'machine', 'your friend’s receiver', 'sound at the ear');
    courier.record('understand', 'person', 'your friend, by ear', heard.trim());
  });
}
