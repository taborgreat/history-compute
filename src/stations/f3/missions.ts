/**
 * F3's mission (spec: "Print letters to 50 people. One typo costs a whole
 * wait. The wall: the waiting is what pushed time-sharing."). The deck you are
 * given has one mispunched card, as decks often did. Goals are read from the
 * runs only; the wall shows this run's hours, minutes and dollars.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { RENT_PER_HOUR } from './center';
import { clock, countLetters, fmtH, type F3Model } from './model';

export const MISSION_MESSAGE = 'The meeting moves to Thursday at ten. Please bring the figures.';

type Ctx = MissionContext<F3Model>;

const okRun = (c: Ctx) => c.model.runs.find((r) => r.status === 'filed' && r.result === 'ok') ?? null;

export const lettersMission: MissionDef<F3Model> = {
  id: 'fifty-letters',
  brief:
    'Your mailing program is on cards: punched from your coding sheet by the keypunch operators this morning, with three cards of name and address for each of the fifty people behind it. Hand the deck in at the window, and get fifty letters back from the 704. The printout comes back to your pigeonhole when the centre has run it. If something is wrong, read the printout, fix the card at the keypunch (the Code lens has the deck), and hand it in again.',
  setup(thread) {
    thread.setPlaces({ you: 'the computing centre', friend: 'Anytown' });
    thread.write(MISSION_MESSAGE);
  },
  start(c) {
    c.model.useTypo();
  },
  goals: [
    { text: 'Hand your deck in at the window', done: (c) => c.model.runs.length > 0 },
    { text: 'Get a printout back from your pigeonhole', done: (c) => c.model.runs.some((r) => r.status === 'filed') },
    { text: 'The program compiles and runs: fifty letters, each with its name and the message', done: (c) => !!okRun(c) && countLetters(okRun(c)!) === 50 },
  ],
  wall: {
    hit: (c) => !!okRun(c) || c.model.runs.some((r) => r.status === 'filed' && r.result === 'errors'),
    text(c) {
      const m = c.model;
      const runs = m.runs.filter((r) => r.status === 'filed');
      if (!runs.length) return 'The waiting is what pushed time-sharing.';
      const first = runs[0];
      const last = runs[runs.length - 1];
      const total = (last.filed ?? 0) - first.handedIn;
      const machine = runs.reduce((t, r) => t + r.machineUs, 0);
      const failed = runs.filter((r) => r.result !== 'ok');
      const lines = runs.map((r, i) => `run ${i + 1}: handed in ${clock(c.sim, r.handedIn)}, back ${clock(c.sim, r.filed!)} (${fmtH(m.turnaround(r))}), ${r.result === 'ok' ? `${countLetters(r)} letters` : `${r.errors?.length ?? 0} error${(r.errors?.length ?? 0) === 1 ? '' : 's'}, nothing run`}`);
      return (
        `${lines.join('; ')}. ` +
        `From the first hand-in to the last printout: ${fmtH(total)}. The 704 spent ${formatDuration(machine)} on your deck` +
        (failed.length ? ` (${formatDuration(failed.reduce((t, r) => t + r.machineUs, 0))} of it reading and compiling a deck that could not run)` : '') +
        `, about $${Math.round((machine / 3.6e9) * RENT_PER_HOUR)} of a machine that rented for $${Math.round(RENT_PER_HOUR)} an hour. Everything else was waiting: in the in-tray, in the hopper behind other people's decks, on the output tape, in the pigeonhole. ` +
        (failed.length ? `One wrong card cost ${fmtH(m.turnaround(failed[0]))}. ` : '') +
        'A programmer got a few tries a day. The waiting is what pushed time-sharing: give each person a typewriter on the machine, and let it answer at once.'
      );
    },
  },
  next: 'g3',
};

export const missions = [lettersMission];
