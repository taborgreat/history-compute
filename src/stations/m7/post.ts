/**
 * The letter: how the message moved from the 1600s to the 1790s. A person
 * writes it out in ink, folds and seals it, and a boy carries it across town;
 * at the far end someone breaks the seal and reads it. Every step is a person.
 * The answer a computer works out at the tables goes back the same way.
 *
 * Headless: times on the sim (travelTime from core/carry.ts for the walk),
 * the trail through the courier, the letters on the Wire lens.
 */
import type { Courier } from '../../contracts/thread';
import type { CarrierMode } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { SequenceTrack, WireRecorder } from '../../core/wire';

export interface PostPlaces {
  /** Where the bench is. */
  here: string;
  /** Where the letter goes. */
  there: string;
  km: number;
  by: CarrierMode;
}

export interface PostPeople {
  /** Who writes and reads at the bench. */
  you: string;
  /** Who writes and reads at the far end. */
  friend: string;
  /** Who carries. */
  carrier: string;
}

/** Paces. ASSUMED (no period figure found): a careful hand with a quill, and reading a handwritten letter. */
export const PACE = {
  /** Characters a second, writing a letter out in ink (about 18 words a minute). */
  write: 1.5,
  /** Folding, addressing and sealing with wax. */
  seal: sec(60),
  /** Handing it over at the door and breaking the seal. */
  open: sec(20),
  /** Characters a second, reading a handwritten letter (about 150 words a minute). */
  read: 12,
};

export interface Letter {
  id: number;
  dir: 'out' | 'in';
  /** As written on the page (in this station's code). */
  written: string;
  /** The plain text it carries. */
  plain: string;
  chars: number;
  writer: string;
  reader: string;
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  /** Writing here (out only). */
  writeFrom: Time | null;
  writeTo: Time | null;
  departsAt: Time;
  arrivesAt: Time;
  readAt: Time;
}

export type LetterPhase = 'writing' | 'sealing' | 'on the way' | 'at the door' | 'read';

