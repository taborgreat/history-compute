/**
 * A4 · Baudot's code (France, 1874): the five-unit code, the five-key keyboard
 * played in chords, and the synchronous multiplex that let four clerks share
 * one wire, Paris to Bordeaux. See model.ts.
 */
import { defineStation } from '../../contracts/station';
import { mountBaudotCode } from './code';
import { missions } from './missions';
import { createBaudot, type BaudotModel } from './model';
import { THEN } from './then';
import { buildBaudotView } from './view';

export default defineStation<BaudotModel>({
  id: 'a4',
  model: createBaudot,
  view: buildBaudotView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountBaudotCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'your-keyboard', view: 'Your keyboard', text: 'Your keyboard: five keys, two for the left hand (V, IV) and three for the right (I, II, III). Every letter is a chord of them: five units, each a key down (+) or at rest (−). D F J K L on your keyboard play them.' },
    { target: 'code-card', view: 'Your keyboard', text: 'The code card: Baudot’s table, with the chord for every letter and figure. The two blanks switch the printer between letters and figures.' },
    { target: 'paris-distributor', view: 'Paris distributor', text: 'The Paris distributor: a brush turning three times a second over 24 contacts. It gives the line to each clerk’s five keys in turn, then sends the correcting current.' },
    { target: 'relay', view: 'Bordeaux relay', text: 'At Bordeaux a polarized relay follows the line: a positive current throws its tongue to marking, a negative one to spacing.' },
    { target: 'bordeaux-distributor', view: 'Bordeaux distributor', text: 'The Bordeaux distributor turns in step and hands each unit to the right magnet. It is set a little fast; the correcting current, through the paper-vaned corrector, holds it back.' },
    { target: 'printer-1', view: 'The printers', text: 'Four printers, one for each clerk. When five units are in, the printer types the letter on its strip.' },
  ],
  speeds: { presets: [0.02, 0.1, 0.25, 1, 4, 20], initial: 1 },
  then: THEN,
});
