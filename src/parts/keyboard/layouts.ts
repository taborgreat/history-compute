/**
 * The keyboard's layouts: one part, several machines (spec 1.3: born at A3b,
 * the same object at A5, A7, I1, I4). Pure data plus the functions that build
 * a layout from a code table, so legends always come from src/codes, never
 * from a second copy of a table. No DOM, no three.js.
 *
 * Positions are in key pitches across a row, measured from the figures below,
 * rows numbered from the back (row 0) to the front. The view turns them into
 * metres with the layout's pitch, row depth and rise.
 *
 * Sources
 *  - Sholes & Glidden Type-Writer (1874): K. Yasuoka and M. Yasuoka, "On the
 *    Prehistory of QWERTY", ZINBUN 42 (2011), Fig. 7, the keyboard as patented
 *    by Sholes (US 207,559): four banks of eleven keys, 2 3 4 5 6 7 8 9 - , _ /
 *    Q W E R T Y U I O P : / (paragraph mark) A S D F G H J K L M / & Z C X V
 *    B N ? ; . ' and a spacer bar. Forty-four keys, all capitals, agrees with
 *    the Milwaukee Public Museum's catalogue entry for S&G no. 1276 ("4 bank,
 *    44 glass top keys, all capitals"; ASME landmark brochure, 2011). No 1 or
 *    0: typists used I and O. The left-hand key of the third bank types the
 *    paragraph separator Western Union operators received as a Morse signal
 *    (Yasuoka, p. 165); its printed form is drawn here as a column of dots.
 *    Row offsets are measured from Fig. 7.
 *  - Remington Type-Writer No. 2 (January 1878): Yasuoka Fig. 8: forty keys,
 *    an "Upper Case" and a "Lower Case" key that moved the platen forward or
 *    back (B. A. Brooks's platen shift, US 202,923); lower case gives small
 *    letters, numerals, hyphen, comma, semicolon and exclamation mark.
 *  - The teleprinter's three banks: Yasuoka Fig. 10, "Keyboard arrangement of
 *    early Teletype" (1910s): Q–P; FIG, A–L, CAR RET; REL, Z–M, a fourth key,
 *    LINE FEED. On this bench the legends come from the code in use (ITA2, US
 *    Teletype or Murray), the shift keys are named as that code names them,
 *    and the key where early Teletype had its own period carries the code's
 *    blank (all spaces): the BLANK key Model 15 keyboards had (circuitousroot,
 *    restoration notes for a Model 15 KSR) is placed there by assumption.
 *  - Teletype Model 33 (1963): the bit-paired ASCII keyboard. Its shifted
 *    legends follow from the ASCII table (shift changes bit 5: 1 → !, K → [,
 *    P → @, ; → +); on a 1963 set the shifts of N and O are ↑ and ← and the
 *    escape key reads ALT MODE (1967 sets: ^, _ and ESC). REPT and BREAK stand
 *    at the right end of the A row after RUB OUT; the small legends of the
 *    controls sent with CTRL are X-ON (Q), WRU (E), TAPE (R), TAPE crossed out
 *    (T: tape off), X-OFF (S), EOT (D), RU (F) and BELL (G). Checked at A7
 *    against Teletype Bulletin 310B (574-121-100TC: BREAK, REPT, HERE IS) and
 *    photographs of the Computer History Museum's ASR-33; RU on F from a
 *    Teletype parts list's keytop table (navy-radio.com, 1184B). Keytops grey
 *    with white legends. The key places within each row are approximate.
 *  - DEC VT100 (1978): VT100 User Guide (EK-VT100-UG), Figure 1-3 and
 *    Tables 3-6 to 3-8: the main typing block; the top row (SET-UP at the
 *    left, the four arrow keys at the right of the main block, PF1–PF4 over
 *    the keypad); the auxiliary keypad (7 8 9 - / 4 5 6 , / 1 2 3 ENTER /
 *    0 .), its ENTER two rows high. Checked at I1.
 *  - DEC VT52 (1975) and VT05 (1970): drawn on the VT100's main block (the
 *    VT52's SCROLL where the VT100 has NO SCROLL; the VT05's ALT where ESC
 *    is), with the VT52's 19-key keypad (three blank keys, the digits, the
 *    point, ENTER and the four arrows: VT52 Maintenance Manual, Tables 3-6
 *    and 3-7) and the VT05's HOME, ERASE LINE, ERASE SCREEN and four cursor
 *    keys (VT05 Reference Manual, Tables 1-1 to 1-4). Their own main blocks
 *    differed in places (I1's Then panel says where).
 *  - Xerox Alto (1973 on; added at I4): the 61 keys of the Microswitch
 *    keyboard, each one a bit in four undecoded words the program reads at
 *    177034B–177037B (Alto Hardware Manual, May 1979, Figure 6; a key down
 *    reads 0). Each key's `code` is its bit: 16 × word + bit (bit 0 the
 *    word's top bit). The three blank keys stand right of BS ("the blank
 *    key to the right of BS"), right of RETURN ("the blank key to the right
 *    of CR") and in the lower right corner (the Swat key) (Bravo manual, Alto
 *    User's Handbook, Alto OS manual, 1979). The other key places, the key
 *    widths, and the shifted characters (the manual names one legend a key;
 *    the operating system's keyboard handler made the characters) are the
 *    usual typewriter ones, assumed.
 *  - Xerox Star (1981; added at I4): a conventional central part and
 *    function keys: on the left MOVE, COPY, DELETE, PROP'S and the others,
 *    in two columns (AGAIN DELETE, FIND COPY, SAME MOVE, OPEN PROP'S); on the
 *    right SKIP/NEXT, DEF'N/EXPAND, HELP, MARGINS, FONT, KEYBOARD, UNDO, STOP;
 *    along the top CENTER, BOLD, ITALICS, UNDERLINE, SUPERSCRIPT, SUBSCRIPT,
 *    LARGER/SMALLER (Lipkie et al., SIGGRAPH 1982; Smith et al., BYTE 1982;
 *    D. Curbow's photographs, digibarn.com; the top row's eighth key is not
 *    visible there and is left out). The central part copies the Alto's;
 *    the key places and widths are approximate, and the tall keys are drawn
 *    one row high.
 *
 * A machine whose keyboard the part doesn't have registers its own, the way
 * defineMaterial adds a material: defineLayout('pdp1-soroban', make) in the
 * station's module, then layout('pdp1-soroban') finds it (G2's PDP-1 console
 * typewriter). Its look is a style the part has, or one added with
 * defineKeyboardLook (view.ts). A key may stand two rows high (`h: 2`).
 */
