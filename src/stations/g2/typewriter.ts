/**
 * The PDP-1's console typewriter (Soroban Engineering's, an IBM Model B
 * electric typewriter with switches under the keys and solenoids on the
 * typebars) as a layout for the keyboard part (src/parts/keyboard): QWERTY,
 * with the FIO-DEC legends of the PDP-1 Handbook's code table. Each key
 * carries its six-bit concise code; the shift key sends Upper Case (74) when
 * it goes down and Lower Case (72) when it comes up.
 *
 * Key places within the rows are approximate (no drawing of the Soroban
 * keyboard was found); the legends and codes are the handbook's.
 *
 * Registered with the keyboard part as 'pdp1-soroban' (defineLayout), in the
 * part's 'typewriter-1878' look.
 */
import { defineLayout, layout, type KeyboardLayout, type KeyDef } from '../../parts/keyboard';
import { CONCISE, CONCISE_CTL } from './font';

/** The console typewriter's layout id in the keyboard part. */
export const SOROBAN = 'pdp1-soroban';

function charKey(code: number, row: number, x: number, label?: string): KeyDef {
  const [lo, up] = CONCISE[code];
  const id = `k${code.toString(8).padStart(2, '0')}`;
  const letter = /^[a-z]$/.test(lo);
  return { id, label: label ?? (letter ? up : lo), sub: letter ? undefined : up, row, x, kind: 'char', char: lo, alt: up, code };
}

/** The PDP-1's console typewriter, from the keyboard part (registered below). */
export function sorobanLayout(): KeyboardLayout {
  return layout(SOROBAN);
}

function buildSoroban(): KeyboardLayout {
  const keys: KeyDef[] = [];
  const row = (codes: number[], r: number, x0: number) => codes.forEach((c, i) => keys.push(charKey(c, r, x0 + i)));
  // 1 2 3 4 5 6 7 8 9 0 - ( )
  row([0o01, 0o02, 0o03, 0o04, 0o05, 0o06, 0o07, 0o10, 0o11, 0o20, 0o54, 0o57, 0o55], 0, 0);
  keys.push({ id: 'backspace', label: 'BACK SPACE', row: 0, x: 13.4, w: 1.6, kind: 'function', fn: 'backspace', code: CONCISE_CTL.backspace });
  keys.push({ id: 'tab', label: 'TAB', row: 1, x: -0.2, w: 1.4, kind: 'function', fn: 'tab', code: CONCISE_CTL.tab });
  // q w e r t y u i o p, then the middle dot / underline key (non-spacing on the real machine)
  row([0o50, 0o26, 0o65, 0o51, 0o23, 0o30, 0o24, 0o71, 0o46, 0o47, 0o40], 1, 1.3);
  // a s d f g h j k l, the overstrike / vertical bar key
  row([0o61, 0o22, 0o64, 0o66, 0o67, 0o70, 0o41, 0o42, 0o43, 0o56], 2, 1.6);
  keys.push({ id: 'cr', label: 'RETURN', row: 2, x: 12.4, w: 1.8, kind: 'function', fn: 'return', code: CONCISE_CTL.carriageReturn });
  keys.push({ id: 'shift', label: 'SHIFT', row: 3, x: 0.3, w: 1.6, kind: 'shift', shift: 'shift', code: CONCISE_CTL.upperCase });
  // z x c v b n m , . /
  row([0o31, 0o27, 0o63, 0o25, 0o62, 0o45, 0o44, 0o33, 0o73, 0o21], 3, 2.1);
  keys.push({ id: 'shift-right', label: 'SHIFT', row: 3, x: 12.6, w: 1.6, kind: 'shift', shift: 'shift', code: CONCISE_CTL.upperCase });
  keys.push({ id: 'space', label: '', row: 4, x: 6.6, w: 7, kind: 'space', char: ' ', code: 0 });
  // centre the rows on x = 0
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of keys) {
    lo = Math.min(lo, k.x - (k.w ?? 1) / 2);
    hi = Math.max(hi, k.x + (k.w ?? 1) / 2);
  }
  const mid = (lo + hi) / 2;
  for (const k of keys) k.x = +(k.x - mid).toFixed(3);
  return {
    id: SOROBAN,
    name: 'PDP-1 console typewriter (Soroban; an IBM Model B)',
    year: '1960',
    style: 'typewriter-1878',
    source: 'FIO-DEC legends and concise codes from the PDP-1 Handbook (DEC F-15); key places within the rows approximate',
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: 0.005,
    shape: 'round',
    keySize: 0.0145,
    cases: 'cases',
    keys,
  };
}

defineLayout(SOROBAN, buildSoroban);
