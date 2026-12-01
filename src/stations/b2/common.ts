/**
 * B2 · the manual switchboard: its settings, the subscribers on the board, the
 * figures for the people's work, and the adapter to the shared message.
 */
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { ms, sec, type Time } from '../../core/time';
import { countSyllables, tokenize } from '../../parts/telephone/speech';

export interface B2Config {
  /** Who works the board: the operator, or you in her seat. */
  operator: 'auto' | 'you';
  /** Other subscribers make calls too. */
  traffic: boolean;
  /** The operator listens in now and then after a call is put through, as operators could. */
  listensIn: boolean;
}

export const DEFAULTS: B2Config = { operator: 'auto', traffic: true, listensIn: true };

/**
 * The subscribers on this position. The loop resistances (both wires of a town
 * line, from about 1.5 to 5 miles of cable at 88 Ω a mile of loop, the "mile
 * of standard cable") are assumed; all are inside the 635 Ω the No. 1 board's
 * normal equipment served (Fagen 1975 p. 498).
 */
export const SUBSCRIBERS = [
  { number: '11', label: 'Dr. Hale', ohms: 220, voice: 'elder' as const },
  { number: '12', label: 'you', ohms: 140, voice: 'man' as const },
  { number: '13', label: 'the grocer', ohms: 260, voice: 'man' as const },
  { number: '14', label: 'the mill', ohms: 420, voice: 'elder' as const },
  { number: '15', label: 'your friend', ohms: 180, voice: 'woman' as const },
  { number: '16', label: 'the depot', ohms: 330, voice: 'man' as const },
];
export const YOU = 1;
export const FRIEND = 4;

/** Numbers as people said them. */
export const SPOKEN_NUMBER: Record<string, string> = {
  '11': 'Eleven',
  '12': 'Twelve',
  '13': 'Thirteen',
  '14': 'Fourteen',
  '15': 'Fifteen',
  '16': 'Sixteen',
};

/**
 * The operator's habits. "Number, please?" was the Bell companies' phrase by
 * about 1904–1912 (a Chicago rule of 1895). The average time to answer a lamp
 * was about 3½ seconds (Casson 1910) and taking down the cords under 3 seconds
 * (Cyclopedia of Telephony 1911); the other times are assumed.
 */
export const OPERATOR = {
  /** Seeing a lamp to reaching for a cord: 2–4 s (an average about 3, Casson's 3½ with the reach). */
  reactMin: sec(2),
  reactMax: sec(4),
  /** Reaching for a plug and putting it in, or taking it out. */
  reach: ms(900),
  /** Throwing or restoring a key. */
  key: ms(300),
  /** Holding the ringing key down. */
  ring: ms(1500),
  /** Between rings, watching the calling lamp. */
  ringGap: sec(4.5),
  /** Rings before "Your party does not answer." */
  rings: 5,
  /** After the called party answers she stays until she hears the caller begin, at most this long. */
  supervise: sec(6),
  /** Listens in this long after leaving the line, for this long (listensIn). */
  listenAfter: sec(8),
  listenFor: sec(5),
  /** Both lamps lit to taking down the cords. */
  clear: ms(1500),
  ask: 'Number, please?',
  busy: 'The line is busy. Please call again.',
  noAnswer: 'Your party does not answer.',
};

/** A subscriber's habits (assumed), as at B1. */
export const SUBSCRIBER = {
  hears: ms(1200),
  walks: sec(3),
  speaks: ms(400),
  hangsUp: sec(1.5),
};

export const MISSION_TEXT = 'Meet me at the bandstand at six. Please tell no one.';
export const FRIEND_REPLY = 'Yes, I will be there at six.';

/** Calls other subscribers make (with traffic on): who calls whom, when, and what they say. */
export const TRAFFIC: { at: Time; from: number; to: number; says: string; reply: string }[] = [
  { at: sec(2), from: 2, to: 3, says: 'Send two sacks of flour this afternoon.', reply: 'Very good, sir.' },
  { at: sec(70), from: 0, to: 5, says: 'Has the evening train left yet?', reply: 'Not yet, doctor. It leaves at six.' },
];

/** The adapter (spec 2.2b): who does each step on the manual exchange. */
export function buildAdapter(carry: (opts?: { maxChars?: number }) => void): StationAdapter {
  const does: Record<Step, Doer> = {
    write: 'none', // nothing is written: you say it
    encode: 'machine', // the carbon transmitter
    send: 'person', // you speak
    carry: 'machine', // the lines, the cord and its repeating coil
    route: 'person', // the operator patches it by hand
    hold: 'none', // nothing keeps it
    deliver: 'machine', // the receiver at your friend's ear
    decode: 'machine', // the receiver turns the current back into sound
    understand: 'person', // your friend, by ear (and the operator, if she listens)
    reply: 'person', // your friend answers at once
  };
  return {
    does,
    code: 'Spoken words: the voice itself, carried as a wave; the number spoken to the operator',
    encode: (text) => encodeSpeech(text),
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };
}

export function encodeSpeech(text: string): Unit[] {
  const { lead, tokens } = tokenize(text);
  const out: Unit[] = [];
  if (lead) out.push({ char: lead, code: 'pause', kind: 'gap' });
  for (const t of tokens) {
    const n = countSyllables(t.text);
    out.push({ char: t.text, code: n ? '∿'.repeat(n) : 'pause', kind: n ? 'char' : 'gap' });
    if (t.sep) out.push({ char: t.sep, code: 'pause', kind: 'gap' });
  }
  return out;
}

export function spokenWords(text: string): string[] {
  return tokenize(text).tokens.filter((t) => countSyllables(t.text) > 0).map((t) => t.text);
}
