/**
 * J2 · The UV-erasable EPROM (1971): Intel's 1702A, burned in a PROM
 * programmer by the data sheet's scheme, erased under a UV lamp, and run in an
 * 8008 board whose start-up banner it holds, printed on a Teletype Model 33.
 *
 *   eprom.ts       the 1702A: 2048 FAMOS cells, charge pulse by pulse, UV dose
 *   programmer.ts  the PROM programmer: 32 loops × 256 words × 3 ms at −48 V
 *   eraser.ts      the UV eraser: 2537 Å lamps, the dose, the timer
 *   board.ts       the 8008 board and its banner program (it times the Teletype's bits itself)
 *   engineer.ts    the person who carries the chip between them
 *   model.ts       all of it, and the message as the banner
 *   view.ts        the bench in 3D; view-cells.ts the cell view
 *   code.ts        the Code lens: the chip's bytes, the program, the banner, the lamp
 */
import { defineStation } from '../../contracts/station';
import { mountJ2Code } from './code';
import { missions } from './missions';
import { createJ2, type J2Model } from './model';
import { THEN } from './then';
import { buildJ2View } from './view';

export default defineStation<J2Model>({
  id: 'j2',
  model: createJ2,
  view: buildJ2View,
  code: { kind: 'program', mount: (el, ctx, model) => mountJ2Code(el, ctx, model) },
  missions,
  tour: [
    { target: '1702a', view: 'The chip', text: 'The 1702A: 2048 bits as 256 words of 8, in a 24-pin package with a quartz window over the die. Each bit is a transistor with a floating gate: charge on it makes the bit read 1. Erased, every bit reads 0.' },
    { target: 'programmer', view: 'The programmer', text: 'The PROM programmer. Put the chip in its socket and press BURN: it pulses every word, 256 of them, 32 times over, each pulse 3 ms at −48 V, a word every 15 ms: about two minutes. Then it reads every word back.' },
    { target: 'uv eraser', view: 'The UV eraser', text: 'The UV eraser: a short-wave mercury lamp, 2537 Å, an inch above the drawer. The timer is set for Intel’s recommended dose, 6 W·s/cm²: 17.5 minutes under this lamp. Use the time bar to make the wait pass faster.' },
    { target: '8008 board', view: 'The board', text: 'The board: an 8008 and the PROM socket. At RESET the 8008 runs the program in the chip, which sends the banner to the Teletype one unit at a time, timing every bit itself.' },
    { target: 'cell view', view: 'Inside: the cells', text: 'Inside: the cells of one word, each a FAMOS transistor with electrons trapped on its floating gate, and the whole 2048-cell array. Watch the charge build pulse by pulse in the programmer, and drain away under the lamp.' },
    { text: 'The Code lens has the chip’s 256 bytes, the banner, the 8008 program and the lamp. The Paper lens writes one row per programming loop, per half minute under the lamp, and per instruction on the board.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 10, 60, 600], initial: 1 },
  then: THEN,
});
