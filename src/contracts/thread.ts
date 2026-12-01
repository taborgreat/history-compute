/**
 * CONTRACT — owned by the lead. Building agents use these types and never
 * change them; a needed change goes to the lead, who changes it once for all.
 *
 * The one shared job (spec 1.5): a message from one person to another, and the
 * reply. There is ONE message state for the whole app, outside every station.
 * Stations never own it; they read it and move it forward through a Courier.
 */

export const STEPS = [
  'write',
  'encode',
  'send',
  'carry',
  'route',
  'hold',
  'deliver',
  'decode',
  'understand',
  'reply',
] as const;

export type Step = (typeof STEPS)[number];

export type StationId = string; // 'a2', 'm1', 'd1b', 'z', 'n'
export type VersionId = string; // 'v1'

export interface Person {
  id: string; // 'you', 'friend'
  name: string; // 'Ada'
  place: string; // 'Baltimore'
}

export interface Trail {
  step: Step;
  station: StationId;
  version?: VersionId;
  by: 'person' | 'machine';
  /** 'operator', 'clerk', 'relay', 'the shell', 'a messenger boy' */
  who: string;
  /** How the message looked here: '-- --- .-. ...', '10101', 'MAIL\r\n', 'sealed clay envelope' */
  form: string;
  /** Simulated time at the station, µs (optional). */
  at?: number;
  note?: string;
  /** Which visit to the station recorded this (repeated records in one visit update one entry). */
  visit?: number;
}

export interface Message {
  id: string;
  from: string; // Person id
  to: string; // Person id
  /** What the writer meant, in plain text. */
  text: string;
  /** The message this answers. */
  replyTo?: string;
  /** Where it is now: the furthest step reached. */
  step: Step;
  /** How many characters of `text` have gone out so far (code points). */
  sent: number;
  /**
   * What the far end has got so far, as decoded there. It can differ from
   * `text`: Morse and Baudot have no lowercase, a lost pulse garbles, noise on
   * a modem line prints junk. The far end receives ONE message across every
   * machine it travelled through.
   */
  received: string;
  trail: Trail[];
  /** Wall-clock ms when written, for ordering. */
  createdAt: number;
}

export interface Thread {
  people: Person[];
  messages: Message[];
  /** Id of the message being carried now. */
  current: string | null;
}

export type Doer = 'machine' | 'person' | 'none';

/** One unit of a machine's code: a Morse element group, a 5-unit code, a byte, a wedge sign. */
export interface Unit {
  /** The source character this unit carries ('' for shifts, framing, gaps). */
  char: string;
  /** Its form as text: '.-', '11000', '0x41', 'start'. */
  code: string;
  /** If binary: the bits in sending order. */
  bits?: number[];
  kind?: 'char' | 'shift' | 'gap' | 'control' | 'frame';
}

/**
 * Every station supplies one adapter that says how it does the shared job.
 * (Spec 2.2b, refined by the lead: `carry` drives the station's live model.)
 */
export interface StationAdapter {
  /** Which of the ten steps this machine does itself, which a person does, and which don't happen here. */
  does: Record<Step, Doer>;
  /** The code both ends share: 'Morse (American)', 'ITA2', 'ASCII', 'the codebook', 'cuneiform signs'. */
  code: string;
  /** Text into this machine's units. Lossy where the real code was (no lowercase in Morse). */
  encode(text: string): Unit[];
  /** Units back into text. decode(encode(t)) is what the far end can receive. */
  decode(units: Unit[]): string;
  /**
   * Auto-carry: move the message forward with the machine as it really works,
   * scheduling events on the model's sim (an auto-operator stands in where a
   * person did the work, at a realistic pace). Used by Learn demos and by the
   * end-to-end message test. Stops after `maxChars` characters if given.
   */
  carry?(opts?: { maxChars?: number }): void;
}

/**
 * The shared message as one station sees it. Created by the harness for each
 * visit to a Bench. All writes go through here; never mutate a Message directly.
 */
export interface Courier {
  readonly station: StationId;
  readonly version: VersionId | null;
  /** The message being carried now (live object; read-only for stations). */
  readonly message: Message | null;
  /** The next character still to go out, or null when all of it has been sent. */
  peek(): string | null;
  /** All text not yet sent. */
  remaining(): string;
  /** True when every character has gone out. */
  readonly allSent: boolean;
  /** Mark n characters (default 1) as sent from this station. */
  advance(n?: number): void;
  /** Append text decoded at the far end. */
  receive(text: string): void;
  /**
   * Record that a step happened here, by whom, in what form. Calling it again
   * for the same step in the same visit updates that trail entry (so a growing
   * form like the Morse so far stays one entry). Also moves `step` forward.
   */
  record(step: Step, by: 'person' | 'machine', who: string, form: string, note?: string): void;
  /** Move the message's step forward (never backward). */
  reach(step: Step): void;
  /** Write a reply to the current message; it becomes the current message. */
  reply(text: string, by?: 'person' | 'machine', who?: string): Message;
  /**
   * Start a fresh message here (not a reply): a question's answer sent back by
   * letter, a notice set in type, a telex prepared on tape. It becomes the
   * current message, written at this station by `who`.
   */
  write(text: string, opts?: { from?: string; to?: string; by?: 'person' | 'machine'; who?: string }): Message;
  /**
   * Where a person is (their place on the thread): the recipient by default.
   * A model uses it to address the message (the friend's city, street, host).
   */
  place(personId?: string): string;
  /** Set the time stamp used for trail entries (the harness binds this to sim.now). */
  clock?: () => number;
}
