/**
 * Cuneiform: a small, real sign set (born at M2). Pure TypeScript: no DOM.
 *
 * What a scribe on the M2 bench can write:
 *  - NUMBERS with the real number signs: one to nine vertical wedges (DIŠ),
 *    ten to fifty corner wedges (U, the Winkelhaken). Above 59 the Old
 *    Babylonian place-value way: a digit for the sixties, another for the
 *    ones, and no zero (so 60 is written exactly like 1).
 *  - WORD SIGNS (logograms) with their Sumerian readings: UDU sheep, UR5.RA
 *    an (interest-bearing) loan, ŠE barley, GU4 ox, KÙ.BABBAR silver, and a
 *    handful more. In an Akkadian letter they stand in capitals, as here.
 *  - Everything else SPELLED BY SOUND with Old Babylonian syllable signs
 *    (ba, bi, bu, ... ab, ib, ub, ...), the way scribes wrote foreign names.
 *    The sounds are taken from English spelling by simple rules: Akkadian had
 *    no o, e is written with the i-signs (bi was also read be), f becomes p,
 *    v and w the PI sign (wa, wi, wu), h is ḫ. A sound with no vowel can't be
 *    written: every sign has one.
 *
 * Units (contracts/thread Unit): one per sign, `code` its reading as
 * Assyriologists transliterate it (numbers as digits, word signs in CAPITALS,
 * syllables in lower case); a 'gap' unit between words. decode() reads only
 * the readings, the way the far end reads the signs, so decode(encode(t)) is
 * what the far end receives: lower case, no punctuation, words by their sound.
 *
 * Sign forms: the glyphs are Unicode's (Cuneiform block, sign names after
 * Borger's Mesopotamisches Zeichenlexikon); fonts draw them in their
 * Neo-Assyrian shapes, later than an Old Babylonian scribe's. `wedges` counts
 * the wedges in that standard shape, by eye: it is only used for timing.
 *
 * Sources: R. Borger, Mesopotamisches Zeichenlexikon (2nd ed., 2010) for sign
 * names and values; J. Huehnergard, A Grammar of Akkadian (3rd ed., 2011),
 * sign list, for the Old Babylonian syllabary (PI = wa/wi/wu, as in a-wi-lum);
 * the Pennsylvania Sumerian Dictionary (ePSD) for udu, ur5-ra, še, gu4, maš2,
 * kù-babbar, ì, é, dumu, lugal, dingir, u4, iti, kaskal, a-šà, dub, lú, munus,
 * uru, ninda, kaš, túg, anše, gal, kur, šeš, urudu, šu ba-ti; the Unicode
 * Cuneiform and Cuneiform Numbers blocks for the code points.
 */
import type { Unit } from '../contracts/thread';
import type { Codec } from './common';

export interface Sign {
  /** Sign name (Borger): 'LU', 'ḪI×AŠ2'. */
  name: string;
  /** The Unicode character. */
  glyph: string;
  /** Wedges in the standard form, counted by eye (timing only). */
  wedges: number;
}

const sign = (name: string, cp: number, wedges: number): Sign => ({ name, glyph: String.fromCodePoint(cp), wedges });

