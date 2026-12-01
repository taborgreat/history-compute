/**
 * Unicode text as UTF-8 bytes, worked out bit by bit (for station N, the stack
 * today, and anywhere the Bench shows a character becoming bytes).
 *
 * Sources
 *  - RFC 3629, "UTF-8, a transformation format of ISO 10646" (F. Yergeau,
 *    November 2003), §3: U+0000–007F as 0xxxxxxx; U+0080–07FF as 110xxxxx
 *    10xxxxxx; U+0800–FFFF as 1110xxxx 10xxxxxx 10xxxxxx; U+10000–10FFFF as
 *    11110xxx 10xxxxxx 10xxxxxx 10xxxxxx; the surrogates U+D800–DFFF are not
 *    characters and must not be encoded; overlong forms are invalid.
 *  - The design: Ken Thompson and Rob Pike, Plan 9, September 1992 (first
 *    published as FSS-UTF; RFC 2279, 1998, still allowed up to six bytes;
 *    RFC 3629 cut it to four bytes and U+10FFFF).
 *  - Decoding with replacement: the WHATWG Encoding Standard's UTF-8 decoder
 *    (one U+FFFD per maximal invalid subpart, Unicode §3.9), which is what a
 *    browser's TextDecoder does; the tests check against it.
 *
 * Simplifications (named)
 *  - A lone surrogate inside a JavaScript string is encoded as U+FFFD
 *    (EF BF BD), as TextEncoder does.
 *  - Unit.bits for UTF-8 are each byte's bits most significant first, bytes
 *    in order, as UTF-8 tables draw them, not any particular line's order.
 */
import type { Codec, Unit } from './common';
import { binary, bitsMsbFirst, codePointLabel, hex } from './common';

/** The byte layout for 1–4 byte sequences ('x' = a bit of the code point). */
export const UTF8_PATTERNS: readonly (readonly string[])[] = [
  ['0xxxxxxx'],
  ['110xxxxx', '10xxxxxx'],
  ['1110xxxx', '10xxxxxx', '10xxxxxx'],
  ['11110xxx', '10xxxxxx', '10xxxxxx', '10xxxxxx'],
];

/** How many bytes a code point takes (1–4). */
export function utf8Length(cp: number): number {
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  if (cp < 0x10000) return 3;
  return 4;
}

/** The bytes for one code point; a surrogate or out-of-range value becomes U+FFFD. */
export function utf8EncodePoint(cp: number): number[] {
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
  const n = utf8Length(cp);
  if (n === 1) return [cp];
  const out: number[] = [];
  let rest = cp;
  for (let i = n - 1; i >= 1; i--) {
    out[i] = 0x80 | (rest & 0x3f); // continuation: 10xxxxxx, six bits each
    rest >>= 6;
  }
  out[0] = [0, 0, 0xc0, 0xe0, 0xf0][n] | rest; // lead byte: n ones, a zero, then the top bits
  return out;
}

/** Text to UTF-8 bytes, worked out by hand (same result as TextEncoder). */
export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) out.push(...utf8EncodePoint(ch.codePointAt(0)!));
  return out;
}

/**
 * UTF-8 bytes to text. Invalid input (stray continuation bytes, overlong
 * forms, surrogates, values over U+10FFFF, truncated sequences) becomes
 * U+FFFD, one per maximal invalid subpart (WHATWG Encoding Standard).
 */
export function utf8Decode(bytes: Iterable<number>): string {
  const input = [...bytes];
  let out = '';
  let need = 0;
  let cp = 0;
  let lower = 0x80;
  let upper = 0xbf;
  for (let i = 0; i < input.length; i++) {
    const b = input[i] & 0xff;
    if (need === 0) {
      if (b <= 0x7f) out += String.fromCharCode(b);
      else if (b >= 0xc2 && b <= 0xdf) {
        need = 1;
        cp = b & 0x1f;
      } else if (b >= 0xe0 && b <= 0xef) {
        if (b === 0xe0) lower = 0xa0; // no overlong 3-byte forms
        if (b === 0xed) upper = 0x9f; // no surrogates
        need = 2;
        cp = b & 0x0f;
      } else if (b >= 0xf0 && b <= 0xf4) {
        if (b === 0xf0) lower = 0x90; // no overlong 4-byte forms
        if (b === 0xf4) upper = 0x8f; // nothing past U+10FFFF
        need = 3;
        cp = b & 0x07;
      } else out += '\uFFFD';
      continue;
    }
    if (b < lower || b > upper) {
      // The sequence broke off: replace what we had, and read this byte afresh.
      need = 0;
      cp = 0;
      lower = 0x80;
      upper = 0xbf;
      out += '\uFFFD';
      i--;
      continue;
    }
    lower = 0x80;
    upper = 0xbf;
    cp = (cp << 6) | (b & 0x3f);
    if (--need === 0) {
      out += String.fromCodePoint(cp);
      cp = 0;
    }
  }
  if (need !== 0) out += '\uFFFD';
  return out;
}

export interface Utf8Layout {
  char: string;
  codePoint: number;
  /** 'U+00E9' */
  label: string;
  bytes: number[];
  /** The pattern per byte: '110xxxxx', '10xxxxxx'. */
  pattern: string[];
  /** The bytes as bits, most significant first: '11000011', '10101001'. */
  filled: string[];
  /** The code point's bits as they are spread over the x's ('00011101001' for é). */
  payload: string;
  /** How many leading marker bits each byte has (the rest carry the code point). */
  markerBits: number[];
}

/** The bit layout of one character's UTF-8 bytes. */
export function utf8Layout(chOrCodePoint: string | number): Utf8Layout {
  let cp = typeof chOrCodePoint === 'number' ? chOrCodePoint : chOrCodePoint.codePointAt(0) ?? 0;
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
  const bytes = utf8EncodePoint(cp);
  const pattern = [...UTF8_PATTERNS[bytes.length - 1]];
  const markerBits = pattern.map((p) => p.indexOf('x'));
  const payloadWidth = pattern.reduce((s, p) => s + (p.length - p.indexOf('x')), 0);
  return {
    char: String.fromCodePoint(cp),
    codePoint: cp,
    label: codePointLabel(cp),
    bytes,
    pattern,
    filled: bytes.map((b) => binary(b, 8)),
    payload: binary(cp, payloadWidth),
    markerBits,
  };
}

/** Every character of the text with its layout. */
export function utf8Chars(text: string): Utf8Layout[] {
  return Array.from(text, (ch) => utf8Layout(ch));
}

/** Text into Units, one per character: `code` '0xC3 0xA9', `bits` all of its bytes' bits. */
export function encodeUtf8(text: string): Unit[] {
  return utf8Chars(text).map((l) => ({
    char: l.char,
    code: l.bytes.map((b) => hex(b)).join(' '),
    bits: l.bytes.flatMap((b) => bitsMsbFirst(b, 8)),
    kind: l.codePoint < 0x20 || l.codePoint === 0x7f ? 'control' : 'char',
  }));
}

/** Units (or raw bytes) back to text. */
export function decodeUtf8(input: readonly Unit[] | Iterable<number>): string {
  const bytes: number[] = [];
  for (const u of input as Iterable<Unit | number>) {
    if (typeof u === 'number') bytes.push(u);
    else for (const h of u.code.split(/\s+/)) if (h) bytes.push(parseInt(h, 16));
  }
  return utf8Decode(bytes);
}

export const utf8Codec: Codec = {
  name: 'Unicode (UTF-8)',
  encode: (text) => encodeUtf8(text),
  decode: (units) => decodeUtf8(units),
};
