/**
 * J3 · The Altair 8800 (1975): an Intel 8080 kit computer with a front panel
 * of switches and lights (the front-panel part, born at F1), an 88-SIO serial
 * board to a Teletype Model 33 ASR, and a paper tape of BENCH BASIC (the
 * bench's own tiny BASIC), read in by a bootstrap loader toggled in by hand.
 *
 *   altair.ts    the machine: the 8080 on the bus, the panel's switches and lights, the 88-SIO
 *   operator.ts  a person at the panel and the Teletype
 *   programs.ts  the light show, HELLO, the bootstrap loader, the BASIC tape
 *   basic.ts     BENCH BASIC, in 8080 assembly
 *   model.ts     the station: the message, the lights watched, Wire and Paper
 */
import { defineStation } from '../../contracts/station';
import { mountJ3Code } from './code';
import { missions } from './missions';
import { createJ3, type J3Model } from './model';
import { THEN } from './then';
import { buildJ3View } from './view';

export default defineStation<J3Model>({
  id: 'j3',
  model: createJ3,
  view: buildJ3View,
  code: { kind: 'program', mount: (el, ctx, model) => mountJ3Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'altair', view: 'The Altair and its Teletype', text: 'The MITS Altair 8800: an Intel 8080 in a box with a front panel. No keyboard, no screen: switches to put bytes in, lights to see them.' },
    { target: 'address lights', view: 'The front panel', text: 'The lights: the sixteen address lines (A15–A0), the eight data lines (D7–D0), and the status the 8080 puts out at every machine cycle: MEMR, INP, M1, OUT, HLTA, STACK, WO, INT, with INTE, PROT, WAIT and HLDA. Stopped, they show one address and the byte there; running, each glows as often as its line is high.' },
    { target: 'address switches', view: 'The switches', text: 'Sixteen switches set an address (EXAMINE goes there) or, on the right eight, a byte (DEPOSIT puts it in; DEPOSIT NEXT steps on and puts the next). Up is 1. The left eight are also the sense switches a program reads with IN 377 (octal).' },
    { target: 'control switches', view: 'The switches', text: 'STOP/RUN, SINGLE STEP, EXAMINE/EXAMINE NEXT, DEPOSIT/DEPOSIT NEXT, RESET/CLR, PROTECT/UNPROTECT: each springs back. Push up for the upper name, down for the lower.' },
    { target: 'teletype', view: 'The tape reader', text: 'The Teletype on the 88-SIO: BASIC came on paper tape, read at ten characters a second after a bootstrap loader had been toggled in by hand.' },
    { text: 'The Code lens has each program’s bytes in octal for toggling in, the loader, and BENCH BASIC’s source. The Paper lens writes every switch action and, when the clock runs slowly, every instruction.' },
  ],
  speeds: { presets: [0.000001, 0.00001, 0.001, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
