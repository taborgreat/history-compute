/**
 * I4's numbers: the Alto (v1) and the Xerox Star (v2), their screens, their
 * Ethernets and their printers. Sources are in then.ts; every estimate is
 * named there and marked here.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import type { Time } from '../../core/time';

export type I4Version = 'v1' | 'v2';

export function versionOf(v: string | null): I4Version {
  return v === 'v2' ? 'v2' : 'v1';
}

// --- the Alto (Alto Hardware Manual, May 1979; Thacker et al., CSL-79-11) ------------------------------------

export const ALTO = {
  /** "a 606 by 808 point display", portrait: the long side of the tube vertical. */
  width: 606,
  height: 808,
  /** "38 16-bit words are required to represent each scan line; 30704 words are required to fill the screen." */
  wordsPerLine: 38,
  screenWords: 30_704,
  /** "64K 16 bit words of 850ns error corrected semiconductor memory, expandable to 256K." */
  memoryWords: 65_536,
  memoryNs: 850,
  /** "a clock interval of approximately 170 nsec. All microinstructions require one cycle". */
  microcycleNs: 170,
  clockHz: 5.88e6,
  /** "refreshed from main memory at 60 fields (30 frames) per second" (875-line interlaced monitor). */
  fieldsPerSecond: 60,
  /** About 8½ × 11 inches of glass (HW79). */
  glassInches: [8.5, 11] as const,
  /** The cursor: "a 16 by 16 cursor", laid over the picture by the display hardware. */
  cursorSize: 16,
  /** The mouse: "approximately 100 points per inch" (HW79). */
  mouseCountsPerInch: 100,
  /** The display list starts at DASTART = 420B. */
  dastart: 0o420,
} as const;

/** One field, µs. */
export const FIELD: Time = 1e6 / ALTO.fieldsPerSecond;

// --- the Xerox Star (Smith et al., AFIPS NCC 1982; Xerox press release, 27 April 1981) ----------------------

export const STAR = {
  /** "1024×808 addressable screen dots", "72-dot-per-inch", a 17-inch screen, black on white. */
  width: 1024,
  height: 808,
  dpi: 72,
  /** "The entire Star screen is repainted from memory 39 times per second." */
  refreshPerSecond: 39,
  /** "$16,595, including the basic software" (US purchase price, 1981). */
  price: 16_595,
} as const;

// --- the printers ---------------------------------------------------------------------------------------------

export const EARS = {
  /** Starkweather: "500 spots per inch in both directions and at a page a second". */
  dpi: 500,
  pageTime: 1e6 as Time,
  /** A US letter page, inches. */
  pageInches: [8.5, 11] as const,
} as const;

// --- the shared message ---------------------------------------------------------------------------------------

/** The message as the machines hold it: ASCII (a character with no ASCII code loses its accent, or is left out). */
export function asAscii(text: string): string {
  return decodeAscii(encodeAscii(text, { version: 1967 }), { version: 1967 });
}

export function buildAdapter(version: I4Version, carry: (opts?: { maxChars?: number }) => void): StationAdapter {
  const does: Record<Step, Doer> = {
    write: 'none', // the message was written before it came here
    encode: 'machine', // the keyboard's keys into character codes in the document, each letter BitBLTed from a font into screen memory
    send: 'machine', // the workstation's Ethernet interface sends the document to the printer, packet by packet
    carry: 'machine', // the Ethernet cable
    route: 'none', // one cable: every station hears every packet; no path to choose
    hold: 'machine', // the document in the workstation's memory and the printer's
    deliver: 'person', // your friend takes the page from the printer
    decode: 'machine', // the printer turns each character into dots on the page
    understand: 'person', // your friend reads it
    reply: 'none',
  };
  return {
    does,
    code: version === 'v1' ? 'ASCII, drawn from bitmap fonts; printed by EARS at 500 dots an inch' : 'ASCII in a Star document, drawn from bitmap fonts; printed on a laser printer',
    encode: (text) => encodeAscii(text, { version: 1967 }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry,
  };
}