import { ITA2, type FiveUnitCode, fiveUnitName } from '../../codes';

/** The keyboard part's own layouts. */
export type BuiltInLayoutId = 'sholes-glidden-1874' | 'remington-2-1878' | 'teleprinter' | 'model-33' | 'vt100' | 'vt52' | 'vt05' | 'alto' | 'star';
/** A layout's id: one of the part's own, or one a station added with defineLayout. */
export type LayoutId = BuiltInLayoutId | (string & {});

export type KeyKind = 'char' | 'space' | 'shift' | 'function';

/** What a shift key selects. */
export type ShiftKind = 'shift' | 'upper' | 'lower' | 'ltrs' | 'figs' | 'ctrl' | 'caps';

export interface KeyDef {
  /** Unique within the layout: 'Q', '2', 'comma', 'space', 'figs', 'cr'. */
  id: string;
  /** The main legend, as printed on the key top. */
  label: string;
  /** A second, smaller legend: the figure, the upper-case sign, the shifted character. */
  sub?: string;
  /** Row from the back (0). */
  row: number;
  /** Centre across the row, in key pitches (row offsets included). */
  x: number;
  /** Width in pitches (1 unless wider: the spacer bar, RETURN). */
  w?: number;
  /** Height in rows: 2 for a key standing in its row and the one in front of it (the VT100 keypad's ENTER). Default 1. */
  h?: number;
  kind: KeyKind;
  /** The character the key types in its plain case (capitals-only machines: the capital). */
  char?: string;
  /** The character in the other case (figures, upper case, shifted). */
  alt?: string;
  /** For keyboards that send a code: the code the key's levers set (a five-unit combination, ASCII). */
  code?: number;
  /** For shift keys. */
  shift?: ShiftKind;
  /** For function keys: 'return', 'linefeed', 'blank', 'erase', 'escape', 'rubout', 'here-is', 'break', 'repeat', 'tab', 'backspace', 'delete', 'no-scroll'. */
  fn?: string;
  /**
   * The small legend naming the control the key sends with CTRL held (the
   * Model 33's X-ON on Q, BELL on G); `crossed` draws it struck through (its
   * TAPE on T: tape off).
   */
  control?: { label: string; crossed?: boolean };
  /** A key coloured unlike the rest of its kind (CSS colours of its top and legend): the IBM 026's green correction key. */
  colors?: { top: string; ink: string };
}

/** The part's own looks for the keys. */
export type BuiltInKeyboardStyle = 'typewriter-1874' | 'typewriter-1878' | 'teleprinter' | 'model-33' | 'vt100' | 'alto' | 'star';
/** A look for the keys: one of the part's own, or one a station added with defineKeyboardLook (view.ts). */
export type KeyboardStyle = BuiltInKeyboardStyle | (string & {});

export interface KeyboardLayout {
  id: LayoutId;
  name: string;
  year: string;
  style: KeyboardStyle;
  /** Where the arrangement comes from (shown on the Inside card). */
  source: string;
  /** Centre-to-centre spacing of keys across a row, m. */
  pitch: number;
  /** Front-to-back spacing of rows, m. */
  rowDepth: number;
  /** How much higher each row stands than the one in front of it, m (banks rising to the back). */
  rowRise: number;
  /** Key top: round (glass-topped buttons) or square caps. */
  shape: 'round' | 'square';
  /** Key top diameter or width, m. */
  keySize: number;
  /** 'capitals' (only capitals), 'cases' (a shift selects the other character on each key), 'code' (the shift is itself a code sent down the line). */
  cases: 'capitals' | 'cases' | 'code';
  keys: KeyDef[];
  /** The code table whose legends are on the keys (teleprinters). */
  codeName?: string;
}

// --- helpers ------------------------------------------------------------------------------

const PUNCT_IDS: Readonly<Record<string, string>> = {
  '-': 'hyphen',
  ',': 'comma',
  '.': 'period',
  ';': 'semicolon',
  ':': 'colon',
  '?': 'question',
  '!': 'exclamation',
  '&': 'ampersand',
  "'": 'apostrophe',
  '_': 'underline',
  '⋮': 'paragraph',
  '/': 'slash',
  '=': 'equals',
  '`': 'grave',
  '[': 'left-bracket',
  ']': 'right-bracket',
  '\\': 'backslash',
};

function idFor(ch: string): string {
  return PUNCT_IDS[ch] ?? ch;
}

function charKey(ch: string, row: number, x: number, extra: Partial<KeyDef> = {}): KeyDef {
  return { id: idFor(ch), label: ch, row, x, kind: 'char', char: ch, ...extra };
}

/** Centre a layout on x = 0 (the middle of its widest row). */
function centred(keys: KeyDef[]): KeyDef[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of keys) {
    const w = k.w ?? 1;
    lo = Math.min(lo, k.x - w / 2);
    hi = Math.max(hi, k.x + w / 2);
  }
  const mid = (lo + hi) / 2;
  return keys.map((k) => ({ ...k, x: +(k.x - mid).toFixed(3) }));
}

function row(chars: string[], rowIndex: number, offset: number, make = charKey): KeyDef[] {
  return chars.map((c, i) => make(c, rowIndex, offset + i));
}

// --- Sholes & Glidden, 1874 ------------------------------------------------------------------

/** The paragraph mark on the S&G's third bank (printed as a column of dots). */
export const SG_PARAGRAPH = '⋮';

