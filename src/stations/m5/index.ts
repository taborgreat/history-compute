/**
 * M5 · The abacus and written arithmetic (ancient times to 1202). v1 the
 * counting board: a merchant totals his accounts in counters on the lines.
 * v2 place-value arithmetic on paper: the same entries added again in writing,
 * column by column, carry by carry, beside the board.
 */
import { defineStation } from '../../contracts/station';
import { mountM5Code } from './code';
import { missions } from './missions';
import { createM5, type M5Model } from './model';
import { THEN } from './then';
import { buildM5View } from './view';

export default defineStation<M5Model>({
  id: 'm5',
  model: createM5,
  view: buildM5View,
  code: { kind: 'configuration', mount: mountM5Code },
  missions,
  versions: {
    v1: { glow: ['counting-board'] },
    v2: { glow: ['written-page', 'clerk'] },
  },
  tour: [
    { target: 'account-book', text: 'The merchant’s account book: twenty entries, in Roman numerals (v1) or in the new figures (v2).' },
    { target: 'counting-board', text: 'The counting board: a counter on a line is one of that place; in the space above, five. Five on a line make one in the space; two in a space carry one to the next line.' },
    { target: 'written-page', versions: ['v2'], text: 'The page: the same entries added in writing, units first, each column’s units written under it and its tens carried to the next.' },
    { text: 'Click a line on the board to put a counter down, a counter to take it up; the Code lens sets the entries and the board.' },
  ],
  speeds: { presets: [0.5, 1, 4, 10, 60, 3600, 86400], initial: 4 },
  then: THEN,
});