/** Every sign the bench's scribe knows, by key. */
export const SIGNS = {
  // numbers
  DIŠ: sign('DIŠ', 0x12079, 1),
  MIN: sign('MIN', 0x1222b, 2),
  '3DIŠ': sign('3(DIŠ)', 0x12408, 3),
  '4DIŠ': sign('4(DIŠ)', 0x12409, 4),
  '5DIŠ': sign('5(DIŠ)', 0x1240a, 5),
  '6DIŠ': sign('6(DIŠ)', 0x1240b, 6),
  '7DIŠ': sign('7(DIŠ)', 0x1240c, 7),
  '8DIŠ': sign('8(DIŠ)', 0x1240d, 8),
  '9DIŠ': sign('9(DIŠ)', 0x1240e, 9),
  U: sign('U', 0x1230b, 1),
  '2U': sign('2(U)', 0x12399, 2),
  '3U': sign('3(U)', 0x1230d, 3),
  '4U': sign('4(U)', 0x1240f, 4),
  '5U': sign('5(U)', 0x12410, 5),
  // vowels
  A: sign('A', 0x12000, 3),
  I: sign('I', 0x1213f, 5),
  Ú: sign('Ú', 0x12311, 8),
  // consonant + vowel
  BA: sign('BA', 0x12040, 4),
  BI: sign('BI', 0x12049, 7),
  BU: sign('BU', 0x1204d, 4),
  DA: sign('DA', 0x12055, 8),
  DI: sign('DI', 0x12072, 5),
  DU: sign('DU', 0x1207a, 4),
  GA: sign('GA', 0x120b5, 11),
  GI: sign('GI', 0x12100, 7),
  GU: sign('GU', 0x12116, 8),
  ḪA: sign('ḪA', 0x12129, 5),
  ḪI: sign('ḪI', 0x1212d, 4),
  ḪU: sign('ḪU', 0x12137, 4),
  KA: sign('KA', 0x12157, 9),
  KI: sign('KI', 0x121a0, 7),
  KU: sign('KU', 0x121aa, 5),
  LA: sign('LA', 0x121b7, 8),
  LI: sign('LI', 0x121f7, 10),
  LU: sign('LU', 0x121fb, 6),
  MA: sign('MA', 0x12220, 5),
  MI: sign('MI', 0x1222a, 7),
  MU: sign('MU', 0x1222c, 7),
  NA: sign('NA', 0x1223e, 7),
  NI: sign('NI', 0x1224c, 5),
  NU: sign('NU', 0x12261, 3),
  PA: sign('PA', 0x1227a, 3),
  PI: sign('PI', 0x1227f, 4),
  RA: sign('RA', 0x1228f, 7),
  RI: sign('RI', 0x12291, 6),
  RU: sign('RU', 0x12292, 4),
  SA: sign('SA', 0x12293, 7),
  SI: sign('SI', 0x122db, 4),
  SU: sign('SU', 0x122e2, 9),
  ŠA: sign('ŠA', 0x122ad, 6),
  IGI: sign('IGI', 0x12146, 3),
  ŠU: sign('ŠU', 0x122d7, 5),
  ŠE: sign('ŠE', 0x122ba, 6),
  TA: sign('TA', 0x122eb, 5),
  TI: sign('TI', 0x122fe, 4),
  TU: sign('TU', 0x12305, 9),
  ZA: sign('ZA', 0x1235d, 4),
  ZI: sign('ZI', 0x12363, 9),
  ZU: sign('ZU', 0x1236a, 7),
  IA: sign('I.A', 0x12140, 8),
  // vowel + consonant
  AB: sign('AB', 0x1200a, 4),
  IB: sign('IB', 0x12141, 8),
  UB: sign('UB', 0x12312, 4),
  AD: sign('AD', 0x1201c, 7),
  Á: sign('Á', 0x12009, 9),
  UD: sign('UD', 0x12313, 3),
  AK: sign('AK', 0x1201d, 7),
  IG: sign('IG', 0x12145, 9),
  UG: sign('UG (PIRIG×UD)', 0x1228c, 14),
  AḪ: sign('AḪ (ḪI×NUN)', 0x12134, 8),
  AL: sign('AL', 0x12020, 7),
  IL: sign('IL', 0x1214b, 11),
  UL: sign('UL (U.GUD)', 0x1230c, 6),
  AM: sign('AM (GUD×KUR)', 0x12120, 6),
  IM: sign('IM', 0x1214e, 6),
  UM: sign('UM', 0x1231d, 7),
  AN: sign('AN', 0x1202d, 4),
  IN: sign('IN', 0x12154, 9),
  UN: sign('UN', 0x12326, 12),
  AR: sign('AR (IGI.RI)', 0x12148, 10),
  IR: sign('IR', 0x12155, 5),
  UR: sign('UR', 0x12328, 4),
  AZ: sign('AZ (PIRIG×ZA)', 0x1228d, 14),
  GIŠ: sign('GIŠ', 0x12111, 3),
  AŠ: sign('AŠ', 0x12038, 1),
  IŠ: sign('IŠ', 0x12156, 6),
  UŠ: sign('UŠ', 0x12351, 6),
  // word signs
  ḪAR: sign('ḪAR (ḪI×AŠ2)', 0x1212f, 8),
  GUD: sign('GUD', 0x1211e, 5),
  MAŠ2: sign('MAŠ2', 0x12227, 5),
  KÙ: sign('KÙ', 0x121ac, 8),
  É: sign('É', 0x1208d, 7),
  TUR: sign('TUR', 0x12309, 6),
  LUGAL: sign('LUGAL', 0x12217, 11),
  ITI: sign('ITI (UD×U.U.U)', 0x12317, 8),
  KASKAL: sign('KASKAL', 0x1219c, 4),
  ŠA3: sign('ŠA3', 0x122ae, 6),
  DUB: sign('DUB', 0x1207e, 10),
  LÚ: sign('LÚ', 0x121fd, 7),
  SAL: sign('SAL', 0x122a9, 3),
  URU: sign('URU', 0x12337, 6),
  GAR: sign('GAR', 0x120fb, 3),
  TÚG: sign('TÚG', 0x12306, 5),
  ANŠE: sign('ANŠE', 0x12032, 10),
  GAL: sign('GAL', 0x120f2, 6),
  KUR: sign('KUR', 0x121b3, 3),
  ŠEŠ: sign('ŠEŠ', 0x122c0, 6),
  URUDU: sign('URUDU', 0x1234f, 6),
} as const satisfies Record<string, Sign>;

