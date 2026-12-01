/**
 * G2 · TX-0, the PDP-1 and the first interactive programs (1956–1962). The
 * PDP-1 modelled instruction by instruction on the stored-program framework
 * (src/systems/cpu/machines/pdp1.ts), its Type 30 display (the crt part's
 * points mode), its console typewriter (the keyboard part) and two control
 * boxes. A side station: you type the message and it is on the scope at once.
 *
 *   model.ts      the machine, the typewriter, the boxes, frame and orbit statistics
 *   programs.ts   the typewriter and orbit programs (PDP-1 assembly, the bench's own)
 *   font.ts       the typewriter program's 5 × 7 dots and the FIO-DEC/concise code
 *   typewriter.ts the console typewriter's layout for the keyboard part
 *   view.ts       the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 *
 * Spacewar! is told in the Then lens as history; the bench does not play it.
 */
import { defineStation } from '../../contracts/station';
import { mountG2Code } from './code';
import { missions } from './missions';
import { createG2, type G2Model } from './model';
import { THEN } from './then';
import { buildG2View } from './view';

export default defineStation<G2Model>({
  id: 'g2',
  sideStation: true,
  model: createG2,
  view: buildG2View,
  code: { kind: 'program', mount: (el, ctx, model) => mountG2Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'type30', view: 'The scope', text: 'The Type 30 precision display: a 16-inch tube that plots one point at a time, 20,000 a second, anywhere on a 1,024 × 1,024 grid. Nothing stays on it unless the program draws it again.' },
    { target: 'typewriter', view: 'The typewriter', text: 'The console typewriter. Type on your own keyboard: each key sends its six-bit code, interrupts the program, and the letter is on the scope within a frame.' },
    { target: 'console', view: 'The console', text: 'The PDP-1’s console: lamps for the program counter, the accumulator and the in-out register. Slow the clock right down to watch the points go up one at a time.' },
    { target: 'control-box-1', view: 'The control boxes', text: 'Control boxes, like the pair Alan Kotok and Bob Saunders built in 1962: a switch to turn, a lever to thrust, a button. Read in the orbit tape (Code lens or the panel) and fly: arrow keys turn and thrust, Enter is the button.' },
    { text: 'The Code lens has both programs in the PDP-1’s own instructions, the line the machine is on, and its registers; change a program and read it in again.' },
  ],
  // at a fast clock the PDP-1 runs ahead between events (model.setFast), so 10× costs a few events a frame
  speeds: { presets: [0.0001, 0.001, 0.01, 0.1, 1, 10], initial: 1 },
  then: THEN,
});
