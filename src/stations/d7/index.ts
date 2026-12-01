/**
 * D7 · ENIAC (1945). Four accumulators of ring counters (ten flip-flops a
 * digit, the flip-flop part), the cycling unit's 100 kHz pulses, the constant
 * transmitter, the master programmer, the initiating unit and the printer,
 * joined by cables (the plugboard part): the program is the wiring.
 *
 *   ring.ts      a decade's ring of ten flip-flops and its decade flip-flop; the PM counter
 *   eniac.ts     the units and the addition time: 10P, 9P, 1′P, carries, CPP
 *   layout.ts    the terminals (the cable board) and the switches
 *   setups.ts    the set-up sheets (squares; the shell's climb) and the programmers' jobs
 *   teletype.ts  the question's way in from Aberdeen
 *   model.ts     the bench, the clocks, the message; view.ts the 3D; code.ts the set-up sheet
 */
import { defineStation } from '../../contracts/station';
import { mountD7Code } from './code';
import { createD7, type D7Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD7View } from './view';

export default defineStation<D7Model>({
  id: 'd7',
  model: createD7,
  view: buildD7View,
  code: { kind: 'program', mount: (el, ctx, model) => mountD7Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'accumulators', view: 'The accumulators', text: 'Four of ENIAC’s twenty accumulators. Each digit is a ring of ten flip-flops with a neon each: the lit one is the digit. A number arrives as pulses, one per unit, and each pulse moves a ring on one place.' },
    { target: 'cable-board', view: 'The cables', text: 'The program is the wiring: a cable from a unit’s program output to another’s input says “then do this”, and a digit cable takes a number from one accumulator to another. Drag hub to hub to change the set-up sheet; the six programmers then plug it in.' },
    { target: 'master-programmer', view: 'The master programmer', text: 'The master programmer’s stepper makes the loop: each pulse in goes out of its present stage and is counted; after the stage’s count it moves to the next stage.' },
    { target: 'initiating-unit', view: 'The initiating unit', text: 'Press the initiating pulse (or I) and the program runs: 200 µs an addition time. The punch turns out a card for each line of the table.' },
    { target: 'opened-decade', view: 'Inside a decade', text: 'Inside: one decade opened, its ten flip-flops in a ring. Watch at 1/100,000×: each pulse turns the lit stage off, and its change turns the next one on.' },
    { view: 'Overview', text: 'The Code lens is the set-up sheet: cables, switches and the clocks. The Then lens says why the wiring had to go.' },
  ],
  speeds: { presets: [0.00001, 0.001, 0.1, 1, 60, 600, 3600], initial: 1 },
  then: THEN,
});
