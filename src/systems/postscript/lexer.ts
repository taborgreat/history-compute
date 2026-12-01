/**
 * PostScript's scanner: the program text into tokens, each remembering the
 * line it came from (so a Code lens can light the line the printer is on).
 * Numbers (integers, reals, radix numbers like 16#FF), names (executable),
 * literal names (/name), strings in parentheses with PostScript's escapes and
 * balanced inner parentheses, hex strings <48656C6C6F>, procedure braces
 * { }, array brackets [ ], and % comments to the end of the line.
 * (Adobe Systems, PostScript Language Reference Manual, 1985, ch. 3.)
 */

export type Token =
  | { kind: 'number'; value: number; line: number; text: string }
  | { kind: 'name'; value: string; line: number; text: string }
  | { kind: 'literal'; value: string; line: number; text: string }
  | { kind: 'string'; value: string; line: number; text: string }
  | { kind: 'open' | 'close'; value: '{' | '}'; line: number; text: string }
  | { kind: 'bracket'; value: '[' | ']'; line: number; text: string };

export class SyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
  }
}

const DELIMS = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);
const isSpace = (c: string) => c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\0';

function parseNumber(s: string): number | null {
  if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
  if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/.test(s)) return parseFloat(s);
  const radix = /^(\d+)#([0-9a-zA-Z]+)$/.exec(s);
  if (radix) {
    const base = parseInt(radix[1], 10);
    if (base >= 2 && base <= 36) {
      const v = parseInt(radix[2], base);
      if (!Number.isNaN(v)) return v;
    }
  }
  return null;
}

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === '%') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '(') {
      const start = line;
      let depth = 1;
      let s = '';
      i++;
      while (i < n && depth > 0) {
        const d = src[i];
        if (d === '\\') {
          const e = src[i + 1];
          i += 2;
          if (e === undefined) break;
          if (e === 'n') s += '\n';
          else if (e === 'r') s += '\r';
          else if (e === 't') s += '\t';
          else if (e === 'b') s += '\b';
          else if (e === 'f') s += '\f';
          else if (e === '\\' || e === '(' || e === ')') s += e;
          else if (e === '\n') line++; // a backslash before a newline joins the lines
          else if (/[0-7]/.test(e)) {
            let oct = e;
            while (oct.length < 3 && /[0-7]/.test(src[i] ?? '')) oct += src[i++];
            s += String.fromCharCode(parseInt(oct, 8) & 0xff);
          } else s += e;
          continue;
        }
        if (d === '(') depth++;
        else if (d === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        } else if (d === '\n') line++;
        s += d;
        i++;
      }
      if (depth > 0) throw new SyntaxError('syntaxerror: a string ( is never closed', start);
      out.push({ kind: 'string', value: s, line: start, text: `(${s})` });
      continue;
    }
    if (c === '<') {
      const end = src.indexOf('>', i);
      if (end < 0) throw new SyntaxError('syntaxerror: a hex string < is never closed', line);
      const hex = src.slice(i + 1, end).replace(/\s+/g, '');
      if (!/^[0-9a-fA-F]*$/.test(hex)) throw new SyntaxError('syntaxerror: bad hex string', line);
      let s = '';
      for (let k = 0; k < hex.length; k += 2) s += String.fromCharCode(parseInt((hex[k] + (hex[k + 1] ?? '0')), 16));
      out.push({ kind: 'string', value: s, line, text: src.slice(i, end + 1) });
      for (let k = i; k < end; k++) if (src[k] === '\n') line++;
      i = end + 1;
      continue;
    }
    if (c === ')' || c === '>') throw new SyntaxError(`syntaxerror: unexpected ${c}`, line);
    if (c === '{' || c === '}') {
      out.push({ kind: c === '{' ? 'open' : 'close', value: c, line, text: c });
      i++;
      continue;
    }
    if (c === '[' || c === ']') {
      out.push({ kind: 'bracket', value: c, line, text: c });
      i++;
      continue;
    }
    // a name or a number, up to the next space or delimiter
    let j = c === '/' ? i + 1 : i;
    while (j < n && !isSpace(src[j]) && !DELIMS.has(src[j])) j++;
    const word = src.slice(c === '/' ? i + 1 : i, j);
    if (c === '/') {
      out.push({ kind: 'literal', value: word, line, text: '/' + word });
    } else {
      const num = parseNumber(word);
      if (num !== null) out.push({ kind: 'number', value: num, line, text: word });
      else out.push({ kind: 'name', value: word, line, text: word });
    }
    i = j;
  }
  return out;
}
