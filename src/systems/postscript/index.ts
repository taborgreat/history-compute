/**
 * PostScript (born at I6; for any later bench with a PostScript printer, and N).
 * A small interpreter for Adobe's page-description language: a program
 * drives a raster page device, letters come from outline fonts (the glyphs
 * part) through a font cache, and `showpage` prints.
 *
 *   import { Interpreter, PageDevice } from '../../systems/postscript';
 *   const device = new PageDevice(300);                     // letter at 300 dpi: 2550 × 3300 dots
 *   const ps = new Interpreter({ device });                  // fonts: BenchSans (the glyphs part's outlines)
 *   ps.load('/BenchSans findfont 24 scalefont setfont 72 700 moveto (Hello) show showpage');
 *   while (ps.step()) {}                                     // one object a step: { line, text, work }
 *   device.lastPage                                          // the printed page's dots
 *   ps.messages                                              // what the printer sent back (errors, = output)
 *
 * The operators it knows are listed in interp.ts (OPERATOR_NAMES). Time is
 * the caller's: each step reports its work (dots filled, letters filled from
 * outlines or copied from the cache) for the machine to turn into time.
 */
export * from './device';
export * from './interp';
export { tokenize, type Token } from './lexer';
