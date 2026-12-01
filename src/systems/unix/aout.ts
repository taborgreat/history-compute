/**
 * The a.out format: what exec reads. A 16-byte header of eight little-endian
 * words (magic 0407, text size, data size, bss size, symbol table size,
 * entry point, unused, relocation flag: V6 a.out(V)), then the text and
 * data. Here the text holds what the kernel runs instead of PDP-11 code:
 *
 *   'prog:NAME\0'  a program built into the machine (src/systems/unix/bin),
 *                  padded out to the real binary's size with stand-in bytes;
 *   'cvm:…'        a C program compiled by cc for the C machine (c/), its
 *                  code as text.
 *
 * Another payload kind can be added with `Kernel.defineLoader(prefix, load)`.
 */
export const OMAGIC = 0o407;

export interface AoutHeader {
  magic: number;
  text: number;
  data: number;
  bss: number;
  syms: number;
  entry: number;
}

const word = (n: number) => String.fromCharCode(n & 0xff, (n >> 8) & 0xff);

/** A stand-in for machine code: deterministic bytes, so cat /bin/ls prints the same rubbish every time. */
function filler(n: number, seed: number): string {
  let s = '';
  let x = seed | 1;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    s += String.fromCharCode((x >> 16) & 0xff);
  }
  return s;
}

function hash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
  return h;
}

/** An a.out with a payload, padded to text + data bytes. */
export function makeAout(sizes: { text: number; data?: number; bss?: number }, payload: string): string {
  const text = Math.max(sizes.text, payload.length);
  const data = sizes.data ?? 0;
  const header = word(OMAGIC) + word(text) + word(data) + word(sizes.bss ?? 0) + word(0) + word(0) + word(0) + word(1);
  const body = payload + filler(text + data - payload.length, hash(payload));
  return header + body;
}

/** The a.out of a built-in program. */
export function nativeAout(name: string, sizes: { text: number; data?: number; bss?: number }): string {
  return makeAout(sizes, `prog:${name}\0`);
}

export function parseAout(bytes: string): { header: AoutHeader; payload: string } | null {
  if (bytes.length < 16) return null;
  const w = (i: number) => bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8);
  const magic = w(0);
  if (magic !== OMAGIC && magic !== 0o410 && magic !== 0o411) return null;
  const header: AoutHeader = { magic, text: w(2), data: w(4), bss: w(6), syms: w(8), entry: w(10) };
  return { header, payload: bytes.slice(16) };
}

/** The payload's kind and its content ('prog', 'ls') / ('cvm', '{…}'). */
export function payloadKind(payload: string): { kind: string; body: string } | null {
  const i = payload.indexOf(':');
  if (i <= 0 || i > 8) return null;
  const kind = payload.slice(0, i);
  if (!/^[a-z]+$/.test(kind)) return null;
  // every payload ends at its first NUL (the stand-in code after it is padding)
  let body = payload.slice(i + 1);
  const z = body.indexOf('\0');
  if (z >= 0) body = body.slice(0, z);
  return { kind, body };
}
