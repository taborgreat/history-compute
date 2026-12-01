/**
 * Morse code: International (ITU) and American (Morse–Vail, the US and Canadian
 * landline and railroad code), with exact key timing and a tolerant decoder for
 * keyed input.
 *
 * Sources
 *  - International: Recommendation ITU-R M.1677-1 (10/2009), "International
 *    Morse code", Annex 1 Part I: §1.1 letters, figures, punctuation and signs;
 *    §2 "A dash is equal to three dots. The space between the signals forming
 *    the same letter is equal to one dot. The space between two letters is
 *    equal to three dots. The space between two words is equal to seven dots";
 *    §3 signs with no Morse signal (× is sent as X; % as 0/0 and ‰ as 0/00,
 *    joined to a preceding number by a hyphen: 2% is 2-0/0).
 *  - Words per minute: the PARIS convention (ARRL, amateur licence tests): the
 *    word "PARIS " is exactly 50 dot units, so a dot lasts 1.2/wpm seconds.
 *  - American letters, figures and &: F. L. Pope, Modern Practice of the
 *    Electric Telegraph (New York, 1891) §372 "The American Morse Code ... as
 *    now used in the United States and Canada"; the same table is in Coe, The
 *    Telegraph (1993) as tabulated in Wikipedia's "American Morse code".
 *    Spaced letters C O R Y Z and & (Pope §377: "O R & C Z Y ... are termed the
 *    spaced letters"). Pope's reading rule for the long dash: "Occurring alone,
 *    or among other letters, it is translated as L, but when found among
 *    figures is read as 0" (§376).
 *  - American punctuation: Pope's learner exercises (1874 ed. §157; 1891 §377)
 *    group period ..--.., comma .-.-, interrogation -..-., exclamation ---.,
 *    and say "the Parenthesis may be formed by running A U together [.-..-],
 *    and the Semicolon by A F [.-.-.]"; the parenthesis is sent "preceding and
 *    following the words to which [it] refer[s]". Hyphen (HX .... .-..),
 *    apostrophe (QX ..-. .-..) and slant (UT ..- -) follow Coe's table, which
 *    MorseKOB's code table (PyKOB) also uses.
 *  - American timing: A. Vail, The American Electro Magnetic Telegraph
 *    (Philadelphia, 1845), "The Telegraphic Alphabet": T is "the contact at
 *    the key continued for about the time required to make two dots"; L "about
 *    the time required to make four dots"; the 0 of the numerals "six dots";
 *    the space between letters "three dots"; between words "six dots". The
 *    internal space of the spaced letters: "In spaced letters count two for the
 *    space" (The Telegraph Instructor, 1870, Library of Congress copy), also
 *    "usually stated to be the duration of two dits" (W. G. Pierpont, The Art
 *    and Skill of Radio-Telegraphy, ch. 20).
 *
 * Where the sources disagree (and what we chose)
 *  - American element lengths varied by era and teacher. Default
 *    AMERICAN_TIMING is Vail (1845) read as dot-lengths (dash 2, L 4, 0 6,
 *    letter space 3, word space 6) plus the 1870 instructor's spaced-letter
 *    space of 2. Pope (1891 §372) gives dash 2, long dash 4, letter space 2,
 *    word space 3, sentence space 6; the spaced-letter space "just enough in
 *    excess of that ordinarily used between the elements"; the cipher
 *    "theoretically one-half longer than L, but in fact ... always made the
 *    same"; and "the old rule ... was to make the dash equal to 3, and the long
 *    dash to 6, dots" while messages were read from the register. That is
 *    AMERICAN_TIMING_1891, with the spaced-letter space set to 1.5 (our reading
 *    of "just enough"). The 1870 instructor teaches beginners dash 4, L 8, word
 *    space 4; modern American Morse software (MorseKOB, after J. Farrior) uses
 *    dash 3, L 6, 0 9.
 *  - American semicolon and parenthesis: Coe gives semicolon SI (... ..) and
 *    separate ( ) signals (PN, PII); we follow Pope, the period source. Colon
 *    and quotation marks are left out of American Morse: Coe and PyKOB give
 *    different signals and we found no period source.
 *
 * Simplifications (named)
 *  - American Morse speed uses the same PARIS word (45 dot units with
 *    AMERICAN_TIMING), so "20 wpm" means 20 words a minute in either code.
 *    Telegraph offices counted real traffic, not PARIS.
 *  - Runs of whitespace (spaces, tabs, newlines) become one word space: Morse
 *    has no line breaks. Lowercase letters are sent as capitals (Morse has no
 *    case); accented letters lose their accents, except É in International.
 *  - Characters a code has no signal for are dropped by the encoder.
 *
 * Code strings: '.' dot, '-' dash, '⸺' (U+2E3A) the long dash of American L,
 * '⸻' (U+2E3B) the longer dash of American 0, and ' ' the internal space of an
 * American spaced letter (C is '.. .'). Use morseElements() rather than
 * parsing these by hand.
 */
