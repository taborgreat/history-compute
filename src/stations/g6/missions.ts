/**
 * G6's mission (spec: "Two people edit the same letter. The lock stops one
 * overwriting the other; rebuild yesterday's version. The wall: locks make
 * people wait their turn."). Goals are read from state only: the s-file,
 * the p-file, what was printed, the message.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { G6Model } from './model';

/** The postscript ann adds today (the shared message for the mission). */
export const NOTE_MESSAGE = 'We can show you cc and the new shell too.';

type Ctx = MissionContext<G6Model>;

export const lockMission: MissionDef<G6Model> = {
  id: 'two-editors',
  brief:
    'Wednesday 1 June 1977, 9:00, on a PWB/UNIX machine. Ann (tty0) and Bob (tty1) are writing a letter together; its history is in /usr/proj/s.note. ' +
    'As Ann: get -e ../s.note checks it out and locks it; ed note, $a, type the postscript, a full stop, w, q. ' +
    'As Bob, try get -e ../s.note while she has it: SCCS refuses. When Ann has run delta ../s.note (with a comment), Bob gets his turn: get -e, change the day with ed (4s/thursday, june 9/friday, june 10/, w, q), delta. ' +
    'Then rebuild yesterday’s letter exactly: get -r1.2 -p ../s.note. (The buttons do each part for you.)',
  setup(thread) {
    thread.setPlaces({ you: 'the PWB/UNIX room, Bell Labs', friend: 'the visitor’s office' });
    thread.write(NOTE_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 9;
  },
  goals: [
    {
      text: 'Ann checks the letter out (get -e) and types the postscript into it',
      done: (c) => c.model.stats().annGotAt !== null && c.courier.allSent,
    },
    {
      text: 'Bob’s get -e is refused while Ann has the lock (ge17)',
      done: (c) => c.model.stats().bobRefusedAt !== null,
    },
    {
      text: 'Ann makes her delta; then Bob takes his turn and makes his',
      done: (c) => c.model.stats().annDeltaAt !== null && c.model.stats().bobDeltaAt !== null,
    },
    {
      text: 'Rebuild yesterday’s version (1.2) exactly: get -r1.2 -p',
      done: (c) => c.model.stats().rebuilt.some((r) => r.sid === '1.2' && r.exact),
    },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const waited = s.bobWaited !== null ? formatDuration(s.bobWaited) : 'until Ann had finished';
      const deltas = c.model.sfile()?.deltas.length ?? 0;
      return (
        `The s-file now holds ${deltas} versions of the letter, woven together, and any of them comes back exactly. ` +
        `The lock did its job: Bob’s get -e was refused while Ann had the letter, so neither could overwrite the other’s change. ` +
        `But Bob waited ${waited} for his turn, doing nothing to the letter. With a whole team on one program, people queued for the files they needed: locks make people wait their turn.`
      );
    },
  },
  next: 'z',
};

export const missions = [lockMission];
