/**
 * The message as a voice (as at B1 and B3): words timed by the telephone
 * part's speech plan, each reaching your friend's ear as it is said, if the
 * call is through and answered. On this bench the voice is carried word by
 * word, not as a sampled wave.
 */
import type { Courier, Unit } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { planWords } from '../../parts/telephone/speech';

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

export interface Word {
  text: string;
  chars: number;
  t0: Time;
  t1: Time;
  heard: boolean;
}

/** A person speaking into a telephone, word by word. */
export class Speaker {
  readonly word = new Emitter<Word>();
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

  say(text: string): void {
    const { lead, words } = planWords(text);
    const leadChars = Array.from(lead).length;
    words.forEach((w, i) => this.queue.push({ text: (i === 0 ? lead : '') + w.text + w.sep, chars: w.chars + (i === 0 ? leadChars : 0), dur: w.dur, pause: w.pause }));
    if (!words.length && leadChars) this.queue.push({ text: lead, chars: leadChars, dur: 0, pause: 0 });
    if (!this.handle) this.next();
  }

  stop(): void {
    this.queue = [];
    this.sim.cancel(this.handle);
    this.handle = null;
  }

  private next(): void {
    const w = this.queue.shift();
    if (!w) {
      this.handle = null;
      return;
    }
    const t0 = this.sim.now;
    this.talkingSince ??= t0;
    this.handle = this.sim.after(
      w.dur,
      () => {
        if (w.text.trim()) this.wordsSaid++;
        this.word.emit({ text: w.text, chars: w.chars, t0, t1: this.sim.now, heard: this.canHear() });
        this.handle = this.sim.after(w.pause, () => this.next(), `${this.who}: the next word`);
      },
      `${this.who}: “${w.text.trim()}”`,
    );
  }

  dispose(): void {
    this.stop();
    this.word.clear();
  }
}

/** Move the shared message on as your words are heard at the far end (as at B1: the transmitter encodes, the receiver decodes). */
export function carryWords(courier: Courier, speaker: Speaker, route: () => { who: string; form: string }): () => void {
  let said = '';
  let heard = '';
  return speaker.word.on((w) => {
    courier.advance(w.chars);
    said += w.text;
    courier.record('send', 'person', 'you, speaking into the mouthpiece', said.trim());
    courier.record('encode', 'machine', 'your telephone’s carbon transmitter', 'your voice as a current that rises and falls with it');
    const r = route();
    courier.record('route', 'machine', r.who, r.form);
    if (!w.heard) return;
    courier.receive(w.text);
    heard += w.text;
    courier.record('carry', 'machine', 'your line, a crosspoint, a junctor, a crosspoint, your friend’s line', 'a varying current');
    courier.record('decode', 'machine', 'your friend’s receiver', 'the current back into sound');
    courier.record('deliver', 'machine', 'your friend’s receiver', 'sound at the ear');
    courier.record('understand', 'person', 'your friend, by ear', heard.trim());
  });
}