import type { Codec, Unit } from './common';
import { isSpace, stripAccents } from './common';

export type MorseVariant = 'international' | 'american';

/** Lengths in dot units. Fields an International code doesn't use are left out. */
export interface MorseTiming {
  readonly name: string;
  readonly dot: number;
  readonly dash: number;
  /** American L. */
  readonly longDash?: number;
  /** American 0. */
  readonly zeroDash?: number;
  /** Between the dots and dashes of one letter. */
  readonly elementGap: number;
  /** The internal space of an American spaced letter (C O R Y Z &). */
  readonly spacedGap?: number;
  readonly letterGap: number;
  readonly wordGap: number;
}

/** ITU-R M.1677-1 §2. */
export const INTERNATIONAL_TIMING: MorseTiming = {
  name: 'ITU-R M.1677-1',
  dot: 1,
  dash: 3,
  elementGap: 1,
  letterGap: 3,
  wordGap: 7,
};

/** Vail (1845) as dot-lengths, with the 1870 instructor's spaced-letter space. The default for American Morse. */
export const AMERICAN_TIMING: MorseTiming = {
  name: 'Vail 1845',
  dot: 1,
  dash: 2,
  longDash: 4,
  zeroDash: 6,
  elementGap: 1,
  spacedGap: 2,
  letterGap: 3,
  wordGap: 6,
};

/** Pope (1891) §372: tighter spacing for reading by sound. The spaced-letter space (1.5) is our reading of "just enough". */
export const AMERICAN_TIMING_1891: MorseTiming = {
  name: 'Pope 1891',
  dot: 1,
  dash: 2,
  longDash: 4,
  zeroDash: 6,
  elementGap: 1,
  spacedGap: 1.5,
  letterGap: 2,
  wordGap: 3,
};

/** U+2E3A TWO-EM DASH: the long dash of American L. */
export const LONG_DASH = '⸺';
/** U+2E3B THREE-EM DASH: the longer dash of American 0. */
export const ZERO_DASH = '⸻';

/** ITU-R M.1677-1 §1.1. */
export const INTERNATIONAL_MORSE: Readonly<Record<string, string>> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  É: '..-..',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
  '0': '-----',
  '.': '.-.-.-',
  ',': '--..--',
  ':': '---...',
  '?': '..--..',
  "'": '.----.',
  '-': '-....-',
  '/': '-..-.',
  '(': '-.--.',
  ')': '-.--.-',
  '"': '.-..-.',
  '=': '-...-',
  '+': '.-.-.',
  '@': '.--.-.',
};

/** ITU-R M.1677-1 §1.1.3 signals that are not characters of the text. */
export const INTERNATIONAL_SIGNALS = {
  understood: '...-.',
  error: '........',
  invitationToTransmit: '-.-',
  wait: '.-...',
  endOfWork: '...-.-',
  startingSignal: '-.-.-',
  /** The cross: ends every telegram (Part II §5). */
  endOfTelegram: '.-.-.',
} as const;

