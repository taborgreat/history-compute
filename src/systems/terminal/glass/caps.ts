/**
 * Terminal descriptions for host programs: the strings a program sends to
 * move the cursor, erase, highlight and draw lines on each terminal. This is
 * what Bill Joy's termcap (1978) held for vi, and what every full-screen
 * program of the time carried in some form, because every maker's terminal
 * spoke its own codes until the ANSI sequences of the VT100 became the common
 * ones.
 *
 *   const tc = termCaps('vt100');
 *   port.send(tc.clear + tc.cup!(4, 10) + 'hello');
 *
 * The VT05 has no escape sequences: its description says so (`escapes`
 * false), and the bench's programs then print line by line, as to paper.
 * Its own control codes are in vt05Codes for anyone who wants them.
 */
import type { GlassKind } from './kinds';
import { GLASS } from './kinds';

export type TermType = GlassKind | 'tty33';

export interface TermCaps {
  type: TermType;
  /** 'DEC VT100' */
  name: string;
  columns: number;
  rows: number;
  /** Speaks escape sequences the bench's full-screen programs use (the VT52's or the ANSI ones). */
  escapes: boolean;
  /** Small letters show as small letters. */
  lowercase: boolean;
  /** Cursor to (row, col), 0-based. */
  cup?(row: number, col: number): string;
  home?: string;
  /** Erase the whole screen and put the cursor home. */
  clear?: string;
  /** Erase from the cursor to the end of the line, and of the screen. */
  el?: string;
  ed?: string;
  /** Highlighting (VT100 only): reverse, bold, underline, blink, and all off. */
  rev?: string;
  bold?: string;
  under?: string;
  blink?: string;
  sgr0?: string;
  /** Line drawing on and off, and the characters to send for each piece while it is on. */
  gfxOn?: string;
  gfxOff?: string;
  box?: { tl: string; tr: string; bl: string; br: string; h: string; v: string };
  /** What the arrow keys send while the program runs (after `keysOn`). */
  keys: { up: string; down: string; right: string; left: string };
  /** Sent when a full-screen program starts and stops (the VT100: cursor-key and keypad application modes). */
  keysOn?: string;
  keysOff?: string;
  /** Scrolling region (VT100). */
  csr?(top: number, bottom: number): string;
  /** Line sizes (VT100). */
  dwl?: string;
  dhlTop?: string;
  dhlBottom?: string;
  swl?: string;
}

const ESC = '\x1b';

function vt52Cup(row: number, col: number): string {
  return `${ESC}Y${String.fromCharCode(32 + row)}${String.fromCharCode(32 + col)}`;
}

export function termCaps(type: TermType): TermCaps {
  if (type === 'vt100') {
    const S = GLASS.vt100;
    return {
      type,
      name: S.name,
      columns: S.columns,
      rows: S.rows,
      escapes: true,
      lowercase: true,
      cup: (r, c) => `${ESC}[${r + 1};${c + 1}H`,
      home: `${ESC}[H`,
      clear: `${ESC}[H${ESC}[2J`,
      el: `${ESC}[K`,
      ed: `${ESC}[J`,
      rev: `${ESC}[7m`,
      bold: `${ESC}[1m`,
      under: `${ESC}[4m`,
      blink: `${ESC}[5m`,
      sgr0: `${ESC}[m`,
      gfxOn: `${ESC}(0`,
      gfxOff: `${ESC}(B`,
      // in the special graphics set: l ┌  k ┐  m └  j ┘  q ─  x │
      box: { tl: 'l', tr: 'k', bl: 'm', br: 'j', h: 'q', v: 'x' },
      keys: { up: `${ESC}OA`, down: `${ESC}OB`, right: `${ESC}OC`, left: `${ESC}OD` },
      keysOn: `${ESC}[?1h${ESC}=`,
      keysOff: `${ESC}[?1l${ESC}>`,
      csr: (t, b) => `${ESC}[${t + 1};${b + 1}r`,
      dwl: `${ESC}#6`,
      dhlTop: `${ESC}#3`,
      dhlBottom: `${ESC}#4`,
      swl: `${ESC}#5`,
    };
  }
  if (type === 'vt52') {
    const S = GLASS.vt52;
    return {
      type,
      name: S.name,
      columns: S.columns,
      rows: S.rows,
      escapes: true,
      lowercase: true,
      cup: vt52Cup,
      home: `${ESC}H`,
      clear: `${ESC}H${ESC}J`,
      el: `${ESC}K`,
      ed: `${ESC}J`,
      // the VT52 has no line-drawing corners: its graphics set is for plotting; boxes are drawn with + - |
      box: { tl: '+', tr: '+', bl: '+', br: '+', h: '-', v: '|' },
      keys: { up: `${ESC}A`, down: `${ESC}B`, right: `${ESC}C`, left: `${ESC}D` },
    };
  }
  if (type === 'vt05') {
    const S = GLASS.vt05;
    return { type, name: S.name, columns: S.columns, rows: S.rows, escapes: false, lowercase: false, keys: { up: '\x1a', down: '\x0b', right: '\x18', left: '\x08' } };
  }
  return { type, name: 'Teletype Model 33', columns: 72, rows: 0, escapes: false, lowercase: false, keys: { up: '', down: '', right: '', left: '' } };
}

/**
 * The VT05's own control codes (VT05 Reference Manual, ch. 3), for a program
 * written for it: cursor address is CTRL-N, then the line and the column, each
 * plus 32; `fills` NULs follow the slow functions above 300 baud.
 */
export const vt05Codes = {
  cad: (row: number, col: number, fills = 0) => `\x0e${String.fromCharCode(32 + row)}${'\0'.repeat(fills)}${String.fromCharCode(32 + col)}`,
  up: '\x1a',
  down: '\x0b',
  right: '\x18',
  left: '\x08',
  home: '\x1d',
  eol: '\x1e',
  eos: '\x1f',
} as const;
