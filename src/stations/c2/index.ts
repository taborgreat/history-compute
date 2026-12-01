/**
 * C2 · Babbage's engines and Lovelace's program (1820s–1843).
 *
 *   v1 Difference Engine No. 1: the 1832 demonstration piece (3 columns of 6 figures)
 *   v2 Difference Engine No. 2: designed 1847–49, built by the Science Museum in 1991 (8 columns of 31; prints)
 *   v3 the Analytical Engine: store, mill and punched cards, running Lovelace's Note G (1843)
 *
 *   diff.ts        the method of differences on paper: values, differences, the offset setup
 *   engine.ts      the Difference Engine: columns of the gear part's DigitWheels ('warned' carriage), four turns a result
 *   noteg.ts       Lovelace's table exactly as printed, and how the Bench runs it
 *   analytical.ts  the Analytical Engine at diagram level: store, mill, card chains (the punched-card part)
 *   post.ts        letters by mail coach and railway; model.ts the bench; view*.ts; code.ts; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountC2Code } from './code';
import { missions } from './missions';
import { createC2, type C2Model } from './model';
import { THEN } from './then';
import { buildC2View } from './view';

export default defineStation<C2Model>({
  id: 'c2',
  model: createC2,
  view: buildC2View,
  code: { kind: 'program', mount: (el, ctx, model) => mountC2Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['de1'] },
    v2: { glow: ['de2', 'printer'] },
    v3: { glow: ['analytical-engine'] },
  },
  tour: [
    { target: 'de1', view: 'The engine', versions: ['v1', 'v3'], text: 'The 1832 demonstration piece of Difference Engine No. 1: three columns of figure wheels. The left column is the table; the next holds its first difference, the right one its second.' },
    { target: 'de2', view: 'The engine', versions: ['v2'], text: 'Difference Engine No. 2: eight columns of 31 figure wheels, the table and seven differences, worked by the crank at the right; the printer at the left.' },
    { target: 'crank', view: 'The crank', versions: ['v1', 'v2'], text: 'Turn the crank (or hold the space bar): four turns make one result. Turn 1 adds each odd difference into its neighbour, turn 2 carries, turn 3 adds the even differences and sends the table to the printer, turn 4 carries.' },
    { target: 'carriage', view: 'Inside: the carriage', versions: ['v1', 'v2'], text: 'Open it up (Inside): a wheel passing from 9 to 0 trips a warning; in the next turn the carry arms, set in a helix, sweep up the column and carry wherever a warning is set. A run of nines is carried in one sweep.' },
    { target: 'analytical-engine', view: 'The Analytical Engine', versions: ['v3'], text: 'The Analytical Engine, as a diagram: the store of columns (left), the mill (right), and two prisms reading chains of punched cards, the operation cards and the variable cards.' },
    { target: 'note-g', view: 'Note G', versions: ['v3'], text: 'Lovelace’s table (1843), the Code lens: step through it, operation by operation, until B7 comes out on V24.' },
    { target: 'letters', view: 'The letter', text: 'The engine can’t send: a letter asks for a table, and a person sends the answer by post.' },
  ],
  speeds: { presets: [0.25, 1, 4, 20, 120, 3600], initial: 1 },
  then: THEN,
});