/** Pope (1891) §372 letters and figures; punctuation as in the header comment. */
export const AMERICAN_MORSE: Readonly<Record<string, string>> = {
  A: '.-',
  B: '-...',
  C: '.. .',
  D: '-..',
  E: '.',
  F: '.-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '-.-.',
  K: '-.-',
  L: LONG_DASH,
  M: '--',
  N: '-.',
  O: '. .',
  P: '.....',
  Q: '..-.',
  R: '. ..',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '.-..',
  Y: '.. ..',
  Z: '... .',
  '&': '. ...',
  '1': '.--.',
  '2': '..-..',
  '3': '...-.',
  '4': '....-',
  '5': '---',
  '6': '......',
  '7': '--..',
  '8': '-....',
  '9': '-..-',
  '0': ZERO_DASH,
  '.': '..--..',
  ',': '.-.-',
  '?': '-..-.',
  '!': '---.',
  ';': '.-.-.',
  '(': '.-..-',
  ')': '.-..-',
  '-': '.... .-..',
  "'": '..-. .-..',
  '/': '..- -',
};

/** Text characters that mean the same as a code's own character. */
const ALIASES: Readonly<Record<string, string>> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-', // en dash
  '—': '-', // em dash
  '−': '-', // minus sign
  '⁄': '/', // fraction slash
};

function table(variant: MorseVariant): Readonly<Record<string, string>> {
  return variant === 'american' ? AMERICAN_MORSE : INTERNATIONAL_MORSE;
}

const REVERSE = new Map<MorseVariant, Map<string, string>>();
function reverse(variant: MorseVariant): Map<string, string> {
  let r = REVERSE.get(variant);
  if (!r) {
    r = new Map();
    for (const [ch, code] of Object.entries(table(variant))) if (!r.has(code)) r.set(code, ch);
    REVERSE.set(variant, r);
  }
  return r;
}

export function defaultTiming(variant: MorseVariant): MorseTiming {
  return variant === 'american' ? AMERICAN_TIMING : INTERNATIONAL_TIMING;
}

/** The character as this code would carry it ('é' → 'É' in International, 'E' in American), or null. */
function normalizeChar(ch: string, variant: MorseVariant): string | null {
  const t = table(variant);
  const up = (ALIASES[ch] ?? ch).toUpperCase();
  if (up in t) return up;
  const plain = stripAccents(up);
  if (plain in t) return plain;
  if (variant === 'international' && (ch === '×' || ch === '✕')) return 'X';
  return null;
}

/** The code for one character ('.-'), or null if the variant has no signal for it. */
export function morseCodeFor(ch: string, variant: MorseVariant = 'international'): string | null {
  const c = normalizeChar(ch, variant);
  return c === null ? null : table(variant)[c];
}

/** The character a code stands for, or null. ('.-..-' in American gives '('; the decoder alternates ( and ).) */
export function charForMorse(code: string, variant: MorseVariant = 'international'): string | null {
  return reverse(variant).get(code) ?? null;
}

export type MorseElement = 'dot' | 'dash' | 'long-dash' | 'zero-dash' | 'spaced-gap';

/** A code string as its elements: '.. .' → dot, dot, spaced-gap, dot. */
export function morseElements(code: string): MorseElement[] {
  const out: MorseElement[] = [];
  for (const c of code) {
    if (c === '.') out.push('dot');
    else if (c === '-') out.push('dash');
    else if (c === LONG_DASH) out.push('long-dash');
    else if (c === ZERO_DASH) out.push('zero-dash');
    else if (c === ' ') out.push('spaced-gap');
  }
  return out;
}

/**
 * Text into Morse units: one Unit per character (`code` like '.-'), and one
 * `kind: 'gap'` unit (char '', code '/') per run of whitespace. Unknown
 * characters are dropped; % and ‰ follow ITU §3.3 in International.
 */
