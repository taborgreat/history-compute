/**
 * M6 · The printing press (about 1450). A notice set in type letter by letter,
 * backwards, in a composing stick; locked up in a forme; inked and printed in
 * two pulls a sheet on the hand press, a hundred identical copies; carried to
 * every house by the shop's boys.
 */
import { defineStation } from '../../contracts/station';
import { mountM6Code } from './code';
import { missions } from './missions';
import { createM6, type M6Model } from './model';
import { THEN } from './then';
import { buildM6View } from './view';

export default defineStation<M6Model>({
  id: 'm6',
  model: createM6,
  view: buildM6View,
  code: { kind: 'configuration', mount: mountM6Code },
  missions,
  tour: [
    { target: 'type-case', text: 'The type case: a box for every letter. The compositor picks the sorts out one by one.' },
    { target: 'composing-stick', text: 'The composing stick: the sorts stand in it backwards, so they print the right way round. Each line is justified to the measure.' },
    { target: 'forme', text: 'The forme: the lines locked up tight in an iron chase, ready for the press.' },
    { target: 'printing-press', text: 'The press: the beater inks the type with two ink balls; the puller lays a sheet and pulls the bar twice, once for each half.' },
    { target: 'printed-copies', text: 'The copies: every one from the same forme, so every one reads the same.' },
  ],
  speeds: { presets: [1, 10, 60, 600, 3600, 86400], initial: 10 },
  then: THEN,
});
