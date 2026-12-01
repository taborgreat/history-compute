/**
 * The Murray code (Murray's printing telegraph, 1901 onward) and International
 * Telegraph Alphabet No. 2 (ITA2, CCITT 1932), with the US Teletype variant
 * (US TTY) and five-hole paper tape.
 *
 * Sources
 *  - ITA2: ITU-T Recommendation S.1 (03/93), "International Telegraph
 *    Alphabet No. 2", Table 1/S.1 (combinations 1–32, letter case, figure
 *    case, coding units 1–5), §3.2 (condition A = start polarity = no
 *    perforation = 0; Z = stop polarity = perforation = 1), §4.1 (figure-case
 *    D is "Who are you?", which works the answerback), §4.2 (figure-case F, G
 *    and H are not defined internationally: "at the disposal of each
 *    Administration"), §4.3 (figure-case J, the audible signal), §4.4 (the
 *    first combination sent shall be letter-shift or figure-shift), §4.5
 *    (shifts and null do not move the paper), Table 1 note "In serial
 *    transmission, code element 1 is transmitted first". ITA2 was introduced
 *    at the Madrid telegraph conference, 1932.
 *  - US TTY: G. Smith, "Teletype Communication Codes" (2001): figures case
 *    D $, F !, G &, H #, J ', S BELL, V ;, Z " ("for some reason, BELL and '
 *    were opposite of ITA2"); some machines "unshift-on-space"; end-of-line
 *    practice CR LF LTRS LTRS.
 *  - Murray: A. G. Hobbs, "Five-Unit Codes" (BARTG, 1999; nadcomm.com), Fig. 3
 *    "The Murray Code" (British Post Office use), with "FIG SPACE", "LTR
 *    SPACE", "LINE PAGE", "COL" and an erasure (all five units) that "gives
 *    invisible correction on page printers & ✻ on slip printers". Murray
 *    arranged the letters so the commonest have the fewest holes (E and T one
 *    hole each; A O I N S H R D L Z two), to spare the tape and the punches
 *    (Fischer 2000; Telegraph and Telephone Age, 1921). ITA2 kept Murray's
 *    letters.
 *
 * Bit numbering for src/core/serial.ts: unit 1 is bit 0, so the number is
 * Σ unit_n · 2^(n−1) (ITA2 A = units 1, 2 = 0x03; LTRS = 0x1F; FIGS = 0x1B)
 * and the serial line sends unit 1 first, as S.1 requires.
 *
 * Choices and simplifications (named)
 *  - ITA2 figure-case F, G, H are left unassigned (S.1 §4.2); US TTY assigns
 *    ! & #. WRU reads and writes as ENQ (U+0005), its ASCII successor; the
 *    bell as BEL (U+0007). NUL (all spaces, no perforation) prints nothing.
 *  - A bare newline in the text is sent as CR LF: a teleprinter needs both
 *    motions. Decoding gives back '\r' and '\n' as received.
 *  - "Unshift on space" is a variant flag (unshiftOnSpace), off by default.
 *  - The Murray code here is the later, fully documented British Post Office
 *    table (Hobbs, Fig. 3), standing in for "about 1901": Murray's 1901
 *    printer had three cases (figures, capitals, lower case) and no line
 *    control; he added a line character by 1905 (Fischer 2000). Its letter
 *    and figure spaces both space and shift, like Baudot's blanks. LINE PAGE
 *    (return and feed in one) reads as '\n'; COL, whose action our sources
 *    don't state, prints nothing; the erasure reads as '*'. Figure case has
 *    British fraction numerators (¹⁄ ³⁄ ⁵⁄ ⁷⁄ ⁹⁄), ² and £; A has no figure.
 *  - Lowercase is sent as capitals; accents are dropped; characters with no
 *    combination are dropped.
 */
import type { Codec, Unit } from './common';
import { FiveUnitDecoder, FiveUnitEncoder, type FiveUnitCode, type FiveUnitOptions } from './five-unit';

export type Ita2Variant = 'ita2' | 'us-tty';

export const ITA2_NUL = 0x00;
export const ITA2_LF = 0x02;
export const ITA2_SPACE = 0x04;
export const ITA2_CR = 0x08;
export const ITA2_FIGS = 0x1b;
export const ITA2_LTRS = 0x1f;

/** Letter case, by combination (bit 0 = unit 1). Shared by ITA2 and US TTY. */
const ITA2_LETTERS: readonly (string | null)[] = [
  null, 'E', '\n', 'A', ' ', 'S', 'I', 'U', '\r', 'D', 'R', 'J', 'N', 'F', 'C', 'K',
  'T', 'Z', 'L', 'W', 'H', 'Y', 'P', 'Q', 'O', 'B', 'G', null, 'M', 'X', 'V', null,
];

/** Figure case, ITU-T S.1 Table 1. */
const ITA2_FIGURES: readonly (string | null)[] = [
  null, '3', '\n', '-', ' ', "'", '8', '7', '\r', '\u0005', '4', '\u0007', ',', null, ':', '(',
  '5', '+', ')', '2', null, '6', '0', '1', '9', '?', null, null, '.', '/', '=', null,
];