/** The S&G's forty-four characters by bank (Yasuoka Fig. 7). */
export const SHOLES_GLIDDEN_BANKS: readonly (readonly string[])[] = [
  ['2', '3', '4', '5', '6', '7', '8', '9', '-', ',', '_'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', ':'],
  [SG_PARAGRAPH, 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M'],
  ['&', 'Z', 'C', 'X', 'V', 'B', 'N', '?', ';', '.', "'"],
];

/** Row offsets measured from Fig. 7, in pitches from the first bank's first key. */
const SG_OFFSETS = [0, 0.62, -0.25, 0.07];

function sholesGlidden(): KeyboardLayout {
  const keys: KeyDef[] = [];
  SHOLES_GLIDDEN_BANKS.forEach((bank, r) => keys.push(...row([...bank], r, SG_OFFSETS[r])));
  // the wooden spacer bar, under the front bank
  keys.push({ id: 'space', label: '', row: 4, x: 5.07, w: 9, kind: 'space', char: ' ' });
  return {
    id: 'sholes-glidden-1874',
    name: 'Sholes & Glidden Type-Writer',
    year: '1874',
    style: 'typewriter-1874',
    source: 'Yasuoka & Yasuoka 2011, Fig. 7 (Sholes, US patent 207,559); 44 keys, all capitals',
    pitch: 0.0215,
    rowDepth: 0.024,
    rowRise: 0.011,
    shape: 'round',
    keySize: 0.0175,
    cases: 'capitals',
    keys: centred(keys),
  };
}

// --- Remington No. 2, 1878 ----------------------------------------------------------------------

function remington2(): KeyboardLayout {
  const keys: KeyDef[] = [];
  // top bank: lower case is the numeral (and the hyphen), upper case the sign above it
  const top: [string, string][] = [
    ['2', '“'],
    ['3', '”'],
    ['4', '$'],
    ['5', '&'],
    ['6', '/'],
    ['7', '¢'],
    ['8', "'"],
    ['9', '('],
    ['-', ')'],
  ];
  top.forEach(([lower, upper], i) => keys.push({ id: idFor(lower), label: lower, sub: upper, row: 0, x: i, kind: 'char', char: lower, alt: upper }));
  keys.push({ id: 'lower-case', label: 'Lower Case', row: 0, x: 9, kind: 'shift', shift: 'lower' });
  const letters = (s: string, r: number, off: number) =>
    [...s].forEach((c, i) => keys.push({ id: c, label: c, row: r, x: off + i, kind: 'char', char: c.toLowerCase(), alt: c }));
  letters('QWERTYUIOP', 1, -0.5);
  letters('ASDFGHJKLM', 2, -0.26);
  keys.push({ id: 'upper-case', label: 'Upper Case', row: 3, x: -0.76, kind: 'shift', shift: 'upper' });
  letters('ZCXVBN', 3, 0.24);
  const bottom: [string, string][] = [
    [',', '?'],
    [';', ':'],
    ['!', '.'],
  ];
  bottom.forEach(([lower, upper], i) => keys.push({ id: idFor(lower), label: lower, sub: upper, row: 3, x: 6.24 + i, kind: 'char', char: lower, alt: upper }));
  keys.push({ id: 'space', label: '', row: 4, x: 4.6, w: 9, kind: 'space', char: ' ' });
  return {
    id: 'remington-2-1878',
    name: 'Remington Type-Writer No. 2',
    year: '1878',
    style: 'typewriter-1878',
    source: 'Yasuoka & Yasuoka 2011, Fig. 8; platen shift after B. A. Brooks (US 202,923)',
    pitch: 0.0215,
    rowDepth: 0.024,
    rowRise: 0.011,
    shape: 'round',
    keySize: 0.0175,
    cases: 'cases',
    keys: centred(keys),
  };
}

// --- the teleprinter's three banks ----------------------------------------------------------------

/** What the teleprinter's function-key places carry, for a code. */
interface FunctionSlots {
  figs: { label: string; code: number };
  ltrs: { label: string; code: number };
  cr: { label: string; code: number };
  lf: { label: string; code: number };
  blank: { label: string; code: number };
  space: { code: number };
}

function slotsFor(code: FiveUnitCode): FunctionSlots {
  const find = (sym: string) => code.letters.findIndex((c) => c === sym);
  if (code.shiftsSpace) {
    // Baudot's and Murray's blanks: the letter space and the figure space shift AND space
    const line = find('\n');
    const erase = code.letters.findIndex((c) => c === '*');
    return {
      figs: { label: 'FIG SP', code: code.figs },
      ltrs: { label: 'LTR SP', code: code.ltrs },
      cr: { label: 'LINE', code: line >= 0 ? line : 0 },
      lf: { label: 'ERASE', code: erase >= 0 ? erase : 31 },
      blank: { label: 'BLANK', code: 0 },
      space: { code: code.ltrs },
    };
  }
  return {
    figs: { label: 'FIGS', code: code.figs },
    ltrs: { label: 'LTRS', code: code.ltrs },
    cr: { label: 'CAR RET', code: find('\r') },
    lf: { label: 'LINE FEED', code: find('\n') },
    blank: { label: 'BLANK', code: 0 },
    space: { code: find(' ') },
  };
}

/**
 * The three-bank teleprinter keyboard (Model 15 and its forerunners), with the
 * legends of `code`: each letter key carries its letter and, smaller, what the
 * same combination prints in figures case. Every key carries the combination
 * its levers set (`code`, bit 0 = unit 1).
 */
export function teleprinterLayout(code: FiveUnitCode = ITA2): KeyboardLayout {
  const keys: KeyDef[] = [];
  const s = slotsFor(code);
  const letter = (ch: string, r: number, x: number) => {
    const c = code.letters.findIndex((l) => l === ch);
    const fig = code.figures[c];
    const sub = fig === null || fig === undefined ? undefined : fig === ch ? undefined : fiveUnitName(code, c, 'figures');
    keys.push({ id: ch, label: ch, sub, row: r, x, kind: 'char', char: ch, alt: fig ?? undefined, code: c });
  };
  [...'QWERTYUIOP'].forEach((c, i) => letter(c, 0, i));
  keys.push({ id: 'figs', label: s.figs.label, row: 1, x: -0.68, kind: 'shift', shift: 'figs', code: s.figs.code });
  [...'ASDFGHJKL'].forEach((c, i) => letter(c, 1, 0.33 + i));
  keys.push({ id: 'cr', label: s.cr.label, row: 1, x: 9.33, kind: 'function', fn: 'return', code: s.cr.code });
  keys.push({ id: 'ltrs', label: s.ltrs.label, row: 2, x: -0.34, kind: 'shift', shift: 'ltrs', code: s.ltrs.code });
  [...'ZXCVBNM'].forEach((c, i) => letter(c, 2, 0.66 + i));
  keys.push({ id: 'blank', label: s.blank.label, row: 2, x: 7.65, kind: 'function', fn: 'blank', code: s.blank.code });
  keys.push({ id: 'lf', label: s.lf.label, row: 2, x: 8.65, kind: 'function', fn: code.shiftsSpace ? 'erase' : 'linefeed', code: s.lf.code });
  keys.push({ id: 'space', label: '', row: 3, x: 4.5, w: 8, kind: 'space', char: ' ', code: s.space.code });
  return {
    id: 'teleprinter',
    name: 'Teleprinter keyboard, three banks',
    year: '1910s–1930s',
    style: 'teleprinter',
    source: `Yasuoka & Yasuoka 2011, Fig. 10 (early Teletype); legends from the ${code.name} table`,
    pitch: 0.024,
    rowDepth: 0.025,
    rowRise: 0.009,
    shape: 'round',
    keySize: 0.0185,
    cases: 'code',
    keys: centred(keys),
    codeName: code.name,
  };
}

// --- Teletype Model 33 (ASCII, bit-paired) ----------------------------------------------------------

/** The bit-paired shift of an ASCII graphic: the Model 33's SHIFT changes bit 5 (0x10). */
export function bitPairedShift(ch: string): string | undefined {
  const c = ch.charCodeAt(0);
  if (ch === '0' || ch === ' ') return undefined;
  if (c >= 0x31 && c <= 0x3b) return String.fromCharCode(c - 0x10); // 1 → !, … 9 → ), : → *, ; → +
  if (c >= 0x2c && c <= 0x2f) return String.fromCharCode(c + 0x10); // , → <, - → =, . → >, / → ?
  if (c >= 0x4b && c <= 0x50) return String.fromCharCode(c ^ 0x10); // K → [, L → \, M → ], N → ^, O → _, P → @
  return undefined;
}

/** The small legends of the controls sent with CTRL, on the keys that carry them (the Model 33's keytops). */
const MODEL33_CONTROLS: Readonly<Record<string, { label: string; crossed?: boolean }>> = {
  Q: { label: 'X-ON' }, // DC1: the reader on
  E: { label: 'WRU' }, // ENQ: who are you? (trips the far answer-back)
  R: { label: 'TAPE' }, // DC2: the punch on
  T: { label: 'TAPE', crossed: true }, // DC4: the punch off
  S: { label: 'X-OFF' }, // DC3: the reader off
  D: { label: 'EOT' }, // end of transmission
  F: { label: 'RU' }, // 1963's "are you …?" (1967: ACK)
  G: { label: 'BELL' },
};

/** The 1963 legends for the bit-paired shifts of N and O (the codes are 1967's ^ and _). */
const MODEL33_1963_SHIFTS: Readonly<Record<string, string>> = { N: '↑', O: '←' };

const M33_BUILT = new Map<1963 | 1967, KeyboardLayout>();

/**
 * The Model 33's keyboard for the ASCII its set was built for: 1963 (ALT MODE,
 * ↑ and ← over N and O) or 1967 (ESC, ^ and _). A key's `alt` is always the
 * code's character in modern terms (SHIFT O sends 5/15, '_'); `sub` is the
 * legend as printed on the keytop.
 */
export function model33Layout(ascii: 1963 | 1967 = 1963): KeyboardLayout {
  const cached = M33_BUILT.get(ascii);
  if (cached) return cached;
  const keys: KeyDef[] = [];
  const add = (ch: string, r: number, x: number) => {
    const alt = bitPairedShift(ch);
    const sub = ascii === 1963 ? (MODEL33_1963_SHIFTS[ch] ?? alt) : alt;
    const control = MODEL33_CONTROLS[ch];
    keys.push({ id: idFor(ch), label: ch, sub, row: r, x, kind: 'char', char: ch, alt, code: ch.charCodeAt(0), ...(control ? { control: { ...control } } : {}) });
  };
  [...'1234567890:-'].forEach((c, i) => add(c, 0, i));
  keys.push({ id: 'here-is', label: 'HERE IS', row: 0, x: 12.2, w: 1.4, kind: 'function', fn: 'here-is' });
  // ALT MODE sent 7/13 on most 1963 sets; the 1967 code moved escape to 1/11
  keys.push({ id: 'esc', label: ascii === 1963 ? 'ALT MODE' : 'ESC', row: 1, x: -0.5, kind: 'function', fn: 'escape', code: ascii === 1963 ? 0x7d : 0x1b });
  [...'QWERTYUIOP'].forEach((c, i) => add(c, 1, 0.5 + i));
  keys.push({ id: 'lf', label: 'LINE FEED', row: 1, x: 10.7, w: 1.4, kind: 'function', fn: 'linefeed', code: 0x0a });
  keys.push({ id: 'cr', label: 'RETURN', row: 1, x: 12.2, w: 1.4, kind: 'function', fn: 'return', code: 0x0d });
  keys.push({ id: 'ctrl', label: 'CTRL', row: 2, x: -0.25, kind: 'shift', shift: 'ctrl' });
  [...'ASDFGHJKL;'].forEach((c, i) => add(c, 2, 0.75 + i));
  keys.push({ id: 'rubout', label: 'RUB OUT', row: 2, x: 11.0, w: 1.4, kind: 'function', fn: 'rubout', code: 0x7f });
  // REPT and BREAK send no code of their own: REPT lets a held key go again, BREAK opens the line
  keys.push({ id: 'rept', label: 'REPT', row: 2, x: 12.45, kind: 'function', fn: 'repeat' });
  keys.push({ id: 'break', label: 'BREAK', row: 2, x: 13.5, kind: 'function', fn: 'break' });
  keys.push({ id: 'shift', label: 'SHIFT', row: 3, x: 0, w: 1.2, kind: 'shift', shift: 'shift' });
  [...'ZXCVBNM,./'].forEach((c, i) => add(c, 3, 1.25 + i));
  keys.push({ id: 'shift-right', label: 'SHIFT', row: 3, x: 11.5, w: 1.2, kind: 'shift', shift: 'shift' });
  keys.push({ id: 'space', label: '', row: 4, x: 5.7, w: 8, kind: 'space', char: ' ', code: 0x20 });
  const made: KeyboardLayout = {
    id: 'model-33',
    name: ascii === 1963 ? 'Teletype Model 33 keyboard (ASCII)' : 'Teletype Model 33 keyboard (ASCII 1967)',
    year: String(ascii),
    style: 'model-33',
    source: `bit-paired ASCII ${ascii} (shifted legends from the ASCII table); REPT, BREAK, ${ascii === 1963 ? 'ALT MODE, ↑ and ←' : 'ESC'} and the X-ON, WRU, TAPE, X-OFF, EOT, RU and BELL legends after Teletype Bulletin 310B and the CHM ASR-33; key places within each row approximate`,
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: 0.006,
    shape: 'round',
    keySize: 0.0145,
    cases: 'capitals',
    keys: centred(keys),
  };
  M33_BUILT.set(ascii, made);
  return made;
}

// --- DEC VT100, VT52, VT05 ------------------------------------------------------------------------------

const VT100_SHIFT: Readonly<Record<string, string>> = {
  '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  '-': '_', '=': '+', '`': '~', '[': '{', ']': '}', ';': ':', "'": '"', '\\': '|', ',': '<', '.': '>', '/': '?',
};

/** The VT100's main typing block, centred, rows 0–4. */
function vt100Main(): KeyDef[] {
  const keys: KeyDef[] = [];
  const add = (ch: string, r: number, x: number) => {
    const upper = /[a-z]/.test(ch) ? ch.toUpperCase() : ch;
    const alt = /[a-z]/.test(ch) ? upper : VT100_SHIFT[ch];
    keys.push({ id: idFor(upper), label: upper, sub: /[a-z]/.test(ch) ? undefined : alt, row: r, x, kind: 'char', char: ch, alt, code: ch.charCodeAt(0) });
  };
  keys.push({ id: 'esc', label: 'ESC', row: 0, x: 0, kind: 'function', fn: 'escape', code: 0x1b });
  [...'1234567890-=`'].forEach((c, i) => add(c, 0, 1 + i));
  keys.push({ id: 'backspace', label: 'BACK SPACE', row: 0, x: 14.25, w: 1.5, kind: 'function', fn: 'backspace', code: 0x08 });
  keys.push({ id: 'break', label: 'BREAK', row: 0, x: 15.75, w: 1.5, kind: 'function', fn: 'break' });
  keys.push({ id: 'tab', label: 'TAB', row: 1, x: 0.25, w: 1.5, kind: 'function', fn: 'tab', code: 0x09 });
  [...'qwertyuiop[]'].forEach((c, i) => add(c, 1, 1.5 + i));
  keys.push({ id: 'cr', label: 'RETURN', row: 1, x: 13.75, w: 1.5, kind: 'function', fn: 'return', code: 0x0d });
  keys.push({ id: 'delete', label: 'DELETE', row: 1, x: 15.25, w: 1.5, kind: 'function', fn: 'delete', code: 0x7f });
  keys.push({ id: 'ctrl', label: 'CTRL', row: 2, x: 0, kind: 'shift', shift: 'ctrl' });
  keys.push({ id: 'caps', label: 'CAPS LOCK', row: 2, x: 1, kind: 'shift', shift: 'caps' });
  [...'asdfghjkl;\'\\'].forEach((c, i) => add(c, 2, 2 + i));
  keys.push({ id: 'no-scroll', label: 'NO SCROLL', row: 3, x: 0.25, kind: 'function', fn: 'no-scroll' });
  keys.push({ id: 'shift', label: 'SHIFT', row: 3, x: 1.5, w: 1.5, kind: 'shift', shift: 'shift' });
  [...'zxcvbnm,./'].forEach((c, i) => add(c, 3, 2.75 + i));
  keys.push({ id: 'shift-right', label: 'SHIFT', row: 3, x: 13.5, w: 1.5, kind: 'shift', shift: 'shift' });
  keys.push({ id: 'lf', label: 'LINE FEED', row: 3, x: 15, w: 1.5, kind: 'function', fn: 'linefeed', code: 0x0a });
  keys.push({ id: 'space', label: '', row: 4, x: 7.5, w: 9, kind: 'space', char: ' ', code: 0x20 });
  return centred(keys);
}

const fnKey = (id: string, label: string, row: number, x: number, fn: string, extra: Partial<KeyDef> = {}): KeyDef => ({ id, label, row, x, kind: 'function', fn, ...extra });

function keyBounds(keys: readonly KeyDef[]): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of keys) {
    const w = k.w ?? 1;
    lo = Math.min(lo, k.x - w / 2);
    hi = Math.max(hi, k.x + w / 2);
  }
  return { lo, hi };
}

