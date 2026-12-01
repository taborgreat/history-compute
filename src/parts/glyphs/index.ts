/**
 * Fonts (glyphs): a carried part (spec 1.3). Born at I1 (the terminal's
 * character ROM), the same object at I4 (bitmap fonts and BitBLT), I6 (all
 * three ways, and outlines) and N. Its PartSpec is 'glyphs' in
 * src/parts/registry.ts: tag a font's 3D face with `stage.tagPart(obj, 'glyphs', state)`.
 *
 * A character code picks a picture of the letter, three ways:
 *
 *  1. CHARACTER ROM (rom.ts) — a fixed grid of dots per character, one size,
 *     read out one row per scan as the beam sweeps a text row (VT100 geometry:
 *     8 dots × 10 scans from a 2 KB ROM, cells of 10 × 10 dots, dot stretching,
 *     double-width and double-height lines).
 *       BENCH_ROM                         the bench's own ROM design (printable ASCII + line-drawing pieces)
 *       romByte(rom, code, scan)          the eight dots of one scan (leftmost in bit 7)
 *       romAddress(code, scan)            what the video circuit puts on the ROM's address pins
 *       videoDots(byte, opts, carryIn)    the dots that byte lights across one cell (last dot repeated, stretched)
 *       scanLine(rom, codes, scan, size)  the dots of one scan across a text row
 *       rasterRomScreen(rom, rows, cols)  the whole screen as a Bitmap (I1's VT100: 80 × 24 → 800 × 240)
 *       romCodeFor(ch), ROM_SPECIAL_GRAPHICS, romGlyphRows(rom, code)
 *
 *  2. BITMAP FONTS (bitmapfont.ts) — each character a small picture; one set
 *     of pictures per size, in a Macintosh-style font record (one strike
 *     bitmap, location table, offset and width per character). Drawing is a
 *     BitBLT from the strike into screen memory (QuickDraw, or the Alto).
 *       benchBitmapFamily()               'Bench' at 12 pt (drawn by hand) and 24 pt (made from the outlines)
 *       chooseBitmapFont(family, size)    the Font Manager's rule: exact, twice, half, next larger, next smaller
 *       drawBitmapChar / drawBitmapString(dst, choice, text, x, baseline, op, style)  → CharDraw records
 *       charAdvance, bitmapStringWidth, bitmapGlyphPicture, buildBitmapFont, bitmapFontFromOutlines
 *
 *  3. OUTLINE FONTS (outline.ts, path.ts, raster.ts) — each character as
 *     closed curves of lines and cubic Béziers in 1/1000 em; scale them to any
 *     size and fill every dot whose centre is inside (non-zero winding rule).
 *       BENCH_SANS                        the bench's own geometric sans (A–Z, a–z, 0–9, ASCII punctuation)
 *       outlineGlyph(font, ch), outlineWidth(font, text, size), glyphMatrix(font, size, x, y)
 *       Path (moveTo/lineTo/curveTo/closePath/transformed), Matrix helpers (multiply, apply, invert…)
 *       fillPath(bitmap, path, { matrix, rule })   fill: returns dots inside
 *       flatten(path), windingAt(polys, x, y), strokeOutline(path, { width, cap, join }), samplePath
 *
 * And the bit array they all draw into (bitmap.ts):
 *       Bitmap(width, height)             16-bit words, leftmost dot in the top bit (the Alto's and Mac's layout)
 *       bitblt(src, sx, sy, w, h, dst, dx, dy, op)   op: 'copy' | 'or' | 'xor' | 'bic'
 *       stretchBits(src, srcRect, dst, dstRect, op)  QuickDraw's nearest-dot scaling (blocky)
 *       isBlocky(bitmap, factor), smallestStep(bitmap)   how scaled a picture looks
 *
 * The Alto's own BITBLT (altoblt.ts, I4), run whole or a scan line at a time:
 *       new AltoBitBlt(bbTable).run() / .step(n) / .doneRows()   replace, paint, invert, erase;
 *       block, complement, and-gray, gray sources; copy order chosen when blocks overlap
 *       bltFunction(op, src)              the FUNCTION word
 *
 * Canvas drawing for views (screens, a magnified letter) is in view.ts.
 * Headless everywhere except view.ts.
 */
export * from './bitmap';
export * from './path';
export * from './raster';
export * from './rom';
export * from './outline';
export * from './bitmapfont';
export * from './altoblt';