export function encodeMorse(text: string, opts: { variant?: MorseVariant } = {}): Unit[] {
  const variant = opts.variant ?? 'international';
  const t = table(variant);
  const out: Unit[] = [];
  let prevChar = '';
  for (const ch of text) {
    if (isSpace(ch)) {
      if (out.length === 0 || out[out.length - 1].kind !== 'gap') out.push({ char: '', code: '/', kind: 'gap' });
      prevChar = '';
      continue;
    }
    if (variant === 'international' && (ch === '%' || ch === '‰')) {
      // ITU-R M.1677-1 §3.3: 0/0 or 0/00, joined to a preceding number by one hyphen.
      const seq = (/[0-9]/.test(prevChar) ? '-' : '') + (ch === '%' ? '0/0' : '0/00');
      [...seq].forEach((c, i) => out.push({ char: i === 0 ? ch : '', code: t[c], kind: 'char' }));
      prevChar = '0';
      continue;
    }
    const c = normalizeChar(ch, variant);
    if (c === null) continue;
    out.push({ char: c, code: t[c], kind: 'char' });
    prevChar = c;
  }
  return out;
}

/**
 * Morse back to text. Accepts Units (the codes are read, as the far end would)
 * or a string: letters separated by spaces (American: by two or more spaces,
 * since one space is the internal space of C O R Y Z &), words by '/'.
 * Unknown codes become '\uFFFD'. American ( and ) share one signal and are
 * read alternately.
 */
export function decodeMorse(input: readonly Unit[] | string, opts: { variant?: MorseVariant } = {}): string {
  const variant = opts.variant ?? 'international';
  const codes: (string | null)[] = []; // null = word space
  if (typeof input === 'string') {
    const words = input.split('/');
    words.forEach((w, wi) => {
      if (wi > 0) codes.push(null);
      const letters = variant === 'american' ? w.split(/ {2,}|\t+/) : w.split(/\s+/);
      for (const l of letters) {
        const code = variant === 'american' ? l.replace(/^ +| +$/g, '') : l;
        if (code) codes.push(code);
      }
    });
  } else {
    for (const u of input) codes.push(u.kind === 'gap' ? null : u.code);
  }
  let out = '';
  let open = false;
  for (const code of codes) {
    if (code === null) {
      if (out && !out.endsWith(' ')) out += ' ';
      continue;
    }
    let ch = charForMorse(code, variant) ?? '\uFFFD';
    if (variant === 'american' && ch === '(') {
      ch = open ? ')' : '(';
      open = !open;
    }
    out += ch;
  }
  return out;
}

/** Units as a display string: International letters ' ', American letters '  ' (a single space is inside a letter), words ' / '. */
export function formatMorse(units: readonly Unit[], variant: MorseVariant = 'international'): string {
  const sep = variant === 'american' ? '  ' : ' ';
  let out = '';
  let prevGap = true;
  for (const u of units) {
    if (u.kind === 'gap') {
      if (out) out += ' / ';
      prevGap = true;
      continue;
    }
    out += (prevGap ? '' : sep) + u.code;
    prevGap = false;
  }
  return out;
}

// --- Timing --------------------------------------------------------------------

export type MorseInterval =
  | 'dot'
  | 'dash'
  | 'long-dash'
  | 'zero-dash'
  | 'element-gap'
  | 'spaced-gap'
  | 'letter-gap'
  | 'word-gap';

/** One stretch of key-down (current on) or key-up. */
export interface KeyStep {
  down: boolean;
  /** Duration, µs (exact; not rounded to whole microseconds). */
  us: number;
  what: MorseInterval;
  /** The character this stretch belongs to (marks and the gaps inside a letter). */
  char?: string;
}

function lengthOf(what: MorseInterval, t: MorseTiming): number {
  switch (what) {
    case 'dot':
      return t.dot;
    case 'dash':
      return t.dash;
    case 'long-dash':
      return t.longDash ?? t.dash;
    case 'zero-dash':
      return t.zeroDash ?? t.longDash ?? t.dash;
    case 'element-gap':
      return t.elementGap;
    case 'spaced-gap':
      return t.spacedGap ?? t.elementGap;
    case 'letter-gap':
      return t.letterGap;
    case 'word-gap':
      return t.wordGap;
  }
}

