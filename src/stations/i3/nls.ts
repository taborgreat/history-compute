/**
 * NLS-style structured text. A file is statements in an outline, each with a
 * number that shows its place and level ("Statement 3E4 is third level, 3E
 * second", Engelbart and English, 1968) and, if its first word is in
 * parentheses, a name that stays with it when the outline changes. A link is
 * written in the text in parentheses: here (FILE, NAME), the file and the
 * name of the statement it leads to. "Jump to link" shows that statement.
 *
 * The display is the bench's NLS screen: 64 characters by 24 lines on the
 * display generator's grid, in display units of 1024 × 768 (one character 16
 * by 32). The top part holds frozen statements (the message); a dotted line;
 * below it the scanning frame, where a jump shows what a link points to. All
 * headless: the view draws these lines.
 */

export interface Statement {
  /** '1', '1A', '2B': place and level. */
  number: string;
  text: string;
}

export interface NlsFile {
  name: string;
  statements: Statement[];
}

export interface Link {
  file: string;
  name: string;
}

export interface LinkSpan {
  /** Columns on the line, [col0, col1). */
  col0: number;
  col1: number;
  link: Link;
}

export interface DisplayLine {
  row: number;
  /** Where the text starts, in columns. */
  col: number;
  text: string;
  kind: 'feedback' | 'number' | 'statement' | 'rule' | 'hint';
  frame: 'top' | 'upper' | 'lower';
  spans: LinkSpan[];
  /** The statement this line is part of. */
  statement?: string;
}

export const DISPLAY = { width: 1024, height: 768, cols: 64, rows: 24, cellW: 16, cellH: 32 } as const;

const NUMBER_COLS = 5;
const LINK_RE = /\(([A-Z][A-Z0-9]*), ([A-Z][A-Z0-9]*)\)/g;

/** The level of a statement from its number: '1' is 1, '1A' 2, '1A2' 3. */
export function levelOf(number: string): number {
  return (number.match(/\d+|[A-Z]+/g) ?? []).length;
}

/** A statement's name: its first word, if that word is in parentheses ('(ROUTE) The way…' is ROUTE). */
export function nameOf(s: Statement): string | null {
  const m = /^\(([A-Z][A-Z0-9]*)\)/.exec(s.text);
  return m ? m[1] : null;
}

/** The links written in a statement's text, with their character positions. */
export function linksIn(text: string): { start: number; end: number; link: Link }[] {
  const out: { start: number; end: number; link: Link }[] = [];
  for (const m of text.matchAll(LINK_RE)) out.push({ start: m.index!, end: m.index! + m[0].length, link: { file: m[1], name: m[2] } });
  return out;
}

/** Find a statement by name (or by number) in a file. */
export function findStatement(f: NlsFile, nameOrNumber: string): number {
  return f.statements.findIndex((s) => nameOf(s) === nameOrNumber || s.number === nameOrNumber);
}

/** Wrap a statement's text into lines no wider than `width`, keeping each character's position. */
function wrap(text: string, width: number): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let i = 0;
  while (i < text.length) {
    if (text.length - i <= width) {
      out.push({ text: text.slice(i), start: i });
      break;
    }
    let cut = text.lastIndexOf(' ', i + width);
    if (cut <= i) cut = i + width;
    out.push({ text: text.slice(i, cut), start: i });
    i = cut;
    while (text[i] === ' ') i++;
  }
  return out.length ? out : [{ text: '', start: 0 }];
}

/**
 * Lay statements out from row `row`, at most `maxRows` rows: the number in the
 * left margin, the text indented by its level, wrapped; links become spans.
 */
export function layoutStatements(statements: Statement[], row: number, maxRows: number, frame: 'upper' | 'lower'): DisplayLine[] {
  const out: DisplayLine[] = [];
  let used = 0;
  for (const s of statements) {
    const indent = 2 * (levelOf(s.number) - 1);
    const col = NUMBER_COLS + indent;
    const width = DISPLAY.cols - col - 1;
    const links = linksIn(s.text);
    const lines = wrap(s.text, width);
    for (let k = 0; k < lines.length && used < maxRows; k++) {
      const l = lines[k];
      const spans: LinkSpan[] = [];
      for (const ln of links) {
        const a = Math.max(ln.start, l.start);
        const b = Math.min(ln.end, l.start + l.text.length);
        if (b > a) spans.push({ col0: col + (a - l.start), col1: col + (b - l.start), link: ln.link });
      }
      const r = row + used;
      // the statement's number in the left margin, beside its first line
      if (k === 0) out.push({ row: r, col: 0, text: s.number, kind: 'number', frame, spans: [], statement: s.number });
      out.push({ row: r, col, text: l.text, kind: 'statement', frame, spans, statement: s.number });
      used++;
    }
  }
  return out;
}

/** The display cell under a point in display units, or null off the display. */
export function cellAt(x: number, y: number): { col: number; row: number } | null {
  if (x < 0 || y < 0 || x >= DISPLAY.width || y >= DISPLAY.height) return null;
  return { col: Math.floor(x / DISPLAY.cellW), row: Math.floor(y / DISPLAY.cellH) };
}

/** The link under a point, if any. */
export function linkAt(lines: DisplayLine[], x: number, y: number): { line: DisplayLine; span: LinkSpan } | null {
  const c = cellAt(x, y);
  if (!c) return null;
  for (const line of lines) {
    if (line.row !== c.row) continue;
    for (const span of line.spans) if (c.col >= span.col0 && c.col < span.col1) return { line, span };
  }
  return null;
}

/** The text under a point (a statement's character, or ''), for readouts. */
export function charAt(lines: DisplayLine[], x: number, y: number): string {
  const c = cellAt(x, y);
  if (!c) return '';
  for (const line of lines) {
    if (line.row !== c.row) continue;
    const i = c.col - line.col;
    if (i >= 0 && i < line.text.length) return line.text[i];
  }
  return '';
}
