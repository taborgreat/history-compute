/**
 * A7 · The Teletype Model 33 (1963), with v1 the KSR (keyboard and printer)
 * and v2 the ASR (with the eight-hole tape punch and reader). It births the
 * Model 33 as a carried part: the terminal system in src/systems/terminal
 * (the machine, the line a host attaches to, its 3D view), reused by G3 and
 * G5. It uses the keyboard and carriage born at A3b, the paper tape born at
 * A5 and the start-stop framing of src/core/serial.ts. See docs/BUILDING.md.
 *
 *   model.ts   the Model 33 wired to a small echo computer; the message; the Paper rows
 *   desk.ts    keeps the shared message in step with what goes out on the line
 *   view.ts    the bench: the machine, the computer, the current loop, the people, the HUD
 *   code.ts    the Code lens (the line, the switches, the typewheel chart, the tape)
 */
import { defineStation } from '../../contracts/station';
import { mountA7Code } from './code';
import { missions } from './missions';
import { createA7, type A7Model } from './model';
import { THEN } from './then';
import { buildA7View } from './view';

export default defineStation<A7Model>({
  id: 'a7',
  model: createA7,
  view: buildA7View,
  code: { kind: 'configuration', mount: mountA7Code },
  missions,
  versions: {
    v2: { glow: ['tape unit'] },
  },
  tour: [
    { target: 'model 33 keyboard', view: 'The keyboard', text: 'The keyboard: capitals only, a heavy stroke, and the keys lock while each character goes out: ten a second at most. SHIFT gives the sign above each key; CTRL the control names printed above the letters (BELL on G, X-ON on Q).' },
    { view: 'The paper', text: 'The roll: the print head moves along the line while the paper stays still, and the roll grows upward as lines are fed. Nothing printed can be changed.' },
    { target: 'line switch', view: 'The Model 33', text: 'The line switch (right of the keys): LINE to the computer, OFF, or LOCAL, off the line. On LINE in full duplex the Model 33 prints only what the computer sends back: switch the computer’s echo off and your typing doesn’t print at all.' },
    { target: 'tape unit', view: 'The tape unit', text: 'The ASR’s tape unit (v2): the punch above, with ON, OFF, REL. and B.SP.; the reader below, with its START · STOP · FREE lever. Punch a message on LOCAL, then send it from the reader at the line’s full speed.', versions: ['v2'] },
    { target: 'computer', view: 'The computer', text: 'The computer at the other end of the current loop runs a tiny echo program: read a character, send it back. Its lamps show the last character’s eight units.' },
    { view: 'Inside: the typing unit', text: 'Inside: the selector magnet follows the line; a start unit trips the selector cams, which sample the eight units and set eight blocking levers; the codebars slide to the code; the typewheel turns (codebars 1–4) and lifts (5 and 7), and the hammer strikes. The distributor’s brush sends your keys out the same way in reverse.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
