/**
 * I6 · Fonts, the Macintosh and PostScript (1970s–1985): how a letter becomes
 * dots, three ways. v1 a terminal's character ROM, v2 bitmap fonts on the
 * Macintosh, v3 outline fonts printed by PostScript on the LaserWriter.
 *
 *   model.ts        picks the machines for the version
 *   terminal.ts     v1: screen memory of codes, the beam, the ROM
 *   mac.ts          v2, v3: the Mac's screen and QuickDraw (v3: outlines on screen)
 *   laserwriter.ts  v3: the driver, AppleTalk, the interpreter (src/systems/postscript), the engine
 *   recognize.ts    reading the dots back, for the tests and readouts
 *   view*.ts        the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 *
 * Born here: the glyphs part's outline fonts and PostScript (src/parts/glyphs,
 * src/systems/postscript).
 */
import { defineStation } from '../../contracts/station';
import { mountFontsCode } from './code';
import { missions } from './missions';
import { createFonts, type FontsModel } from './model';
import { THEN } from './then';
import { buildFontsView } from './view';

export default defineStation<FontsModel>({
  id: 'i6',
  model: createFonts,
  view: buildFontsView,
  // v1's terminal is set up, not programmed; the Mac's drawing calls and the PostScript are programs
  code: { kind: (v) => (v === 'v1' ? 'configuration' : 'program'), mount: (el, ctx, model) => mountFontsCode(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['terminal', 'char-rom'] },
    v2: { glow: ['macintosh'] },
    v3: { glow: ['laserwriter', 'page'] },
  },
  tour: [
    { target: 'terminal', view: 'The terminal', versions: ['v1'], text: 'A terminal of the VT100’s kind. Its memory holds character codes, not dots: sixty times a second the beam paints each row, ten scans to a row.' },
    { target: 'char-rom', view: 'The character ROM', versions: ['v1'], text: 'The character ROM: the code picks a group of locations, the scan picks one, and out come eight dots. Every letter is one fixed grid, 8 by 10, at one size.' },
    { target: 'macintosh', view: 'The Macintosh', versions: ['v2', 'v3'], text: 'The Macintosh: every dot of its screen is a bit in memory. QuickDraw copies each letter’s picture into it. The Size menu shows, outlined, the sizes the font has pictures for.' },
    { target: 'laserwriter', view: 'The LaserWriter', versions: ['v3'], text: 'The LaserWriter: a computer of its own. The Mac sends it a PostScript program; it fills each letter’s outline into a page of 300 dots an inch, then prints.' },
    { target: 'loupe', view: 'One letter', text: 'One letter, magnified, the three ways: the ROM’s grid, a bitmap font’s pictures (and one stretched), and an outline filled at the dots whose centres fall inside it.' },
    { text: 'The Code lens holds what drives each machine: the host’s characters, QuickDraw’s calls, or the PostScript program, which you can edit and print.' },
  ],
  speeds: { presets: [0.0001, 0.001, 0.01, 0.1, 1, 4], initial: 1 },
  then: THEN,
});
