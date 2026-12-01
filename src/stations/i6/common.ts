/**
 * I6's numbers: the VT100's video timing (v1), the Macintosh's screen and
 * QuickDraw (v2), the LaserWriter and AppleTalk (v3). Sources are in then.ts;
 * every estimate is named there.
 */
import { decodeAscii, encodeAscii } from '../../codes';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import type { Time } from '../../core/time';

export type I6Version = 'v1' | 'v2' | 'v3';

export function versionOf(v: string | null): I6Version {
  return v === 'v2' || v === 'v3' ? v : 'v1';
}

// --- v1: the VT100's video (VT100 Technical Manual, EK-VT100-TM, §4.6) ----------------------------------

export const VT = {
  columns: 80,
  rows: 24,
  /** Dots across a cell in 80-column mode. */
  cellDots: 10,
  /** Scans to a text row. */
  scansPerRow: 10,
  /** 24.0734 MHz oscillator ÷ 1.5 in 80-column mode. */
  dotClockHz: 24.0734e6 / 1.5,
  /** 102 character times of 10 dots each scan (80 shown): 15.734 kHz. */
  dotsPerScan: 1020,
  /** Scans per field at 60 Hz (240 shown). */
  scansPerField: 262,
  visibleScans: 240,
  visibleDots: 800,
  /** The host's line: 9600 baud. */
  baud: 9600,
} as const;

/** µs per dot, per scan, per field. */
export const DOT_TIME: Time = 1e6 / VT.dotClockHz;
export const SCAN_TIME: Time = VT.dotsPerScan * DOT_TIME;
export const FIELD_TIME: Time = VT.scansPerField * SCAN_TIME;

export interface Beam {
  field: number;
  /** Scan in the field, 0–261 (0–239 on screen). */
  scan: number;
  /** Dot along the scan, 0–1019 (0–799 on screen). */
  dot: number;
  visible: boolean;
}

/** Where the beam is at time t (the raster restarts every field; refresh is not locked to anything else). */
export function beamAt(t: Time): Beam {
  const field = Math.floor(t / FIELD_TIME);
  const inField = t - field * FIELD_TIME;
  const scan = Math.floor(inField / SCAN_TIME);
  const dot = Math.floor((inField - scan * SCAN_TIME) / DOT_TIME);
  return { field, scan, dot, visible: scan < VT.visibleScans && dot < VT.visibleDots };
}

// --- v2: the Macintosh (1984) ---------------------------------------------------------------------------

export const MAC = {
  width: 512,
  height: 342,
  /** Motorola 68000 clock. */
  cpuHz: 7.8336e6,
  menuBar: 20,
  /** The document window, and its content area. */
  window: { x: 8, y: 26, w: 496, h: 310, title: 18 },
  margin: 6,
} as const;

/** Sizes on the Size menu; the bench's bitmap face has pictures for 12 and 24 only. */
export const MENU_SIZES = [9, 10, 12, 14, 18, 24, 36, 48] as const;

/**
 * QuickDraw's time for one character, µs: an ESTIMATE (no measured figure was
 * found): about a thousand 68000 cycles to find the glyph and set up, a few
 * cycles a dot to copy an unscaled picture a word at a time, and about twenty
 * cycles a dot when it must stretch a picture dot by dot.
 */
export function quickDrawTime(dots: number, scaled: boolean): Time {
  const cycles = 1000 + dots * (scaled ? 20 : 2);
  return (cycles / MAC.cpuHz) * 1e6;
}

// --- v3: the LaserWriter (1985) and AppleTalk ---------------------------------------------------------------

export const LASERWRITER = {
  dpi: 300,
  /** LocalTalk, bits a second. */
  appleTalkBps: 230_400,
  /** Data bytes in each packet the Mac sends, and the protocol's extra bytes and gap per packet (assumed). */
  packetBytes: 512,
  packetOverheadBytes: 40,
  /** The engine's rated speed: 8 pages a minute. */
  pageTime: 7.5e6 as Time,
  /** Interpreter costs (ESTIMATES for a 68000 at about 12 MHz): per object run, per dot filled, per letter. */
  opTime: 200 as Time,
  dotTime: 0.4 as Time,
  glyphFillSetup: 4000 as Time,
  glyphCopyTime: 300 as Time,
} as const;

/** The time one interpreter step takes, from the work it did (an estimate: see LASERWRITER). */
export function stepTime(w: { ops: number; dotsFilled: number; glyphsRasterized: number; glyphsCached: number }): Time {
  return w.ops * LASERWRITER.opTime + w.dotsFilled * LASERWRITER.dotTime + w.glyphsRasterized * LASERWRITER.glyphFillSetup + w.glyphsCached * LASERWRITER.glyphCopyTime;
}

/** Time to send `bytes` over AppleTalk, packets and all. */
export function appleTalkTime(bytes: number): Time {
  const packets = Math.max(1, Math.ceil(bytes / LASERWRITER.packetBytes));
  return (((bytes + packets * LASERWRITER.packetOverheadBytes) * 8) / LASERWRITER.appleTalkBps) * 1e6;
}

// --- the message --------------------------------------------------------------------------------------------

/** The message as the machines hold it: ASCII (a character with no ASCII code loses its accent, or is left out). */
export function asAscii(text: string): string {
  return decodeAscii(encodeAscii(text, { version: 1967 }), { version: 1967 });
}

export function buildAdapter(version: I6Version, carry: (opts?: { maxChars?: number }) => void): StationAdapter {
  const common: Record<Step, Doer> = {
    write: 'none', // the message was written before
    encode: 'machine',
    send: 'none',
    carry: 'none',
    route: 'none',
    hold: 'machine',
    deliver: 'none',
    decode: 'machine', // the ROM, QuickDraw, or the PostScript interpreter turns each code into dots
    understand: 'person', // your friend reads it
    reply: 'none',
  };
  const does: Record<Step, Doer> =
    version === 'v1'
      ? { ...common, send: 'machine', carry: 'machine' } // the host's serial port and the line to the terminal
      : version === 'v3'
        ? { ...common, send: 'machine', carry: 'machine' } // the Mac sends the program over AppleTalk
        : common; // v2: the program and QuickDraw are in the same machine as the screen
  return {
    does,
    code: version === 'v1' ? 'ASCII, drawn from a character ROM' : version === 'v2' ? 'ASCII, drawn from bitmap fonts' : 'ASCII in a PostScript program, drawn from outlines',
    encode: (text) => encodeAscii(text, { version: 1967 }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry,
  };
}
