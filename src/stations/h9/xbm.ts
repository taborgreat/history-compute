/**
 * X bitmaps (XBM): the X Window System's format for a black-and-white
 * picture, which NCSA Mosaic drew inside pages in 1993 beside GIF. The file
 * is C source text: the picture's width and height as #defines, then its
 * dots as an array of bytes, each row padded to whole bytes, the leftmost
 * dot in each byte's lowest bit, 1 for black.
 *
 *   #define letter_width 64
 *   #define letter_height 40
 *   static char letter_bits[] = {
 *      0x00, 0xff, …};
 */
import { Bitmap } from '../../parts/glyphs';

/** A picture as an XBM file. */
export function encodeXbm(b: Bitmap, name: string): string {
  const bytes: string[] = [];
  const perRow = Math.ceil(b.width / 8);
  for (let y = 0; y < b.height; y++) {
    for (let i = 0; i < perRow; i++) {
      let v = 0;
      for (let bit = 0; bit < 8; bit++) if (b.get(i * 8 + bit, y)) v |= 1 << bit;
      bytes.push(`0x${v.toString(16).padStart(2, '0')}`);
    }
  }
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 12) lines.push(`   ${bytes.slice(i, i + 12).join(', ')}`);
  return `#define ${name}_width ${b.width}\n#define ${name}_height ${b.height}\nstatic char ${name}_bits[] = {\n${lines.join(',\n')}};\n`;
}

/** An XBM file back into a picture, or null if it isn't one. */
export function decodeXbm(text: string): Bitmap | null {
  const w = /#define\s+\S*_width\s+(\d+)/.exec(text);
  const h = /#define\s+\S*_height\s+(\d+)/.exec(text);
  const open = text.indexOf('{');
  if (!w || !h || open < 0) return null;
  const width = Number(w[1]);
  const height = Number(h[1]);
  if (!width || !height || width > 2048 || height > 2048) return null;
  const vals = [...text.slice(open).matchAll(/0[xX]([0-9a-fA-F]{1,2})/g)].map((m) => parseInt(m[1], 16));
  const perRow = Math.ceil(width / 8);
  const b = new Bitmap(width, height);
  for (let y = 0; y < height; y++)
    for (let i = 0; i < perRow; i++) {
      const v = vals[y * perRow + i] ?? 0;
      for (let bit = 0; bit < 8; bit++) if (v & (1 << bit)) b.set(i * 8 + bit, y, 1);
    }
  return b;
}
