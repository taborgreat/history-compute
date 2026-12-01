/**
 * I4 · The Xerox Alto: bitmapped windows (1973); v2 the Xerox Star (1981).
 *
 *   model.ts    the machine: input words, the program every field, windows or desktop, the letter, printing
 *   screen.ts   screen memory and BITBLT on the sim clock (the BITBLT itself: src/parts/glyphs/altoblt.ts)
 *   desk.ts     overlapping windows (and the Star's icons), moved and repaired by BITBLT
 *   letter.ts   the letter's layout and drawing, a BITBLT a letter; doc.ts the document and the message in it
 *   printer.ts  the file, EFTP over the Ethernet (systems/net), EARS and the Star's print server
 *   icons.ts    the Star's desktop icons; common.ts the numbers and the adapter
 *   view*.ts    the bench in 3D, the bit grid; code.ts the Code lens; missions.ts; then.ts
 *
 * Added to carried parts here: the Alto's BITBLT (src/parts/glyphs/altoblt.ts), the Alto's and the
 * Star's keyboards (src/parts/keyboard), the Alto's and the Star's mice (src/parts/mouse).
 */
import { defineStation } from '../../contracts/station';
import { mountI4Code } from './code';
import { missions } from './missions';
import { createI4, type I4Model } from './model';
import { THEN } from './then';
import { buildI4View } from './view';

export default defineStation<I4Model>({
  id: 'i4',
  model: createI4,
  view: buildI4View,
  code: { kind: 'program', mount: (el, ctx, model) => mountI4Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['alto-display', 'bit-grid', 'ears'] },
    v2: { glow: ['star-display', 'keyboard', 'mouse', 'printer'] },
  },
  tour: [
    { target: 'alto-display', view: 'The Alto', versions: ['v1'], text: 'The Alto’s screen: 606 × 808 dots, portrait like a sheet of paper, every dot a bit in main memory. Move your pointer over it and the Alto’s mouse moves with it: the mouse’s counts move the cursor.' },
    { target: 'bit-grid', view: 'Screen memory', text: 'Screen memory, beside it: 38 words a scan line. Drag a window by its title bar (hold the button) and watch BITBLT copy the rectangle of bits, a scan line at a time; in Inside, slow the clock to see the band of copied lines grow.' },
    { target: 'keyboard', text: 'The keyboard: on the Alto each key is one bit in four words the program reads sixty times a second (Inside shows them in the Code lens). Type, and each letter is BITBLTed from the font into the window.' },
    { target: 'ears', view: 'The printer', versions: ['v1'], text: 'EARS, the laser printer: 500 dots an inch, a page a second. Print the letter from the Hardcopy window: it goes over the Ethernet by EFTP, a packet at a time, each acknowledged, with the fonts’ pictures in it.' },
    { target: 'star-display', view: 'The Star', versions: ['v2'], text: 'The Star: a desktop of icons on a grid of one-inch squares, a document in a window, a two-button mouse. Select an icon, press MOVE on the keyboard’s left, and point where it goes: its bits move by BITBLT.' },
    { target: 'printer', view: 'The printer', versions: ['v2'], text: 'To print: select the Letter icon, press MOVE and point at the Printer icon. The document goes to the print server over the 10 Mbit/s Ethernet.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 4], initial: 1 },
  then: THEN,
});
