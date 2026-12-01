/**
 * D1b's mission (spec: "Write the rule table that copies a message. The wall:
 * It's exact, but it's done by hand, one square at a time.").
 *
 * The clerk writes the message on the tape in teleprinter code. His table can
 * copy a 0 but has no rules for a 1, so at the first 1 he is stuck: you write
 * the missing lines in the Code lens, and he goes on from where he stopped.
 * Goals are read from the tape, the clerk and the message only.
 */
import { ita2Codec } from '../../codes';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { COPY_TABLE_UNFINISHED } from './examples';
import type { D1bModel } from './model';

/** Short, so a clerk at five seconds a step finishes it in a working day and a night. */
export const MISSION_TEXT = 'MEET AT NOON';

type Ctx = MissionContext<D1bModel>;

/** What the far end can receive of the message in ITA2 (capitals; what the code lacks is dropped). */
function receivable(text: string): string {
  return ita2Codec.decode(ita2Codec.encode(text));
}

function hours(us: number): string {
  const h = us / 3.6e9;
  return h < 1 ? `${Math.round(h * 60)} minutes` : `${h.toFixed(1)} hours`;
}

export const copyMission: MissionDef<D1bModel> = {
  id: 'copy',
  brief:
    'The clerk has written your message on the tape in teleprinter code, five squares a letter, with a # after it. His table copies a 0 but has no rules for a 1, so he stops at the first 1. Write the rules for a 1 in the Code lens (take it, carry it, place it, rub out its mark), then let him copy the whole message to the right of the #.',
  setup(thread) {
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.setTable(COPY_TABLE_UNFINISHED);
    c.model.writeMessage();
  },
  goals: [
    { text: 'The clerk writes the message on the tape in teleprinter code', done: (c: Ctx) => !!c.model.job?.written },
    {
      text: 'Your table copies every square of it to the right of the #, and the clerk halts',
      done: (c: Ctx) => {
        const j = c.model.job;
        const m = c.model.machine;
        return !!j && j.written && m.status === 'halted' && j.copyMatches(m.tape);
      },
    },
    {
      text: 'The copy reads back as your message',
      done: (c: Ctx) => {
        const msg = c.message;
        return !!msg && msg.received.length > 0 && msg.received === receivable(msg.text);
      },
    },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const j = c.model.job;
      const m = c.model.machine;
      const letters = j ? j.letters.length : 0;
      const squares = j ? j.squares.length : 0;
      const pace = c.model.clerk.pace / 1e6;
      return (
        `The clerk copied ${letters} letters, ${squares} squares of teleprinter code, in ${m.steps.toLocaleString('en-US')} steps of your table: ` +
        `${hours(m.steps * c.model.clerk.pace)} at ${pace} seconds a step, after ${hours(s.handSquares * c.model.clerk.handPace)} writing the message out. ` +
        `Every square was walked to the end of the copy and back, so twice the message took four times as long. ` +
        `It was exact, and any table could be worked the same way, but it was done by hand, one square at a time. ` +
        `The next step was to let a machine follow the rules: switches that compute.`
      );
    },
  },
  next: 'd2',
};

export const missions = [copyMission];
