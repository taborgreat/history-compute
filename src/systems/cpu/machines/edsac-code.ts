/**
 * EDSAC's teleprinter code (1949): 32 five-digit combinations, with a letter
 * shift and a figure shift. An order's function digits ARE its letter's code
 * (A = 28 is "add"), and the digits 0–9 are the codes of P Q W E R T Y U I O,
 * the top row of the keyboard.
 *
 * On the tape, a hole is a 1 except in the most significant position, where a
 * 1 is the ABSENCE of a hole, "in order to avoid having to represent the
 * number 0 by blank tape" (Wilkes, Wheeler & Gill 1951, p. 13). So blank tape
 * reads as 16, and an all-holes erasure as 15 (letter shift).
 *
 * Source: M. V. Wilkes, D. J. Wheeler and S. Gill, The Preparation of Programs
 * for an Electronic Digital Computer (1951), Appendix A (teleprinter code);
 * the shorthand for the special characters (# π, @ θ, ! φ, & Δ, * erase,
 * . blank) is the one Campbell-Kelly's EDSAC simulator uses.
 *
 * This table lives with the machine because it IS the machine's order code;
 * it could move to src/codes/ (lead's choice).
 */
import type { Unit } from '../../../contracts/thread';

export const EDSAC_FIGS = 11; // π, figure shift
export const EDSAC_LTRS = 15; // erase, letter shift
export const EDSAC_BLANK = 16; // blank tape: no effect
export const EDSAC_CR = 18; // θ, carriage return
export const EDSAC_SPACE = 20; // φ, space
export const EDSAC_LF = 24; // Δ, line feed

/** Letter shift, by code. Specials are spelled with the simulator's shorthand. */
export const EDSAC_LETTERS: readonly string[] = [
  'P', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'J', '#', 'S', 'Z', 'K', '*',
  '.', 'F', '@', 'D', '!', 'H', 'N', 'M', '&', 'L', 'X', 'G', 'A', 'B', 'C', 'V',
];

/** Figure shift as the teleprinter printed it (WWG Appendix A); null: prints nothing. */
export const EDSAC_FIGURES: readonly (string | null)[] = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', null, null, '"', '+', '(', null,
  null, '$', null, ';', null, '£', ',', '.', null, ')', '/', '#', '-', '?', ':', '=',
];

/** Names of the codes that work the teleprinter rather than print. */
export const EDSAC_CONTROL_NAMES: Readonly<Record<number, string>> = {
  [EDSAC_FIGS]: 'π (figures)',
  [EDSAC_LTRS]: 'erase (letters)',
  [EDSAC_BLANK]: 'blank',
  [EDSAC_CR]: 'θ (carriage return)',
  [EDSAC_SPACE]: 'φ (space)',
  [EDSAC_LF]: 'Δ (line feed)',
};

const LETTER_CODE = new Map<string, number>();
EDSAC_LETTERS.forEach((c, i) => LETTER_CODE.set(c, i));

/** The code of a letter or a shorthand special (#, @, !, &, *, .). Digits are their own codes. */
export function edsacCode(ch: string): number | null {
  if (/^[0-9]$/.test(ch)) return Number(ch);
  return LETTER_CODE.get(ch.toUpperCase()) ?? null;
}

/** The letter (or shorthand) for a code. */
export function edsacLetter(code: number): string {
  return EDSAC_LETTERS[code & 31];
}

/** Tape holes for a code: the most significant digit is punched when it is 0. Bit 0 is channel 1. */
export function edsacHoles(code: number): number {
  return (code ^ 16) & 31;
}

/** The code a row of holes reads as. */
export function edsacFromHoles(holes: number): number {
  return (holes ^ 16) & 31;
}

/**
 * Text as it is punched for orders and numbers: each character's own code
 * (letters, digits, and the shorthand specials). 'T123S' → T 1 2 3 S.
 */
export function edsacTapeCodes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    const c = edsacCode(ch);
    if (c === null) throw new Error(`no EDSAC code for '${ch}'`);
    out.push(c);
  }
  return out;
}

/**
 * A message as the teleprinter must receive it: letters in letter shift,
 * digits and signs after a figure shift, spaces as φ, new lines as θ then Δ
 * (carriage return first: it takes longer). Starts with a letter shift, since
 * the printer's shift is not known. Characters with no code are dropped;
 * lowercase prints as capitals.
 */
export function encodeEdsacText(text: string): Unit[] {
  const units: Unit[] = [];
  let shift: 'letters' | 'figures' | null = null;
  const push = (char: string, code: number, kind: Unit['kind'] = 'char') => units.push({ char, code: String(code), bits: bitsOf(code), kind });
  const want = (s: 'letters' | 'figures') => {
    if (shift === s) return;
    shift = s;
    push('', s === 'letters' ? EDSAC_LTRS : EDSAC_FIGS, 'shift');
  };
  for (const raw of text) {
    if (raw === '\n') {
      push('', EDSAC_CR, 'control');
      push('\n', EDSAC_LF, 'control');
      continue;
    }
    if (raw === '\r') continue;
    if (raw === ' ' || /\s/.test(raw)) {
      if (shift === null) want('letters');
      push(' ', EDSAC_SPACE);
      continue;
    }
    const ch = raw.toUpperCase();
    if (/^[A-Z]$/.test(ch)) {
      const code = LETTER_CODE.get(ch);
      if (code === undefined || ch === '#' || ch === '*' || ch === '.' || ch === '@' || ch === '!' || ch === '&') continue;
      want('letters');
      push(ch, code);
      continue;
    }
    const fig = EDSAC_FIGURES.indexOf(ch);
    if (fig >= 0) {
      want('figures');
      push(ch, fig);
    }
  }
  return units;
}

/** Codes back to what the teleprinter prints (starting in letter shift). */
export function decodeEdsacCodes(codes: Iterable<number>): string {
  let shift: 'letters' | 'figures' = 'letters';
  let out = '';
  for (const c0 of codes) {
    const c = c0 & 31;
    if (c === EDSAC_FIGS) shift = 'figures';
    else if (c === EDSAC_LTRS) shift = 'letters';
    else if (c === EDSAC_BLANK || c === EDSAC_CR) continue;
    else if (c === EDSAC_SPACE) out += ' ';
    else if (c === EDSAC_LF) out += '\n';
    else if (shift === 'letters') out += EDSAC_LETTERS[c];
    else out += EDSAC_FIGURES[c] ?? '';
  }
  return out;
}

export function decodeEdsacText(units: Unit[]): string {
  return decodeEdsacCodes(units.map((u) => Number(u.code)));
}

function bitsOf(code: number): number[] {
  return [0, 1, 2, 3, 4].map((k) => (code >> k) & 1);
}
