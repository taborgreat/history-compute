/**
 * Speech, headless: how a spoken message is represented on the Bench.
 *
 * The voice is the telephone's "code": both ends share a spoken language, and
 * the line carries the sound itself. With no microphone (tests, auto-carry,
 * the test voice) a person's speech is represented as:
 *
 *  1. WORDS IN TIME (planWords): the text is split into spoken words, each
 *     with the whitespace after it. A word lasts as long as its syllables take
 *     at the speaking rate (default 4 syllables a second: Cruttenden 2014,
 *     about 4 syllables a second for English), followed by a pause: 450 ms
 *     after . ! ?, 220 ms after , ; :, 40 ms between words. That comes to about
 *     140–170 words a minute for ordinary sentences; English telephone
 *     conversation runs about 196 words a minute overall (Yuan, Liberman and
 *     Cieri 2006).
 *  2. A VOICE-LIKE WAVE for each word (renderWord): a formant synthesizer. A
 *     glottal pulse train at the speaker's pitch (about 120 Hz for a man, 210 Hz
 *     for a woman: Fletcher 1929, Baken 2000) is shaped by three formant
 *     resonances per syllable, taken from Peterson and Barney's (1952) averages
 *     for the vowel the spelling suggests, with noise for s, sh, f and th and
 *     a burst for p, t and k. It is NOT intelligible speech: it has the rhythm,
 *     pitch, loudness and spectrum of a voice, which is all a transmitter,
 *     a line and a receiver can respond to. Its loudness at the mouthpiece is
 *     about 2 Pa rms while voicing (Fletcher 1929: about 1 µW/cm² an inch from
 *     the lips).
 *  3. WHETHER A LISTENER CATCHES EACH WORD (catchChance): from the ratio of the
 *     voice to the noise at the listener's receiver during that word. The
 *     curve is assumed (50% at +3 dB, 92% at +9 dB, 8% at −3 dB), in the
 *     spirit of Fletcher's articulation tests, not taken from them.
 *
 * Everything here is pure and deterministic: the same word, voice and seed
 * give the same samples.
 */
import type { Time } from '../../core/time';
import { Biquad, clamp, OnePoleLow, VOICE_RATE } from './dsp';

export interface Voice {
  id: string;
  /** 'a man', 'a woman' */
  name: string;
  /** Speaking pitch (the glottis's fundamental), Hz. */
  f0: number;
  /** Formants relative to men's averages (a shorter vocal tract has higher formants). */
  formantScale: number;
  /** RMS sound pressure at the mouthpiece while voicing, Pa. */
  level: number;
}

/** Voices on the Bench: pitches inside the ranges Fletcher (1929) and Baken (2000) give. */
export const VOICES = {
  man: { id: 'man', name: 'a man', f0: 118, formantScale: 1, level: 2 },
  woman: { id: 'woman', name: 'a woman', f0: 212, formantScale: 1.16, level: 2 },
  /** A second woman's voice, a little higher (the operator). */
  operator: { id: 'operator', name: 'the operator', f0: 236, formantScale: 1.18, level: 2 },
  /** A deeper man's voice. */
  elder: { id: 'elder', name: 'an older man', f0: 102, formantScale: 0.97, level: 2 },
} as const satisfies Record<string, Voice>;

/** Syllables a second while speaking (Cruttenden 2014: about 4 for English). */
export const SYLLABLES_PER_SECOND = 4;

// --- words in time ---------------------------------------------------------------

export interface SpokenWord {
  /** The token as written ('safely.'). Empty for a pause only. */
  text: string;
  /** The whitespace after it in the message. */
  sep: string;
  /** Code points of text + sep: how far the message moves on when it has been said. */
  chars: number;
  syllables: number;
  /** How long the voiced word lasts, µs. */
  dur: Time;
  /** The pause after it, µs. */
  pause: Time;
  /** It ends a question (the pitch rises). */
  question: boolean;
}