export type SignKey = keyof typeof SIGNS;

/** One sign as used in a word: the sign and the reading it is used for here. */
export interface SignUse {
  key: SignKey;
  sign: Sign;
  /** Its reading in this word, transliterated: '10', 'UDU', 'wa', 'ú'. */
  value: string;
}

export type WordKind = 'number' | 'logogram' | 'syllabic';

export interface CuneiformWord {
  /** The source word as it was in the text. */
  source: string;
  kind: WordKind;
  signs: SignUse[];
  /** The whole word transliterated: '10', 'UR5.RA', 'wa-at'. */
  translit: string;
  /** What the far end reads it as: 'ten', 'owed', 'wat'. */
  reading: string;
  /** For word signs: the Sumerian word ('udu') and its meaning ('sheep'). */
  sumerian?: string;
  gloss?: string;
}

// ---- numbers -----------------------------------------------------------------------------

const UNIT_SIGNS: SignKey[] = ['DIŠ', 'MIN', '3DIŠ', '4DIŠ', '5DIŠ', '6DIŠ', '7DIŠ', '8DIŠ', '9DIŠ'];
const TEN_SIGNS: SignKey[] = ['U', '2U', '3U', '4U', '5U'];

const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** 'ten' → 10, 'twenty-one' → 21, '42' → 42; null if not a number. */
export function parseNumber(word: string): number | null {
  const w = word.toLowerCase();
  if (/^\d+$/.test(w)) return Number(w);
  const i = SMALL.indexOf(w);
  if (i > 0) return i;
  const parts = w.split('-');
  const t = TENS.indexOf(parts[0]);
  if (t >= 2) {
    if (parts.length === 1) return t * 10;
    const u = SMALL.indexOf(parts[1]);
    if (parts.length === 2 && u >= 1 && u <= 9) return t * 10 + u;
  }
  return null;
}

/** 10 → 'ten', 21 → 'twenty-one', 150 → '150'. */
export function numberWord(n: number): string {
  if (n > 0 && n < 20) return SMALL[n];
  if (n >= 20 && n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + SMALL[n % 10] : '');
  return String(n);
}

/** The signs for one base-60 digit (1–59): the tens, then the ones. */
function digitSigns(d: number): SignUse[] {
  const out: SignUse[] = [];
  const tens = Math.floor(d / 10);
  const ones = d % 10;
  if (tens) out.push(use(TEN_SIGNS[tens - 1], String(tens * 10)));
  if (ones) out.push(use(UNIT_SIGNS[ones - 1], String(ones)));
  return out;
}

/** The base-60 digits of n, most significant first. */
function sexagesimal(n: number): number[] {
  const out: number[] = [];
  let x = Math.floor(n);
  do {
    out.unshift(x % 60);
    x = Math.floor(x / 60);
  } while (x > 0);
  return out;
}