export class Post {
  readonly letters: Letter[] = [];
  /** A letter was planned (the view shows its journey). */
  readonly planned = new Emitter<Letter>();
  /** A letter was read at its far end. */
  readonly read = new Emitter<Letter>();
  places: PostPlaces;
  people: PostPeople;
  private seq: SequenceTrack | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    places: PostPlaces,
    people: PostPeople,
    /** How the text looks written in this station's code (Leibniz's binary numerals in v3). */
    private readonly writeAs: (text: string) => string = (t) => t,
  ) {
    this.places = { ...places };
    this.people = { ...people };
  }

  /** Show the letters on the Wire lens. */
  bindWire(wire: WireRecorder): void {
    this.seq = wire.sequence({ id: 'letters', label: 'Letters', lanes: [this.places.here, this.places.there] });
  }

  get last(): Letter | null {
    return this.letters[this.letters.length - 1] ?? null;
  }

  /** True while a letter is being written or sealed here. */
  get writing(): boolean {
    const l = this.last;
    return !!l && l.dir === 'out' && this.sim.now < l.departsAt;
  }

  phase(l: Letter, t: Time = this.sim.now): LetterPhase {
    if (l.writeTo !== null && t < l.writeTo) return 'writing';
    if (t < l.departsAt) return 'sealing';
    if (t < l.arrivesAt) return 'on the way';
    if (t < l.readAt) return 'at the door';
    return 'read';
  }

  /**
   * Write the next characters of the current message (at most `maxChars`) here,
   * seal the letter and send it. Returns null if there is nothing left to send
   * or a letter is still being written.
   */
  send(opts: { maxChars?: number } = {}): Letter | null {
    const c = this.courier;
    if (this.writing || c.allSent || !c.message) return null;
    const rest = Array.from(c.remaining());
    const n = Math.min(rest.length, Math.max(1, Math.floor(opts.maxChars ?? rest.length)));
    const plain = rest.slice(0, n).join('');
    const written = this.writeAs(plain);
    const { here, there, km, by } = this.places;
    const { you, friend, carrier } = this.people;
    const t0 = this.sim.now;
    const writeTo = t0 + sec(Array.from(written).length / PACE.write);
    const departsAt = writeTo + PACE.seal;
    const arrivesAt = departsAt + travelTime(km, by);
    const readAt = arrivesAt + PACE.open + sec(Array.from(written).length / PACE.read);
    const letter: Letter = {
      id: this.letters.length + 1,
      dir: 'out',
      written,
      plain,
      chars: n,
      writer: you,
      reader: friend,
      from: here,
      to: there,
      km,
      by,
      writeFrom: t0,
      writeTo,
      departsAt,
      arrivesAt,
      readAt,
    };
    this.letters.push(letter);

    // the hand writes it out, a few letters at a time
    const chars = Array.from(written);
    const every = Math.max(1, Math.ceil(chars.length / 12));
    for (let i = every; i < chars.length + every; i += every) {
      const k = Math.min(i, chars.length);
      this.sim.at(t0 + sec(k / PACE.write), () => c.record('encode', 'person', you, chars.slice(0, k).join('') + (k < chars.length ? '…' : '')), `${you} writes`);
    }
    this.sim.at(departsAt, () => {
      c.advance(n);
      c.record('send', 'person', you, `a letter of ${n} character${n === 1 ? '' : 's'}, folded and sealed with wax`);
      c.record('route', 'person', carrier, `on foot through the streets, ${here} to ${there}`);
      c.record('hold', 'person', carrier, 'the sealed letter, in his satchel');
      c.record('carry', 'person', carrier, `a sealed letter, ${fmtKm(km)} on foot`);
      this.seq?.send({ t0: departsAt, t1: arrivesAt, from: here, to: there, label: `letter · ${n} ch`, detail: plain });
    }, 'the letter goes');
    this.sim.at(arrivesAt, () => c.record('deliver', 'person', carrier, `handed to ${friend} at the door`), 'the boy knocks');
    this.sim.at(readAt, () => {
      c.receive(plain);
      c.record('decode', 'person', friend, written);
      c.record('understand', 'person', friend, plain);
      this.read.emit(letter);
    }, `${friend} reads it`);
    this.planned.emit(letter);
    return letter;
  }

  /**
   * The current message comes IN: it was written at the far end and a boy
   * brings it here, where you read it. `departsAt` may be in the past (the boy
   * set out before the bench opened).
   */
  receive(opts: { departsAt?: Time } = {}): Letter | null {
    const c = this.courier;
    const m = c.message;
    if (!m) return null;
    const plain = c.remaining();
    if (!plain) return null;
    const n = Array.from(plain).length;
    const written = this.writeAs(plain);
    const { here, there, km, by } = this.places;
    const { you, friend, carrier } = this.people;
    const departsAt = opts.departsAt ?? this.sim.now;
    const arrivesAt = departsAt + travelTime(km, by);
    const readAt = Math.max(arrivesAt, this.sim.now) + PACE.open + sec(Array.from(written).length / PACE.read);
    const letter: Letter = {
      id: this.letters.length + 1,
      dir: 'in',
      written,
      plain,
      chars: n,
      writer: friend,
      reader: you,
      from: there,
      to: here,
      km,
      by,
      writeFrom: null,
      writeTo: null,
      departsAt,
      arrivesAt,
      readAt,
    };
    this.letters.push(letter);
    c.record('encode', 'person', friend, written);
    c.advance(n);
    c.record('send', 'person', friend, `a letter of ${n} characters, folded and sealed with wax`);
    c.record('route', 'person', carrier, `on foot through the streets, ${there} to ${here}`);
    c.record('hold', 'person', carrier, 'the sealed letter, in his satchel');
    c.record('carry', 'person', carrier, `a sealed letter, ${fmtKm(km)} on foot`);
    this.seq?.send({ t0: Math.max(0, departsAt), t1: arrivesAt, from: there, to: here, label: `letter · ${n} ch`, detail: plain });
    this.sim.at(arrivesAt, () => c.record('deliver', 'person', carrier, `handed to ${you} at the door`), 'the boy knocks');
    this.sim.at(readAt, () => {
      c.receive(plain);
      c.record('decode', 'person', you, written);
      c.record('understand', 'person', you, plain);
      this.read.emit(letter);
    }, `${you} read${you === 'you' ? '' : 's'} it`);
    this.planned.emit(letter);
    return letter;
  }

  /** Answer the current message: the answer becomes the message, and goes back as a letter. */
  answer(text: string): Letter | null {
    if (this.writing) return null;
    this.courier.reply(text, 'person', this.people.you);
    return this.send();
  }

  state(): Record<string, string | number> {
    const l = this.last;
    if (!l) return { letters: 0 };
    return {
      letters: this.letters.length,
      'last letter': `${l.from} → ${l.to}, ${this.phase(l)}`,
    };
  }
}

export function fmtKm(km: number): string {
  return km < 10 ? `${+km.toFixed(1)} km` : `${Math.round(km)} km`;
}
