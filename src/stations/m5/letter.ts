/**
 * A letter between two houses of trade: a clerk writes it out letter by letter at a
 * scribe's pace, folds and seals it, and a carrier takes it to the other
 * house (by sea from Pisa), setting out in the morning. Headless. Every step
 * is a person's.
 *
 *   write, encode  the writer: Latin letters; numbers in Roman numerals (v1) or the new figures (v2)
 *   send           the writer seals it and gives it to the ship's master
 *   carry, route   the carrier, by the way he knows (on foot, or by sea)
 *   hold           the carrier keeps it on the way
 *   deliver        the carrier hands it over
 *   decode         the partner's clerk reads it
 *   understand     the partner it is for
 */
import type { Courier } from '../../contracts/thread';
import type { CarrierMode } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { hours, minutes, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { writtenForm, writtenUnits } from '../../parts/abacus/roman';

export type LetterPhase = 'idle' | 'writing' | 'sealing' | 'waiting for morning' | 'on the road' | 'delivered';

export interface LetterOptions {
  /** Who writes it: 'Bede'. */
  writer: string;
  /** Where it goes from and to, and how far by road. */
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  /** Who reads it out at the far end, and who it is for. */
  reader: string;
  recipient: string;
  /** The writing pace, characters a minute. */
  charsPerMinute: number;
  /** Folding, sealing and handing it over, µs. */
  sealTime: Time;
  /** The hour of the day the carrier sets out (a ship sails in the morning). */
  setOutHour: number;
  /** Who carries it ('the master of a Pisan ship'), and how the way is chosen. */
  carrier: string;
  route: string;
  /** How numbers are written. */
  numerals: 'roman' | 'arabic';
}

export interface Journey {
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  departsAt: Time;
  arrivesAt: Time;
}

export class LetterRun {
  phase: LetterPhase = 'idle';
  /** What has been written into this letter (this visit). */
  written = '';
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  journey: Journey | null = null;
  deliveredAt: Time | null = null;
  /** Characters written so far in all. */
  chars = 0;
  /** Bumps on every pen stroke, for the view's hand. */
  strokes = 0;
  readonly changed = new Emitter<LetterPhase>();
  private timer: EventHandle | null = null;
  private budget = Infinity;
  private pen: WireTrack | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    readonly opts: LetterOptions,
  ) {}

  /** Follow the pen on the Wire lens. */
  attachPen(track: WireTrack): void {
    this.pen = track;
    track.push(0);
  }

  /** µs to write one character. */
  get charTime(): Time {
    return 60e6 / this.opts.charsPerMinute;
  }

  get busy(): boolean {
    return this.phase === 'writing' || this.phase === 'sealing';
  }

  /** Write out what is left of the message (up to `maxChars`), then send it. */
  write(maxChars = Infinity): void {
    if (this.busy || this.courier.allSent) return;
    if (this.phase === 'on the road' || this.phase === 'waiting for morning') return;
    this.written = '';
    this.budget = maxChars;
    this.startedAt = this.sim.now;
    this.finishedAt = null;
    this.journey = null;
    this.deliveredAt = null;
    this.setPhase('writing');
    this.timer = this.sim.after(this.charTime, () => this.stroke(), 'the pen');
  }

  stop(): void {
    this.sim.cancel(this.timer);
    this.timer = null;
    if (this.phase === 'writing') this.seal();
  }

  private setPhase(p: LetterPhase): void {
    this.phase = p;
    this.changed.emit(p);
  }

  private stroke(): void {
    this.timer = null;
    const ch = this.courier.peek();
    if (ch === null || this.budget <= 0) {
      this.seal();
      return;
    }
    const t0 = ch.trim() ? this.sim.now - this.charTime : this.sim.now;
    this.courier.advance(1);
    this.written += ch;
    this.budget--;
    this.chars++;
    this.strokes++;
    const shown = writtenForm(ch, this.opts.numerals) || ch;
    if (this.pen) {
      this.pen.push(1, t0);
      this.pen.push(0, this.sim.now);
      if (ch.trim()) this.pen.mark(t0, this.sim.now, shown, 0);
    }
    const c = this.courier;
    c.record('write', 'person', this.opts.writer, this.written);
    c.record('encode', 'person', this.opts.writer, writtenForm(this.written, this.opts.numerals));
    // a space costs no time: the pen moves on to the next word's first letter
    if (c.peek() !== null && this.budget > 0 && c.peek()!.trim() === '') {
      this.timer = this.sim.after(0, () => this.stroke(), 'a space between words');
      return;
    }
    if (c.peek() === null || this.budget <= 0) this.seal();
    else this.timer = this.sim.after(this.charTime, () => this.stroke(), 'the pen');
  }

  private seal(): void {
    if (this.phase !== 'writing') return;
    this.finishedAt = this.sim.now;
    if (!this.written) {
      this.setPhase('idle');
      return;
    }
    this.setPhase('sealing');
    this.sim.after(this.opts.sealTime, () => this.handOver(), 'the letter is sealed');
  }

  private handOver(): void {
    const c = this.courier;
    c.record('send', 'person', this.opts.writer, `the letter, folded and sealed, given to ${this.opts.carrier}`);
    // the carrier sets out in the morning: if it is past mid-morning, tomorrow
    const tod = this.sim.timeOfDay();
    let wait = 0;
    if (tod !== null) {
      const h = this.opts.setOutHour;
      if (tod > h + 2) wait = hours(24 - tod + h);
      else if (tod < h) wait = hours(h - tod);
    }
    const departsAt = this.sim.now + wait;
    const arrivesAt = departsAt + travelTime(this.opts.km, this.opts.by);
    this.journey = { from: this.opts.from, to: this.opts.to, km: this.opts.km, by: this.opts.by, departsAt, arrivesAt };
    this.setPhase(wait > 0 ? 'waiting for morning' : 'on the road');
    const text = this.written;
    this.sim.at(departsAt, () => {
      this.setPhase('on the road');
      c.record('carry', 'person', this.opts.carrier, `by ${this.opts.by === 'foot' ? 'foot' : this.opts.by}, ${this.opts.km} km from ${this.opts.from} to ${this.opts.to}`);
      c.record('route', 'person', this.opts.carrier, this.opts.route);
      c.record('hold', 'person', this.opts.carrier, 'the sealed letter, in his keeping on the way');
    }, 'the carrier sets out');
    this.sim.at(arrivesAt, () => this.arrive(text), `the carrier reaches ${this.opts.to}`);
  }

  private arrive(text: string): void {
    const c = this.courier;
    this.deliveredAt = this.sim.now;
    c.receive(text);
    c.record('deliver', 'person', this.opts.carrier, `the sealed letter, handed over at ${this.opts.to}`);
    c.record('decode', 'person', this.opts.reader, c.message?.received ?? text);
    if (c.allSent) c.record('understand', 'person', this.opts.recipient, c.message?.received ?? text);
    this.setPhase('delivered');
  }

  /** The units the hand writes (for the adapter). */
  static units(text: string, numerals: 'roman' | 'arabic') {
    return writtenUnits(text, numerals);
  }
}

/** A letter of a few lines takes a while: how long one of `chars` characters takes at a pace, µs. */
export function writingTime(chars: number, charsPerMinute: number): Time {
  return minutes(chars / charsPerMinute);
}
