/**
 * I1 · Video terminals and the VT100 (1970s; the VT100 in 1978): v1 the VT05,
 * v2 the VT52, v3 the VT100. It births the glass terminals in the terminal
 * system (src/systems/terminal/glass: the same TerminalPort as A7's Model 33,
 * so G5's Unix and Z's lab can attach a VT100 where a Model 33 attaches) and
 * the glyphs part's first use, the character ROM.
 *
 *   model.ts    your terminal and your friend's on one host; the message; the Paper rows
 *   host.ts     the host: a tty driver per line, a shell, the station's commands
 *   box.ts      `box`: a box drawn and the cursor moved with escape sequences only
 *   editor.ts   `edit`: the full-screen editor (and the line editor for a VT05)
 *   view.ts     the bench; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountI1Code } from './code';
import { missions } from './missions';
import { createI1, type I1Model } from './model';
import { THEN } from './then';
import { buildI1View } from './view';

export default defineStation<I1Model>({
  id: 'i1',
  model: createI1,
  view: buildI1View,
  code: { kind: 'configuration', mount: mountI1Code },
  missions,
  versions: {
    v1: { glow: ['vt05'] },
    v2: { glow: ['vt52'] },
    v3: { glow: ['vt100', 'char-rom'] },
  },
  tour: [
    { target: 'your terminal', view: 'Your terminal', text: 'A glass terminal: a keyboard, a tube, and a serial line to the host computer. What you type goes down the line; what the host sends back appears on the screen. Nothing is printed: the screen can be changed anywhere.' },
    { target: 'screen', view: 'The screen', text: 'The screen holds character codes, not dots: 24 lines of 80 on the VT52 and VT100, 20 of 72 on the VT05. Type `box` and RETURN: the host draws a box using only escape sequences, ESC and a few characters that move the cursor.', versions: ['v2', 'v3'] },
    { target: 'screen', view: 'The screen', text: 'The VT05’s screen holds 20 lines of 72 capitals. It has no escape sequences: the host’s programs print to it line by line, as to paper. Type `box` and RETURN to see.', versions: ['v1'] },
    { target: 'char-rom', view: 'Inside: the character ROM', text: 'Inside: the character ROM. Each code in screen memory picks ten rows of eight dots here, one row for each scan of the beam: the same grid for every letter, at one size.' },
    { target: 'host', view: 'The host', text: 'The host: one computer, one line per terminal (tty0 is yours, tty1 your friend’s). Type `edit` to write your message on the full screen; the arrow keys move the cursor anywhere in it; PF1 sends it to your friend.' },
    { text: 'The Wire lens shows each key going to the host and each escape sequence coming back, decoded; the Paper lens lists what the terminal did with each one, and where the cursor ended up.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 4], initial: 1 },
  then: THEN,
});