/** The text as key steps measured in dot units. */
function expand(text: string, variant: MorseVariant, t: MorseTiming): { down: boolean; units: number; what: MorseInterval; char?: string }[] {
  const out: { down: boolean; units: number; what: MorseInterval; char?: string }[] = [];
  const units = encodeMorse(text, { variant });
  let afterChar = false;
  for (const u of units) {
    if (u.kind === 'gap') {
      if (out.length) out.push({ down: false, units: t.wordGap, what: 'word-gap' });
      afterChar = false;
      continue;
    }
    if (afterChar) out.push({ down: false, units: t.letterGap, what: 'letter-gap' });
    let prevMark = false;
    const ch = u.char || charForMorse(u.code, variant) || '';
    for (const el of morseElements(u.code)) {
      if (el === 'spaced-gap') {
        out.push({ down: false, units: lengthOf('spaced-gap', t), what: 'spaced-gap', char: ch });
        prevMark = false;
        continue;
      }
      if (prevMark) out.push({ down: false, units: t.elementGap, what: 'element-gap', char: ch });
      out.push({ down: true, units: lengthOf(el, t), what: el, char: ch });
      prevMark = true;
    }
    afterChar = true;
  }
  return out;
}

/** Dot units in the word "PARIS " in this code and timing (50 in International, 45 in American with AMERICAN_TIMING). */
export function unitsPerWord(variant: MorseVariant = 'international', timing: MorseTiming = defaultTiming(variant)): number {
  return expand('PARIS ', variant, timing).reduce((s, x) => s + x.units, 0);
}

/** µs per dot at `wpm` words per minute (PARIS): 1,200,000 / wpm in International. */
export function morseUnitUs(wpm: number, variant: MorseVariant = 'international', timing: MorseTiming = defaultTiming(variant)): number {
  return 60e6 / (wpm * unitsPerWord(variant, timing));
}

/**
 * The exact key-down / key-up sequence for `text` at `wpm` (PARIS). Letters are
 * separated by letter gaps, words by one word gap; a trailing whitespace ends
 * with a word gap (so 'PARIS ' at 20 wpm lasts exactly 3 s), otherwise the
 * sequence ends on the last mark.
 */
export function morseTiming(
  text: string,
  wpm: number,
  variant: MorseVariant = 'international',
  opts: { timing?: MorseTiming } = {},
): KeyStep[] {
  const t = opts.timing ?? defaultTiming(variant);
  const u = morseUnitUs(wpm, variant, t);
  return expand(text, variant, t).map((x) => {
    const step: KeyStep = { down: x.down, us: x.units * u, what: x.what };
    if (x.char) step.char = x.char;
    return step;
  });
}

// --- Decoding keyed input -------------------------------------------------------

export interface HeardInterval {
  down: boolean;
  us: number;
  /** How the decoder heard it. */
  as: MorseInterval;
}

export interface MorseDecoderOptions {
  /** The speed the receiver expects (the station's speed setting). */
  wpm: number;
  variant?: MorseVariant;
  timing?: MorseTiming;
  /** Follow the sender's speed as it drifts (default true), as an operator's ear does. */
  adapt?: boolean;
  /** Written for a letter that is no code at all (default '\uFFFD'). */
  unknown?: string;
}

const MARK_CLASSES = (t: MorseTiming) =>
  (['dot', 'dash', 'long-dash', 'zero-dash'] as const)
    .map((what) => ({ what, len: lengthOf(what, t) }))
    .filter((c, i, all) => all.findIndex((d) => d.len === c.len) === i);
const ELEMENT_CHAR: Partial<Record<MorseInterval, string>> = { dot: '.', dash: '-', 'long-dash': LONG_DASH, 'zero-dash': ZERO_DASH };
/** The speeds the ear tries for each letter: ×0.5 … ×2 of its current estimate, in 25 steps on a ratio scale. */
const SCALES = Array.from({ length: 25 }, (_, i) => Math.pow(2, (i - 12) / 12));
/** Cost of each extra letter a run had to be split into at an internal space, and of a change of speed (per ln²). */
const SPLIT_COST = 0.25;
const SPEED_COST = 1;
/** A letter whose stretches are off by more than about 30% on average (squared log ratio) is not taken at face value. */
const PLAUSIBLE_ERROR = Math.log(1.3) ** 2;