/** DEC's video terminals whose keyboards the part has. */
export type DecTerminalKind = 'vt100' | 'vt52' | 'vt05';

const DEC_NAMES: Readonly<Record<DecTerminalKind, { name: string; year: string; source: string }>> = {
  vt100: { name: 'DEC VT100 keyboard', year: '1978', source: 'DEC VT100 User Guide (EK-VT100-UG), Figure 1-3: main block, top row and auxiliary keypad' },
  vt52: { name: 'DEC VT52 keyboard', year: '1975', source: 'VT52 Maintenance Manual Tables 3-6, 3-7 (keypad); main block drawn as the VT100’s' },
  vt05: { name: 'DEC VT05 keyboard', year: '1970', source: 'VT05 Reference Manual Tables 1-1 to 1-4 (cursor and erase keys); main block drawn as the VT100’s' },
};

/**
 * A DEC video terminal's keyboard: the VT100's main block moved back a row,
 * with each terminal's own keys round it. Key ids are what the glass
 * terminals (systems/terminal/glass) send by: 'setup', 'up' 'down' 'left'
 * 'right', 'pf1'–'pf4', 'kp-0'–'kp-9', 'kp-minus', 'kp-comma', 'kp-period',
 * 'kp-enter'; the VT52's blank keys 'kp-blue', 'kp-red', 'kp-grey'; the
 * VT05's 'home', 'eol', 'eos'.
 */
