/**
 * The Sun keyboard (the carried keyboard part, a layout of its own): the
 * typewriter block, ten function keys on the left (L1–L10), fifteen on the
 * right (R1–R15) and nine along the top (F1–F9): "10-key (left), 15-key
 * (right), 9 keys (top row)" (The Sun-2 Product Family, 1983). SunOS 3.0's
 * text tools used the left ones for Stop, Again, Props, Undo, Expose, Put,
 * Open, Get, Find and Delete (Windows and Window-Based Tools, 1986); the
 * Sun-3 keyboard of 1986 had only "L1" … "L10" on them (users stuck on
 * labels), and its Caps Lock key "pre-labeled". The places of the keys are
 * approximate.
 *
 * The keyboard is a serial device: it sends a key's number when it goes
 * down and the number with 0x80 added when it comes up (Sun's keyboards
 * sent "up/down" codes; the 1200 baud of the line is from later Sun
 * documents; the numbers here are the bench's own). The kernel's keyboard
 * driver turns the numbers into characters, with the shift keys, Control
 * and Caps Lock, and hands them to the window system or the console.
 */
import { Emitter } from '../../core/emitter';
import { serialLink, type SerialFormat } from '../../core/serial';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { ms } from '../../core/time';
import { createKeyboard, defineLayout, layout, type Keyboard, type KeyboardLayout, type KeyDef } from '../../parts/keyboard';

export const SUN_KEYBOARD_LINE: SerialFormat = { baud: 1200, dataBits: 8, parity: 'none', stopBits: 1 };

const PAIRS: [string, string][] = [
  ['1', '!'],
  ['2', '@'],
  ['3', '#'],
  ['4', '$'],
  ['5', '%'],
  ['6', '^'],
  ['7', '&'],
  ['8', '*'],
  ['9', '('],
  ['0', ')'],
  ['-', '_'],
  ['=', '+'],
  ['`', '~'],
];

const IDS: Record<string, string> = { '-': 'hyphen', '=': 'equals', '`': 'grave', '[': 'left-bracket', ']': 'right-bracket', ';': 'semicolon', "'": 'apostrophe', '\\': 'backslash', ',': 'comma', '.': 'period', '/': 'slash' };
const idOf = (c: string) => IDS[c] ?? c;

function sun3(): KeyboardLayout {
  const keys: KeyDef[] = [];
  const ch = (char: string, alt: string, row: number, x: number) => keys.push({ id: idOf(char), label: alt && alt !== char.toUpperCase() ? char : char.toUpperCase(), sub: alt !== char.toUpperCase() ? alt : undefined, row, x, kind: 'char', char, alt });
  const fn = (id: string, label: string, row: number, x: number, w: number, f: string) => keys.push({ id, label, row, x, w, kind: 'function', fn: f });
  const sh = (id: string, label: string, row: number, x: number, w: number, s: 'shift' | 'ctrl' | 'caps') => keys.push({ id, label, row, x, w, kind: 'shift', shift: s });
  // the nine keys along the top, over the typewriter block
  for (let i = 1; i <= 9; i++) fn(`f${i}`, `F${i}`, 0, 1.6 + (i - 1) * 1.45, 1.3, `f${i}`);
  // the typewriter block
  fn('esc', 'Esc', 1, 0, 1, 'escape');
  PAIRS.forEach(([c, a], i) => ch(c, a, 1, 1 + i));
  fn('bs', 'Back Space', 1, 14.25, 1.5, 'backspace');
  fn('tab', 'Tab', 2, 0.25, 1.5, 'tab');
  [...'qwertyuiop'].forEach((c, i) => ch(c, c.toUpperCase(), 2, 1.5 + i));
  ch('[', '{', 2, 11.5);
  ch(']', '}', 2, 12.5);
  fn('del', 'Delete', 2, 13.75, 1.5, 'delete');
  sh('ctrl', 'Control', 3, 0.375, 1.75, 'ctrl');
  [...'asdfghjkl'].forEach((c, i) => ch(c, c.toUpperCase(), 3, 1.75 + i));
  ch(';', ':', 3, 10.75);
  ch("'", '"', 3, 11.75);
  ch('\\', '|', 3, 12.75);
  fn('cr', 'Return', 3, 14.0, 1.5, 'return');
  sh('shift', 'Shift', 4, 0.6, 2.2, 'shift');
  [...'zxcvbnm'].forEach((c, i) => ch(c, c.toUpperCase(), 4, 2.25 + i));
  ch(',', '<', 4, 9.25);
  ch('.', '>', 4, 10.25);
  ch('/', '?', 4, 11.25);
  sh('shift-right', 'Shift', 4, 12.55, 1.6, 'shift');
  fn('lf', 'Line Feed', 4, 14.0, 1.3, 'linefeed');
  sh('caps', 'Caps Lock', 5, 0.75, 1.5, 'caps');
  keys.push({ id: 'space', label: '', row: 5, x: 7.25, w: 9, kind: 'space', char: ' ' });
  // the left block: L1–L10, two keys a row
  for (let i = 0; i < 10; i++) fn(`l${i + 1}`, `L${i + 1}`, 1 + Math.floor(i / 2), -3.4 + (i % 2) * 1.2, 1.1, `l${i + 1}`);
  // the right block: R1–R15, three a row
  for (let i = 0; i < 15; i++) fn(`r${i + 1}`, `R${i + 1}`, 1 + Math.floor(i / 3), 16.6 + (i % 3) * 1.1, 1.0, `r${i + 1}`);
  // centre it
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of keys) {
    lo = Math.min(lo, k.x - (k.w ?? 1) / 2);
    hi = Math.max(hi, k.x + (k.w ?? 1) / 2);
  }
  const mid = (lo + hi) / 2;
  return {
    id: 'sun-3',
    name: 'Sun keyboard (Sun-3, 1986)',
    year: '1986',
    style: 'sun',
    source: 'The Sun-2 Product Family (1983): 10 function keys on the left, 15 on the right, 9 on top; Windows and Window-Based Tools (Sun, 1986): the left keys, the Sun-3’s Caps Lock; the places approximate',
    pitch: 0.0185,
    rowDepth: 0.019,
    rowRise: 0.0025,
    shape: 'square',
    keySize: 0.016,
    cases: 'cases',
    keys: keys.map((k) => ({ ...k, x: +(k.x - mid).toFixed(3) })),
  };
}