const VOWELS = 'aeiouy';
const isLetter = (c: string) => /\p{L}/u.test(c);
const isDigit = (c: string) => c >= '0' && c <= '9';
const DIGIT_SYLLABLES: Record<string, number> = { '0': 2, '1': 1, '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 2, '8': 1, '9': 1 };

/** Plain lowercase letters (accents removed), for working out how a word sounds. */
function plain(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Syllables in a word as written: vowel groups, less a silent final e; digits by their names. */
export function countSyllables(token: string): number {
  return syllabify(token).length;
}

export interface Syllable {
  onset: string;
  nucleus: string;
  coda: string;
}

/** Split a written word into rough syllables (onset consonants, vowel group, coda). */
export function syllabify(token: string): Syllable[] {
  const out: Syllable[] = [];
  // digits are spoken by name: 'seven' is two syllables
  const w = plain(token);
  let letters = '';
  const flush = () => {
    if (letters) out.push(...syllabifyLetters(letters));
    letters = '';
  };
  for (const c of w) {
    if (isDigit(c)) {
      flush();
      const names: Record<string, Syllable[]> = {
        '0': [s('z', 'ee', ''), s('r', 'o', '')],
        '1': [s('w', 'u', 'n')],
        '2': [s('t', 'oo', '')],
        '3': [s('thr', 'ee', '')],
        '4': [s('f', 'o', 'r')],
        '5': [s('f', 'ie', 'v')],
        '6': [s('s', 'i', 'ks')],
        '7': [s('s', 'e', ''), s('v', 'e', 'n')],
        '8': [s('', 'ey', 't')],
        '9': [s('n', 'ie', 'n')],
      };
      out.push(...(names[c] ?? []).slice(0, DIGIT_SYLLABLES[c]));
    } else if (/[a-z]/.test(c)) letters += c;
    else if (isLetter(c)) letters += 'a'; // a letter outside a–z: take it as a vowel sound
    else flush();
  }
  flush();
  return out;
}

function s(onset: string, nucleus: string, coda: string): Syllable {
  return { onset, nucleus, coda };
}

function syllabifyLetters(w: string): Syllable[] {
  // vowel groups; 'y' at the start of the word is a consonant
  const groups: { at: number; len: number }[] = [];
  for (let i = 0; i < w.length; ) {
    const isV = VOWELS.includes(w[i]) && !(w[i] === 'y' && i === 0);
    if (!isV) {
      i++;
      continue;
    }
    let j = i;
    while (j < w.length && VOWELS.includes(w[j])) j++;
    groups.push({ at: i, len: j - i });
    i = j;
  }
  // a silent final e ('write', 'safe'): drop it, unless it is the only vowel ('the') or makes 'le' ('table')
  const last = groups[groups.length - 1];
  if (groups.length > 1 && last.len === 1 && w[last.at] === 'e' && last.at === w.length - 1 && !(w.length >= 3 && w[w.length - 2] === 'l' && !VOWELS.includes(w[w.length - 3]))) {
    groups.pop();
  }
  // a silent e before a suffix ('safely', 'careful', 'statement')
  for (let k = groups.length - 2; k >= 0; k--) {
    const gk = groups[k];
    if (gk.len !== 1 || w[gk.at] !== 'e' || gk.at < 2) continue;
    const before = w[gk.at - 1];
    const vowelBefore = VOWELS.includes(w[gk.at - 2]);
    if (!VOWELS.includes(before) && vowelBefore && /^(ly|ful|ment|ness|less|some|ty)/.test(w.slice(gk.at + 1))) groups.splice(k, 1);
  }
  // 'es'/'ed' endings after most consonants are not syllables ('lines', 'asked'), except after s/z/t/d sounds
  const lg = groups[groups.length - 1];
  if (groups.length > 1 && lg && w[lg.at] === 'e' && lg.len === 1 && lg.at === w.length - 2 && (w.endsWith('es') || w.endsWith('ed'))) {
    const before = w[lg.at - 1];
    const keep = w.endsWith('ed') ? before === 't' || before === 'd' : 'sxzc'.includes(before) || w.endsWith('ges') || w.endsWith('ches') || w.endsWith('shes');
    if (!keep) groups.pop();
  }
  if (!groups.length) return [{ onset: w, nucleus: 'u', coda: '' }]; // 'hmm', 'Mr', 'st': one syllable
  const out: Syllable[] = [];
  let cursor = 0;
  groups.forEach((g, k) => {
    const next = groups[k + 1];
    const between = next ? next.at - (g.at + g.len) : 0;
    // consonants between two vowels: one goes with the next syllable, the rest stay
    const codaEnd = next ? g.at + g.len + Math.max(0, between - 1) : w.length;
    out.push({ onset: w.slice(cursor, g.at), nucleus: w.slice(g.at, g.at + g.len), coda: w.slice(g.at + g.len, codaEnd) });
    cursor = codaEnd;
  });
  return out;
}

/** Split text into spoken words: each token keeps its punctuation and the whitespace after it. */
export function tokenize(text: string): { lead: string; tokens: { text: string; sep: string }[] } {
  const cs = Array.from(text);
  let i = 0;
  let lead = '';
  while (i < cs.length && /\s/u.test(cs[i])) lead += cs[i++];
  const tokens: { text: string; sep: string }[] = [];
  while (i < cs.length) {
    let t = '';
    while (i < cs.length && !/\s/u.test(cs[i])) t += cs[i++];
    let sep = '';
    while (i < cs.length && /\s/u.test(cs[i])) sep += cs[i++];
    tokens.push({ text: t, sep });
  }
  return { lead, tokens };
}

function pauseAfter(text: string, sep: string): Time {
  if (sep.includes('\n')) return 450_000;
  const last = Array.from(text).at(-1) ?? '';
  if ('.!?'.includes(last)) return 450_000;
  if (',;:'.includes(last)) return 220_000;
  if ('—–-…'.includes(last)) return 200_000;
  return 40_000;
}

/** The words of `text` in time, spoken at `syllablesPerSecond`. */
export function planWords(text: string, syllablesPerSecond = SYLLABLES_PER_SECOND): { lead: string; words: SpokenWord[] } {
  const { lead, tokens } = tokenize(text);
  const words = tokens.map((t) => {
    const syllables = countSyllables(t.text);
    const dur = syllables > 0 ? Math.max(120_000, Math.round((syllables / syllablesPerSecond) * 1e6)) : 0;
    return {
      text: t.text,
      sep: t.sep,
      chars: Array.from(t.text).length + Array.from(t.sep).length,
      syllables,
      dur,
      pause: pauseAfter(t.text, t.sep),
      question: t.text.endsWith('?'),
    };
  });
  return { lead, words };
}

/** Words a minute for a plan (voiced time and pauses, the last pause excluded). */
export function wordsPerMinute(words: SpokenWord[]): number {
  const spoken = words.filter((w) => w.syllables > 0);
  if (!spoken.length) return 0;
  const total = words.reduce((s, w) => s + w.dur + w.pause, 0) - (words.at(-1)?.pause ?? 0);
  return spoken.length / (total / 60e6);
}

// --- understanding -----------------------------------------------------------------

/**
 * The chance a listener catches a word, from the voice-to-noise ratio at their
 * receiver during it, dB. Assumed curve (see the header).
 */
export function catchChance(snrDb: number): number {
  return 1 / (1 + Math.exp(-(snrDb - 3) / 2.5));
}

// --- the voice-like wave -------------------------------------------------------------

/** Peterson and Barney (1952), men's average formants F1, F2, F3 (Hz). */
const FORMANTS = {
  iy: [270, 2290, 3010], // heed
  ih: [390, 1990, 2550], // hid
  eh: [530, 1840, 2480], // head
  ae: [660, 1720, 2410], // had
  ah: [730, 1090, 2440], // hod
  aw: [570, 840, 2410], // hawed
  uh: [440, 1020, 2240], // hood
  oo: [300, 870, 2240], // who'd
  u: [640, 1190, 2390], // hud
  er: [490, 1350, 1690], // heard
} as const;
type VowelId = keyof typeof FORMANTS;

/** The vowel sound (or a glide between two) a spelling suggests. Rough, as English spelling is. */
function vowelFor(nucleus: string, coda: string, magicE: boolean): [VowelId, VowelId] {
  const n = nucleus;
  if (n.length > 1) {
    if (n === 'ee' || n === 'ea' || n === 'ie' || n === 'ei') return ['iy', 'iy'];
    if (n === 'oo') return ['oo', 'oo'];
    if (n === 'ou' || n === 'ow') return ['ah', 'uh'];
    if (n === 'oa' || n === 'oe') return ['aw', 'uh'];
    if (n === 'ai' || n === 'ay' || n === 'ey') return ['eh', 'iy'];
    if (n === 'au' || n === 'aw') return ['aw', 'aw'];
    if (n === 'oi' || n === 'oy') return ['aw', 'iy'];
    if (n === 'ue' || n === 'ui') return ['oo', 'oo'];
    return vowelFor(n[0], coda, magicE);
  }
  if (coda.startsWith('r') && 'eiu'.includes(n)) return ['er', 'er'];
  switch (n) {
    case 'a':
      return magicE ? ['eh', 'iy'] : coda.startsWith('r') ? ['ah', 'ah'] : ['ae', 'ae'];
    case 'e':
      return magicE ? ['iy', 'iy'] : ['eh', 'eh'];
    case 'i':
      return magicE ? ['ah', 'iy'] : ['ih', 'ih'];
    case 'o':
      return magicE ? ['aw', 'uh'] : coda.startsWith('r') ? ['aw', 'aw'] : ['ah', 'ah'];
    case 'u':
      return magicE ? ['oo', 'oo'] : ['u', 'u'];
    case 'y':
      return ['ih', 'ih'];
    default:
      return ['u', 'u'];
  }
}

type ConsonantKind = 'fricative' | 'hiss' | 'stop' | 'voiced' | 'aspirate' | 'none';

function consonantKind(cluster: string): { kind: ConsonantKind; hz: number } {
  if (!cluster) return { kind: 'none', hz: 0 };
  if (/sh|ch|j|ge/.test(cluster)) return { kind: 'hiss', hz: 2500 };
  if (/[szcx]/.test(cluster)) return { kind: 'hiss', hz: 3300 };
  if (/th|[fv]/.test(cluster)) return { kind: 'fricative', hz: 2600 };
  if (/[ptkbdgq]/.test(cluster)) return { kind: 'stop', hz: /[tdk]/.test(cluster) ? 3000 : /[kgq]/.test(cluster) ? 1900 : 1100 };
  if (/h/.test(cluster)) return { kind: 'aspirate', hz: 1500 };
  if (/[mnlrwy]/.test(cluster)) return { kind: 'voiced', hz: 300 };
  return { kind: 'none', hz: 0 };
}

/** A small seeded generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable number for a string. */
export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A formant: a resonance whose frequency can glide (coefficients updated every few samples). */
class Formant {
  private readonly bq = Biquad.bandpass(500, 5);
  private hz = -1;
  constructor(private readonly bw: number) {}
  tune(hz: number): void {
    if (Math.abs(hz - this.hz) < 2) return;
    this.hz = hz;
    // keep the filter's memory: only the coefficients change
    this.bq.retune(Biquad.bandpass(hz, hz / this.bw));
  }
  step(x: number): number {
    return this.bq.step(x);
  }
}

export interface RenderOptions {
  /** How long the word lasts, µs (planWords gives it). */
  dur: Time;
  /** A question rises at its end; a statement's last word falls. */
  contour?: 'rise' | 'fall' | 'level';
  /** Seed for this rendering (the word's place in what is said), so repeats differ slightly. */
  seed?: number;
  /** 0–1: how far through the sentence (the pitch drifts down as breath runs out). */
  sentencePos?: number;
}

/**
 * One word as a voice-like wave: sound pressure at the mouthpiece, Pa, at
 * VOICE_RATE. Silence for a word with no syllables.
 */
export function renderWord(word: string, voice: Voice, o: RenderOptions): Float32Array {
  const n = Math.max(0, Math.round((o.dur / 1e6) * VOICE_RATE));
  const out = new Float32Array(n);
  const syl = syllabify(word);
  if (!n || !syl.length) return out;
  const rand = seededRandom(hashText(word + '|' + voice.id) ^ (o.seed ?? 0));
  const sr = VOICE_RATE;
  const per = n / syl.length;
  const f = [new Formant(80), new Formant(110), new Formant(170)];
  const gains = [1, 0.55, 0.28];
  const hiss = Biquad.bandpass(3300, 2);
  const shh = Biquad.bandpass(2500, 2);
  const fric = Biquad.bandpass(2600, 0.8);
  const burstF = Biquad.bandpass(2000, 1.2);
  const nasal = new OnePoleLow(320);
  const tilt = new OnePoleLow(1800);
  const drift = 1 - 0.08 * (o.sentencePos ?? 0);
  let phase = rand();
  let prevG = 0;
  let voicedSq = 0;
  let voicedN = 0;
  const lastNucleus = syl[syl.length - 1];
  const wordMagic = /[^aeiouy]e$/.test(plain(word)) && syl.length >= 1;
  for (let k = 0; k < syl.length; k++) {
    const sy = syl[k];
    const magic = k === syl.length - 1 && wordMagic && sy === lastNucleus && sy.nucleus.length === 1;
    const [va, vb] = vowelFor(sy.nucleus, sy.coda, magic);
    const A = FORMANTS[va].map((x) => x * voice.formantScale);
    const B = FORMANTS[vb].map((x) => x * voice.formantScale);
    const on = consonantKind(sy.onset);
    const off = consonantKind(sy.coda);
    const s0 = Math.round(k * per);
    const s1 = Math.round((k + 1) * per);
    const len = s1 - s0;
    // the onset consonant takes the first part of the syllable, the coda the last
    const onLen = on.kind === 'none' ? 0 : on.kind === 'stop' ? Math.round(len * 0.16) : on.kind === 'voiced' ? Math.round(len * 0.14) : Math.round(len * 0.26);
    const offLen = off.kind === 'hiss' || off.kind === 'fricative' ? Math.round(len * 0.24) : off.kind === 'stop' ? Math.round(len * 0.12) : 0;
    const vStart = s0 + onLen;
    const vEnd = s1 - offLen;
    const stress = k === 0 ? 1.06 : 1;
    for (let i = s0; i < s1; i++) {
      const tWord = i / n;
      // pitch: a little stress at the start, the sentence's drift, a rise or fall at the end
      let pitch = voice.f0 * drift * stress * (1 + 0.04 * Math.sin(2 * Math.PI * (tWord * 1.3 + rand() * 0.002)));
      if (o.contour === 'rise') pitch *= 1 + 0.3 * Math.max(0, tWord - 0.5) * 2;
      else if (o.contour === 'fall') pitch *= 1 - 0.12 * Math.max(0, tWord - 0.4) / 0.6;
      if ((i - s0) % 16 === 0) {
        const u = vEnd > vStart ? clamp((i - vStart) / (vEnd - vStart), 0, 1) : 0;
        for (let j = 0; j < 3; j++) f[j].tune(A[j] + (B[j] - A[j]) * u);
      }
      // the glottis: a smooth pulse each period, differentiated (the lips radiate the change)
      phase += pitch / sr;
      if (phase >= 1) phase -= 1;
      const g = phase < 0.6 ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.6)) : phase < 0.8 ? Math.cos((Math.PI * (phase - 0.6)) / 0.4) : 0;
      const src = tilt.step(g - prevG) * 12 + (rand() * 2 - 1) * 0.02;
      prevG = g;
      const voiced = f[0].step(src) * gains[0] + f[1].step(src) * gains[1] + f[2].step(src) * gains[2];
      const noise = rand() * 2 - 1;
      let x = 0;
      if (i < vStart) {
        // the onset consonant
        const u = (i - s0) / Math.max(1, onLen);
        if (on.kind === 'hiss') x = (on.hz < 3000 ? shh : hiss).step(noise) * 0.5 * Math.sin(Math.PI * u);
        else if (on.kind === 'fricative') x = fric.step(noise) * 0.22 * Math.sin(Math.PI * u);
        else if (on.kind === 'aspirate') x = voiced * 0.02 + burstF.step(noise) * 0.12 * Math.sin(Math.PI * u);
        else if (on.kind === 'stop') x = u > 0.7 ? burstF.step(noise) * 0.6 * (1 - (u - 0.7) / 0.3) : 0; // closure, then the burst
        else if (on.kind === 'voiced') x = nasal.step(voiced) * 0.9 * Math.min(1, u * 3);
      } else if (i >= vEnd) {
        const u = (i - vEnd) / Math.max(1, offLen);
        if (off.kind === 'hiss') x = (off.hz < 3000 ? shh : hiss).step(noise) * 0.45 * (1 - u);
        else if (off.kind === 'fricative') x = fric.step(noise) * 0.2 * (1 - u);
        else x = 0; // a stop's closure
      } else {
        // the vowel, rising in and falling away
        const a = Math.min(1, (i - vStart) / (0.03 * sr));
        const r = Math.min(1, (vEnd - i) / (0.04 * sr));
        x = voiced * a * r;
        voicedSq += x * x;
        voicedN++;
      }
      out[i] = x;
    }
  }
  // scale so the voiced part has the voice's loudness
  const vr = voicedN ? Math.sqrt(voicedSq / voicedN) : 0;
  const k = vr > 0 ? voice.level / vr : 0;
  const peak = voice.level * 4;
  for (let i = 0; i < n; i++) out[i] = clamp(out[i] * k, -peak, peak);
  // fade the very ends so a word never clicks
  const fade = Math.min(n >> 1, Math.round(0.004 * sr));
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade;
    out[n - 1 - i] *= i / fade;
  }
  return out;
}