function decTerminal(kind: DecTerminalKind): KeyboardLayout {
  let keys: KeyDef[] = vt100Main().map((k) => ({ ...k, row: k.row + 1 }));
  const { lo, hi } = keyBounds(keys);
  if (kind === 'vt100') {
    keys.push(fnKey('setup', 'SET UP', 0, lo + 0.5, 'setup'));
    ['up', 'down', 'left', 'right'].forEach((id, i) => keys.push(fnKey(id, ['↑', '↓', '←', '→'][i], 0, hi - 3.5 + i, 'cursor')));
    const x0 = hi + 1;
    ['PF1', 'PF2', 'PF3', 'PF4'].forEach((l, i) => keys.push(fnKey(l.toLowerCase(), l, 0, x0 + 0.5 + i, 'pf')));
    const pad: [string, string, number, number][] = [
      ['7', '7', 1, 0], ['8', '8', 1, 1], ['9', '9', 1, 2], ['-', 'minus', 1, 3],
      ['4', '4', 2, 0], ['5', '5', 2, 1], ['6', '6', 2, 2], [',', 'comma', 2, 3],
      ['1', '1', 3, 0], ['2', '2', 3, 1], ['3', '3', 3, 2],
      ['.', 'period', 4, 2],
    ];
    for (const [ch, id, r, c] of pad) keys.push(fnKey(`kp-${id}`, ch, r, x0 + 0.5 + c, 'keypad', { code: ch.charCodeAt(0) }));
    keys.push(fnKey('kp-0', '0', 4, x0 + 1, 'keypad', { code: 0x30, w: 2 }));
    // ENTER stands two rows high, beside 1 2 3 and 0 .
    keys.push(fnKey('kp-enter', 'ENTER', 3, x0 + 3.5, 'keypad', { code: 0x0d, h: 2 }));
  } else if (kind === 'vt52') {
    // the VT52's main block has SCROLL where the VT100 has NO SCROLL
    keys = keys.map((k) => (k.id === 'no-scroll' ? { ...k, label: 'SCROLL', fn: 'scroll' } : k));
    const x0 = hi + 0.8;
    keys.push(fnKey('kp-blue', '', 1, x0 + 0.5, 'blank'), fnKey('kp-red', '', 1, x0 + 1.5, 'blank'), fnKey('kp-grey', '', 1, x0 + 2.5, 'blank'));
    ['up', 'down', 'right', 'left'].forEach((id, i) => keys.push(fnKey(id, ['↑', '↓', '→', '←'][i], 1 + i, x0 + 3.5, 'cursor')));
    const pad: [string, number, number][] = [
      ['7', 2, 0], ['8', 2, 1], ['9', 2, 2],
      ['4', 3, 0], ['5', 3, 1], ['6', 3, 2],
      ['1', 4, 0], ['2', 4, 1], ['3', 4, 2],
    ];
    for (const [ch, r, c] of pad) keys.push(fnKey(`kp-${ch}`, ch, r, x0 + 0.5 + c, 'keypad', { code: ch.charCodeAt(0) }));
    keys.push(fnKey('kp-0', '0', 5, x0 + 1, 'keypad', { code: 0x30, w: 2 }));
    keys.push(fnKey('kp-period', '.', 5, x0 + 2.5, 'keypad', { code: 0x2e }));
    keys.push(fnKey('kp-enter', 'ENTER', 5, x0 + 3.5, 'keypad', { code: 0x0d }));
  } else {
    // the VT05: ALT where ESC is, and its cursor cluster at the right
    keys = keys.map((k) => (k.id === 'esc' ? { ...k, label: 'ALT' } : k));
    const x0 = hi + 0.8;
    keys.push(
      fnKey('home', 'HOME', 1, x0 + 0.5, 'cursor', { code: 0x1d }),
      fnKey('eos', 'ERASE SCREEN', 1, x0 + 1.5, 'erase', { code: 0x1f }),
      fnKey('up', 'C↑', 2, x0 + 0.5, 'cursor', { code: 0x1a }),
      fnKey('eol', 'ERASE LINE', 2, x0 + 1.5, 'erase', { code: 0x1e }),
      fnKey('left', 'C←', 3, x0 + 0.5, 'cursor', { code: 0x08 }),
      fnKey('right', 'C→', 3, x0 + 1.5, 'cursor', { code: 0x18 }),
      fnKey('down', 'C↓', 4, x0 + 1, 'cursor', { code: 0x0b }),
    );
  }
  return {
    id: kind,
    ...DEC_NAMES[kind],
    style: 'vt100',
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: 0.004,
    shape: 'square',
    keySize: 0.0165,
    cases: 'cases',
    keys: centred(keys),
  };
}

