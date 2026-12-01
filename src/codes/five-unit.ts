/**
 * The machinery shared by the five-unit codes (Baudot's of the 1870s, Murray's,
 * ITA2): 32 combinations of five on/off units, two cases (letters and figures)
 * selected by shift combinations, and a receiver that remembers the last shift
 * it saw until the next one.
 *
 * Numbering: a combination is a number 0–31 whose bit 0 is unit 1 (Baudot's
 * unit I), the first unit sent; so it can go straight into src/core/serial.ts,
 * which sends least-significant bit first. Unit codes are written unit 1 first
 * ('11000' is units 1 and 2 marking: ITA2 'A'), as in ITU-T S.1 Table 1.
 *
 * Two families of shift:
 *  - Baudot (1870s) and the Murray code: the shifts are "letter blank" and
 *    "figure blank" (Murray: "letter space", "figure space"), which also
 *    advance the paper one place without printing; they are the word space.
 *    Changing case in the middle of a word therefore leaves a space on the
 *    printed tape. (Baudot took them from Hughes: E. N. Fischer, The Evolution
 *    of Character Codes, 1874–1968, 2000.)
 *  - ITA2: LTRS and FIGS do not move the paper (ITU-T S.1 §4.5) and there is a
 *    separate space combination.
 *
 * Encoders insert a shift only when the next character needs the other case.
 * The receiver's case at the start is unknown unless told (`shift`); then the
 * first combination sent is a shift, as ITU-T S.1 §4.4 requires of ITA2.
 * Decoders start in letters case unless told otherwise.
 */
import type { Unit } from './common';
import { bitsLsbFirst, bitsToNumber, stripAccents, tokenize } from './common';

export type Case = 'letters' | 'figures';

export interface FiveUnitCode {
  readonly name: string;
  /** What each combination (index 0–31) prints in letters case; null prints nothing. */
  readonly letters: readonly (string | null)[];
  /** The same in figures case. */
  readonly figures: readonly (string | null)[];
  /** The combination that selects letters case. */
  readonly ltrs: number;
  /** The combination that selects figures case. */
  readonly figs: number;
  /** True when the shift combinations are also the word space (Baudot's blanks, Murray's letter/figure space). */
  readonly shiftsSpace: boolean;
  /** Names of the combinations that are not plain characters, for display ('LTRS', 'CR', 'letter blank'). */
  readonly names: Readonly<Record<number, string>>;
  /** Combinations that work the machine rather than print (CR, LF, bell, erasure). */
  readonly controls: ReadonlySet<number>;
  /** Text characters that mean one of the code's own symbols ('–' for '-'). */
  readonly aliases: Readonly<Record<string, string>>;
  /** Labels of the five units in sending order ('1'…'5', or 'I'…'V'). */
  readonly unitLabels: readonly string[];
}

export interface FiveUnitOptions {
  /** The receiving machine's case before the first combination. Leave out if unknown: a shift is sent first. */
  shift?: Case;
  /** The receiver drops back to letters after every space ("unshift on space"), as some teleprinters did. */
  unshiftOnSpace?: boolean;
}

/** '11000': the units of a combination, unit 1 first, 1 = mark (current, a hole in the tape). */
export function unitString(combination: number): string {
  return bitsLsbFirst(combination, 5).join('');
}

/** A combination from a Unit (its bits, or its code string read unit 1 first) or a number. */
export function combinationOf(u: number | Unit): number {
  if (typeof u === 'number') return u & 31;
  if (u.bits && u.bits.length === 5) return bitsToNumber(u.bits, true);
  let n = 0;
  [...u.code].forEach((c, i) => {
    if (c === '1') n |= 1 << i;
  });
  return n & 31;
}

interface Entry {
  combination: number;
  cases: Case[];
}

const LOOKUPS = new WeakMap<FiveUnitCode, Map<string, Entry>>();
function lookupTable(code: FiveUnitCode): Map<string, Entry> {
  let m = LOOKUPS.get(code);
  if (m) return m;
  m = new Map();
  for (const k of ['letters', 'figures'] as const) {
    code[k].forEach((sym, c) => {
      if (sym === null || c === code.ltrs || c === code.figs) return;
      const e = m!.get(sym);
      if (!e) m!.set(sym, { combination: c, cases: [k] });
      else if (e.combination === c) e.cases.push(k);
    });
  }
  LOOKUPS.set(code, m);
  return m;
}

