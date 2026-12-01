import { describe, expect, it } from 'vitest';
import { serialLink, FORMATS } from '../core/serial';
import { Sim } from '../core/sim';
import {
  AMERICAN_MORSE,
  ASCII_1963,
  BAUDOT,
  BAUDOT_ORDER,
  CODECS,
  INTERNATIONAL_MORSE,
  ITA2,
  ITA2_FIGS,
  ITA2_LTRS,
  ITA2_SPACE,
  MURRAY,
  MorseKeyDecoder,
  asciiBinary,
  asciiCell,
  asciiChartRows,
  asciiEntry,
  baudotChord,
  cardHoles,
  charFor,
  charForMorse,
  checkAsciiParity,
  combinationOf,
  decodeAscii,
  decodeBaudot,
  decodeCard,
  decodeEbcdic,
  decodeIta2,
  decodeKeying,
  decodeMorse,
  decodeMurray,
  decodeUtf8,
  ebcdicByte,
  encodeAscii,
  encodeBaudot,
  encodeCard,
  encodeEbcdic,
  encodeIta2,
  encodeMorse,
  encodeMurray,
  encodeUtf8,
  fiveUnitName,
  formatMorse,
  ita2Encoder,
  morseTiming,
  morseUnitUs,
  punchCard,
  punchLabel,
  punchesFor,
  readCard,
  readField,
  tapeHoles5,
  tapeRow5,
  tapeRow8,
  unitsPerWord,
  utf8Bytes,
  utf8Decode,
  utf8Layout,
  withAsciiParity,
  BCD_CHARS,
  IBM_BCD,
  bcdChar,
  bcdFromPunches,
  bcdOf,
  bcdPrintable,
  decodeIbmBcd,
  decodeRamac,
  decodeUnivac,
  droppedByBcd,
  encodeIbmBcd,
  encodeRamac,
  encodeUnivac,
  inBcd,
  packBcd,
  punchesForBcd,
  ramacForm,
  ramacSpots,
  toBcd,
  univacForm,
  unpackBcd,
  UNIVAC_CODE,
  type CardCodeSet,
  type KeyStep,
  type MorseVariant,
} from './index';
import * as tapeDriveCode from '../parts/tape-drive/univac-code';
import * as diskDriveCode from '../parts/disk-drive/ramac-code';