/**
 * A tolerant decoder for keyed Morse, like an operator's ear.
 *  - Each stretch is judged against the expected dot length and given the
 *    nearest element on a ratio (logarithmic) scale, so the boundaries sit at
 *    the geometric means of neighbouring lengths: dot/dash at √3 ≈ 1.73 dots
 *    and letter/word space at √21 ≈ 4.6 dots in International; dot/dash at √2
 *    and internal/letter space at √6 ≈ 2.45 dots in American.
 *  - When a letter ends, it settles what it heard: of the readings at speeds
 *    from half to twice its estimate, it takes the one that makes real letters
 *    and best fits the measured durations, with a cost for each change of
 *    speed and for splitting a run at an internal space into separate
 *    letters. Then it follows the sender's speed (adapt). So a strange fist
 *    is caught within a letter or two, as an operator catches it; the labels
 *    in `heard` for a letter are final when the letter ends.
 *  - American Morse: a space shorter than a letter space keeps the letter
 *    going (C O R Y Z &); a long dash after a figure is 0 and after a letter
 *    L (Pope 1891 §376). ( and ) share one signal and alternate.
 *  - Limits, measured on 200 random 55-letter messages at 5–25 wpm, each
 *    stretch randomly lengthened or shortened: International came through
 *    perfectly in every run with stretches off by up to ±20% and the sender
 *    15% slower to 40% faster than expected (93–100% of runs with the sender
 *    30% slower; about 96% at ±30%). American, with its 1:2 dot/dash and 2:3
 *    internal/letter space, forgives less: perfect at ±10% over the same
 *    speeds, 97.5% of runs at ±15%, about 55% at ±20%, nearly always on the
 *    spaced letters — as its operators knew: "The ability to transmit the
 *    spaced letters with absolute correctness is the test of a strictly
 *    first-class sender" (Pope §377). A first letter keyed at a very
 *    different speed can be misheard (T as L) before the ear has the
 *    sender's speed. The tests in codes.test.ts pin the perfect cases.
 *
 * Feed it as the key moves: push(true, µs) when a mark ends (key up),
 * push(false, µs) when a gap ends (key down again). While the key stays up,
 * idle(µs since it went up) finishes the last letter and word without waiting
 * for the next press (schedule those calls with flushDelays). Each call returns
 * the text it decoded (only ever appended), ready for courier.receive().
 */
export class MorseKeyDecoder {
  readonly variant: MorseVariant;
  readonly timing: MorseTiming;
  readonly adapt: boolean;
  readonly unknown: string;
  /** Everything decoded so far. */
  text = '';
  /** Every stretch heard, with how it was classified. */
  readonly heard: HeardInterval[] = [];
  private unit: number;
  private readonly unit0: number;
  /** The stretches of the letter in progress: its marks and the gaps between them (index into `heard`). */
  private letter: { down: boolean; us: number; h: number }[] = [];
  private word = '';
  private flushed: 'none' | 'letter' | 'word' = 'none';
  private parenOpen = false;

  constructor(opts: MorseDecoderOptions) {
    this.variant = opts.variant ?? 'international';
    this.timing = opts.timing ?? defaultTiming(this.variant);
    this.adapt = opts.adapt ?? true;
    this.unknown = opts.unknown ?? '\uFFFD';
    this.unit0 = morseUnitUs(opts.wpm, this.variant, this.timing);
    this.unit = this.unit0;
  }

  /** The current estimate of the sender's dot, µs. */
  get unitUs(): number {
    return this.unit;
  }

  /** The current estimate of the sender's speed (PARIS words per minute). */
  get wpm(): number {
    return 60e6 / (this.unit * unitsPerWord(this.variant, this.timing));
  }

  /** The code of the letter being keyed now ('.-', American '.. .'), '' between letters. */
  get pending(): string {
    return this.reading(this.unit).codes.join(' ');
  }

  /** How long after the key goes up the current letter, and then the word, are over (at the current speed estimate). */
  get flushDelays(): { letterUs: number; wordUs: number } {
    const gaps = this.gapClasses();
    const li = gaps.findIndex((g) => g.what === 'letter-gap');
    const between = (a: number, b: number) => Math.sqrt(a * b) * this.unit;
    return {
      letterUs: between(gaps[li - 1].len, gaps[li].len),
      wordUs: between(gaps[li].len, gaps[li + 1].len),
    };
  }

