/**
 * G6 · SCCS, the Source Code Control System (Rochkind, Bell Labs 1972; on
 * Unix with PWB/UNIX, 1977): every version of a file woven into one
 * history file, a lock while one person edits, any old version rebuilt.
 * It runs on the Unix system born at G5 (src/systems/unix: the sccs/
 * commands), with two Model 33s (A7).
 *
 *   model.ts     the PWB/UNIX machine, Ann's and Bob's Model 33s, the letter's s-file; the message; Paper and Wire
 *   board.ts     the s-file opened up: lines coloured by delta, the lock, the last rebuild
 *   view.ts      the bench: two terminals, the PDP-11, the board
 *   code.ts      the s-file as stored, the p-file, the format
 *   missions.ts  two people edit the same letter; rebuild yesterday's version
 *   then.ts      the history, every simplification, the sources
 */
import { defineStation } from '../../contracts/station';
import { mountG6Code } from './code';
import { missions } from './missions';
import { createG6, type G6Model } from './model';
import { THEN } from './then';
import { buildG6View } from './view';

export default defineStation<G6Model>({
  id: 'g6',
  model: createG6,
  view: buildG6View,
  code: { kind: 'configuration', mount: mountG6Code },
  missions,
  tour: [
    { target: 's-file', view: 'The s-file', text: 'The letter’s whole history in one file, /usr/proj/s.note: who changed it, when and why (the delta table), and every line any version ever had, woven together and coloured by the delta that put it there.' },
    { target: 'tty0', view: 'Ann’s paper', text: 'Ann’s Model 33. get -e ../s.note checks the letter out to edit and writes the lock, p.note; ed note changes her copy; delta ../s.note puts the change back as a new version.' },
    { target: 'tty1', view: 'Bob’s paper', text: 'Bob’s Model 33. While Ann has the letter, his get -e is refused with SCCS’s own words (ge17). When she has made her delta, it is his turn.' },
    { view: 'Two people, one letter', text: 'Any old version comes back exactly: get -r1.2 -p ../s.note prints yesterday’s letter, rebuilt in one pass over the s-file (the Paper lens walks it line by line).' },
  ],
  speeds: { presets: [0.25, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