/** The combination and case(s) that carry `symbol` in this code, or null. */
export function fiveUnitLookup(code: FiveUnitCode, symbol: string): { combination: number; cases: readonly Case[] } | null {
  return lookupTable(code).get(symbol) ?? null;
}

/** A display name for a combination in a case: 'A', '3', 'LTRS', 'CR', 'BELL', 'figure blank'. */
export function fiveUnitName(code: FiveUnitCode, combination: number, inCase: Case = 'letters'): string {
  const c = combination & 31;
  if (c in code.names && (code.letters[c] === code.figures[c] || c === code.ltrs || c === code.figs)) return code.names[c];
  const ch = (inCase === 'letters' ? code.letters : code.figures)[c];
  if (ch === null) return code.names[c] ?? '(unassigned)';
  return CONTROL_NAMES[ch] ?? ch;
}

const CONTROL_NAMES: Readonly<Record<string, string>> = {
  '\r': 'CR',
  '\n': 'LF',
  ' ': 'SP',
  '\u0007': 'BELL',
  '\u0005': 'WRU',
};

/** The text as this code's symbols, with the source character each came from. */
function symbols(code: FiveUnitCode, text: string): { sym: string; src: string }[] {
  const table = lookupTable(code);
  const has = (s: string) => table.has(s) || (s === ' ' && code.shiftsSpace);
  const out: { sym: string; src: string }[] = [];
  const toks = tokenize(text, [...table.keys(), ...Object.keys(code.aliases)]);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === '\r' || t === '\n') {
      if (has('\r') && has('\n')) {
        // A teleprinter needs both motions: a bare newline is sent as CR LF.
        if (t === '\r') out.push({ sym: '\r', src: '\r' });
        else {
          if (toks[i - 1] !== '\r') out.push({ sym: '\r', src: '' });
          out.push({ sym: '\n', src: '\n' });
        }
      } else if (has('\n')) {
        // One "new line" combination does both (Murray's LINE): CR LF, CR or LF each become one.
        if (!(t === '\n' && toks[i - 1] === '\r')) out.push({ sym: '\n', src: t });
      } else out.push({ sym: ' ', src: t }); // no line control at all (Baudot's tape printer): a space
      continue;
    }
    if (t === '\t' || t === '\u00A0') {
      out.push({ sym: ' ', src: t });
      continue;
    }
    const candidates = [code.aliases[t], t, t.toUpperCase(), stripAccents(t.toUpperCase())];
    const sym = candidates.find((s) => s !== undefined && has(s));
    if (sym !== undefined) out.push({ sym, src: t });
  }
  return out;
}

/** Turns text into combinations, remembering the receiver's case between calls. */
export class FiveUnitEncoder {
  /** The case the receiver is in after everything encoded so far (null: not known yet). */
  shift: Case | null;

  constructor(
    readonly code: FiveUnitCode,
    readonly opts: FiveUnitOptions = {},
  ) {
    this.shift = opts.shift ?? null;
  }