function writeNumber(source: string, n: number): CuneiformWord | null {
  if (!(n > 0)) return null;
  const digits = sexagesimal(n);
  // no zero sign: an empty place is simply not written (60 looks just like 1)
  const written = digits.filter((d) => d > 0);
  const signs = written.flatMap(digitSigns);
  const translit = written.map((d) => String(d)).join(',');
  return { source, kind: 'number', signs, translit, reading: numberWord(readSexagesimal(translit)) };
}

function readSexagesimal(translit: string): number {
  return translit.split(',').reduce((v, d) => v * 60 + Number(d), 0);
}

// ---- word signs -------------------------------------------------------------------------------

export interface Logogram {
  /** English words written with it. */
  words: string[];
  /** What the far end reads it as. */
  gloss: string;
  /** The Sumerian word, as the dictionary gives it. */
  sumerian: string;
  /** Its signs, and their readings in capitals as in an Akkadian letter. */
  signs: [SignKey, string][];
}

export const LOGOGRAMS: Logogram[] = [
  { gloss: 'sheep', words: ['sheep'], sumerian: 'udu', signs: [['LU', 'UDU']] },
  { gloss: 'owed', words: ['owed', 'owe', 'owes', 'owing', 'debt', 'debts', 'loan', 'loans'], sumerian: 'ur₅-ra (an interest-bearing loan)', signs: [['ḪAR', 'UR5'], ['RA', 'RA']] },
  { gloss: 'barley', words: ['barley', 'grain', 'corn'], sumerian: 'še', signs: [['ŠE', 'ŠE']] },
  { gloss: 'oxen', words: ['ox', 'oxen', 'cow', 'cows', 'cattle', 'bull', 'bulls'], sumerian: 'gu₄', signs: [['GUD', 'GU4']] },
  { gloss: 'goats', words: ['goat', 'goats'], sumerian: 'maš₂', signs: [['MAŠ2', 'MAŠ2']] },
  { gloss: 'silver', words: ['silver'], sumerian: 'kù-babbar', signs: [['KÙ', 'KÙ'], ['UD', 'BABBAR']] },
  { gloss: 'gold', words: ['gold'], sumerian: 'kù-sig₁₇', signs: [['KÙ', 'KÙ'], ['GI', 'SIG17']] },
  { gloss: 'copper', words: ['copper'], sumerian: 'urudu', signs: [['URUDU', 'URUDU']] },
  { gloss: 'oil', words: ['oil'], sumerian: 'ì', signs: [['NI', 'Ì']] },
  { gloss: 'house', words: ['house', 'houses', 'temple', 'home'], sumerian: 'é', signs: [['É', 'É']] },
  { gloss: 'son', words: ['son', 'sons'], sumerian: 'dumu', signs: [['TUR', 'DUMU']] },
  { gloss: 'king', words: ['king', 'kings'], sumerian: 'lugal', signs: [['LUGAL', 'LUGAL']] },
  { gloss: 'god', words: ['god', 'gods'], sumerian: 'dingir', signs: [['AN', 'DINGIR']] },
  { gloss: 'day', words: ['day', 'days'], sumerian: 'u₄', signs: [['UD', 'U4']] },
  { gloss: 'month', words: ['month', 'months', 'moon'], sumerian: 'iti', signs: [['ITI', 'ITI']] },
  { gloss: 'year', words: ['year', 'years'], sumerian: 'mu', signs: [['MU', 'MU']] },
  { gloss: 'road', words: ['road', 'roads', 'journey', 'caravan', 'way'], sumerian: 'kaskal', signs: [['KASKAL', 'KASKAL']] },
  { gloss: 'field', words: ['field', 'fields'], sumerian: 'a-šà', signs: [['A', 'A'], ['ŠA3', 'ŠÀ']] },
  { gloss: 'tablet', words: ['tablet', 'tablets', 'letter', 'letters'], sumerian: 'dub', signs: [['DUB', 'DUB']] },
  { gloss: 'man', words: ['man', 'men', 'person', 'people'], sumerian: 'lú', signs: [['LÚ', 'LÚ']] },
  { gloss: 'woman', words: ['woman', 'women'], sumerian: 'munus', signs: [['SAL', 'MUNUS']] },
  { gloss: 'brother', words: ['brother', 'brothers'], sumerian: 'šeš', signs: [['ŠEŠ', 'ŠEŠ']] },
  { gloss: 'city', words: ['city', 'cities', 'town', 'towns'], sumerian: 'uru', signs: [['URU', 'URU']] },
  { gloss: 'land', words: ['land', 'country', 'mountain', 'mountains'], sumerian: 'kur', signs: [['KUR', 'KUR']] },
  { gloss: 'water', words: ['water'], sumerian: 'a', signs: [['A', 'A']] },
  { gloss: 'bread', words: ['bread'], sumerian: 'ninda', signs: [['GAR', 'NINDA']] },
  { gloss: 'beer', words: ['beer'], sumerian: 'kaš', signs: [['BI', 'KAŠ']] },
  { gloss: 'cloth', words: ['cloth', 'garment', 'garments', 'textile', 'textiles'], sumerian: 'túg', signs: [['TÚG', 'TÚG']] },
  { gloss: 'donkeys', words: ['donkey', 'donkeys', 'ass', 'asses'], sumerian: 'anše', signs: [['ANŠE', 'ANŠE']] },
  { gloss: 'great', words: ['great', 'big', 'large'], sumerian: 'gal', signs: [['GAL', 'GAL']] },
  { gloss: 'received', words: ['received', 'receive', 'receives', 'got'], sumerian: 'šu ba-ti', signs: [['ŠU', 'ŠU'], ['BA', 'BA'], ['TI', 'TI']] },
];

