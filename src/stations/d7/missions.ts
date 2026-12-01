/**
 * D7's mission (spec: "A second message asks a different question. Rewire
 * ENIAC to answer it, and watch the clock. The wall: Days of rewiring for
 * seconds of running: the program has to move into memory.").
 *
 * ENIAC arrives wired for the first question (a table of squares). The second
 * question comes in on the Teletype from Aberdeen: a shell's height, second by
 * second. You change the set-up sheet (or take the programmers' finished
 * one), the six programmers rewire the machine, you press the initiating pulse
 * button, and the punch turns out the table. The goals are read from the cards
 * punched and the clocks the model kept.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { D7Model } from './model';
import { expectedTable, JOB_TIME, TRAJECTORY } from './setups';

type Ctx = MissionContext<D7Model>;

export const QUESTION =
  'TO THE ENIAC GROUP, MOORE SCHOOL. PLEASE COMPUTE THE HEIGHT OF A SHELL FIRED STRAIGHT UP AT 800 FEET PER SECOND, EACH SECOND UNTIL THE TOP OF ITS CLIMB. NEGLECT AIR RESISTANCE. G 32 FEET PER SECOND PER SECOND. BALLISTIC RESEARCH LABORATORY, ABERDEEN.';

const tableRight = (c: Ctx) => {
  const want = expectedTable('trajectory');
  const got = c.model.table();
  return got.length === want.length && want.every(([n, v], i) => got[i][0] === n && got[i][1] === v);
};

export const rewireMission: MissionDef<D7Model> = {
  id: 'second-question',
  brief:
    'ENIAC stands wired for the first question it was asked: a table of squares (press the initiating pulse button and it punches them). Now a second message comes in from Aberdeen with a different question: a shell’s height each second. Rewire ENIAC to answer it: in the Code lens, change the set-up sheet (the cables and switches; it explains how the table is built from differences) or take the one the programmers drew up, and the six programmers will plug and switch it in. Then press the initiating pulse and watch the clock: how long the rewiring took, and how long the run.',
  setup(thread) {
    thread.setPeople([
      { id: 'you', name: 'the Ballistic Research Laboratory', place: 'Aberdeen, Maryland' },
      { id: 'friend', name: 'the ENIAC team', place: 'the Moore School, Philadelphia' },
    ]);
    thread.write(QUESTION);
  },
  start(c) {
    c.sim.clockStart = 8.5;
    c.sim.calendar = { year: 1946, month: 1, day: 7 };
    // the question comes in on the Teletype
    c.model.adapter.carry?.();
  },
  goals: [
    { text: 'The question comes in on the Teletype and the programmers read it', done: (c) => c.model.questionRead },
    { text: 'ENIAC is rewired, and punches the shell’s height for each second, 784 feet at 1 s to 10,000 feet at 25 s', done: tableRight },
    { text: 'The table goes back to Aberdeen', done: (c) => tableRight(c) && !!c.message?.replyTo },
  ],
  wall: {
    text(c) {
      const k = c.model.clocks;
      const rewire = k.rewireStart !== null && k.rewireEnd !== null ? k.rewireEnd - k.rewireStart : null;
      const run = k.runStart !== null && k.runEnd !== null ? k.runEnd - k.runStart : null;
      const compute = c.model.eniac.additionTimes * 200;
      const jobs = k.rewireJobs;
      return (
        `${rewire !== null ? `The rewiring took ${formatDuration(rewire)} of the clock (${jobs} jobs: ${formatDuration(k.rewirePersonTime)} of the six programmers’ time, at about ${JOB_TIME.cable / 6e7} minutes a cable and ${JOB_TIME.switch / 6e7} a switch); ` : ''}` +
        `${run !== null ? `the run took ${formatDuration(run)}, and ENIAC itself computed for only ${formatDuration(compute)} of it: the rest was the card punch. ` : ''}` +
        `This was a small problem on four accumulators. A real one filled the machine: a trajectory used most of its twenty accumulators, the multiplier, the function tables’ thousands of switches and hundreds of cables. Working a problem out took weeks and setting it up days, for a run of seconds. ` +
        'And every new question meant tearing the old wiring out: the program lived in the cables, not in the machine. In June 1945 John von Neumann’s draft report on ENIAC’s successor, the EDVAC, proposed keeping the program in the memory, as numbers, beside the data.'
      );
    },
  },
  next: 'e1',
};

/** The set-up sheet that answers the mission (for the Code lens's "take the programmers' sheet"). */
export const ANSWER_SHEET = TRAJECTORY;

export const missions = [rewireMission];
