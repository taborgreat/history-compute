/**
 * M4 · Computus and the water clock (from the 700s). Bede works out Easter by
 * the rules of the computus on a counting board; a letter goes by messenger;
 * the water clock keeps the night's hours and wakes the house for the night
 * office, its hours drifting as the pot empties.
 */
import { defineStation } from '../../contracts/station';
import { mountM4Code } from './code';
import { missions } from './missions';
import { createM4, type M4Model } from './model';
import { THEN } from './then';
import { buildM4View } from './view';

export default defineStation<M4Model>({
  id: 'm4',
  model: createM4,
  view: buildM4View,
  code: { kind: 'configuration', mount: mountM4Code },
  missions,
  tour: [
    { target: 'easter-table', text: 'The Easter table: for each year of the 19-year cycle, the epact, the concurrent, the fourteenth moon and Easter Sunday.' },
    { target: 'computist', text: 'Bede, the computist, works Easter out by the rules, setting each number out on the counting board.' },
    { target: 'counting-board', text: 'The counting board: counters on the lines are ones, tens, hundreds; a counter in a space is five of the line below.' },
    { target: 'water-clock', text: 'The water clock: filled at sunset, it empties through a small hole. Its marks are even, but the water falls fastest when the pot is full.' },
    { target: 'bell', text: 'The alarm: a float on the water lets a weight fall on the bell when the level reaches the mark it is set at.' },
  ],
  speeds: { presets: [1, 10, 60, 600, 3600, 86400], initial: 60 },
  then: THEN,
});
