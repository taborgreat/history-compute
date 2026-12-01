/**
 * F3 · Batch processing, punched cards and FORTRAN (1950s–1960s): an IBM 704
 * computing centre in 1960, with its keypunch, window, card reader, the 704
 * (machines/ibm704.ts), FORTRAN (machines/ibm704-fortran.ts), the output tape,
 * the 1401 and its 1403 line printer (the line-printer part, born here), and
 * the pigeonholes.
 *
 *   deck.ts      the mailing program on cards, the letter in FORMAT 4, the name cards
 *   keypunch.ts  the IBM 026, worked by a person
 *   center.ts    the computing centre: in-tray, operator, 704, tape, 1401, pigeonholes
 *   model.ts     the bench: your deck, your jobs, the message
 *   view.ts      the machine room in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountF3Code } from './code';
import { missions } from './missions';
import { createF3, type F3Model } from './model';
import { THEN } from './then';
import { buildF3View } from './view';

export default defineStation<F3Model>({
  id: 'f3',
  model: createF3,
  view: buildF3View,
  code: { kind: 'program', mount: (el, ctx, model) => mountF3Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'f3-keypunch', view: 'The keypunch', text: 'The keypunch (an IBM 026): one line of the program to a card, a column a keystroke. A wrong hole cannot be taken back; you punch the card again.' },
    { target: 'f3-window', view: 'The machine room', text: 'The window and the in-tray. Programmers did not touch the 704: you hand your deck in here, and the operator collects the tray every half hour.' },
    { target: 'f3-704', view: 'The 704', text: 'The IBM 704: core storage of 36-bit words, 12 µs a cycle. The operator loads each deck in the card reader; FORTRAN compiles it; the program runs; everything it prints goes onto the output tape.' },
    { target: 'line-printer', view: 'The 1403', text: 'On the hour the output tape is carried to the IBM 1401, which prints it on the 1403 at 600 lines a minute: a chain of type runs past 132 hammers.' },
    { target: 'f3-pigeonholes', text: 'The pigeonholes: your printout comes back here, folded around your deck, hours after you handed it in.' },
    { text: 'The Code lens has your deck card by card, the object program the compiler made, and the printout. The Paper lens follows the 704 order by order while your program runs.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 600, 3600], initial: 60 },
  then: THEN,
});
