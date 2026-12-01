/**
 * M8 · Pascal's and Leibniz's calculators, and binary (1642–1703).
 *
 *   v1 the Pascaline (1642): eight wheels and Pascal's falling carry (parts/gear, sautoir)
 *   v2 + Leibniz's stepped reckoner: stepped drums, a crank, a shifting carriage (parts/gear, stepped drum)
 *   v3 + binary arithmetic (1703): the same sums on paper with only 0 and 1
 *
 *   model.ts      the bench: the machines, the letter post (post.ts), the adapter
 *   pascaline.ts  reckoner.ts  binary.ts   the three machines, headless
 *   view*.ts      the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountM8Code } from './code';
import { createM8, type M8Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildM8View } from './view';

export default defineStation<M8Model>({
  id: 'm8',
  model: createM8,
  view: buildM8View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountM8Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['pascaline'] },
    v2: { glow: ['reckoner'] },
    v3: { glow: ['binary'] },
  },
  tour: [
    { target: 'pascaline', view: 'The Pascaline', text: "The Pascaline: eight spoked wheels. Put the stylus at a number on a wheel's rim and turn it to the stop, like a telephone dial; the sum shows in the windows behind." },
    { target: 'bar', view: 'Wheels and windows', text: 'Two rows of windows: the sums in front, their complements behind. A sliding bar covers one row; to subtract you work in the complement row, because the wheels only turn one way.' },
    { target: 'pascaline-wheels', view: 'Inside: the sautoirs', text: "Open it up (Inside): between each pair of wheels a weighted lever, the sautoir, rises as a wheel turns from 4 to 9 and falls at 9 to 0, kicking the next wheel on. Watch a carry run through every wheel when you press Zero." },
    { target: 'reckoner', view: 'The reckoner', versions: ['v2', 'v3'], text: "Leibniz's stepped reckoner: set a number on the eight dials of the movable carriage, put the pin in the multiplier dial, and turn the crank until the pin meets the stop. Shift the carriage a place and do the next digit." },
    { target: 'binary', view: 'The binary sheet', versions: ['v3'], text: "Leibniz's binary (1703): every number written with 0 and 1, by halving. Adding follows the same carry rule as decimal: 1 + 1 makes 10, write 0 and carry 1; he marked each carry with a dot." },
    { target: 'letters', view: 'The letter', text: 'Gears calculate, but a person still writes the answer in ink, and a boy carries it across town. The map shows his walk.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 3600, 86400], initial: 1 },
  then: THEN,
});