defineLayout('sun-3', sun3);

/** The Sun keyboard's layout. */
export function sunKeyboardLayout(): KeyboardLayout {
  return layout('sun-3');
}

/** The bench's number for each key (sent down the line): its place in the layout, from 1. */
export function stationOf(l: KeyboardLayout, id: string): number {
  return l.keys.findIndex((k) => k.id === id) + 1;
}

/**
 * The Sun keyboard and its line to the workstation, and the kernel's
 * translation of key numbers into characters.
 */
export class SunKeyboard {
  readonly keyboard: Keyboard;
  readonly link: ReturnType<typeof serialLink>;
  /** A character for the window system or the console (after the line and the translation). */
  readonly char = new Emitter<{ code: number; key: KeyDef; t: Time }>();
  /** A function key (L1–L10, F1–F9, R1–R15) went down. */
  readonly function = new Emitter<{ key: KeyDef; t: Time }>();
  /** Each code as it arrived at the workstation: key number, up or down. */
  readonly codes = new Emitter<{ code: number; down: boolean; key: KeyDef | null; t: Time }>();
  private readonly held = new Set<string>();
  private caps = false;
  private readonly offs: (() => void)[] = [];

  constructor(readonly sim: Sim) {
    this.keyboard = createKeyboard(sim, sunKeyboardLayout(), { travel: ms(8) });
    this.link = serialLink(sim, SUN_KEYBOARD_LINE, 'keyboard to the workstation');
    const l = this.keyboard.layout;
    this.offs.push(
      this.keyboard.pressed.on((e) => this.link.tx.send(stationOf(l, e.key.id) & 0x7f)),
      this.keyboard.released.on((e) => this.link.tx.send((stationOf(l, e.key.id) & 0x7f) | 0x80)),
      this.link.rx.received.on((r) => this.arrived(r.code & 0xff, r.t)),
    );
  }

  get layout(): KeyboardLayout {
    return this.keyboard.layout;
  }

  /** The kernel's keyboard driver: a key number in, a character (or nothing) out. */
  private arrived(code: number, t: Time): void {
    const down = (code & 0x80) === 0;
    const key = this.layout.keys[(code & 0x7f) - 1] ?? null;
    this.codes.emit({ code, down, key, t });
    if (!key) return;
    if (!down) {
      this.held.delete(key.id);
      return;
    }
    this.held.add(key.id);
    if (key.kind === 'shift') {
      if (key.shift === 'caps') this.caps = !this.caps;
      return;
    }
    const shift = this.held.has('shift') || this.held.has('shift-right');
    const ctrl = this.held.has('ctrl');
    let c: number | null = null;
    if (key.kind === 'space') c = 0x20;
    else if (key.kind === 'char' && key.char) {
      const letter = /^[a-z]$/.test(key.char);
      const up = shift !== (this.caps && letter);
      c = (up ? (key.alt ?? key.char) : key.char).charCodeAt(0);
      if (ctrl) c = c === 0x3f ? 0x7f : c & 0x1f;
    } else if (key.kind === 'function') {
      const f = key.fn ?? '';
      const map: Record<string, number> = { return: 0x0d, linefeed: 0x0a, backspace: 0x08, delete: 0x7f, tab: 0x09, escape: 0x1b };
      if (f in map) c = map[f];
      else {
        this.function.emit({ key, t });
        return;
      }
    }
    if (c !== null) this.char.emit({ code: c, key, t });
  }

  /** The key that types a character, and whether Shift (or Control) must be held: for a typist. */
  strokeFor(ch: string): { id: string; shift: boolean; ctrl: boolean } | null {
    const l = this.layout;
    if (ch === '\n' || ch === '\r') return { id: 'cr', shift: false, ctrl: false };
    if (ch === '\t') return { id: 'tab', shift: false, ctrl: false };
    if (ch === '\b') return { id: 'bs', shift: false, ctrl: false };
    if (ch === ' ') return { id: 'space', shift: false, ctrl: false };
    const code = ch.charCodeAt(0);
    if (code < 0x20 && code > 0) {
      const letter = String.fromCharCode(code + 0x60);
      const k = l.keys.find((x) => x.char === letter);
      return k ? { id: k.id, shift: false, ctrl: true } : null;
    }
    for (const k of l.keys) if (k.char === ch) return { id: k.id, shift: false, ctrl: false };
    for (const k of l.keys) if (k.alt === ch) return { id: k.id, shift: true, ctrl: false };
    return null;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.keyboard.dispose();
    this.char.clear();
    this.function.clear();
    this.codes.clear();
  }
}