const LOGO_BY_WORD = new Map<string, Logogram>();
for (const l of LOGOGRAMS) for (const w of l.words) LOGO_BY_WORD.set(w, l);
const LOGO_BY_TRANSLIT = new Map(LOGOGRAMS.map((l) => [l.signs.map((s) => s[1]).join('.'), l]));

function writeLogogram(source: string, l: Logogram): CuneiformWord {
  const signs = l.signs.map(([k, v]) => use(k, v));
  return { source, kind: 'logogram', signs, translit: signs.map((s) => s.value).join('.'), reading: l.gloss, sumerian: l.sumerian, gloss: l.gloss };
}

// ---- syllables ------------------------------------------------------------------------------------

/** Vowel signs. (e is written with the i-signs; Akkadian has no o.) */
const V_SIGN: Record<string, [SignKey, string]> = { a: ['A', 'a'], i: ['I', 'i'], u: ['Ú', 'ú'] };

/** Consonant + vowel. The reading is the value used: pi is BI read pí, wa/wi/wu are all PI. */
const CV_SIGN: Record<string, [SignKey, string]> = {
  ba: ['BA', 'ba'], bi: ['BI', 'bi'], bu: ['BU', 'bu'],
  da: ['DA', 'da'], di: ['DI', 'di'], du: ['DU', 'du'],
  ga: ['GA', 'ga'], gi: ['GI', 'gi'], gu: ['GU', 'gu'],
  ḫa: ['ḪA', 'ḫa'], ḫi: ['ḪI', 'ḫi'], ḫu: ['ḪU', 'ḫu'],
  ka: ['KA', 'ka'], ki: ['KI', 'ki'], ku: ['KU', 'ku'],
  la: ['LA', 'la'], li: ['LI', 'li'], lu: ['LU', 'lu'],
  ma: ['MA', 'ma'], mi: ['MI', 'mi'], mu: ['MU', 'mu'],
  na: ['NA', 'na'], ni: ['NI', 'ni'], nu: ['NU', 'nu'],
  pa: ['PA', 'pa'], pi: ['BI', 'pí'], pu: ['BU', 'pu'],
  ra: ['RA', 'ra'], ri: ['RI', 'ri'], ru: ['RU', 'ru'],
  sa: ['SA', 'sa'], si: ['SI', 'si'], su: ['SU', 'su'],
  ša: ['ŠA', 'ša'], ši: ['IGI', 'ši'], šu: ['ŠU', 'šu'],
  ta: ['TA', 'ta'], ti: ['TI', 'ti'], tu: ['TU', 'tu'],
  za: ['ZA', 'za'], zi: ['ZI', 'zi'], zu: ['ZU', 'zu'],
  wa: ['PI', 'wa'], wi: ['PI', 'wi'], wu: ['PI', 'wu'],
  ya: ['IA', 'ia'],
};