  encode(text: string): Unit[] {
    const code = this.code;
    const table = lookupTable(code);
    const syms = symbols(code, text);
    const out: Unit[] = [];
    const caseOf = (j: number): Case | null => {
      const e = table.get(syms[j].sym);
      return e && e.cases.length === 1 ? e.cases[0] : null;
    };
    for (let i = 0; i < syms.length; i++) {
      const { sym, src } = syms[i];
      if (sym === ' ' && code.shiftsSpace) {
        // The blank is the space, and it also selects the case the next character needs.
        const next = i + 1 < syms.length ? caseOf(i + 1) : null;
        const need = next ?? this.shift ?? 'letters';
        out.push(this.unit(need === 'letters' ? code.ltrs : code.figs, src, 'char'));
        this.shift = need;
        continue;
      }
      const e = table.get(sym)!;
      if (e.cases.length === 2) {
        if (this.shift === null && !code.shiftsSpace) {
          out.push(this.unit(code.ltrs, '', 'shift'));
          this.shift = 'letters';
        }
        out.push(this.unit(e.combination, src, code.controls.has(e.combination) ? 'control' : 'char'));
        if (sym === ' ' && this.opts.unshiftOnSpace) this.shift = 'letters';
        continue;
      }
      const need = e.cases[0];
      if (this.shift !== need) {
        out.push(this.unit(need === 'letters' ? code.ltrs : code.figs, '', 'shift'));
        this.shift = need;
      }
      const isControl = code.controls.has(e.combination) || sym < ' ';
      out.push(this.unit(e.combination, src, isControl ? 'control' : 'char'));
    }
    return out;
  }

  private unit(c: number, char: string, kind: Unit['kind']): Unit {
    return { char, code: unitString(c), bits: bitsLsbFirst(c, 5), kind };
  }
}

/** Turns combinations back into text, remembering the case. */
export class FiveUnitDecoder {
  shift: Case;

  constructor(
    readonly code: FiveUnitCode,
    readonly opts: FiveUnitOptions = {},
  ) {
    this.shift = opts.shift ?? 'letters';
  }

  /** What one combination prints: '' for ITA2's shifts and for null combinations, ' ' for a Baudot or Murray blank. */
  push(u: number | Unit): string {
    const c = combinationOf(u);
    const code = this.code;
    if (c === code.ltrs || c === code.figs) {
      this.shift = c === code.ltrs ? 'letters' : 'figures';
      return code.shiftsSpace ? ' ' : '';
    }
    const ch = (this.shift === 'letters' ? code.letters : code.figures)[c];
    if (ch === ' ' && this.opts.unshiftOnSpace) this.shift = 'letters';
    return ch ?? '';
  }

  decode(input: Iterable<number | Unit>): string {
    let s = '';
    for (const u of input) s += this.push(u);
    return s;
  }
}

// --- Five-hole paper tape ---------------------------------------------------------

/**
 * Five-hole paper tape. A hole is a mark (ITU-T S.1 §3.2: condition Z is
 * "perforation in paper tape and symbol 1"). The small feed holes run between
 * code channels 2 and 3, so two code holes lie on one side and three on the
 * other and the tape can only be read one way round. Checked by reading a
 * Teletype Corp. chadless tape of about 1975 (Wikimedia Commons, "1980-Paper
 * Tape fromTeletype (chadless, 5-level Baudot)-02.jpg") against the text
 * printed on it: with channels 1–2 above the feed holes and 3–5 below, its
 * columns read "7890 LTRS TIMES FIGS . LTRS CR LF RYRY"; the other way round
 * they read nothing. (ECMA-10's five-track tape for 4-bit data, a different
 * use, puts the feed holes after track 3.) Sizes as ECMA-10 gives them for
 * 17.46 mm (11/16 in) tape: 2.54 mm (0.1 in) pitch both ways, code holes
 * 1.83 mm, feed holes 1.17 mm.
 */
export const TAPE5 = {
  channels: 5,
  /** The feed hole lies after this many code channels. */
  feedAfter: 2,
  pitchMm: 2.54,
  widthMm: 17.46,
  codeHoleMm: 1.83,
  feedHoleMm: 1.17,
} as const;

/** The holes punched for a combination: index 0 is channel 1 (unit 1). */
export function tapeHoles5(combination: number): boolean[] {
  return bitsLsbFirst(combination & 31, 5).map((b) => b === 1);
}

/** One row of five-hole tape as text, channel 1 on the left: ITA2 'A' → 'oo·   '. */
export function tapeRow5(combination: number, glyphs: { hole?: string; blank?: string; feed?: string } = {}): string {
  const { hole = 'o', blank = ' ', feed = '·' } = glyphs;
  const h = tapeHoles5(combination).map((x) => (x ? hole : blank));
  return h.slice(0, TAPE5.feedAfter).join('') + feed + h.slice(TAPE5.feedAfter).join('');
}
