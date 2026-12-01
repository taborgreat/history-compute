/**
 * The three glass terminals of DEC's line, as the bench builds them. Numbers
 * from DEC's manuals (sources in I1's Then panel):
 *
 *  - VT05 (1970). 20 lines of 72 characters, capitals only on the screen
 *    (small letters arriving are shown as capitals). Speeds to 300 baud
 *    (VT05A) or 2400 baud (VT05B). No escape sequences: its cursor is moved
 *    by single control codes of DEC's own (CTRL-N with a line and a column,
 *    CTRL-Z up, CTRL-K down, CTRL-X right, BS left, CTRL-] home, CTRL-^ erase
 *    to end of line, CTRL-_ erase to end of screen). Above 300 baud the host
 *    must follow LF, cursor up and down, home, erase screen and the cursor's
 *    line address with fill characters, because each takes the VT05 a little
 *    over one cycle of the mains (16.7 ms) to do. No automatic wrap.
 *  - VT52 (1975). 24 lines of 80, upper and lower case (a 96-character set),
 *    75–9600 baud. Cursor control by ESC and a letter (ESC A up … ESC Y line
 *    column, ESC J, ESC K, ESC I reverse line feed, ESC Z identify). No
 *    automatic wrap: a character arriving in the last column replaces the
 *    one there. No highlighting.
 *  - VT100 (1978). 24 lines of 80 (132 with the AVO), upper and lower case,
 *    50–19200 baud, the ANSI X3.64 control sequences (ESC [ …), character
 *    attributes with the Advanced Video Option, double-width and
 *    double-height lines, a scrolling region, smooth scroll, and a VT52 mode.
 *    An 8080 runs it; a 64-character silo holds what arrives while it is busy,
 *    and it sends XOFF at 32 characters and XON at 16.
 */
import type { SerialFormat } from '../../../core/serial';
import { ms, type Time } from '../../../core/time';

export type GlassKind = 'vt05' | 'vt52' | 'vt100';

/** How the host tells the terminal to move its cursor. */
export type GlassLanguage = 'vt05' | 'vt52' | 'ansi';

export interface GlassSpec {
  kind: GlassKind;
  /** 'DEC VT100' */
  name: string;
  year: number;
  columns: number;
  rows: number;
  /** Speeds it can be set to, baud. */
  bauds: readonly number[];
  /** The bench's speed for it. */
  baud: number;
  /** Small letters shown as small letters (the VT05 shows them as capitals). */
  lowercase: boolean;
  /** Its control language. */
  language: GlassLanguage;
  /** The cursor as it looked (the VT100's is chosen in SET-UP). */
  cursor: 'underline' | 'block';
  /** The real character matrix, for cards and the Then panel. */
  matrix: string;
  /** The processor inside, for the Inside card. */
  logic: string;
  /** What holds the screen. */
  memory: string;
  /** Functions after which the host must wait (send fill characters), and how long they take. */
  fillUs: Time;
}

export const GLASS: Record<GlassKind, GlassSpec> = {
  vt05: {
    kind: 'vt05',
    name: 'DEC VT05',
    year: 1970,
    columns: 72,
    rows: 20,
    bauds: [110, 150, 300, 600, 1200, 2400],
    baud: 2400,
    lowercase: false,
    language: 'vt05',
    cursor: 'underline',
    matrix: '5 × 7 dots (capitals only)',
    logic: 'TTL logic, no processor',
    memory: '1,440 characters (20 × 72)',
    // "slightly greater than one full cycle of the AC line": 4 fills at 2400 baud
    fillUs: ms(16.7),
  },
  vt52: {
    kind: 'vt52',
    name: 'DEC VT52',
    year: 1975,
    columns: 80,
    rows: 24,
    bauds: [75, 110, 150, 300, 600, 1200, 2400, 4800, 9600],
    baud: 9600,
    lowercase: true,
    language: 'vt52',
    cursor: 'underline',
    matrix: '7 × 7 dots',
    logic: 'TTL logic, no processor',
    memory: '1,920 characters (24 × 80)',
    fillUs: 0,
  },
  vt100: {
    kind: 'vt100',
    name: 'DEC VT100',
    year: 1978,
    columns: 80,
    rows: 24,
    bauds: [50, 75, 110, 134.5, 150, 200, 300, 600, 1200, 1800, 2000, 2400, 3600, 4800, 9600, 19200],
    baud: 9600,
    lowercase: true,
    language: 'ansi',
    cursor: 'block',
    matrix: '8 × 10 dots in a 10 × 10 cell (7 × 9 letters)',
    logic: 'an Intel 8080 at 2.76 MHz',
    memory: '3 KB of screen RAM (lines of 80 codes, each ended by three control bytes), +1 KB of attribute bits with the AVO',
    fillUs: 0,
  },
};

/** The VT100's input silo, and when it asks the host to stop and to go on (User Guide, ch. 3). */
export const VT100_SILO = { size: 64, xoffAt: 32, xonAt: 16 } as const;

/** Smooth scroll: one scan a frame, ten scans a line, 60 frames a second: 6 lines a second (Technical Manual §4). */
export const SMOOTH_SCROLL_LINE_US: Time = (10 / 60) * 1e6;

/** One field of the video at 60 Hz. */
export const FIELD_US: Time = 1e6 / 60;

/** BREAK holds the line at space for 0.2333 s (VT100 User Guide). */
export const BREAK_US: Time = 233_300;

/**
 * The line format the bench uses for a glass terminal: start, eight data
 * units (the seven-bit code and an eighth unit, spacing), and one stop unit
 * (two at 110 baud and below, as teletype-speed lines wanted).
 */
export function glassFormat(baud: number): SerialFormat {
  return { baud, dataBits: 8, parity: 'none', stopBits: baud <= 110 ? 2 : 1 };
}

/** Fill characters the host must send after a slow VT05 function at this speed (VT05 Reference Manual §2.7). */
export function vt05Fills(baud: number): number {
  if (baud <= 300) return 0;
  if (baud <= 600) return 1;
  if (baud <= 1200) return 2;
  return 4;
}