/** Vowel + consonant. Voiced and voiceless share a sign (ad is also at), and the reading keeps which was meant. */
const VC_SIGN: Record<string, [SignKey, string]> = {
  ab: ['AB', 'ab'], ap: ['AB', 'ap'], ib: ['IB', 'ib'], ip: ['IB', 'ip'], ub: ['UB', 'ub'], up: ['UB', 'up'],
  ad: ['AD', 'ad'], at: ['AD', 'at'], id: ['Á', 'id'], it: ['Á', 'it'], ud: ['UD', 'ud'], ut: ['UD', 'ut'],
  ag: ['AK', 'ag'], ak: ['AK', 'ak'], ig: ['IG', 'ig'], ik: ['IG', 'ik'], ug: ['UG', 'ug'], uk: ['UG', 'uk'],
  aḫ: ['AḪ', 'aḫ'], iḫ: ['AḪ', 'iḫ'], uḫ: ['AḪ', 'uḫ'],
  al: ['AL', 'al'], il: ['IL', 'il'], ul: ['UL', 'ul'],
  am: ['AM', 'am'], im: ['IM', 'im'], um: ['UM', 'um'],
  an: ['AN', 'an'], in: ['IN', 'in'], un: ['UN', 'un'],
  ar: ['AR', 'ar'], ir: ['IR', 'ir'], ur: ['UR', 'ur'],
  as: ['AZ', 'as'], az: ['AZ', 'az'], is: ['GIŠ', 'is'], iz: ['GIŠ', 'iz'],
  aš: ['AŠ', 'aš'], iš: ['IŠ', 'iš'], uš: ['UŠ', 'uš'],
};

const VOWELS = new Set(['a', 'i', 'u']);

/**
 * The sounds of an English word, as a scribe hearing it might write them:
 * a, i, u and the consonants b d g ḫ k l m n p r s š t w y z. Simple rules on the
 * spelling (a scribe heard the word; the bench only has its letters).
 */
export function soundsOf(word: string): string[] {
  let w = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]/g, '');
  if (!w) return [];
  // a final silent e (write, safe): dropped when another vowel comes before it
  if (w.length >= 3 && w.endsWith('e') && /[aeiouy]/.test(w.slice(0, -2)) && !/[aeiou]e$/.test(w)) w = w.slice(0, -1);
  w = w.replace(/^wr/, 'r').replace(/^kn/, 'n').replace(/^ps/, 's').replace(/^wh/, 'w');
  const out: string[] = [];
  const isV = (c: string | undefined) => !!c && 'aeiou'.includes(c);
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const n = w[i + 1];
    const two = c + (n ?? '');
    if (two === 'sh' || two === 'ch') { out.push('š'); i++; continue; }
    if (two === 'th') { out.push('t'); i++; continue; }
    if (two === 'ph') { out.push('p'); i++; continue; }
    if (two === 'ck') { out.push('k'); i++; continue; }
    if (two === 'gh') { if (i === 0) out.push('g'); i++; continue; }
    if (two === 'qu') { out.push('k', 'w'); i++; continue; }
    switch (c) {
      case 'a': out.push('a'); break;
      case 'e': case 'i': out.push('i'); break;
      case 'o': case 'u': out.push('u'); break;
      case 'y': out.push(isV(n) && (i === 0 || isV(w[i - 1])) ? 'y' : 'i'); break;
      case 'w': out.push(isV(n) ? 'w' : 'u'); break;
      case 'h': if (i === 0 || (isV(w[i - 1]) && isV(n))) out.push('ḫ'); break;
      case 'c': out.push(n === 'e' || n === 'i' || n === 'y' ? 's' : 'k'); break;
      case 'q': out.push('k'); break;
      case 'x': out.push('k', 's'); break;
      case 'j': out.push('z'); break;
      case 'v': out.push(isV(n) ? 'w' : 'u'); break;
      case 'f': out.push('p'); break;
      default: out.push(c);
    }
  }
  // double consonants and vowel clusters collapse: one sign for each
  const sounds: string[] = [];
  for (const s of out) {
    const last = sounds[sounds.length - 1];
    if (s === last) continue;
    if (VOWELS.has(s) && last && VOWELS.has(last)) continue;
    sounds.push(s);
  }
  return sounds;
}