/** A small deterministic generator for jitter (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const units = (steps: KeyStep[], unitUs: number) => steps.map((s) => Math.round((s.us / unitUs) * 1000) / 1000);

describe('Morse: tables and encode/decode', () => {
  it('International letters, figures and signs (ITU-R M.1677-1)', () => {
    expect(INTERNATIONAL_MORSE.S).toBe('...');
    expect(INTERNATIONAL_MORSE.O).toBe('---');
    expect(INTERNATIONAL_MORSE['0']).toBe('-----');
    expect(INTERNATIONAL_MORSE['@']).toBe('.--.-.');
    expect(encodeMorse('SOS').map((u) => u.code)).toEqual(['...', '---', '...']);
  });

  it('round-trips International text; lowercase arrives as capitals', () => {
    const t = 'WHAT HATH GOD WROUGHT? 24 MAY 1844, (BALTIMORE) "OK" A/B=C+D @ 9.';
    expect(decodeMorse(encodeMorse(t))).toBe(t);
    expect(decodeMorse(encodeMorse('what hath god wrought'))).toBe('WHAT HATH GOD WROUGHT');
    expect(decodeMorse(encodeMorse('café'))).toBe('CAFÉ');
  });

  it('word gaps are gap units; runs of whitespace become one', () => {
    const u = encodeMorse('A  B\nC');
    expect(u.map((x) => x.kind)).toEqual(['char', 'gap', 'char', 'gap', 'char']);
    expect(u[1]).toEqual({ char: '', code: '/', kind: 'gap' });
    expect(formatMorse(u)).toBe('.- / -... / -.-.');
    expect(decodeMorse('.- -... / -.-.')).toBe('AB C');
  });

  it('sends % as 0/0 joined to a number by a hyphen (ITU §3.3)', () => {
    expect(decodeMorse(encodeMorse('2%'))).toBe('2-0/0');
    expect(decodeMorse(encodeMorse('×'))).toBe('X');
  });

  it('American Morse: the spaced letters, the long dashes, and its punctuation', () => {
    expect(AMERICAN_MORSE.C).toBe('.. .');
    expect(AMERICAN_MORSE.O).toBe('. .');
    expect(AMERICAN_MORSE.R).toBe('. ..');
    expect(AMERICAN_MORSE.Y).toBe('.. ..');
    expect(AMERICAN_MORSE.Z).toBe('... .');
    expect(AMERICAN_MORSE['&']).toBe('. ...');
    expect(AMERICAN_MORSE.L).toBe('⸺');
    expect(AMERICAN_MORSE['0']).toBe('⸻');
    const t = 'WHAT HATH GOD WROUGHT. CORYZ & 1234567890, OK? NO! A;B -/ ';
    expect(decodeMorse(encodeMorse(t, { variant: 'american' }), { variant: 'american' })).toBe(t);
    // the parenthesis is one signal, sent before and after
    expect(decodeMorse(encodeMorse('(SEE)', { variant: 'american' }), { variant: 'american' })).toBe('(SEE)');
    // American has no colon or quotation marks in our sources: dropped
    expect(decodeMorse(encodeMorse('5:00 "X"', { variant: 'american' }), { variant: 'american' })).toBe('500 X');
    // string form: letters two spaces apart, a single space is inside a letter
    expect(decodeMorse(formatMorse(encodeMorse('OR EE', { variant: 'american' }), 'american'), { variant: 'american' })).toBe('OR EE');
  });
});

describe('Morse: timing', () => {
  it('"PARIS " is 50 units; at 20 wpm a dot is 60 ms and the word takes 3 s', () => {
    expect(unitsPerWord('international')).toBe(50);
    expect(morseUnitUs(20)).toBe(60_000);
    const steps = morseTiming('PARIS ', 20);
    expect(steps.reduce((s, x) => s + x.us, 0)).toBeCloseTo(3_000_000, 6);
    expect(steps[0]).toEqual({ down: true, us: 60_000, what: 'dot', char: 'P' });
    expect(steps[steps.length - 1].what).toBe('word-gap');
  });

  it('International: dash 3, inside a letter 1, between letters 3, between words 7', () => {
    const u = morseUnitUs(12);
    expect(units(morseTiming('A', 12), u)).toEqual([1, 1, 3]);
    expect(units(morseTiming('E E', 12), u)).toEqual([1, 7, 1]);
    expect(units(morseTiming('EE', 12), u)).toEqual([1, 3, 1]);
    expect(morseTiming('EE', 12).map((s) => s.down)).toEqual([true, false, true]);
  });

  it('American (Vail 1845): dash 2, L 4, 0 6, spaced-letter space 2, letter space 3, word 6', () => {
    expect(unitsPerWord('american')).toBe(45);
    const u = morseUnitUs(20, 'american');
    expect(u).toBeCloseTo(60e6 / (20 * 45), 9);
    expect(units(morseTiming('T', 20, 'american'), u)).toEqual([2]);
    expect(units(morseTiming('L', 20, 'american'), u)).toEqual([4]);
    expect(units(morseTiming('0', 20, 'american'), u)).toEqual([6]);
    // O is dot, 2-unit internal space, dot; EE is dot, 3-unit letter space, dot
    expect(morseTiming('O', 20, 'american').map((s) => s.what)).toEqual(['dot', 'spaced-gap', 'dot']);
    expect(units(morseTiming('O', 20, 'american'), u)).toEqual([1, 2, 1]);
    expect(units(morseTiming('EE', 20, 'american'), u)).toEqual([1, 3, 1]);
    expect(units(morseTiming('E E', 20, 'american'), u)).toEqual([1, 6, 1]);
  });
});

describe('Morse: decoding keyed input like an ear', () => {
  const texts: Record<MorseVariant, string> = {
    international: 'WHAT HATH GOD WROUGHT 1844 SOS',
    american: 'WHAT HATH GOD WROUGHT 1844 CORYZ L 50',
  };

  for (const variant of ['international', 'american'] as const) {
    it(`${variant}: exact keying decodes at 5 to 25 wpm`, () => {
      for (const wpm of [5, 10, 15, 20, 25]) {
        const { text } = decodeKeying(morseTiming(texts[variant], wpm, variant), wpm, variant);
        expect(text).toBe(texts[variant]);
      }
    });

    it(`${variant}: a human fist (each stretch off by up to ±${variant === 'international' ? 20 : 10}%, the sender off-speed) still decodes`, () => {
      const jitter = variant === 'international' ? 0.2 : 0.1;
      for (const wpm of [5, 12, 18, 25]) {
        for (const senderSpeed of [0.85, 1.2, 1.4]) {
          const r = rng(wpm * 100 + senderSpeed * 10);
          const steps = morseTiming(texts[variant], wpm * senderSpeed, variant).map((s) => ({ ...s, us: s.us * (1 + jitter * (2 * r() - 1)) }));
          expect(decodeKeying(steps, wpm, variant).text).toBe(texts[variant]);
        }
      }
    });
  }

  it('streams: idle() finishes the letter, then the word, without waiting for the next press', () => {
    const d = new MorseKeyDecoder({ wpm: 20 });
    const u = morseUnitUs(20);
    let out = '';
    out += d.push(true, u); // dot
    out += d.push(false, u); // inside the letter
    out += d.push(true, 3 * u); // dash: '.-' = A
    expect(out).toBe('');
    expect(d.pending).toBe('.-');
    const { letterUs, wordUs } = d.flushDelays;
    expect(letterUs).toBeCloseTo(Math.sqrt(3) * u, 3);
    expect(d.idle(letterUs * 0.9)).toBe('');
    expect(d.idle(letterUs)).toBe('A');
    expect(d.idle(wordUs)).toBe(' ');
    expect(d.idle(wordUs * 2)).toBe('');
    // the completed gap, reported when the key goes down again, adds nothing more
    expect(d.push(false, 8 * u)).toBe('');
    d.push(true, u);
    expect(d.flush()).toBe('E');
    expect(d.text).toBe('A E');
  });

  it('American: a long dash among figures is 0, among letters L (Pope)', () => {
    // An operator makes the cipher no longer than L ("in fact it is always made the same")
    const u = morseUnitUs(15, 'american');
    const steps = morseTiming('5L', 15, 'american').concat([{ down: false, us: 6 * u, what: 'word-gap' }]);
    // 5 then a 4-unit long dash: read as 0 after a figure
    expect(decodeKeying(steps, 15, 'american').text).toBe('50 ');
    expect(decodeKeying(morseTiming('AL', 15, 'american'), 15, 'american').text).toBe('AL');
  });

  it('American: a pause between a letter space and an internal space is resolved as the ear would', () => {
    // R is '. ..' (internal space); 'EI' is '.' then '..' with a letter space
    expect(decodeKeying(morseTiming('R EI', 20, 'american'), 20, 'american').text).toBe('R EI');
    // a joined code that is no letter splits back into letters: '- .' is not a spaced letter
    const u = morseUnitUs(20, 'american');
    const steps = [
      { down: true, us: 2 * u },
      { down: false, us: 2 * u },
      { down: true, us: u },
    ];
    expect(decodeKeying(steps, 20, 'american').text).toBe('TE');
    expect(charForMorse('- .', 'american')).toBeNull();
  });
});

describe('Baudot (1870s)', () => {
  it('known chords: A is key I alone, E key II, É keys I and II; blanks on the left hand', () => {
    expect(encodeBaudot('A')[0].code).toBe('10000');
    expect(encodeBaudot('E')[0].code).toBe('01000');
    expect(encodeBaudot('É')[0].code).toBe('11000');
    expect(BAUDOT.ltrs).toBe(16); // key V: letter blank
    expect(BAUDOT.figs).toBe(8); // key IV: figure blank
    expect(baudotChord('A')).toEqual({ combination: 1, keys: ['I'], case: 'letters' });
    expect(baudotChord('2')).toEqual({ combination: 2, keys: ['II'], case: 'figures' });
    expect(baudotChord('*')).toEqual({ combination: 24, keys: ['IV', 'V'], case: 'both' });
    expect(fiveUnitName(BAUDOT, 16)).toBe('letter blank');
  });

  it("Baudot's alphabetical order runs through the reflected binary (Gray) code", () => {
    BAUDOT_ORDER.forEach((name, i) => {
      const n = i + 1;
      const gray = n ^ (n >> 1);
      expect(fiveUnitName(BAUDOT, gray, 'letters')).toBe(name);
    });
  });

  it('round-trips; each character is exactly five units', () => {
    const t = 'PARIS 1877 LONDRES 24, OK ? É N°5';
    const u = encodeBaudot(t);
    expect(u.every((x) => x.code.length === 5 && x.bits!.length === 5)).toBe(true);
    expect(decodeBaudot(u)).toBe('PARIS 1877 LONDRES 24, OK ? É №5');
  });

  it('a case change costs a blank, which prints a space; word spaces do the shift when they can', () => {
    expect(decodeBaudot(encodeBaudot('A1'))).toBe('A 1');
    const u = encodeBaudot('ROOM 12');
    // R O O M, then the space is the figure blank, then 1 2: no extra blank
    expect(u.length).toBe(7);
    expect(u[4].code).toBe('00010');
    expect(decodeBaudot(u)).toBe('ROOM 12');
    expect(decodeBaudot(encodeBaudot('café\nlà'))).toBe('CAFÉ LA');
    expect(decodeBaudot(encodeBaudot('OK?'))).toBe('OK ?');
  });
});

describe('Murray and ITA2', () => {
  it("ITA2 'A' is units 1 and 2 marking; LTRS all five; FIGS 1 2 4 5 (ITU-T S.1)", () => {
    const u = encodeIta2('A', { shift: 'letters' });
    expect(u).toEqual([{ char: 'A', code: '11000', bits: [1, 1, 0, 0, 0], kind: 'char' }]);
    expect(combinationOf(u[0])).toBe(0x03);
    expect(ITA2_LTRS).toBe(0b11111);
    expect(ITA2_FIGS).toBe(0b11011);
    expect(fiveUnitName(ITA2, ITA2_SPACE)).toBe('SP');
    // the whole S.1 table, letters case, as unit strings
    const s1: Record<string, string> = {
      A: '11000', B: '10011', C: '01110', D: '10010', E: '10000', F: '10110', G: '01011', H: '00101', I: '01100',
      J: '11010', K: '11110', L: '01001', M: '00111', N: '00110', O: '00011', P: '01101', Q: '11101', R: '01010',
      S: '10100', T: '00001', U: '11100', V: '01111', W: '11001', X: '10111', Y: '10101', Z: '10001',
    };
    for (const [ch, code] of Object.entries(s1)) expect(encodeIta2(ch, { shift: 'letters' })[0].code).toBe(code);
    expect(encodeIta2('\r', { shift: 'letters' })[0].code).toBe('00010');
    expect(encodeIta2('\n', { shift: 'letters' }).map((x) => x.code)).toEqual(['00010', '01000']); // CR LF
  });

  it('sends a shift first when the receiver is unknown (S.1 §4.4), then only when needed', () => {
    const u = encodeIta2('AB12 C');
    expect(u.map((x) => (x.kind === 'shift' ? fiveUnitName(ITA2, combinationOf(x)) : x.char))).toEqual(['LTRS', 'A', 'B', 'FIGS', '1', '2', ' ', 'LTRS', 'C']);
  });

  it('the decoder remembers the case until the next shift', () => {
    const Q = 0b10111; // units 1 2 3 5
    const W = 0b10011; // units 1 2 5
    expect(decodeIta2([ITA2_FIGS, Q, W, ITA2_LTRS, Q])).toBe('12Q');
    expect(decodeIta2([ITA2_FIGS, Q, ITA2_SPACE, Q])).toBe('1 1');
  });

  it('unshift on space is a variant flag', () => {
    const Q = 0b10111;
    expect(decodeIta2([ITA2_FIGS, Q, ITA2_SPACE, Q], { unshiftOnSpace: true })).toBe('1 Q');
    const u = encodeIta2('1 2', { shift: 'letters', unshiftOnSpace: true });
    expect(u.filter((x) => x.kind === 'shift').length).toBe(2);
    expect(decodeIta2(u, { unshiftOnSpace: true })).toBe('1 2');
  });

  it('round-trips ITA2 and US TTY, with their different figure cases', () => {
    const t = "THE QUICK BROWN FOX 1234567890 -?:().,'=/+";
    expect(decodeIta2(encodeIta2(t))).toBe(t);
    const us = 'PAY $5 & 10# "NOW"; OK!';
    expect(decodeIta2(encodeIta2(us, { variant: 'us-tty' }), { variant: 'us-tty' })).toBe(us);
    // ITA2 has no $ & # " ; ! (F G H are national use): dropped
    expect(decodeIta2(encodeIta2(us))).toBe('PAY 5  10 NOW OK');
    // the bell is figure J in ITA2, figure S in US TTY
    expect(encodeIta2('\u0007', { shift: 'figures' })[0].code).toBe('11010');
    expect(encodeIta2('\u0007', { shift: 'figures', variant: 'us-tty' })[0].code).toBe('10100');
    expect(decodeIta2(encodeIta2('hello\r\nworld'))).toBe('HELLO\r\nWORLD');
  });

  it('a keyboard encoder keeps its case between keys', () => {
    const enc = ita2Encoder();
    const all = [...'A1 2B'].flatMap((ch) => enc.encode(ch));
    expect(decodeIta2(all)).toBe('A1 2B');
    expect(all.filter((x) => x.kind === 'shift').length).toBe(3); // LTRS, FIGS, LTRS
  });

  it('unit 1 goes first on the start-stop line (bit 0 for core/serial.ts)', () => {
    const sim = new Sim();
    const { tx, rx, line } = serialLink(sim, FORMATS.teleprinter60wpm);
    const sentBits: boolean[] = [];
    tx.unit.on((f) => f.kind === 'data' && sentBits.push(f.value));
    const got: number[] = [];
    rx.received.on((c) => got.push(c.code));
    const units5 = encodeIta2('ET', { shift: 'letters' });
    for (const u of units5) tx.send(combinationOf(u));
    sim.runToIdle();
    expect(line.value).toBe(true);
    // E is unit 1 only, T is unit 5 only
    expect(sentBits).toEqual([true, false, false, false, false, false, false, false, false, true]);
    expect(decodeIta2(got)).toBe('ET');
  });

  it('Murray: the commonest letters have the fewest holes; same letters as ITA2', () => {
    const holes = (ch: string) => tapeHoles5(combinationOf(encodeMurray(ch)[0])).filter(Boolean).length;
    expect([...'ET'].map(holes)).toEqual([1, 1]);
    expect([...'AOINSHRDLZ'].map(holes)).toEqual(Array(10).fill(2));
    expect([...'VXKQ'].map(holes)).toEqual([4, 4, 4, 4]);
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') expect(MURRAY.letters.indexOf(ch)).toBe(ITA2.letters.indexOf(ch));
  });

  it('Murray round-trips; its letter and figure spaces both space and shift', () => {
    const t = 'MURRAY 1901 PAID £5 7/8 (12)';
    expect(decodeMurray(encodeMurray(t))).toBe(t);
    // starting in letters case, the opening figure costs a figure space too
    expect(decodeMurray(encodeMurray('(SEE)'))).toBe(' ( SEE )');
    expect(decodeMurray(encodeMurray('LINE ONE\nLINE TWO'))).toBe('LINE ONE\nLINE TWO');
    expect(decodeMurray([0x1b, 0x0d])).toBe(' ¹⁄'); // figure space, then F: a fraction numerator
  });

  it('five-hole tape: a hole is a mark; feed holes between channels 2 and 3', () => {
    expect(tapeRow5(0x03)).toBe('oo·   ');
    expect(tapeRow5(ITA2_LTRS, { hole: '●', blank: '○', feed: '•' })).toBe('●●•●●●');
    expect(tapeHoles5(0x10)).toEqual([false, false, false, false, true]); // T
  });
});

describe('ASCII', () => {
  it("'A' is 0x41 = 1000001 at column 4, row 1; the 1963 standard's example R = 1010010", () => {
    expect(encodeAscii('A')[0]).toEqual({ char: 'A', code: '0x41', bits: [1, 0, 0, 0, 0, 0, 1], kind: 'char' });
    expect(asciiBinary(0x41)).toBe('1000001');
    expect(asciiBinary('R'.charCodeAt(0))).toBe('1010010');
    expect(asciiCell(0x41)).toEqual({ column: 4, row: 1, label: '4/1' });
    expect(asciiChartRows()[1][4].abbr).toBe('A');
    expect(asciiChartRows().length).toBe(16);
    expect(asciiChartRows()[0].length).toBe(8);
  });

  it('1963 and 1967 differ: names, ESC, the arrows, and 28 unassigned positions in 1963', () => {
    expect(asciiEntry(0x01, 1963).abbr).toBe('SOM');
    expect(asciiEntry(0x01, 1967).abbr).toBe('SOH');
    expect(asciiEntry(0x1b, 1963).abbr).toBe('S3');
    expect(asciiEntry(0x1b, 1967).abbr).toBe('ESC');
    expect(asciiEntry(0x7e, 1963).abbr).toBe('ESC');
    expect(asciiEntry(0x7c, 1963).abbr).toBe('ACK');
    expect(asciiEntry(0x7d, 1963).name).toBe('Unassigned control');
    expect(asciiEntry(0x5e, 1963).char).toBe('↑');
    expect(asciiEntry(0x5f, 1963).char).toBe('←');
    expect(ASCII_1963.filter((e) => e.name === 'Unassigned').map((e) => e.code)).toEqual(Array.from({ length: 28 }, (_, i) => 0x60 + i));
    expect(asciiEntry(0x07, 1967).name).toBe('Bell (audible or attention signal)');
    expect(asciiEntry(0x7f, 1967).abbr).toBe('DEL');
  });

  it('1963 cannot carry lowercase: sent as capitals by default, or dropped', () => {
    const u = encodeAscii('Hello, world', { version: 1963 });
    expect(u.map((x) => x.code)).toEqual(['0x48', '0x45', '0x4C', '0x4C', '0x4F', '0x2C', '0x20', '0x57', '0x4F', '0x52', '0x4C', '0x44']);
    expect(decodeAscii(u, { version: 1963 })).toBe('HELLO, WORLD');
    expect(decodeAscii(encodeAscii('Hello', { version: 1963, lowercase: 'drop' }), { version: 1963 })).toBe('H');
    expect(decodeAscii(encodeAscii('a^b_{c}', { version: 1963 }), { version: 1963 })).toBe('A↑B←C');
    // 1967 lowercase arriving at a 1963 machine lands in unassigned positions
    expect(decodeAscii(encodeAscii('Hi'), { version: 1963 })).toBe('H\uFFFD');
  });

  it('1967 round-trips every printable character and the format effectors', () => {
    let all = '';
    for (let c = 0x20; c < 0x7f; c++) all += String.fromCharCode(c);
    all += '\r\n\t\u0007\b';
    expect(decodeAscii(encodeAscii(all))).toBe(all);
    expect(decodeAscii(encodeAscii('naïve café'))).toBe('naive cafe');
    expect(decodeAscii(encodeAscii('π ≈ 3', { substitute: '?' }))).toBe('? ? 3');
  });

  it('parity: the Model 33 sends even parity in b8; a flipped bit is caught', () => {
    expect(withAsciiParity(0x41, 'even')).toBe(0x41); // A = 1000001 has two ones
    expect(withAsciiParity(0x43, 'even')).toBe(0xc3); // C = 1000011 has three
    expect(withAsciiParity(0x41, 'odd')).toBe(0xc1);
    expect(withAsciiParity(0x41, 'mark')).toBe(0xc1);
    expect(checkAsciiParity(0xc3, 'even')).toBe(true);
    expect(checkAsciiParity(0xc3 ^ 0x04, 'even')).toBe(false);
    const u = encodeAscii('CAT', { parity: 'even' });
    expect(u[0].bits).toEqual([1, 1, 0, 0, 0, 0, 1, 1]); // b1…b7 then the parity bit
    expect(decodeAscii(u, { parity: 'even' })).toBe('CAT');
    const flipped = { ...u[1], bits: u[1].bits!.map((b, i) => (i === 2 ? 1 - b : b)) };
    expect(decodeAscii([u[0], flipped, u[2]], { parity: 'even' })).toBe('C\uFFFDT');
  });

  it('eight-hole tape: feed holes between tracks 3 and 4', () => {
    expect(tapeRow8(0x41)).toBe('o  ·   o ');
    expect(tapeRow8(withAsciiParity(0x43, 'even'))).toBe('oo ·   oo');
  });
});

describe('IBM card code', () => {
  it('digits are one punch; letters a zone punch and a digit punch', () => {
    for (let d = 0; d <= 9; d++) expect(punchesFor(String(d))).toEqual([d]);
    expect(punchesFor('A')).toEqual([12, 1]);
    expect(punchesFor('I')).toEqual([12, 9]);
    expect(punchesFor('J')).toEqual([11, 1]);
    expect(punchesFor('R')).toEqual([11, 9]);
    expect(punchesFor('S')).toEqual([0, 2]);
    expect(punchesFor('Z')).toEqual([0, 9]);
    expect(punchesFor('/')).toEqual([0, 1]);
    expect(punchesFor('a')).toEqual([12, 1]);
    expect(punchesFor(' ')).toEqual([]);
    expect(punchLabel([8, 3, 12])).toBe('12-3-8');
    expect(charFor([0, 2])).toBe('S');
  });

  it('026 commercial and FORTRAN: same holes, different characters', () => {
    expect(charFor([12], '026-commercial')).toBe('&');
    expect(charFor([12], '026-fortran')).toBe('+');
    expect(charFor([0, 4, 8], '026-commercial')).toBe('%');
    expect(charFor([0, 4, 8], '026-fortran')).toBe('(');
    expect(charFor([12, 4, 8], '026-commercial')).toBe('¤');
    expect(charFor([12, 4, 8], '026-fortran')).toBe(')');
    expect(punchesFor('=', '026-fortran')).toEqual([3, 8]);
    expect(punchesFor('(', '029')).toEqual([12, 5, 8]);
    expect(punchesFor('"', '029')).toEqual([7, 8]);
    expect(punchesFor('?', '029')).toEqual([0, 7, 8]);
    expect(punchesFor('?', '026-commercial')).toBeNull();
  });

  it('round-trips each keypunch character set', () => {
    const sets: Record<CardCodeSet, string> = {
      '026-commercial': 'INVOICE #42 @ $3.50, 10% OFF & ¤*-/',
      '026-fortran': "      X = (A+B)*C/2.0 - D,'E' $",
      '029': 'PRINT "HELLO" ; A<B>C (D+E) | ¢ ! ¬ _ ? : # @ = \' % , . - /',
    };
    for (const [set, text] of Object.entries(sets) as [CardCodeSet, string][]) {
      expect(decodeCard(encodeCard(text, set), set)).toBe(text);
    }
  });

  it('a card is 80 columns; fields are read by column number', () => {
    const card = punchCard('SMITH JOHN          000125');
    expect(card.length).toBe(80);
    expect(readCard(card).trimEnd()).toBe('SMITH JOHN          000125');
    expect(readField(card, 21, 26)).toBe('000125');
    expect(cardHoles(card).length).toBe(12);
    expect(cardHoles(card)[0][0]).toBe(false); // S is 0-2: no 12 punch
    expect(cardHoles(card)[2][0]).toBe(true); // the 0 row
    expect(punchCard('X'.repeat(100)).length).toBe(80);
  });
});

describe('EBCDIC', () => {
  it('System/360 bytes', () => {
    expect(ebcdicByte('A')).toBe(0xc1);
    expect(ebcdicByte('I')).toBe(0xc9);
    expect(ebcdicByte('J')).toBe(0xd1);
    expect(ebcdicByte('S')).toBe(0xe2);
    expect(ebcdicByte('a')).toBe(0x81);
    expect(ebcdicByte('0')).toBe(0xf0);
    expect(ebcdicByte(' ')).toBe(0x40);
    expect(ebcdicByte('.')).toBe(0x4b);
    expect(encodeEbcdic('A')[0]).toEqual({ char: 'A', code: '0xC1', bits: [1, 1, 0, 0, 0, 0, 0, 1], kind: 'char' });
  });

  it('round-trips; every 029 card character has a byte', () => {
    const t = 'IBM System/360 (1964): $1,000.00 + 5% = ? <a|b> ¢!¬_;"#@\'';
    expect(decodeEbcdic(encodeEbcdic(t))).toBe(t);
    expect(decodeEbcdic([0xff, 0x15])).toBe('\uFFFD\n');
    for (const ch of '&-0123456789ABCDEFGHIJKLMNOPQR/STUVWXYZ:#@\'="¢.<(+|!$*);¬,%_>?') expect(ebcdicByte(ch)).not.toBeNull();
  });
});

describe('IBM six-bit BCD (the 704, the 7090/7094)', () => {
  it('the 7090 octal codes of the CTSS guide (1963, Figure 3.1), 47 characters and blank, and the card rule they follow', () => {
    const fig31: Record<string, number> = { '0': 0o00, '9': 0o11, '=': 0o13, "'": 0o14, '+': 0o20, A: 0o21, I: 0o31, '.': 0o33, ')': 0o34, '-': 0o40, J: 0o41, R: 0o51, $: 0o53, '*': 0o54, ' ': 0o60, '/': 0o61, S: 0o62, Z: 0o71, ',': 0o73, '(': 0o74 };
    for (const [ch, code] of Object.entries(fig31)) expect(bcdOf(ch)).toBe(code);
    expect(IBM_BCD.length).toBe(48);
    expect(BCD_CHARS.join('')).toBe("0123456789='+ABCDEFGHI.)-JKLMNOPQR$* /STUVWXYZ,(");
    for (let k = 1; k < IBM_BCD.length; k++) expect(IBM_BCD[k].code).toBeGreaterThan(IBM_BCD[k - 1].code);
    // each code is its card column's: zone bits 12 = 01, 11 = 10, 0 = 11; the digit (8-3 is 11, 8-4 is 12); the 026's FORTRAN keys
    for (const e of IBM_BCD) {
      expect(bcdFromPunches(e.punches)).toBe(e.code);
      expect(punchesFor(e.char, '026-fortran')).toEqual(e.punches);
      expect(punchesForBcd(e.code)).toEqual(e.punches);
    }
    // the sixteen codes with no character print as a blank
    const empty = [0o12, 0o15, 0o16, 0o17, 0o32, 0o35, 0o36, 0o37, 0o52, 0o55, 0o56, 0o57, 0o72, 0o75, 0o76, 0o77];
    for (const c of empty) expect([bcdPrintable(c), bcdChar(c)]).toEqual([false, ' ']);
  });

  it('six characters to a 36-bit word; CTSS keeps capitals and drops what BCD has no code for', () => {
    expect(unpackBcd(packBcd('HELLO'))).toBe('HELLO ');
    expect(packBcd('A')).toBe(0o216060606060);
    expect(toBcd('Meet me: at 10?')).toBe('MEET ME AT 10');
    expect(droppedByBcd('Meet me: at 10?\n')).toBe(':?');
    expect([inBcd('A'), inBcd('a'), inBcd(':')]).toEqual([true, false, false]);
  });

  it('the codec: octal codes, the six bits B A 8 4 2 1, capitals at the far end', () => {
    expect(encodeIbmBcd('a')[0]).toEqual({ char: 'a', code: '21', bits: [0, 1, 0, 0, 0, 1], kind: 'char' });
    expect(decodeIbmBcd(encodeIbmBcd("X = (A+B)*C/2.0 - D,'E' $"))).toBe("X = (A+B)*C/2.0 - D,'E' $");
    expect(decodeIbmBcd([0o21, 0o60, 0o12])).toBe('A  ');
  });
});

describe('the UNIVAC and RAMAC codes: one copy each, in the codes library', () => {
  it('the tape drive and the disk file use the very same functions', () => {
    expect(tapeDriveCode.encodeUnivac).toBe(encodeUnivac);
    expect(tapeDriveCode.UNIVAC_CODE).toBe(UNIVAC_CODE);
    expect(diskDriveCode.ramacSpots).toBe(ramacSpots);
    expect(diskDriveCode.decodeRamac).toBe(decodeRamac);
    expect(CODECS.univac.encode).toBe(encodeUnivac);
    expect(CODECS.ramac.decode).toBe(decodeRamac);
  });

  it('UNIVAC: zone and excess-three with an odd check pulse; RAMAC: 0 and X zones, 1 2 4 8, an odd check spot', () => {
    expect(univacForm(UNIVAC_CODE.A)).toBe('1 01 0100');
    expect(decodeUnivac(encodeUnivac('UNIVAC 1951'))).toBe('UNIVAC 1951');
    expect(ramacForm(ramacSpots('J')!)).toBe('-X 1--- C');
    expect(ramacForm(ramacSpots('T')!)).toBe('0- 12-- -');
    expect(decodeRamac(encodeRamac('RAMAC 305'))).toBe('RAMAC 305');
  });
});

describe('UTF-8', () => {
  it('1 to 4 bytes, worked out by hand, same as TextEncoder', () => {
    expect(utf8Bytes('A')).toEqual([0x41]);
    expect(utf8Bytes('é')).toEqual([0xc3, 0xa9]);
    expect(utf8Bytes('€')).toEqual([0xe2, 0x82, 0xac]);
    expect(utf8Bytes('𝄞')).toEqual([0xf0, 0x9d, 0x84, 0x9e]);
    const s = 'Hello, Ωμέγα — 漢字 🚀 \u0000\u007f\u0080\u07FF\u0800\uFFFF\u{10000}\u{10ffff}';
    expect(utf8Bytes(s)).toEqual([...new TextEncoder().encode(s)]);
    expect(utf8Bytes('\ud800x')).toEqual([0xef, 0xbf, 0xbd, 0x78]); // a lone surrogate
  });

  it('decodes like TextDecoder, including broken input', () => {
    const cases: number[][] = [
      [0x41, 0xc3, 0xa9],
      [0xc0, 0x80], // overlong
      [0xe0, 0x80, 0x80], // overlong
      [0xed, 0xa0, 0x80], // a surrogate
      [0xf4, 0x90, 0x80, 0x80], // past U+10FFFF
      [0xf5, 0x41],
      [0xe2, 0x82], // cut short
      [0x80, 0x41], // a stray continuation byte
      [0xe2, 0x41, 0x82, 0xac],
      [0xf0, 0x9d, 0x84, 0x9e, 0xff],
    ];
    for (const b of cases) expect(utf8Decode(b)).toBe(new TextDecoder().decode(new Uint8Array(b)));
  });

  it('shows the bit layout', () => {
    const l = utf8Layout('é');
    expect(l.label).toBe('U+00E9');
    expect(l.pattern).toEqual(['110xxxxx', '10xxxxxx']);
    expect(l.filled).toEqual(['11000011', '10101001']);
    expect(l.payload).toBe('00011101001');
    expect(l.markerBits).toEqual([3, 2]);
    expect(utf8Layout(0x1f680).pattern.length).toBe(4);
    expect(encodeUtf8('€')[0].code).toBe('0xE2 0x82 0xAC');
    expect(decodeUtf8(encodeUtf8('Grüße 🚀'))).toBe('Grüße 🚀');
  });
});

describe('Every codec: what the far end receives', () => {
  const sent = 'Hello, World 1844';
  const expected: Record<keyof typeof CODECS, string> = {
    morseInternational: 'HELLO, WORLD 1844',
    morseAmerican: 'HELLO, WORLD 1844',
    baudot: 'HELLO , WORLD 1844', // the comma is in figures case: the blank that shifts prints a space
    murray: 'HELLO , WORLD 1844',
    ita2: 'HELLO, WORLD 1844',
    usTty: 'HELLO, WORLD 1844',
    ascii1963: 'HELLO, WORLD 1844',
    ascii1967: 'Hello, World 1844',
    card026: 'HELLO, WORLD 1844',
    card029: 'HELLO, WORLD 1844',
    ebcdic: 'Hello, World 1844',
    ibmBcd: 'HELLO, WORLD 1844',
    univac: 'HELLO WORLD 1844', // the bench's UNIVAC table has no comma
    ramac: 'HELLO, WORLD 1844',
    utf8: 'Hello, World 1844',
  };
  for (const [key, codec] of Object.entries(CODECS) as [keyof typeof CODECS, (typeof CODECS)[keyof typeof CODECS]][]) {
    it(`${codec.name}`, () => {
      const u = codec.encode(sent);
      expect(u.length).toBeGreaterThan(0);
      for (const x of u) expect(typeof x.code).toBe('string');
      expect(codec.decode(u)).toBe(expected[key]);
    });
  }
});
