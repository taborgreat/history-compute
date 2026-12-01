/**
 * G5 · Unix (Bell Labs, 1969–1979): a small time-sharing system with
 * teletypes as its terminals, where everything is a file and small programs
 * join with pipes. It births the Unix system in src/systems/unix (used by
 * G6, H7, H9, I5 and Z), on the time-sharing interfaces of G3
 * (src/systems/timeshare), with the Model 33s of A7 (src/systems/terminal).
 *
 *   model.ts     the PDP-11 running Unix, four Model 33s, the people at them; the message; Paper and Wire
 *   board.ts     the Inside board: processes, file descriptors as wires, pipes as buffers, the scheduler
 *   view.ts      the bench: the Model 33s, the PDP-11 and its disks (systems/unix/view), the board
 *   code.ts      the Code lens: a C program, cc, and the machine's configuration
 *   missions.ts  mail a friend, then leave a script that answers while you sleep (v7)
 *   then.ts      the history, every simplification, the sources
 */
import { defineStation } from '../../contracts/station';
import { mountG5Code } from './code';
import { missions } from './missions';
import { createG5, type G5Model } from './model';
import { THEN } from './then';
import { buildG5View } from './view';

export default defineStation<G5Model>({
  id: 'g5',
  model: createG5,
  view: buildG5View,
  code: { kind: (v) => (v === 'v1' ? 'configuration' : 'program'), mount: mountG5Code },
  missions,
  versions: {
    v1: { glow: ['front panel', 'fixed-head disk'] },
    v3: { glow: ['front panel'] },
    v4: { glow: ['front panel', 'processor'] },
    v6: { glow: ['processor'] },
    v7: { glow: ['front panel', 'disk drive'] },
  },
  tour: [
    { target: 'tty0', view: 'Your terminal', text: 'Your Teletype Model 33, one of four on one PDP-11. Log in as pat (just type it and press RETURN), then try who, ls -l, date. The commands are short because every letter cost paper and a tenth of a second.' },
    { target: 'pdp-11', view: 'The PDP-11', text: 'The PDP-11 running Unix: the processor with its front panel at the top, its disks below. The lamps flicker while a process runs and hold still while every process waits for its terminal.' },
    { view: 'The terminal room', text: 'Four people at four terminals, one processor. Each line is a file in /dev (tty0…): writing to /dev/tty1 prints on the second Model 33.' },
    { view: 'Inside: processes and pipes', text: 'Inside: every process as a box under its terminal, its open files as wires from numbered ports (0 input, 1 output, 2 errors). Type a pipe, who ^ wc, and watch the shell fork two copies of itself, each become a command, and a pipe join them. Below: who has the processor, who is ready, who is in core.' },
  ],
  speeds: { presets: [0.25, 1, 4, 20, 60, 600], initial: 1 },
  then: THEN,
});