/**
 * Sounds into syllable signs, the Akkadian way: CV, V, and a closing consonant
 * with the vowel before it (wa-at). A consonant with no vowel before it takes
 * the next vowel (gi-ri-it for 'great'). With no vowel at all it can't be written.
 */
export function spellSyllables(sounds: string[]): SignUse[] {
  if (!sounds.some((s) => VOWELS.has(s))) return [];
  const out: SignUse[] = [];
  /** The vowel a sign's reading ends with, if it ends with one. */
  const lastVowel = () => {
    const v = out.length ? plainValue(out[out.length - 1].value).slice(-1) : '';
    return VOWELS.has(v) ? v : null;
  };
  const nextVowel = (from: number) => {
    for (let k = from; k < sounds.length; k++) if (VOWELS.has(sounds[k])) return sounds[k];
    return 'a';
  };
  /** The vowel of the last syllable written so far. */
  const prevVowelOfWord = () => {
    for (let k = out.length - 1; k >= 0; k--) {
      const vs = plainValue(out[k].value).replace(/[^aiu]/g, '');
      if (vs) return vs.slice(-1);
    }
    return null;
  };
  const cv = (c: string, v: string): SignUse | null => {
    if (c === 'y' && v !== 'a') return useV(v);
    const e = CV_SIGN[c + v];
    return e ? use(e[0], e[1]) : null;
  };
  for (let i = 0; i < sounds.length; i++) {
    const s = sounds[i];
    if (VOWELS.has(s)) {
      // a vowel and the consonant that closes its syllable: one VC sign (it-ti, not i-it-ti)
      const c = sounds[i + 1];
      const after = sounds[i + 2];
      if (c && !VOWELS.has(c) && !(after && VOWELS.has(after)) && VC_SIGN[s + c]) {
        const e = VC_SIGN[s + c];
        out.push(use(e[0], e[1]));
        i++;
        continue;
      }
      out.push(useV(s));
      continue;
    }
    const n = sounds[i + 1];
    if (n && VOWELS.has(n)) {
      const u = cv(s, n);
      if (u) out.push(u);
      i++;
      continue;
    }
    // a consonant that closes a syllable
    const v = lastVowel();
    if (v && VC_SIGN[v + s]) {
      const e = VC_SIGN[v + s];
      out.push(use(e[0], e[1]));
      continue;
    }
    // otherwise an echo vowel: the vowel before it in the word, or the next one
    const echo = prevVowelOfWord() ?? nextVowel(i + 1);
    const u = cv(s === 'y' ? 'y' : s, echo);
    if (u) out.push(u);
  }
  return out;
}

function useV(v: string): SignUse {
  const e = V_SIGN[v];
  return use(e[0], e[1]);
}

function use(key: SignKey, value: string): SignUse {
  return { key, sign: SIGNS[key], value };
}

/** Read syllable values back into a word: wa + at → wat; ḫ is read h, š sh. */
export function readSyllables(values: string[]): string {
  let s = '';
  for (const raw of values) {
    const v = plainValue(raw);
    if (s && VOWELS.has(v[0]) && s.endsWith(v[0])) s += v.slice(1);
    else s += v;
  }
  return s.replace(/ḫ/g, 'h').replace(/š/g, 'sh');
}

/** A reading without its accents: ú → u, pí → pi; the I.A sign's 'ia' is the sound ya. */
function plainValue(v: string): string {
  if (v === 'ia') return 'ya';
  return v.replace(/ú/g, 'u').replace(/í/g, 'i');
}

function writeSyllabic(source: string): CuneiformWord | null {
  const signs = spellSyllables(soundsOf(source));
  if (!signs.length) return null;
  const values = signs.map((s) => s.value);
  return { source, kind: 'syllabic', signs, translit: values.join('-'), reading: readSyllables(values) };
}

// ---- whole texts ----------------------------------------------------------------------------------

