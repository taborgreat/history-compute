/**
 * G3 · CTSS, the Compatible Time-Sharing System (MIT, 1961–1965): where the
 * message line (the teletype) meets the calculation line (the shared
 * computer). It births the time-sharing supervisor in src/systems/timeshare
 * (reused by G5's Unix and Z, the 1986 lab) and reuses the Model 33 from the
 * terminal system (src/systems/terminal), four of them, one per user.
 *
 *   model.ts     four Model 33s, the supervisor, CTSS's command level; the message; the Paper rows
 *   ctss.ts      the accounts, their files, and the commands (1961 and 1965 forms)
 *   programs.ts  the users' own MAD programs, with their cost on the 709 and the 7094
 *   board.ts     the scheduler board (Inside): time slices, queues, core, the last swap
 *   desk.ts      keeps the shared message in step with what is typed and printed
 *   view.ts      the bench: four terminals, the 7094 as a scale model, the scheduler board (Inside)
 *   code.ts      the Code lens: the scheduler's settings, the load, the users' programs
 */
import { defineStation } from '../../contracts/station';
import { mountG3Code } from './code';
import { missions } from './missions';
import { createG3, type G3Model } from './model';
import { THEN } from './then';
import { buildG3View } from './view';

export default defineStation<G3Model>({
  id: 'g3',
  model: createG3,
  view: buildG3View,
  code: { kind: 'configuration', mount: mountG3Code },
  missions,
  versions: {
    v2: { glow: ['tty4', 'drum', 'disk', 'channel'] },
  },
  tour: [
    { target: 'tty1', view: 'Your terminal', text: 'Your Model 33, one of four on one computer. Type a command and press RETURN: LOGIN T0204 ADAMS (then your password, ROSE), LISTF, LOADGO PRIMES, LOGOUT. In 1961 it was LOGIN T0204 2962, LOAD PRIMES, START.' },
    { target: 'computer', view: 'The computer', text: 'The shared machine, as a scale model: an IBM 709 in 1961, a 7094 from 1963, with the drum and the disk that programs are swapped to. It runs one program at a time; a clock interrupts it every 200 ms, and the supervisor decides who runs next.' },
    { view: 'The four terminals', text: 'Four people, four terminals, one processor. Each sees only their own work, as if the computer were theirs, because the supervisor switches between them many times a second and saves each one’s state while the others run.' },
    { view: 'Inside: the scheduler', text: 'Inside, the board shows the processor’s time as coloured bars, one row per user: who ran, for how long, and the hatched stretches spent swapping programs between core and the drum while the processor waits. On the right: the queues, what is in core (the onion skin), and whose state was saved and restored in the last swap.' },
  ],
  speeds: { presets: [0.25, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
