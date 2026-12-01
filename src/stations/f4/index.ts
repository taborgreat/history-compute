/**
 * F4 · IBM System/360 and the byte (1964): a Model 30 and a Model 75 side by
 * side running the same mailing program (machines/s360*.ts), with the byte
 * (a carried part, born here) shown in a storage view.
 *
 *   model.ts   the two machines, their readers and printers, the message
 *   names.ts   the fifty name cards
 *   view.ts    the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountF4Code } from './code';
import { missions } from './missions';
import { createF4, type F4Model } from './model';
import { THEN } from './then';
import { buildF4View } from './view';

export default defineStation<F4Model>({
  id: 'f4',
  model: createF4,
  view: buildF4View,
  code: { kind: 'program', mount: (el, ctx, model) => mountF4Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'f4-m30', view: 'The Model 30', text: 'The Model 30: the small one of the family. Its data flow is one byte wide; every instruction is a little program of microinstructions in its read-only store, 0.75 µs each.' },
    { target: 'f4-m75', view: 'The Model 75', text: 'The Model 75: the large one, wired rather than microprogrammed, with storage eight bytes wide. The same instructions, the same results, in far fewer steps.' },
    { target: 'f4-storage', view: 'The bytes', text: 'Main storage is a row of bytes, each with its own address. A word is four of them in a row, on an address that is a multiple of four; a character is one byte, in EBCDIC.' },
    { text: 'Run the mailing program on each model (or both at once). The Code lens has the program as the assembler listed it, the storage as words of four addressed bytes, and the two models’ counts side by side.' },
  ],
  speeds: { presets: [0.0001, 0.001, 0.01, 0.1, 1, 10], initial: 1 },
  then: THEN,
});