// --- Xerox Alto (Microswitch keyboard) and Xerox Star -----------------------------------------------------

/**
 * The Alto's keys by the bit each clears in the keyboard words (Alto Hardware
 * Manual, 1979, Figure 6): [word 0–3 (177034B–177037B)][bit 0–15], '' for
 * no key. Names as the manual gives them.
 */
export const ALTO_KEY_BITS: readonly (readonly string[])[] = [
  ['5', '4', '6', 'E', '7', 'D', 'U', 'V', '0', 'K', '-', 'P', '/', '\\', 'LF', 'BS'],
  ['3', '2', 'W', 'Q', 'S', 'A', '9', 'I', 'X', 'O', 'L', ',', '"', ']', 'blank-middle', 'blank-top'],
  ['1', 'ESC', 'TAB', 'F', 'CTRL', 'C', 'J', 'B', 'Z', 'shift-left', '.', ';', 'RETURN', '←', 'DEL', ''],
  ['R', 'T', 'G', 'Y', 'H', '8', 'N', 'M', 'LOCK', 'SPACE', '[', '+', 'shift-right', 'blank-bottom', '', ''],
];

/** The address of the Alto's first keyboard word, octal 177034. */
export const ALTO_KBDAD = 0o177034;

/** Typewriter pairs for the Alto's and the Star's character keys: [plain, shifted] (assumed: see the header). */
const ALTO_PAIRS: Readonly<Record<string, [string, string]>> = {
  '1': ['1', '!'], '2': ['2', '@'], '3': ['3', '#'], '4': ['4', '$'], '5': ['5', '%'], '6': ['6', '^'], '7': ['7', '&'], '8': ['8', '*'], '9': ['9', '('], '0': ['0', ')'],
  '-': ['-', '_'], '+': ['=', '+'], '\\': ['\\', '|'], '[': ['[', '{'], ']': [']', '}'], ';': [';', ':'], '"': ["'", '"'], ',': [',', '<'], '.': ['.', '>'], '/': ['/', '?'],
};

