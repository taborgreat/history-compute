/**
 * B1 · the telephone: its settings, the figures they come from, and the
 * adapter to the shared message.
 */
import type { Doer, StationAdapter, Step, Unit } from '../../contracts/thread';
import { ms, sec, type Time } from '../../core/time';
import type { CellType } from '../../parts/battery/model';
import { countSyllables, tokenize } from '../../parts/telephone/speech';
import type { LineKindId } from '../../parts/telephone/line';

export interface B1Config {
  /** What the line is built of. */
  line: LineKindId;
  /** Its length, miles. */
  miles: number;
  /** Leclanché cells in the battery at your end. */
  cells: number;
  /** Is your friend at home? */
  friendHome: boolean;
  /** Speaking rate, syllables a second. */
  rate: number;
}

/**
 * The bench as it starts: one iron wire with the earth for a return, two miles
 * long (Bell and Watson talked over about two miles of telegraph wire between
 * Boston and Cambridgeport on 9 October 1876), ten Leclanché cells.
 */
export const DEFAULTS: B1Config = { line: 'iron-earth', miles: 2, cells: 10, friendHome: true, rate: 4 };

export const LIMITS = { miles: [0.5, 60] as const, cells: [1, 30] as const, rate: [3, 6] as const };

/** The Leclanché cell: "1.47 V new, about 1 Ω" (Cyclopedia of Telephony and Telegraphy, 1911). */
export const LECLANCHE: CellType = {
  id: 'leclanche',
  name: 'Leclanché cell',
  volts: 1.47,
  ohms: 1,
  source: 'Cyclopedia of Telephony and Telegraphy 1911, vol. 1',
};

/** Pressure at the mouthpiece for a microphone sample of 1 (the browser's level, about −1…1), Pa. Assumed: normal speech then lands near 2 Pa rms. */
export const MIC_PASCALS = 20;

/** Your friend's habits, assumed. */
export const FRIEND = {
  /** From the first ring to getting up. */
  hears: ms(1200),
  /** Walking to the telephone. */
  walks: sec(3.5),
  /** After lifting the receiver, before speaking. */
  speaks: ms(400),
  /** After the line goes dead, before hanging up. */
  hangsUp: sec(1.5),
  /** Waits this long on a silent line before hanging up. */
  patience: sec(30),
  /** After the call, before going out (the mission). */
  leaves: sec(6),
};

/** How a ring is made by the auto-caller: crank for 2 s, wait 4 s (assumed, like the exchanges' 2 s in 6 s). */
export const RING_ON: Time = sec(2);
export const RING_OFF: Time = sec(4);
/** Rings before the auto-caller gives up. */
export const RINGS_BEFORE_GIVING_UP = 6;

/** A crank burst shorter than this doesn't count as a ring. */
export const RING_MIN: Time = ms(500);

export const REPLY = 'That is wonderful news! I will come on Sunday.';
export const TEST_PHRASE = 'Mister Watson, come here, I want to see you.';

/** The adapter (spec 2.2b): who does each step on the telephone. */
export function buildAdapter(carry: (opts?: { maxChars?: number }) => void): StationAdapter {
  const does: Record<Step, Doer> = {
    write: 'none', // nothing is written: you say it
    encode: 'machine', // the carbon transmitter turns the sound into a varying current
    send: 'person', // you speak into the mouthpiece
    carry: 'machine', // the line carries the wave
    route: 'none', // one line, two telephones: nothing to choose
    hold: 'none', // nothing keeps it: no one there, nowhere for it to wait
    deliver: 'machine', // the receiver puts the sound at your friend's ear
    decode: 'machine', // the receiver turns the current back into sound
    understand: 'person', // your friend, by ear
    reply: 'person', // your friend answers at once, on the same wire
  };
  return {
    does,
    code: 'Spoken words: the voice itself, carried as a wave',
    encode: (text) => encodeSpeech(text),
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };
}

/** Text into spoken units: each word with its syllables, each gap a pause. */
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

/** Spoken words in a text (tokens with something to say). */
export function spokenWords(text: string): string[] {
  return tokenize(text).tokens.filter((t) => countSyllables(t.text) > 0).map((t) => t.text);
}

export function fmtMa(a: number, digits = 1): string {
  return `${(a * 1000).toFixed(digits)} mA`;
}
