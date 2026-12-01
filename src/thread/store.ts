/**
 * The one message state for the whole app (spec 2.2b). Lives outside every
 * station, survives switching stations and reloading the page.
 * Owned by the lead.
 */
import { Emitter, type Unsub } from '../core/emitter';
import {
  STEPS,
  type Courier,
  type Message,
  type Person,
  type StationId,
  type Step,
  type Thread,
  type Trail,
  type VersionId,
} from '../contracts/thread';

export const DEFAULT_PEOPLE: Person[] = [
  { id: 'you', name: 'You', place: 'Home' },
  { id: 'friend', name: 'Your friend', place: 'Far away' },
];

export const DEFAULT_TEXT = 'Arrived safely. Write back soon.';

const KEY = 'bench.thread.v1';

/** Code points, so a message with accents or emoji counts the way a person would. */
export function chars(text: string): string[] {
  return Array.from(text);
}

export function stepIndex(s: Step): number {
  return STEPS.indexOf(s);
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export class ThreadStore {
  private state: Thread;
  private readonly changed = new Emitter<Thread>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private visits = 0;

  constructor(private readonly storage: Storage | null = safeStorage()) {
    this.state = this.load() ?? this.fresh();
  }

  // --- reading -------------------------------------------------------------
  get thread(): Thread {
    return this.state;
  }

  get current(): Message | null {
    return this.state.messages.find((m) => m.id === this.state.current) ?? null;
  }

  get people(): Person[] {
    return this.state.people;
  }

  /** Every message, oldest first. */
  get messages(): Message[] {
    return this.state.messages;
  }

  person(id: string): Person | undefined {
    return this.state.people.find((p) => p.id === id);
  }

  message(id: string): Message | undefined {
    return this.state.messages.find((m) => m.id === id);
  }

  onChange(fn: (t: Thread) => void): Unsub {
    return this.changed.on(fn);
  }

  // --- writing -------------------------------------------------------------
  /** Replace or add people (by id). */
  setPeople(people: Person[]): void {
    this.mutate((t) => {
      for (const p of people) {
        const i = t.people.findIndex((q) => q.id === p.id);
        if (i >= 0) t.people[i] = { ...p };
        else t.people.push({ ...p });
      }
    });
  }

  /** Set where people are: setPlaces({ you: 'Washington', friend: 'Baltimore' }). */
  setPlaces(places: Record<string, string>): void {
    this.mutate((t) => {
      for (const p of t.people) if (places[p.id]) p.place = places[p.id];
    });
  }

  /** Write a new message; it becomes the current one. */
  write(text: string, opts: { from?: string; to?: string; replyTo?: string; station?: StationId; who?: string } = {}): Message {
    const m: Message = {
      id: uid(),
      from: opts.from ?? 'you',
      to: opts.to ?? 'friend',
      text,
      replyTo: opts.replyTo,
      step: 'write',
      sent: 0,
      received: '',
      trail: [
        {
          step: 'write',
          station: opts.station ?? 'reading',
          by: 'person',
          who: opts.who ?? this.person(opts.from ?? 'you')?.name ?? 'the writer',
          form: text,
        },
      ],
      createdAt: Date.now(),
    };
    this.mutate((t) => {
      t.messages.push(m);
      t.current = m.id;
    });
    return this.current!;
  }

  /** Change the current message's text. Only before anything has been sent; otherwise writes a new one. */
  edit(text: string): Message {
    const cur = this.current;
    if (cur && cur.sent === 0 && cur.received === '') {
      this.mutate(() => {
        cur.text = text;
        cur.trail[0] = { ...cur.trail[0], form: text };
      });
      return cur;
    }
    return this.write(text, { from: cur?.from, to: cur?.to });
  }

  /**
   * The recipient answers a message that has arrived (the Message panel's
   * Reply): a new message back to the writer, which becomes the current one.
   */
  replyTo(id: string, text: string): Message | null {
    const m = this.message(id);
    if (!m) return null;
    const where = m.trail[m.trail.length - 1]?.station ?? 'reading';
    const who = this.person(m.to)?.name ?? 'the reader';
    this.mutate(() => {
      m.trail.push({ step: 'reply', station: where, by: 'person', who, form: text });
      if (stepIndex('reply') > stepIndex(m.step)) m.step = 'reply';
    });
    return this.write(text, { from: m.to, to: m.from, replyTo: m.id, station: where, who });
  }

  /** The Clear button: a fresh message with the default text, same people. */
  clear(text = DEFAULT_TEXT): Message {
    return this.write(text);
  }

  /** Forget everything (people, messages). */
  reset(): void {
    this.state = this.fresh();
    this.persist();
    this.changed.emit(this.state);
  }

  /** A Courier for one visit to one station. */
  courier(station: StationId, version: VersionId | null, clock?: () => number): Courier {
    return new StationCourier(this, station, version, ++this.visits, clock);
  }

  /** @internal Apply a change, then save and notify. */
  mutate(fn: (t: Thread) => void): void {
    fn(this.state);
    this.scheduleSave();
    this.changed.emit(this.state);
  }

  // --- persistence ---------------------------------------------------------
  private fresh(): Thread {
    const t: Thread = { people: DEFAULT_PEOPLE.map((p) => ({ ...p })), messages: [], current: null };
    this.state = t;
    const m: Message = {
      id: uid(),
      from: 'you',
      to: 'friend',
      text: DEFAULT_TEXT,
      step: 'write',
      sent: 0,
      received: '',
      trail: [{ step: 'write', station: 'reading', by: 'person', who: 'You', form: DEFAULT_TEXT }],
      createdAt: Date.now(),
    };
    t.messages.push(m);
    t.current = m.id;
    return t;
  }

  private load(): Thread | null {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return null;
      const t = JSON.parse(raw) as Thread;
      if (!Array.isArray(t.people) || !Array.isArray(t.messages)) return null;
      return t;
    } catch {
      return null;
    }
  }

  private scheduleSave(): void {
    if (!this.storage) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, 250);
  }

  private persist(): void {
    try {
      // keep the store small: the last 50 messages
      if (this.state.messages.length > 50) this.state.messages.splice(0, this.state.messages.length - 50);
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* storage full or blocked: the session still works */
    }
  }
}