  /** One completed stretch: down = it was a mark (key down), else a gap. */
  push(down: boolean, us: number): string {
    return down ? this.mark(us) : this.space(us);
  }

  /** The key has been up for `us` so far: finish the letter (and the word) if the pause is long enough. */
  idle(us: number): string {
    if (this.letter.length === 0 && this.flushed !== 'letter') return '';
    let out = '';
    if (us >= this.flushDelays.letterUs && this.flushed === 'none') {
      out += this.endLetter();
      this.flushed = 'letter';
    }
    // judged at the speed the finished letter taught
    if (us >= this.flushDelays.wordUs && this.flushed === 'letter') {
      out += this.endWord();
      this.flushed = 'word';
    }
    return out;
  }

  /** Finish whatever letter is in progress (end of input). */
  flush(): string {
    if (this.flushed !== 'none') return '';
    return this.endLetter();
  }

  private mark(us: number): string {
    const as = nearest(us / this.unit, MARK_CLASSES(this.timing));
    this.heard.push({ down: true, us, as });
    this.letter.push({ down: true, us, h: this.heard.length - 1 });
    this.flushed = 'none';
    // a dot is the shortest thing there is: follow it at once (dashes are followed when the letter is settled)
    if (this.adapt && as === 'dot') this.follow(us, 0.2);
    return '';
  }

  private space(us: number): string {
    const what = nearest(us / this.unit, this.gapClasses());
    let out = '';
    if (what === 'element-gap' || what === 'spaced-gap') {
      this.heard.push({ down: false, us, as: what });
      if (this.flushed === 'none' && this.letter.length) this.letter.push({ down: false, us, h: this.heard.length - 1 });
    } else {
      // the letter is over: settle it first, then judge whether this pause also ends the word,
      // at the speed that letter has just taught the ear
      if (this.flushed === 'none') out += this.endLetter();
      const word = nearest(us / this.unit, this.gapClasses()) === 'word-gap';
      this.heard.push({ down: false, us, as: word ? 'word-gap' : 'letter-gap' });
      if (word && this.flushed !== 'word') out += this.endWord();
    }
    this.flushed = 'none';
    return out;
  }

  private follow(sampleUs: number, weight: number): void {
    const next = this.unit + weight * (sampleUs - this.unit);
    this.unit = Math.min(this.unit0 * 2.5, Math.max(this.unit0 / 2.5, next));
  }

  private gapClasses(): { what: MorseInterval; len: number }[] {
    const t = this.timing;
    const g: { what: MorseInterval; len: number }[] = [{ what: 'element-gap', len: t.elementGap }];
    if (t.spacedGap !== undefined && t.spacedGap > t.elementGap && t.spacedGap < t.letterGap) g.push({ what: 'spaced-gap', len: t.spacedGap });
    g.push({ what: 'letter-gap', len: t.letterGap }, { what: 'word-gap', len: t.wordGap });
    return g;
  }

  /**
   * The letter buffer heard at dot length `u`: the letters it makes, whether
   * they are all real, how many runs had to be split at an internal space,
   * and how badly the durations fit (sum of squared log ratios).
   */
  private reading(u: number): { codes: string[]; valid: boolean; splits: number; error: number } {
    const groups: string[][] = [['']];
    let error = 0;
    for (const st of this.letter) {
      const classes = st.down ? MARK_CLASSES(this.timing) : this.gapClasses();
      const as = nearest(st.us / u, classes);
      error += (Math.log(st.us / u) - Math.log(lengthOf(as, this.timing))) ** 2;
      const g = groups[groups.length - 1];
      if (st.down) g[g.length - 1] += ELEMENT_CHAR[as] ?? '';
      else if (as === 'spaced-gap') g.push('');
      else if (as === 'letter-gap' || as === 'word-gap') groups.push(['']);
    }
    const v = this.variant;
    const codes: string[] = [];
    let splits = 0;
    for (const g of groups) {
      const segs = g.filter((s) => s.length > 0);
      if (!segs.length) continue;
      if (segs.length > 1 && charForMorse(segs.join(' '), v)) {
        codes.push(segs.join(' '));
        continue;
      }
      const before = codes.length;
      for (let i = 0; i < segs.length; i++) {
        const pair = i + 1 < segs.length ? segs[i] + ' ' + segs[i + 1] : '';
        if (pair && charForMorse(pair, v)) {
          codes.push(pair);
          i++;
        } else codes.push(segs[i]);
      }
      splits += codes.length - before - 1;
    }
    return { codes, valid: codes.length > 0 && codes.every((c) => charForMorse(c, v) !== null), splits, error };
  }

