/**
 * Band printers (added for Z, the 1986 lab): the same rule as the 1403's
 * chain, with the type on a flat steel band that runs round two pulleys past
 * a hammer for every print position. DEC sold them for its PDP-11s and VAXes
 * on the LP11 interface (interrupting at priority 4, vector 200): the LP25,
 * LP26 and LP27. With the 96-character band (capitals, small letters and
 * every ASCII sign) a university's C listings printed as typed; with the
 * 64-character band (capitals only) they printed faster.
 *
 *   import { DEC_LP26_96, LinePrinter } from '../../parts/line-printer';
 *   const lp = new LinePrinter(sim, DEC_LP26_96);   // 445 lines a minute, 132 columns
 *
 * Rated speeds, columns, hammers and the paper's slew are from DEC's
 * Terminals and Printers Handbook 1983–84 (chapter 16): the LP26 prints 600
 * lines a minute with the 64-character band and 445 with the 96, on 132
 * columns, 10 characters to the inch, 6 or 8 lines to the inch, with 132
 * hammers, slewing paper at 15 inches a second. The handbook does not give
 * the band's pitch, how many sets of characters it carries or its speed:
 * here a 0.15-inch pitch and three sets are assumed, and the band runs just
 * fast enough that every character on it passes every hammer within the
 * rated line time (what makes the 96-character band slower than the 64).
 */
import type { LinePrinterSpec } from './model';

/** The printing ASCII characters, ! to ~: what DEC's 96-character band carries (with the space, which needs no slug). */
export const BAND_ASCII_96 = Array.from({ length: 94 }, (_, i) => String.fromCharCode(0x21 + i)).join('');
/** The 64-character band: capitals, digits and the signs of ASCII's columns 2 to 5. */
export const BAND_ASCII_64 = Array.from({ length: 63 }, (_, i) => String.fromCharCode(0x21 + i)).join('');

/** Paper spacing on DEC's band printers: 15 inches a second (no faster slew is given). */
const SLEW = 15;

/** A band speed (in/s) that brings every character of `set` past each hammer within the print scan of one rated line. */
function bandSpeed(set: string, pitch: number, lpm: number, lpi: number): number {
  const lineUs = 60e6 / lpm;
  const spaceUs = (1 / lpi / SLEW) * 1e6;
  const scanS = (lineUs - spaceUs) / 1e6;
  return (set.length * pitch) / scanS;
}

function lp26(set: string, lpm: number, name: string): LinePrinterSpec {
  const pitch = 0.15;
  return {
    name,
    linesPerMinute: lpm,
    positions: 132,
    chainSet: set,
    slugs: set.length * 3,
    chainInchesPerSecond: bandSpeed(set, pitch, lpm, 6),
    slugPitch: pitch,
    linesPerInch: 6,
    formLines: 66,
    skipInchesPerSecond: SLEW,
    fastSkipInchesPerSecond: SLEW,
    fastAfter: 66,
  };
}

/** DEC LP26 with the 96-character band (upper and lower case): 445 lines a minute. */
export const DEC_LP26_96: LinePrinterSpec = lp26(BAND_ASCII_96, 445, 'DEC LP26 band printer (96-character band)');
/** DEC LP26 with the 64-character band (capitals only): 600 lines a minute. */
export const DEC_LP26_64: LinePrinterSpec = lp26(BAND_ASCII_64, 600, 'DEC LP26 band printer (64-character band)');
