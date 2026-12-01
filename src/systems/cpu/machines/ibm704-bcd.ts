/**
 * The IBM 704's character code: six-bit binary-coded decimal (BCD), six
 * characters to a 36-bit word, first character in the high bits (S, 1–5).
 *
 * One table serves the 704 (F3) and the 7094 (G3's CTSS): it lives in
 * src/codes/ibm-bcd.ts, with its sources and the check against the 704
 * manual and the CTSS guide. This file keeps the names F3 and the FORTRAN
 * compiler import.
 */
export { BCD_BLANK, BCD_CHARS, bcdAt, bcdChar, bcdFromPunches, bcdOctal, bcdOf, bcdPrintable, fortranText, packBcd, punchesForBcd, unpackBcd, withBcdAt } from '../../../codes/ibm-bcd';
