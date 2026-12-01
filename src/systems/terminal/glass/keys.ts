/**
 * The glass terminals' keyboards: the carried keyboard part (born at A3b),
 * whose layouts 'vt100', 'vt52' and 'vt05' are these terminals' keyboards
 * (the VT100's top row and keypad with its two-row ENTER, the VT52's keypad,
 * the VT05's cursor and erase keys: sources in parts/keyboard/layouts.ts),
 * and what every key sends down the line in each of the terminal's modes.
 */
import { layout, type KeyboardLayout, type KeyDef, type ShiftKind } from '../../../parts/keyboard';
import type { GlassKind } from './kinds';

const ESC = 0x1b;

/** The keyboard of a glass terminal: the keyboard part's layout of the same name. */
export function glassLayout(kind: GlassKind): KeyboardLayout {
  return layout(kind);
}

/** The modes that change what keys send. */
export interface KeyModes {
  /** VT100: ANSI mode (false: VT52 mode). Ignored by the VT05 and VT52. */
  ansi: boolean;
  /** DECCKM set: the arrow keys send ESC O A … instead of ESC [ A … */
  cursorKeys: boolean;
  /** The keypad sends escape sequences (DECKPAM, or the VT52's alternate keypad mode). */
  keypadApp: boolean;
  /** LNM: RETURN sends CR LF. */
  newline: boolean;
  capsLock: boolean;
}

const DIR: Record<string, string> = { up: 'A', down: 'B', right: 'C', left: 'D' };

function seq(...parts: (string | number)[]): number[] {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === 'number') out.push(p);
    else for (const ch of p) out.push(ch.charCodeAt(0));
  }
  return out;
}

/** The character a printing key types with the shifts held (before CTRL). */
export function keyChar(key: KeyDef, shifts: readonly ShiftKind[], capsLock: boolean): string | null {
  if (key.kind === 'space') return ' ';
  if (key.kind !== 'char' || !key.char) return null;
  const shift = shifts.includes('shift');
  let ch = shift && key.alt ? key.alt : key.char;
  if (capsLock && /[a-z]/.test(ch)) ch = ch.toUpperCase();
  return ch;
}

/**
 * The bytes a key sends, or null if it sends nothing (SHIFT, CTRL, SET-UP,
 * BREAK and NO SCROLL are handled by the terminal itself).
 */
export function keyBytes(kind: GlassKind, key: KeyDef, shifts: readonly ShiftKind[], m: KeyModes): number[] | null {
  const ctrl = shifts.includes('ctrl');
  if (key.kind === 'char' || key.kind === 'space') {
    const ch = keyChar(key, shifts, m.capsLock);
    if (ch === null) return null;
    let code = ch.charCodeAt(0);
    if (ctrl) {
      // CTRL clears the top two bits of @ A–Z [ \ ] ^ _ (and their small forms); space, 2 and @ give NUL; ~ RS; ? US
      if (code >= 0x40 && code <= 0x7e && code !== 0x60) code &= 0x1f;
      else if (ch === ' ' || ch === '2') code = 0x00;
      else if (ch === '?') code = 0x1f;
    }
    return [code];
  }
  if (key.kind !== 'function') return null;
  const vt52Talk = kind === 'vt52' || (kind === 'vt100' && !m.ansi);
  switch (key.fn) {
    case 'escape':
      return [ESC];
    case 'tab':
      return [0x09];
    case 'return':
      return m.newline ? [0x0d, 0x0a] : [0x0d];
    case 'linefeed':
      return [0x0a];
    case 'backspace':
      return [0x08];
    case 'delete':
      return [0x7f];
    case 'cursor':
      if (kind === 'vt05') return key.code !== undefined ? [key.code] : null;
      if (vt52Talk) return seq(ESC, DIR[key.id]);
      return m.cursorKeys ? seq(ESC, 'O', DIR[key.id]) : seq(ESC, '[', DIR[key.id]);
    case 'erase':
      return key.code !== undefined ? [key.code] : null;
    case 'pf': {
      const f = String.fromCharCode(0x50 + Number(key.id.slice(2)) - 1); // P Q R S
      return vt52Talk ? seq(ESC, f) : seq(ESC, 'O', f);
    }
    case 'blank': {
      const f = key.id === 'kp-blue' ? 'P' : key.id === 'kp-red' ? 'Q' : 'R';
      return seq(ESC, f);
    }
    case 'keypad': {
      if (!m.keypadApp) return key.id === 'kp-enter' ? (m.newline ? [0x0d, 0x0a] : [0x0d]) : [key.code!];
      // application keypad: ESC O p … y for 0–9, m for -, l for ',', n for '.', M for ENTER (ESC ? … in VT52 talk)
      const final = key.id === 'kp-enter' ? 'M' : key.id === 'kp-minus' ? 'm' : key.id === 'kp-comma' ? 'l' : key.id === 'kp-period' ? 'n' : String.fromCharCode(0x70 + (key.code! - 0x30));
      return vt52Talk ? seq(ESC, '?', final) : seq(ESC, 'O', final);
    }
    default:
      return null;
  }
}

/** A key as a person would name it: 'a', 'SHIFT A', 'CTRL G', 'RETURN', '↑', 'PF1'. */
export function glassKeyLabel(key: KeyDef, shifts: readonly ShiftKind[], capsLock = false): string {
  if (key.kind === 'space') return 'SPACE';
  if (key.kind === 'char') {
    const ch = keyChar(key, shifts, capsLock) ?? key.label;
    return shifts.includes('ctrl') ? `CTRL ${key.label}` : ch;
  }
  if (key.fn === 'blank') return key.id === 'kp-blue' ? 'blue key' : key.id === 'kp-red' ? 'red key' : 'grey key';
  if (key.fn === 'keypad') return `keypad ${key.label}`;
  return key.label || key.id;
}
