/**
 * E1 · The stored program: the Manchester Baby (1948), EDSAC (1949) and the
 * Ferranti Mark 1 (1951), each on the stored-program framework in
 * src/systems/cpu (and its machines/ folder).
 *
 *   model.ts            picks the machine for the version
 *   baby-station.ts     v1: the Baby, its panel, its operator, the message as numbers
 *   edsac-station.ts    v2: EDSAC, Initial Orders 1, the tape reader and teleprinter
 *   ferranti-station.ts v3: the Ferranti Mark 1, its tubes, drum and hooter
 *   view*.ts            the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountE1Code } from './code';
import { createE1, type E1Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildE1View } from './view';

export default defineStation<E1Model>({
  id: 'e1',
  model: createE1,
  view: buildE1View,
  code: { kind: 'program', mount: (el, ctx, model) => mountE1Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['baby-monitor', 'baby-panel'] },
    v2: { glow: ['edsac-tanks', 'edsac-reader', 'edsac-teleprinter'] },
    v3: { glow: ['mk1-monitor', 'mk1-drum', 'mk1-hooter'] },
  },
  tour: [
    { target: 'baby-monitor', view: 'The monitor tube', text: 'The monitor tube shows the store: 32 lines of 32 digits, a dot for 0 and a dash for 1, the least significant digit on the left. The line the machine is using shines brighter.', versions: ['v1'] },
    { target: 'baby-panel', view: 'The switches', text: 'The panel: the typewriter buttons write a 1 into the line set on the five line switches (Man). KLC clears that line; KSC the whole store; KCC control and accumulator. CS runs or stops it; KC obeys one instruction.', versions: ['v1'] },
    { target: 'baby-racks', text: 'Behind, a scale model of the Baby’s seven racks of valves: the store tube, the accumulator tube and the control tube, each with its amplifiers.', versions: ['v1'] },
    { target: 'edsac-tanks', view: 'The mercury tanks', text: 'EDSAC’s store: tubes of mercury, five feet long, each holding 32 words as pulses of sound going round and round.', versions: ['v2'] },
    { target: 'edsac-reader', view: 'Tape and teleprinter', text: 'The tape reader: press Start and the Initial Orders, wired into the machine, read the program from the tape into the store and run it. The teleprinter prints the results.', versions: ['v2'] },
    { target: 'mk1-monitor', view: 'The console', text: 'The Ferranti Mark 1’s console: a monitor tube shows one page of the store, 64 lines of 20 digits, in two columns.', versions: ['v3'] },
    { target: 'mk1-drum', text: 'The drum: pages are copied between it and the tubes, one revolution (about 30 ms) at a time.', versions: ['v3'] },
    { text: 'The program, the switches and the machines’ programs are in the Code lens; the Paper lens has one row per instruction.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1, 10, 100, 1000, 10000], initial: 1 },
  then: THEN,
});