/** One word of the text: a number, a word sign, or spelled by sound; null if it can't be written. */
export function writeWord(source: string): CuneiformWord | null {
  const w = source.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!w) return null;
  const n = parseNumber(w);
  if (n !== null) return writeNumber(source, n);
  const l = LOGO_BY_WORD.get(w.replace(/-/g, ''));
  if (l) return writeLogogram(source, l);
  return writeSyllabic(w.replace(/-/g, ''));
}

/** The words of a text as source chunks: each word with the spaces and punctuation after it. */
export function chunkWords(text: string): { word: string; chunk: string }[] {
  const out: { word: string; chunk: string }[] = [];
  const re = /([A-Za-z0-9À-ɏ'’-]+)([^A-Za-z0-9À-ɏ'’-]*)|([^A-Za-z0-9À-ɏ'’-]+)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[3] !== undefined) {
      // leading punctuation or spaces with no word: a chunk that writes nothing
      out.push({ word: '', chunk: m[3] });
      continue;
    }
    out.push({ word: m[1].replace(/['’]/g, ''), chunk: m[1] + m[2] });
  }
  return out;
}

/** Write a whole text: one entry per word chunk (word null where nothing can be written). */
export function writeText(text: string): { chunk: string; word: CuneiformWord | null }[] {
  return chunkWords(text).map((c) => ({ chunk: c.chunk, word: c.word ? writeWord(c.word) : null }));
}

export function encodeCuneiform(text: string): Unit[] {
  const units: Unit[] = [];
  for (const { chunk, word } of writeText(text)) {
    if (!word) continue;
    if (units.length) units.push({ char: '', code: ' ', kind: 'gap' });
    word.signs.forEach((s, i) => units.push({ char: i === 0 ? chunk.trim() : '', code: s.value, kind: 'char' }));
  }
  return units;
}

/** Read one word from its sign readings. */
export function readWord(values: string[]): string {
  if (!values.length) return '';
  if (values.every((v) => /^\d+$/.test(v))) {
    // tens and ones of a digit run together; a new digit starts after the ones or a repeated tens
    const digits: number[] = [];
    let cur = 0;
    let sawOnes = false;
    for (const v of values) {
      const n = Number(v);
      if (n >= 10) {
        if (cur && (sawOnes || cur >= 10)) {
          digits.push(cur);
          cur = 0;
          sawOnes = false;
        }
        cur += n;
      } else {
        if (sawOnes) {
          digits.push(cur);
          cur = 0;
        }
        cur += n;
        sawOnes = true;
      }
    }
    if (cur) digits.push(cur);
    return numberWord(digits.reduce((a, d) => a * 60 + d, 0));
  }
  const translit = values.join('.');
  const logo = LOGO_BY_TRANSLIT.get(translit);
  if (logo) return logo.gloss;
  return readSyllables(values);
}

export function decodeCuneiform(units: readonly Unit[]): string {
  const words: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length) words.push(readWord(cur));
    cur = [];
  };
  for (const u of units) {
    if (u.kind === 'gap') flush();
    else if (u.code.trim()) cur.push(u.code);
  }
  flush();
  return words.filter(Boolean).join(' ');
}

export const cuneiformCodec: Codec = {
  name: 'cuneiform (Old Babylonian syllables, Sumerian word signs)',
  encode: encodeCuneiform,
  decode: decodeCuneiform,
};

/** Total wedges in a word (for timing a scribe's hand). */
export function wedgesIn(word: CuneiformWord): number {
  return word.signs.reduce((n, s) => n + s.sign.wedges, 0);
}

export const CUNEIFORM_SOURCES = [
  'R. Borger, *Mesopotamisches Zeichenlexikon* (2nd ed., Münster, 2010): sign names and values.',
  'J. Huehnergard, *A Grammar of Akkadian* (3rd ed., 2011), sign list: the Old Babylonian syllabary (PI read wa, wi, wu, as in a-wi-lum).',
  'The Pennsylvania Sumerian Dictionary (ePSD): udu "sheep", ur₅-ra "interest-bearing loan", še, gu₄, maš₂, kù-babbar, ì, iti, kaskal, dub and the other word signs.',
  'The Unicode Standard, Cuneiform (U+12000–U+123FF) and Cuneiform Numbers and Punctuation (U+12400–U+1247F) blocks.',
];