class StationCourier implements Courier {
  constructor(
    private readonly store: ThreadStore,
    readonly station: StationId,
    readonly version: VersionId | null,
    private readonly visit: number,
    public clock?: () => number,
  ) {}

  get message(): Message | null {
    return this.store.current;
  }

  peek(): string | null {
    const m = this.message;
    if (!m) return null;
    const cs = chars(m.text);
    return m.sent < cs.length ? cs[m.sent] : null;
  }

  remaining(): string {
    const m = this.message;
    return m ? chars(m.text).slice(m.sent).join('') : '';
  }

  get allSent(): boolean {
    const m = this.message;
    return !m || m.sent >= chars(m.text).length;
  }

  advance(n = 1): void {
    const m = this.message;
    if (!m) return;
    const len = chars(m.text).length;
    this.store.mutate(() => {
      m.sent = Math.min(len, m.sent + n);
    });
  }

  receive(text: string): void {
    const m = this.message;
    if (!m || !text) return;
    this.store.mutate(() => {
      m.received += text;
    });
  }

  record(step: Step, by: 'person' | 'machine', who: string, form: string, note?: string): void {
    const m = this.message;
    if (!m) return;
    this.store.mutate(() => {
      const entry: Trail = {
        step,
        station: this.station,
        version: this.version ?? undefined,
        by,
        who,
        form,
        note,
        at: this.clock?.(),
        visit: this.visit,
      };
      const i = m.trail.findIndex((e) => e.visit === this.visit && e.station === this.station && e.step === step);
      if (i >= 0) m.trail[i] = entry;
      else m.trail.push(entry);
      if (stepIndex(step) > stepIndex(m.step)) m.step = step;
    });
  }

  reach(step: Step): void {
    const m = this.message;
    if (!m || stepIndex(step) <= stepIndex(m.step)) return;
    this.store.mutate(() => {
      m.step = step;
    });
  }

  place(personId?: string): string {
    const id = personId ?? this.message?.to ?? 'friend';
    return this.store.person(id)?.place ?? '';
  }

  write(text: string, opts: { from?: string; to?: string; by?: 'person' | 'machine'; who?: string } = {}): Message {
    const m = this.store.write(text, {
      from: opts.from ?? 'you',
      to: opts.to ?? 'friend',
      station: this.station,
      who: opts.who,
    });
    // the write step belongs to this visit of this station
    this.store.mutate(() => {
      const first = m.trail[0];
      if (first) {
        first.version = this.version ?? undefined;
        first.visit = this.visit;
        first.at = this.clock?.();
        if (opts.by) first.by = opts.by;
      }
    });
    return m;
  }

  reply(text: string, by: 'person' | 'machine' = 'person', who?: string): Message {
    const m = this.message;
    if (m) this.record('reply', by, who ?? this.store.person(m.to)?.name ?? 'the reader', text);
    return this.store.write(text, {
      from: m?.to ?? 'friend',
      to: m?.from ?? 'you',
      replyTo: m?.id,
      station: this.station,
      who: who ?? (m ? this.store.person(m.to)?.name : undefined),
    });
  }
}