  private endLetter(): string {
    if (this.letter.length === 0) return '';
    let u = this.unit;
    let heard = this.reading(u);
    // only a reading that makes no sense sends the ear looking for another speed
    const plausible = heard.valid && heard.splits === 0 && heard.error / this.letter.length < PLAUSIBLE_ERROR;
    if (this.adapt && !plausible) {
      let bestCost = Infinity;
      for (const s of SCALES) {
        const r = this.reading(this.unit * s);
        if (!r.valid) continue;
        const cost = r.error + SPLIT_COST * r.splits + SPEED_COST * Math.log(s) ** 2;
        if (cost < bestCost - 1e-12) {
          bestCost = cost;
          heard = r;
          u = this.unit * s;
        }
      }
    }
    // the labels are now final; follow the sender's speed from this letter
    const marks = MARK_CLASSES(this.timing);
    const gaps = this.gapClasses();
    if (this.adapt) this.unit = Math.min(this.unit0 * 2.5, Math.max(this.unit0 / 2.5, u));
    for (const st of this.letter) {
      const as = nearest(st.us / u, st.down ? marks : gaps);
      this.heard[st.h].as = as;
      if (this.adapt && st.down && as !== 'dot') this.follow(st.us / lengthOf(as, this.timing), 0.15);
    }
    this.letter = [];
    let out = '';
    for (const code of heard.codes) {
      let c = charForMorse(code, this.variant) ?? this.unknown;
      if (c === '(') {
        c = this.parenOpen ? ')' : '(';
        this.parenOpen = !this.parenOpen;
      }
      if (this.variant === 'american' && (c === 'L' || c === '0')) {
        const prev = this.word.slice(-1);
        if (/[0-9]/.test(prev)) c = '0';
        else if (/[A-Z&]/.test(prev)) c = 'L';
      }
      out += c;
      this.word += c;
    }
    this.text += out;
    return out;
  }

  private endWord(): string {
    if (!this.word) return '';
    this.word = '';
    this.text += ' ';
    return ' ';
  }
}

/** The class whose nominal length is nearest to `ratio` on a logarithmic scale. */
function nearest(ratio: number, classes: readonly { what: MorseInterval; len: number }[]): MorseInterval {
  const r = Math.log(Math.max(ratio, 1e-9));
  let best = classes[0];
  for (const c of classes) if (Math.abs(r - Math.log(c.len)) < Math.abs(r - Math.log(best.len))) best = c;
  return best.what;
}

/** Decode a whole list of measured stretches (alternating or not) at an expected speed. */
export function decodeKeying(
  steps: readonly { down: boolean; us: number }[],
  wpm: number,
  variant: MorseVariant = 'international',
  opts: Omit<MorseDecoderOptions, 'wpm' | 'variant'> = {},
): { text: string; heard: HeardInterval[]; unitUs: number } {
  const d = new MorseKeyDecoder({ ...opts, wpm, variant });
  for (const s of steps) d.push(s.down, s.us);
  d.flush();
  return { text: d.text, heard: d.heard, unitUs: d.unitUs };
}

// --- Codecs ----------------------------------------------------------------------

export const morseInternational: Codec = {
  name: 'Morse (International)',
  encode: (text) => encodeMorse(text, { variant: 'international' }),
  decode: (units) => decodeMorse(units, { variant: 'international' }),
};

export const morseAmerican: Codec = {
  name: 'Morse (American)',
  encode: (text) => encodeMorse(text, { variant: 'american' }),
  decode: (units) => decodeMorse(units, { variant: 'american' }),
};
