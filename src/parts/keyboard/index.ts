/**
 * The keyboard (QWERTY): a carried part (spec 1.3), born at A3b, the same
 * object at A5, A7, I1, I4. Its PartSpec is 'keyboard-qwerty' in
 * src/parts/registry.ts.
 *
 *   import { createKeyboard, layout, model33Layout, teleprinterLayout } from '../../parts/keyboard';
 *
 * layout('model-33') is a 1963 set's keyboard (ALT MODE, ↑ and ←, the small
 * X-ON … BELL control legends, REPT and BREAK); model33Layout(1967) the later
 * set's (ESC, ^ and _). layout('vt100') is the whole VT100 keyboard (the top
 * row, the keypad, its ENTER two rows high: `KeyDef.h`); 'vt52' and 'vt05'
 * the other glass terminals'.
 *
 * Layouts and looks are open, like materials: defineLayout(id, make) here and
 * defineKeyboardLook(style, look) in the view add a machine's own (G2's
 * 'pdp1-soroban'); layoutIds() lists them all.
 *   import { buildKeyboardView, bindComputerKeys, bindCtrlKeys, InputClock } from '../../parts/keyboard/view';
 * InputClock(sim, { gap? }) puts keystrokes on the sim clock in the order typed;
 * bindCtrlKeys(stage, (code, e) => …) gives a terminal Ctrl with a letter.
 *
 * The IBM keypunches (keypunch.ts, registered here): layout('ibm-026'), the
 * 026 Printing Card Punch's combination keyboard (1949; 'ibm-026-fortran' with
 * the FORTRAN keytops) and layout('ibm-029'), the 029's (1964), each key's two
 * shifts from IBM's reference manuals; their looks are in keypunch-view.ts
 * (import it where you draw one). A key may carry its own colours (`KeyDef.colors`).
 */
export * from './layouts';
export * from './model';
export * from './keypunch';
