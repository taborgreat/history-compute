/**
 * G4 · Multics (MIT, Bell Labs and General Electric, 1965–1969): the computer
 * utility. The part to feel: one tree of directories with path names like
 * >udd>Alpha>Adams>notes, an access control list on every directory and
 * segment, and walking a path by being allowed to search each directory on
 * the way. Two Model 33s (the terminal system) on the time-sharing supervisor
 * born at G3 (src/systems/timeshare).
 *
 *   model.ts    the GE-645, two terminals, the tree; the message; the Paper rows
 *   fs.ts       the file system: entries, access control lists, path walking
 *   multics.ts  the commands (login, list, print, edm, set_acl, list_acl …)
 *   escapes.ts  Multics at a capitals-only Model 33: \ before a capital; # erase, @ kill
 *   view.ts     the bench: the terminals, the 645 as a scale model, the tree board
 *   code.ts     the Code lens: the tree with every access list, the users, the conventions
 */
import { defineStation } from '../../contracts/station';
import { mountG4Code } from './code';
import { missions } from './missions';
import { createG4, type G4Model } from './model';
import { THEN } from './then';
import { buildG4View } from './view';

export default defineStation<G4Model>({
  id: 'g4',
  model: createG4,
  view: buildG4View,
  code: { kind: 'configuration', mount: mountG4Code },
  missions,
  tour: [
    { target: 'tree board', view: 'The tree', text: 'One tree of directories for everyone, from the root > down: >udd (user_dir_dir) holds the projects, >udd>Alpha holds its people, >udd>Alpha>Adams is yours. Every directory and segment carries an access control list.' },
    { target: 'tty1', view: 'Your terminal', text: 'Your Model 33. Multics keeps small letters and capitals apart, and the Model 33 prints only capitals: letters you type are read as small letters, and a backslash makes the next one a capital. LOGIN \\ADAMS \\ALPHA is "login Adams Alpha". # erases a character, @ the whole line.' },
    { target: 'computer', view: 'The computer', text: 'The GE-645, as a scale model: processors, memory in segments and pages, the input-output controller, the drum and disk. A segment is both a file in the tree and memory a program can address.' },
    { view: 'Inside: walking a path', text: 'Inside, the tree board shows each access list and lights the path last walked: every directory searched (it needs e), and the entry at the end (r to print, w to change). A red step is where the walk was refused.' },
  ],
  speeds: { presets: [0.25, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
