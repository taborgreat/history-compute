/**
 * D1b · Turing's machine (1936). A long paper tape, a rule table, and a clerk
 * who works it by hand: binary increment, copying the message, a busy beaver,
 * and a universal machine that runs another machine's table from its tape.
 *
 *   tm.ts        the machine: rule tables (five-column text), tape, head, state
 *   clerk.ts     the person who works it, on the sim clock
 *   utm.ts       the universal machine's table, and writing a machine onto its tape
 *   examples.ts  the tables on the bench
 *   message.ts   the message on the tape in ITA2, and reading the copy back
 *   model.ts     the bench, headless; view.ts the 3D bench; code.ts the Code lens
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD1b, type D1bModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD1bView } from './view';

export default defineStation<D1bModel>({
  id: 'd1b',
  model: createD1b,
  view: buildD1bView,
  code: { kind: 'program', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'tape', view: 'The tape', text: 'The tape: paper divided into squares, as long as it needs to be. Each square holds one symbol or is blank.' },
    { target: 'scanned', view: 'The tape', text: 'The scanned square: the clerk looks at one square at a time.' },
    { target: 'state-card', view: 'The tape', text: 'His state of mind, Turing’s m-configuration: which part of the work he is in.' },
    { target: 'rule-card', view: 'The table', text: 'The rule table: for his state and the symbol he sees, what to write, which way to move, and the next state. The highlighted line is the one he is following.' },
    { target: 'clerk', text: 'The clerk: Turing’s computer was a person, reading, writing and moving one square at a time. Run him from the panel, or step one square at a time.' },
    { target: 'sheet', view: 'The sheet', text: 'His sheet: one line for every step. The Paper lens is the same sheet; try desk-checking it.' },
    { text: 'The Code lens holds the table: edit it, or pick another, such as the universal machine, which runs the increment machine from its own tape.' },
  ],
  speeds: { presets: [0.25, 1, 10, 60, 600, 3600, 86400], initial: 1 },
  then: THEN,
});
