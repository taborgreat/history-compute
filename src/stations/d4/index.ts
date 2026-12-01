/**
 * D4 · Relay computers: Zuse's Z3 and the Harvard Mark I (1941, 1944), with
 * v1 the Z1 (1938, sliding plates), v2 the Z3 (relays), v3 the Harvard Mark I
 * (counter wheels). A small model of each runs the day's tally from its tape.
 *
 *   model.ts          the bench; zuse.ts Zuse's floating point
 *   machine-zuse.ts   the Z1 and Z3: memory, R1 and R2, the film reader, the sequencer
 *   machine-mark1.ts  the Mark I: counter wheels, the control tape, the typewriter
 *   store.ts          a word in relays (A2's relay) or in pins
 *   office.ts         the day sheet, the tally programs, the operator; sender.ts the teleprinter
 *   view.ts           the bench in 3D; code.ts the program and the tape
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD4, type D4Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD4View } from './view';

export default defineStation<D4Model>({
  id: 'd4',
  model: createD4,
  view: buildD4View,
  code: { kind: 'program', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['memory', 'plate-gate'] },
    v2: { glow: ['memory', 'registers'] },
    v3: { glow: ['mark-i'] },
  },
  tour: [
    { target: 'memory', text: 'The memory: eight words of the Z3’s sixty-four, each a row of 22 relays (on the Z1, 24 pins in a plate). A relay pulled in is a 1.', versions: ['v1', 'v2'] },
    { target: 'registers', text: 'R1 and R2, the arithmetic unit’s two registers. Every instruction moves a number: from the keyboard into R1, from memory into R2, R1 plus R2 back into R1, R1 out to memory.', versions: ['v1', 'v2'] },
    { target: 'reader', text: 'The program: one instruction a row of eight holes, punched in 35 mm film. The reader holds a row until the instruction is done, then steps on.', versions: ['v1', 'v2'] },
    { target: 'console', text: 'The keyboard and the lamps. At Lu the machine stops for the operator to key a number; at Ld it stops with the answer on the lamps.', versions: ['v1', 'v2'] },
    { target: 'plate-gate', text: 'One of the Z1’s switches, made of plates: press G and H to move the two control plates; on the next engagement the actor plate pushes the output plate across only if both pins let it: AND.', versions: ['v1'] },
    { target: 'mark-i', text: 'The Harvard Mark I, a scale model of its 15.5-metre front: counters of 24 wheels, the constant registers, the control tape, the typewriter. Every counter adds what is read into it.', versions: ['v3'] },
    { view: 'Overview', text: 'Run the tally (the HUD button): the program totals each city’s telegrams and the day’s. The Code lens shows the program and the tape, the line the machine is on lit.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 600], initial: 1 },
  then: THEN,
});
