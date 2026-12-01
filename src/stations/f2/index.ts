/**
 * F2 · The assembler: v1 EDSAC's initial orders (1949), on E1's EDSAC; v2 a
 * two-pass assembler in the style of DEC's PAL III (1965) for F1's PDP-8,
 * its passes going through the Teletype's reader, punch and printer, its
 * binary loaded with the RIM loader toggled in by hand.
 *
 *   model.ts           picks the version
 *   edsac-station.ts   v1: the coding sheet, the punched tape, Initial Orders 1 storing each order
 *   pal-station.ts     v2: the source, PAL's passes, the listing, the symbol table, the PDP-8
 *   view*.ts, code.ts, missions.ts, then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountF2Code } from './code';
import { missions } from './missions';
import { createF2, type F2Model } from './model';
import { THEN } from './then';
import { buildF2View } from './view';

export default defineStation<F2Model>({
  id: 'f2',
  model: createF2,
  view: buildF2View,
  code: { kind: 'program', mount: (el, ctx, model) => mountF2Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['edsac-reader', 'initial-orders'] },
    v2: { glow: ['pdp-8 console', 'listing'] },
  },
  tour: [
    { target: 'coding sheet', view: 'The coding sheet', text: 'EDSAC’s programs were written as orders: a letter for the operation, a decimal address, S or L. A 40 S means “add the short number in location 40”. Nobody wrote binary.', versions: ['v1'] },
    { target: 'initial-orders', view: 'The reader and the uniselectors', text: 'Initial Orders 1, wired on uniselectors: the starting button copies them into the store, and they read the tape, turning each letter into five binary digits and each decimal address into binary as its digits arrive.', versions: ['v1'] },
    { target: 'store sheet', view: 'The store, filling', text: 'The store from 31: each order lands in binary, the function’s five digits, a spare, ten address digits and the length. The Paper lens has a row for each.', versions: ['v1'] },
    { target: 'listing', view: 'The source and the listing', text: 'The programmer’s desk: the source in PAL on the left (names and labels), the listing on the right (each line beside its address and octal code), and the symbol table. Programmers read listings with a pen to find bugs.', versions: ['v2'] },
    { target: 'teletype', view: 'The Teletype’s paper', text: 'On a PDP-8 with only its Teletype, assembling took real time: the source tape went through the reader twice at ten characters a second, the binary was punched, and the listing typed, all at the Teletype’s pace.', versions: ['v2'] },
    { target: 'pdp-8 console', view: 'The console', text: 'F1’s PDP-8: the binary tape goes back in through the reader under the RIM loader toggled in by hand, and the program runs.', versions: ['v2'] },
    { text: 'The Code lens has the source (assembled as you type, with every error marked on its line), the listing and the symbol table. The Paper lens has a row for every line of pass 1 and pass 2.' },
  ],
  speeds: { presets: [0.000001, 0.0001, 0.01, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