/** A key's bit in the Alto's keyboard words: 16 × word + bit, or −1. */
export function altoKeyBit(name: string): number {
  for (let w = 0; w < 4; w++) {
    const b = ALTO_KEY_BITS[w].indexOf(name);
    if (b >= 0) return w * 16 + b;
  }
  return -1;
}

/** The Alto's main block, rows numbered from `row0`, x in pitches. */
function altoMain(row0: number, x0: number, withCodes: boolean): KeyDef[] {
  const keys: KeyDef[] = [];
  const code = (name: string) => (withCodes ? altoKeyBit(name) : undefined);
  const ch = (name: string, r: number, x: number) => {
    const pair = ALTO_PAIRS[name];
    if (pair) keys.push({ id: idFor(pair[0]), label: name, sub: pair[1] !== name ? pair[1] : pair[0], row: r, x, kind: 'char', char: pair[0], alt: pair[1], code: code(name) });
    else keys.push({ id: name, label: name, row: r, x, kind: 'char', char: name.toLowerCase(), alt: name, code: code(name) });
  };
  const fn = (id: string, label: string, name: string, r: number, x: number, w: number, f: string) => keys.push({ id, label, row: r, x, w, kind: 'function', fn: f, code: code(name) });
  const sh = (id: string, label: string, name: string, r: number, x: number, w: number, s: ShiftKind) => keys.push({ id, label, row: r, x, w, kind: 'shift', shift: s, code: code(name) });
  // the number row: ESC, 1–0, -, +, \, LF, BS, and a blank key to the right of BS
  fn('esc', 'ESC', 'ESC', row0, x0, 1, 'escape');
  [...'1234567890'].forEach((c, i) => ch(c, row0, x0 + 1 + i));
  ch('-', row0, x0 + 11);
  ch('+', row0, x0 + 12);
  ch('\\', row0, x0 + 13);
  fn('lf', 'LF', 'LF', row0, x0 + 14, 1, 'linefeed');
  fn('bs', 'BS', 'BS', row0, x0 + 15, 1, 'backspace');
  fn('blank-top', '', 'blank-top', row0, x0 + 16, 1, 'blank');
  // TAB, Q–P, [, ], ←, DEL
  fn('tab', 'TAB', 'TAB', row0 + 1, x0 + 0.25, 1.5, 'tab');
  [...'QWERTYUIOP'].forEach((c, i) => ch(c, row0 + 1, x0 + 1.5 + i));
  ch('[', row0 + 1, x0 + 11.5);
  ch(']', row0 + 1, x0 + 12.5);
  keys.push({ id: 'left-arrow', label: '←', row: row0 + 1, x: x0 + 13.5, kind: 'char', char: '←', code: code('←') });
  fn('del', 'DEL', 'DEL', row0 + 1, x0 + 14.75, 1.5, 'delete');
  // CTRL, A–L, ;, ", RETURN, and a blank key to the right of it
  sh('ctrl', 'CTRL', 'CTRL', row0 + 2, x0 + 0.375, 1.75, 'ctrl');
  [...'ASDFGHJKL'].forEach((c, i) => ch(c, row0 + 2, x0 + 1.75 + i));
  ch(';', row0 + 2, x0 + 10.75);
  ch('"', row0 + 2, x0 + 11.75);
  fn('cr', 'RETURN', 'RETURN', row0 + 2, x0 + 13.25, 2, 'return');
  fn('blank-middle', '', 'blank-middle', row0 + 2, x0 + 14.75, 1, 'blank');
  // LOCK, SHIFT, Z–M, the signs, SHIFT, and the blank key in the lower right corner
  sh('lock', 'LOCK', 'LOCK', row0 + 3, x0, 1, 'caps');
  sh('shift', 'SHIFT', 'shift-left', row0 + 3, x0 + 1.5, 1.5, 'shift');
  [...'ZXCVBNM'].forEach((c, i) => ch(c, row0 + 3, x0 + 2.75 + i));
  ch(',', row0 + 3, x0 + 9.75);
  ch('.', row0 + 3, x0 + 10.75);
  ch('/', row0 + 3, x0 + 11.75);
  sh('shift-right', 'SHIFT', 'shift-right', row0 + 3, x0 + 13.25, 2, 'shift');
  fn('blank-bottom', '', 'blank-bottom', row0 + 3, x0 + 14.75, 1, 'blank');
  keys.push({ id: 'space', label: '', row: row0 + 4, x: x0 + 7.25, w: 8, kind: 'space', char: ' ', code: code('SPACE') });
  return keys;
}

function alto(): KeyboardLayout {
  return {
    id: 'alto',
    name: 'Xerox Alto keyboard (Microswitch)',
    year: '1973 on',
    style: 'alto',
    source: 'Alto Hardware Manual (May 1979), Figure 6: 61 keys, each a bit in four words at 177034B–177037B; key places approximate',
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: 0.003,
    shape: 'square',
    keySize: 0.0165,
    cases: 'cases',
    keys: centred(altoMain(0, 0, true)),
  };
}

