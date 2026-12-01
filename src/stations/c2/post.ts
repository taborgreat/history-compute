/**
 * The letter, 1830s–1840s: written out in ink, folded and sealed, posted, and
 * carried by the mail (the mail coach in 1832; the railway mail from the late
 * 1830s), delivered by the postman, read. Every step is a person. "The engine
 * can't send. It can compute an answer someone asked for, with no errors, for
 * a person to send." (spec)
 *
 * Headless: times on the sim (travelTime from core/carry.ts), the trail
 * through the courier, the letters on the Wire lens.
 */
import type { Courier } from '../../contracts/thread';
import type { CarrierMode } from '../../contracts/view';
import { travelTime } from '../../core/carry';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { SequenceTrack, WireRecorder } from '../../core/wire';

export interface PostRoute {
  here: string;
  there: string;
  km: number;
  by: CarrierMode;
  /** How the mail goes, in words: 'by the mail coach', 'by the railway mail'. */
  how: string;
}

/** Paces. ASSUMED (no period figure found): a careful hand with a steel pen, and reading a letter. */
export const PACE = {
  /** Characters a second, writing a letter (about 18 words a minute). */
  write: 1.5,
  /** Folding, addressing and sealing it, and taking it to the post office. */
  post: sec(15 * 60),
  /** From the post office at the far end to the door (the postman's round). */
  round: sec(60 * 60),
  /** Characters a second, reading. */
  read: 12,
};

export interface Letter {
  id: number;
  dir: 'out' | 'in';
  text: string;
  chars: number;
  writer: string;
  reader: string;
  from: string;
  to: string;
  route: PostRoute;
  writeFrom: Time | null;
  writeTo: Time | null;
  departsAt: Time;
  arrivesAt: Time;
  deliveredAt: Time;
  readAt: Time;
}

export class Post {
  readonly letters: Letter[] = [];
  readonly read = new Emitter<Letter>();
  readonly planned = new Emitter<Letter>();
  private seq: SequenceTrack | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly courier: Courier,
    public route: PostRoute,
    public people: { you: string; friend: string } = { you: 'you', friend: 'your friend' },
  ) {}

  bindWire(wire: WireRecorder): void {
    this.seq = wire.sequence({ id: 'letters', label: 'Letters', lanes: [this.route.here, this.route.there] });
  }

  get last(): Letter | null {
    return this.letters[this.letters.length - 1] ?? null;
  }

  get writing(): boolean {
    const l = this.last;
    return !!l && l.dir === 'out' && this.sim.now < l.departsAt;
  }

  phase(l: Letter, t: Time = this.sim.now): string {
    if (l.writeTo !== null && t < l.writeTo) return 'being written';
    if (t < l.departsAt) return 'sealed, to the post office';
    if (t < l.arrivesAt) return `in the mail, ${l.route.how}`;
    if (t < l.deliveredAt) return 'with the postman';
    if (t < l.readAt) return 'being read';
    return 'read';
  }

  /** Write out the next characters of the current message here (at most `maxChars`) and post them. */
  send(opts: { maxChars?: number } = {}): Letter | null {
    const c = this.courier;
    if (this.writing || c.allSent || !c.message) return null;
    const rest = Array.from(c.remaining());
    const n = Math.min(rest.length, Math.max(1, Math.floor(opts.maxChars ?? rest.length)));
    const text = rest.slice(0, n).join('');
    const r = this.route;
    const t0 = this.sim.now;
    const writeTo = t0 + sec(n / PACE.write);
    const departsAt = writeTo + PACE.post;
    const arrivesAt = departsAt + travelTime(r.km, r.by);
    const deliveredAt = arrivesAt + PACE.round;
    const readAt = deliveredAt + sec(n / PACE.read);
    const l: Letter = { id: this.letters.length + 1, dir: 'out', text, chars: n, writer: this.people.you, reader: this.people.friend, from: r.here, to: r.there, route: r, writeFrom: t0, writeTo, departsAt, arrivesAt, deliveredAt, readAt };
    this.letters.push(l);
    const every = Math.max(1, Math.ceil(n / 10));
    for (let k = every; k < n + every; k += every) {
      const m = Math.min(k, n);
      this.sim.at(t0 + sec(m / PACE.write), () => c.record('encode', 'person', this.people.you, rest.slice(0, m).join('') + (m < n ? '…' : '')), 'writing the letter');
    }
    this.sim.at(departsAt, () => {
      c.advance(n);
      c.record('send', 'person', this.people.you, `a letter of ${n} characters, sealed and posted at ${r.here}`);
      c.record('route', 'person', 'the Post Office', `sorted for ${r.there}`);
      c.record('hold', 'person', 'the Post Office', 'in the mail bag');
      c.record('carry', 'person', 'the mail guard', `${Math.round(r.km)} km ${r.how}`);
      this.seq?.send({ t0: departsAt, t1: arrivesAt, from: r.here, to: r.there, label: `letter · ${n} ch`, detail: text });
    }, 'the letter is posted');
    this.sim.at(deliveredAt, () => c.record('deliver', 'person', 'the postman', `to ${this.people.friend}’s door in ${r.there}`), 'the postman knocks');
    this.sim.at(readAt, () => {
      c.receive(text);
      c.record('decode', 'person', this.people.friend, text);
      c.record('understand', 'person', this.people.friend, text);
      this.read.emit(l);
    }, `${this.people.friend} reads it`);
    this.planned.emit(l);
    return l;
  }

  /** The current message comes IN by post: written at the far end, it set out `ago` µs before now. */
  receive(ago: Time = 0): Letter | null {
    const c = this.courier;
    const m = c.message;
    if (!m) return null;
    const text = c.remaining();
    if (!text) return null;
    const n = Array.from(text).length;
    const r = this.route;
    const departsAt = this.sim.now - ago;
    const arrivesAt = departsAt + travelTime(r.km, r.by);
    const deliveredAt = arrivesAt + PACE.round;
    const readAt = Math.max(deliveredAt, this.sim.now) + sec(n / PACE.read);
    const l: Letter = { id: this.letters.length + 1, dir: 'in', text, chars: n, writer: this.people.friend, reader: this.people.you, from: r.there, to: r.here, route: r, writeFrom: null, writeTo: null, departsAt, arrivesAt, deliveredAt, readAt };
    this.letters.push(l);
    c.record('encode', 'person', this.people.friend, text);
    c.advance(n);
    c.record('send', 'person', this.people.friend, `a letter of ${n} characters, posted at ${r.there}`);
    c.record('carry', 'person', 'the mail guard', `${Math.round(r.km)} km ${r.how}`);
    this.seq?.send({ t0: Math.max(0, departsAt), t1: arrivesAt, from: r.there, to: r.here, label: `letter · ${n} ch`, detail: text });
    this.sim.at(deliveredAt, () => c.record('deliver', 'person', 'the postman', `to your door in ${r.here}`), 'the postman knocks');
    this.sim.at(readAt, () => {
      c.receive(text);
      c.record('decode', 'person', this.people.you, text);
      c.record('understand', 'person', this.people.you, text);
      this.read.emit(l);
    }, 'you read the letter');
    this.planned.emit(l);
    return l;
  }

  /** Answer the current message: the answer becomes the message and goes back by post. */
  answer(text: string): Letter | null {
    if (this.writing) return null;
    this.courier.reply(text, 'person', this.people.you);
    return this.send();
  }

  state(): Record<string, string | number> {
    const l = this.last;
    if (!l) return { letters: 0 };
    return { letters: this.letters.length, 'last letter': `${l.from} → ${l.to}: ${this.phase(l)}` };
  }
}
