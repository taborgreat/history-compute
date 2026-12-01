/**
 * The two type wheels of Calahan's printer and the "code" of a step-by-step
 * printing telegraph: no fixed code at all, only a COUNT of pulses that depends
 * on where the wheel already stands. Pure functions.
 *
 * Calahan's printer (Prescott 1888, vol. 2, pp. 673–675; US patent 76,993):
 * "Upon one of these type-wheels are all the letters of the alphabet and upon
 * the other the nine numerals and the fractions by eighths"; each wheel has a
 * blank place, turned to the paper while the other wheel prints (the patent),
 * and the letter wheel a stop or period (Prescott's example prints "W. U. 82").
 * The wheels sit side by side over the tape, so letters print along one edge
 * of it and figures along the other.
 *
 * The order of the characters round each rim is the bench's (not found): the
 * blank first, so a wheel at rest shows nothing; the period last on the letter
 * wheel, one step before the blank; and a 0 added to the figures so prices like
 * 100 can be printed.
 */
import { BLANK, TypeWheel } from '../../parts/typewheel/model';
import { stripAccents } from '../../codes';
import type { Unit } from '../../contracts/thread';

export const LETTERS = new TypeWheel('letters', [BLANK, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), '.']);
export const FIGURES = new TypeWheel('figures', [BLANK, ...'1234567890'.split(''), '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞']);

export type WheelId = 'L' | 'F';

/** One thing to print: a character from one of the wheels, or a space (both wheels at the blank). */
export interface Printable {
  ch: string;
  wheel: WheelId | 'space';
  /** Its index on its wheel (0 for a space). */
  index: number;
  /** Where it came from in the text (code points). */
  from: number;
  to: number;
}

const EIGHTHS: Record<string, string> = { '1/8': '⅛', '1/4': '¼', '3/8': '⅜', '1/2': '½', '5/8': '⅝', '3/4': '¾', '7/8': '⅞' };

/**
 * What a text becomes on the two wheels: capitals and the period on the letter
 * wheel; figures and eighths on the figure wheel ('1/2' is the fraction ½);
 * a space for every run of white space; anything else is dropped.
 */
export function printables(text: string): Printable[] {
  const cs = Array.from(text);
  const out: Printable[] = [];
  for (let i = 0; i < cs.length; ) {
    // an eighth written as a/b, not inside a longer number
    if (/\d/.test(cs[i]) && cs[i + 1] === '/' && /\d/.test(cs[i + 2] ?? '') && !/\d/.test(cs[i - 1] ?? '') && !/\d/.test(cs[i + 3] ?? '')) {
      const f = EIGHTHS[`${cs[i]}/${cs[i + 2]}`];
      if (f) {
        // a fraction after a whole number: 72 3/4 prints as 72¾
        if (out.length && out[out.length - 1].wheel === 'space' && out.length >= 2 && out[out.length - 2].wheel === 'F') out.pop();
        out.push({ ch: f, wheel: 'F', index: FIGURES.indexOf(f), from: i, to: i + 3 });
        i += 3;
        continue;
      }
    }
    const raw = cs[i];
    if (/\s/.test(raw)) {
      let j = i;
      while (j < cs.length && /\s/.test(cs[j])) j++;
      if (out.length && out[out.length - 1].wheel !== 'space') out.push({ ch: ' ', wheel: 'space', index: 0, from: i, to: j });
      else if (out.length) out[out.length - 1].to = j;
      i = j;
      continue;
    }
    const c = stripAccents(raw).toUpperCase().slice(0, 1);
    const li = c ? LETTERS.indexOf(c) : -1;
    const fi = c ? FIGURES.indexOf(c) : -1;
    if (c && li > 0) out.push({ ch: c, wheel: 'L', index: li, from: i, to: i + 1 });
    else if (c && fi > 0) out.push({ ch: c, wheel: 'F', index: fi, from: i, to: i + 1 });
    else if (raw === '⅛' || raw === '¼' || raw === '⅜' || raw === '½' || raw === '⅝' || raw === '¾' || raw === '⅞') out.push({ ch: raw, wheel: 'F', index: FIGURES.indexOf(raw), from: i, to: i + 1 });
    i++;
  }
  // a trailing space prints nothing worth a feed
  while (out.length && out[out.length - 1].wheel === 'space') out.pop();
  return out;
}

/** The pulses to print one character from wheel positions (l, f): first the other wheel to its blank, then this one to the character. */
export function pulsesFor(p: Printable, l: number, f: number): { L: number; F: number } {
  const lt = p.wheel === 'L' ? p.index : 0;
  const ft = p.wheel === 'F' ? p.index : 0;
  return { L: LETTERS.stepsTo(l, lt), F: FIGURES.stepsTo(f, ft) };
}

/** A printable's units: the pulse counts on each wire from the wheels' places, then the print. */
export function encodeUnits(text: string): Unit[] {
  let l = 0;
  let f = 0;
  return printables(text).map((p) => {
    const n = pulsesFor(p, l, f);
    l = (l + n.L) % LETTERS.size;
    f = (f + n.F) % FIGURES.size;
    return { char: p.ch, code: `${n.L}L ${n.F}F P`, kind: 'char' as const };
  });
}

/** Units back into text, by counting the pulses on two wheels that start at their blanks, as the ticker does. */
export function decodeUnits(units: readonly Unit[]): string {
  let l = 0;
  let f = 0;
  let out = '';
  for (const u of units) {
    const m = /^(\d+)L (\d+)F P$/.exec(u.code);
    if (!m) continue;
    l = (l + Number(m[1])) % LETTERS.size;
    f = (f + Number(m[2])) % FIGURES.size;
    out += printed(l, f);
  }
  return out;
}

/** What the platen prints with the wheels at (l, f), read along the tape: the letter, else the figure, else a space. */
export function printed(l: number, f: number): string {
  return LETTERS.charAt(l) || FIGURES.charAt(f) || ' ';
}

/** The text as the ticker would print it (lossy: capitals, no punctuation but the period, eighths as fractions). */
export function asPrinted(text: string): string {
  return printables(text)
    .map((p) => p.ch)
    .join('');
}
