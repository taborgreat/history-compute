/**
 * The codes both ends share, from the telegraph to Unicode. Pure TypeScript:
 * no DOM, no three.js. Each file names its sources and its simplifications.
 *
 *   morse.ts      International (ITU) and American Morse; key timing; keyed-input decoder
 *   baudot.ts     Baudot's five-unit code of the 1870s (Continental)
 *   ita2.ts       the Murray code, ITA2 and US TTY
 *   five-unit.ts  the shift machinery the five-unit codes share; five-hole tape
 *   ascii.ts      ASCII 1963 and 1967; parity; the 8 × 16 chart; eight-hole tape
 *   card.ts       the IBM 80-column card code (026 commercial and FORTRAN, 029)
 *   ebcdic.ts     System/360 EBCDIC
 *   ibm-bcd.ts    IBM's six-bit BCD (the 704, the 7090/7094 and CTSS): the FORTRAN set, 48 characters
 *   univac.ts     the UNIVAC I's tape code: two zone pulses, excess-three, an odd check pulse
 *   ramac.ts      the IBM 305 RAMAC's code on the 350's disks: 0 and X zones, 1 2 4 8, a check spot
 *   utf8.ts       Unicode as UTF-8, bit by bit
 */
import { ascii1963Codec, ascii1967Codec } from './ascii';
import { baudotCodec } from './baudot';
import { card026Codec, card029Codec } from './card';
import type { Codec } from './common';
import { ebcdicCodec } from './ebcdic';
import { ibmBcdCodec } from './ibm-bcd';
import { ita2Codec, murrayCodec, usTtyCodec } from './ita2';
import { morseAmerican, morseInternational } from './morse';
import { ramacCodec } from './ramac';
import { univacCodec } from './univac';
import { utf8Codec } from './utf8';

export * from './common';
export * from './morse';
export * from './five-unit';
export * from './baudot';
export * from './ita2';
export * from './ascii';
export * from './card';
export * from './ebcdic';
export * from './ibm-bcd';
export * from './univac';
export * from './ramac';
export * from './utf8';
export * from './cuneiform';

/** Every code as an encode/decode pair, for building station adapters. */
export const CODECS = {
  morseInternational,
  morseAmerican,
  baudot: baudotCodec,
  murray: murrayCodec,
  ita2: ita2Codec,
  usTty: usTtyCodec,
  ascii1963: ascii1963Codec,
  ascii1967: ascii1967Codec,
  card026: card026Codec,
  card029: card029Codec,
  ebcdic: ebcdicCodec,
  ibmBcd: ibmBcdCodec,
  univac: univacCodec,
  ramac: ramacCodec,
  utf8: utf8Codec,
} as const satisfies Record<string, Codec>;