/** Figure case, US Teletype (Smith 2001). */
const US_TTY_FIGURES: readonly (string | null)[] = [
  null, '3', '\n', '-', ' ', '\u0007', '8', '7', '\r', '$', '4', "'", ',', '!', ':', '(',
  '5', '"', ')', '2', '#', '6', '0', '1', '9', '?', '&', null, '.', '/', ';', null,
];

const TELEPRINTER_ALIASES: Readonly<Record<string, string>> = {
  '–': '-',
  '—': '-',
  '−': '-',
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
};

const ITA2_NAMES: Readonly<Record<number, string>> = { 0: 'NUL', 2: 'LF', 4: 'SP', 8: 'CR', 27: 'FIGS', 31: 'LTRS' };

export const ITA2: FiveUnitCode = {
  name: 'ITA2',
  letters: ITA2_LETTERS,
  figures: ITA2_FIGURES,
  ltrs: ITA2_LTRS,
  figs: ITA2_FIGS,
  shiftsSpace: false,
  names: ITA2_NAMES,
  controls: new Set([ITA2_NUL, ITA2_LF, ITA2_CR]),
  aliases: TELEPRINTER_ALIASES,
  unitLabels: ['1', '2', '3', '4', '5'],
};

export const US_TTY: FiveUnitCode = {
  ...ITA2,
  name: 'US TTY',
  figures: US_TTY_FIGURES,
};

/** Murray code, British Post Office table (Hobbs, Fig. 3). bit 0 = unit 1. */
export const MURRAY_LETTER_SPACE = 0x04;
export const MURRAY_FIGURE_SPACE = 0x1b;
export const MURRAY_LINE = 0x08;
export const MURRAY_COL = 0x02;
export const MURRAY_ERASURE = 0x1f;

export const MURRAY: FiveUnitCode = {
  name: 'Murray',
  letters: [
    null, 'E', null, 'A', null, 'S', 'I', 'U', '\n', 'D', 'R', 'J', 'N', 'F', 'C', 'K',
    'T', 'Z', 'L', 'W', 'H', 'Y', 'P', 'Q', 'O', 'B', 'G', null, 'M', 'X', 'V', '*',
  ],
  figures: [
    null, '3', null, null, null, "'", '8', '7', '\n', '²', '4', '⁷⁄', '-', '¹⁄', '(', '⁹⁄',
    '5', '.', '/', '2', '⁵⁄', '6', '0', '1', '9', '?', '³⁄', null, ',', '£', ')', '*',
  ],
  ltrs: MURRAY_LETTER_SPACE,
  figs: MURRAY_FIGURE_SPACE,
  shiftsSpace: true,
  names: { 0: 'blank tape', 2: 'COL', 4: 'letter space', 8: 'LINE PAGE', 27: 'figure space', 31: 'erasure' },
  controls: new Set([MURRAY_COL, MURRAY_LINE, MURRAY_ERASURE]),
  aliases: { ...TELEPRINTER_ALIASES, '⅟': '¹⁄', '✻': '*' },
  unitLabels: ['1', '2', '3', '4', '5'],
};

function ita2Table(variant: Ita2Variant | undefined): FiveUnitCode {
  return variant === 'us-tty' ? US_TTY : ITA2;
}

export interface Ita2Options extends FiveUnitOptions {
  variant?: Ita2Variant;
}

/**
 * Text into ITA2 (or US TTY) units. Shifts are inserted only when needed; if
 * the receiver's case isn't given, the first combination is a shift (S.1 §4.4).
 */
export function encodeIta2(text: string, opts: Ita2Options = {}): Unit[] {
  return new FiveUnitEncoder(ita2Table(opts.variant), opts).encode(text);
}

/** Units or combinations (numbers, bit 0 = unit 1) back to what the teleprinter prints. Starts in letters case. */
export function decodeIta2(input: Iterable<number | Unit>, opts: Ita2Options = {}): string {
  return new FiveUnitDecoder(ita2Table(opts.variant), opts).decode(input);
}

/** An encoder that keeps the receiver's case between calls (a keyboard sending one key at a time). */
export function ita2Encoder(opts: Ita2Options = {}): FiveUnitEncoder {
  return new FiveUnitEncoder(ita2Table(opts.variant), opts);
}

/** A decoder that keeps its case between combinations (a printer). */
export function ita2Decoder(opts: Ita2Options = {}): FiveUnitDecoder {
  return new FiveUnitDecoder(ita2Table(opts.variant), opts);
}

/** Text into Murray units. Both machines are assumed to start in letters case unless `shift` says otherwise. */
export function encodeMurray(text: string, opts: FiveUnitOptions = {}): Unit[] {
  return new FiveUnitEncoder(MURRAY, { shift: 'letters', ...opts }).encode(text);
}

export function decodeMurray(input: Iterable<number | Unit>, opts: FiveUnitOptions = {}): string {
  return new FiveUnitDecoder(MURRAY, opts).decode(input);
}

export const ita2Codec: Codec = {
  name: 'ITA2',
  encode: (text) => encodeIta2(text),
  decode: (units) => decodeIta2(units),
};

export const usTtyCodec: Codec = {
  name: 'ITA2 (US TTY)',
  encode: (text) => encodeIta2(text, { variant: 'us-tty' }),
  decode: (units) => decodeIta2(units, { variant: 'us-tty' }),
};

export const murrayCodec: Codec = {
  name: 'Murray code',
  encode: (text) => encodeMurray(text),
  decode: (units) => decodeMurray(units),
};