/** The Star's function keys: [id, label, fn]. */
const STAR_LEFT: readonly (readonly [string, string, string])[] = [
  ['again', 'AGAIN', 'again'],
  ['delete', 'DELETE', 'delete-object'],
  ['find', 'FIND', 'find'],
  ['copy', 'COPY', 'copy'],
  ['same', 'SAME', 'same'],
  ['move', 'MOVE', 'move'],
  ['open', 'OPEN', 'open'],
  ['props', "PROP'S", 'props'],
];
const STAR_RIGHT: readonly (readonly [string, string, string])[] = [
  ['skip-next', 'SKIP NEXT', 'skip-next'],
  ['defn-expand', "DEF'N EXPAND", 'defn-expand'],
  ['help', 'HELP', 'help'],
  ['margins', 'MARGINS', 'margins'],
  ['font', 'FONT', 'font'],
  ['keyboard', 'KEY BOARD', 'keyboard'],
  ['undo', 'UNDO', 'undo'],
  ['stop', 'STOP', 'stop'],
];
const STAR_TOP: readonly (readonly [string, string, string])[] = [
  ['center', 'CENTER', 'center'],
  ['bold', 'BOLD', 'bold'],
  ['italics', 'ITALICS', 'italics'],
  ['underline', 'UNDER LINE', 'underline'],
  ['superscript', 'SUPER SCRIPT', 'superscript'],
  ['subscript', 'SUB SCRIPT', 'subscript'],
  ['larger-smaller', 'LARGER SMALLER', 'larger-smaller'],
];

function star(): KeyboardLayout {
  // the central part one row down, the soft keys along the top, a cluster of four rows of two on each side
  const keys = altoMain(1, 0, false).filter((k) => !['blank-top', 'blank-middle', 'blank-bottom', 'left-arrow', 'lf'].includes(k.id));
  STAR_TOP.forEach(([id, label, fn], i) => keys.push({ id, label, row: 0, x: 2 + i * 1.5, w: 1.4, kind: 'function', fn }));
  STAR_LEFT.forEach(([id, label, fn], i) => keys.push({ id, label, row: 1 + Math.floor(i / 2), x: -3.4 + (i % 2) * 1.35, w: 1.3, kind: 'function', fn }));
  STAR_RIGHT.forEach(([id, label, fn], i) => keys.push({ id, label, row: 1 + Math.floor(i / 2), x: 17.6 + (i % 2) * 1.35, w: 1.3, kind: 'function', fn }));
  return {
    id: 'star',
    name: 'Xerox Star keyboard',
    year: '1981',
    style: 'star',
    source: 'Lipkie et al. (SIGGRAPH 1982) and Smith et al. (BYTE, April 1982) for the function keys; their places from D. Curbow’s photographs (digibarn.com); the central part as the Alto’s, approximate',
    pitch: 0.019,
    rowDepth: 0.019,
    rowRise: 0.003,
    shape: 'square',
    keySize: 0.0165,
    cases: 'cases',
    keys: centred(keys),
  };
}

// --- lookup ----------------------------------------------------------------------------------------------

const BUILT = new Map<string, KeyboardLayout>();

/** How the part's own layouts are made (each once, on first use). */
const OWN: Readonly<Record<BuiltInLayoutId, () => KeyboardLayout>> = {
  'sholes-glidden-1874': () => sholesGlidden(),
  'remington-2-1878': () => remington2(),
  teleprinter: () => teleprinterLayout(ITA2),
  'model-33': () => model33Layout(1963),
  vt100: () => decTerminal('vt100'),
  vt52: () => decTerminal('vt52'),
  vt05: () => decTerminal('vt05'),
  alto: () => alto(),
  star: () => star(),
};

/** Is this one of the part's own ids? */
const isOwn = (id: string): id is BuiltInLayoutId => Object.prototype.hasOwnProperty.call(OWN, id);

/** Layouts stations added, by id. */
const DEFINED = new Map<string, KeyboardLayout | (() => KeyboardLayout)>();

/**
 * Add a layout of your own under its id (a machine's keyboard the part
 * doesn't have), the way defineMaterial adds a material: call it in your own
 * module, then `layout(id)` finds it. Give the layout itself (its `id` the
 * same) or a function that makes it on first use. The part's own ids can't be
 * replaced; the first definition of an id wins.
 */
export function defineLayout(id: string, make: KeyboardLayout | (() => KeyboardLayout)): void {
  if (isOwn(id) || DEFINED.has(id)) return;
  DEFINED.set(id, make);
}

/**
 * A layout by id: one of the part's own, or one added with defineLayout. The
 * teleprinter layout here carries ITA2 legends; use teleprinterLayout(code)
 * for another code. 'model-33' is the 1963 set's; use model33Layout(1967) for
 * a set built for the 1967 code.
 */
export function layout(id: LayoutId): KeyboardLayout {
  const hit = BUILT.get(id);
  if (hit) return hit;
  let made: KeyboardLayout;
  if (isOwn(id)) made = OWN[id]();
  else {
    const d = DEFINED.get(id);
    if (!d) throw new Error(`keyboard: no layout '${id}' (a station adds its own with defineLayout)`);
    made = typeof d === 'function' ? d() : d;
    if (made.id !== id) made = { ...made, id };
  }
  BUILT.set(id, made);
  return made;
}

/** The part's own layouts. */
export const LAYOUT_IDS: readonly BuiltInLayoutId[] = ['sholes-glidden-1874', 'remington-2-1878', 'teleprinter', 'model-33', 'vt100', 'vt52', 'vt05', 'alto', 'star'];

/** Every layout id there is: the part's own, then those stations added. */
export function layoutIds(): LayoutId[] {
  return [...LAYOUT_IDS, ...DEFINED.keys()];
}

/** The letters of a layout in reading order, row by row (for checking that every one is QWERTY). */
export function letterRows(l: KeyboardLayout): string[] {
  const rows = new Map<number, KeyDef[]>();
  for (const k of l.keys) if (k.kind === 'char' && /^[A-Z]$/i.test(k.label)) (rows.get(k.row) ?? rows.set(k.row, []).get(k.row)!).push(k);
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, ks]) => ks.sort((a, b) => a.x - b.x).map((k) => k.label.toUpperCase()).join(''));
}
