/**
 * What every version of A5 shares: the versions' codes and line speeds, and
 * what a received five-unit combination makes a page printer do.
 *
 *  v1  Murray's code (about 1901): a keyboard perforator punches tape; a tape
 *      transmitter sends it five units a character, in lockstep with the
 *      receiving printer (no start or stop units).
 *  v2  start-stop (Morkrum, 1910s): every character is framed by a start unit
 *      and a stop unit; the receiver's cam makes one turn per character.
 *  v3  the Teletype Model 15 (1930) and Telex (1930s): a page teleprinter on a
 *      dialled exchange, at the telex speed of 50 baud, with an answerback.
 */
import { ITA2, MURRAY, US_TTY, type FiveUnitCode } from '../../codes';
import { FORMATS, type SerialFormat } from '../../core/serial';
import { ms, type Time } from '../../core/time';

export type A5Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): A5Version {
  return v === 'v1' || v === 'v2' ? v : 'v3';
}

/** Telex: 50 baud, five data units, 1.5 stop units (7.5 units, 150 ms a character, 400 a minute). */
export const TELEX_50_BAUD: SerialFormat = { baud: 50, dataBits: 5, parity: 'none', stopBits: 1.5 };

export interface A5Config {
  version: A5Version;
  /** The code both ends share. */
  code: FiveUnitCode;
  /** Start-stop framing (v2, v3) or lockstep (v1). */
  framing: 'start-stop' | 'lockstep';
  format: SerialFormat;
  /** Working line current, A (a neutral loop: current is mark, no current is space). */
  lineAmps: number;
  /** Line battery, V. */
  lineVolts: number;
  /** v3: a dialled exchange between the two machines. */
  exchange: boolean;
  /** The receiver's clock runs fast (+) or slow (−) by this fraction. */
  clockError: number;
  /** The keyboard operator's speed, words a minute (5 characters a word, as the speeds were quoted). */
  operatorWpm: number;
}

/**
 * The machines as they stood in each version's year.
 *  v1: Murray's code on a lockstep line; the unit length is taken from the
 *      later 45.45 baud machines (assumed: no figure for Murray's 1901 line was
 *      found), so a character is 5 units, 110 ms.
 *  v2: the US 60 words-a-minute standard (45.45 baud, 7.42 units), US
 *      Teletype figures, a 60 mA neutral loop on 120 V (circuitousroot,
 *      Model 15 restoration notes).
 *  v3: telex, 50 baud, 7.5 units, ITA2, 40 mA single current (TW39, the
 *      German Reichspost's signalling; cryptomuseum).
 */
export function configFor(version: A5Version): A5Config {
  if (version === 'v1')
    return { version, code: MURRAY, framing: 'lockstep', format: { baud: 45.45, dataBits: 5, parity: 'none', stopBits: 0 }, lineAmps: 0.06, lineVolts: 120, exchange: false, clockError: 0, operatorWpm: 35 };
  if (version === 'v2')
    return { version, code: US_TTY, framing: 'start-stop', format: { ...FORMATS.teleprinter60wpm }, lineAmps: 0.06, lineVolts: 120, exchange: false, clockError: 0, operatorWpm: 40 };
  return { version, code: ITA2, framing: 'start-stop', format: { ...TELEX_50_BAUD }, lineAmps: 0.04, lineVolts: 120, exchange: true, clockError: 0, operatorWpm: 40 };
}

/** One unit, µs. */
export function unitUs(f: SerialFormat): Time {
  return 1e6 / f.baud;
}

/** One character on the line, µs: start + data + stop (lockstep: the data units only). */
export function charUs(cfg: A5Config): Time {
  const u = unitUs(cfg.format);
  return cfg.framing === 'lockstep' ? 5 * u : (1 + cfg.format.dataBits + cfg.format.stopBits) * u;
}

/** Characters a minute and words a minute (six characters a word, as teleprinter speeds were rated). */
export function lineSpeed(cfg: A5Config): { cpm: number; wpm: number } {
  const cpm = 60e6 / charUs(cfg);
  return { cpm, wpm: cpm / 6 };
}

export type PrinterActionKind = 'ltrs' | 'figs' | 'cr' | 'lf' | 'crlf' | 'space' | 'print' | 'bell' | 'wru' | 'none';

export interface PrinterAction {
  kind: PrinterActionKind;
  /** What prints (for 'print'). */
  ch?: string;
  /** The typebar that prints it: the letter of the combination (each bar carries a letter and a figure). */
  bar?: string;
  /** Also spaces (Murray's letter and figure spaces). */
  spaces?: boolean;
}

/**
 * What a page printer does with one combination in a case. ITA2 and US TTY:
 * LTRS and FIGS shift without moving the paper; CR and LF are separate. Murray:
 * the letter space and figure space shift AND space; LINE does both CR and LF;
 * the erasure (all five units) prints nothing (Hobbs: "invisible correction
 * on page printers").
 */
export function printerAction(code: FiveUnitCode, c: number, inCase: 'letters' | 'figures'): PrinterAction {
  c &= 31;
  if (c === code.ltrs) return { kind: 'ltrs', spaces: code.shiftsSpace };
  if (c === code.figs) return { kind: 'figs', spaces: code.shiftsSpace };
  const ch = (inCase === 'letters' ? code.letters : code.figures)[c];
  if (ch === null || ch === undefined) return { kind: 'none' };
  if (ch === '\r') return { kind: 'cr' };
  if (ch === '\n') return { kind: code.shiftsSpace ? 'crlf' : 'lf' };
  if (ch === ' ') return { kind: 'space' };
  if (ch === '\u0007') return { kind: 'bell' };
  if (ch === '\u0005') return { kind: 'wru' };
  if (code.shiftsSpace && c === 31) return { kind: 'none' }; // Murray's erasure
  const bar = code.letters[c];
  return { kind: 'print', ch, bar: bar && /^[A-Z]$/.test(bar) ? bar : ch };
}

/** The typebars of a five-unit page printer: one for each letter, in combination order (each also carries that combination's figure). */
export function typebarSlots(code: FiveUnitCode): string[] {
  return code.letters.filter((l): l is string => !!l && /^[A-Z]$/.test(l));
}

/** The far firm's telex number (made up for the bench), and its answerback. */
export const FIRM_NUMBER = '4372';
export const FIRM_ANSWERBACK = '4372 HARTMANN HBG';
/** Your own answerback. */
export const OWN_ANSWERBACK = '1186 MUELLER BLN';

/** Times the bench assumes (no period figures found). */
export const TIMES = {
  /** From the stop unit to the typebar starting its swing (the printing bail), µs. */
  printDelay: ms(15),
  /** One punching cycle of the keyboard perforator, µs. */
  punchCycle: ms(70),
  /** The exchange setting up a call after the last digit, µs. */
  switching: ms(1500),
  /** A teleprinter's motor coming up to speed, µs. */
  motorStart: ms(1200),
  /** The far motor stops this long after a call clears, µs. */
  motorRunOn: ms(8000),
  /** The answerback drum starting after WRU is received, µs. */
  answerbackTrip: ms(120),
} as const;
