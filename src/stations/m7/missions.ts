/**
 * M7's missions. The spec: "A ship's navigator needs a product of two large
 * numbers before the tide. Use the log tables, then run Prony's room on a whole
 * table. The wall: every human computer makes mistakes, and every table
 * carries them: the problem Babbage set out to end." One per version; goals
 * read the message, the clock and the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, hours, type Time } from '../../core/time';
import type { M7Model } from './model';
import { NAVIGATOR } from './model';
import { fmt } from './tables';

type Ctx = MissionContext<M7Model>;

export const NAV_LETTER = `Sir, pray send me by the bearer the product of ${NAVIGATOR.a} and ${NAVIGATOR.b}. We sail on the tide at half past three.`;
export const TABLE_LETTER = 'Citizen, the Cadastre requires the logarithms of the numbers 10000 to 10199 to seven places, every figure checked.';

/** Half past three in the afternoon. */
export const TIDE = 15.5;

const exact = NAVIGATOR.a * NAVIGATOR.b;

function readAtTod(c: Ctx, t: Time): number {
  return c.sim.timeOfDay(t) ?? 0;
}

function answered(c: Ctx): boolean {
  const l = c.model.answerRead;
  return !!l && /\d/.test(l.plain) && !/not finished/.test(l.plain);
}

function beforeTide(c: Ctx): boolean {
  const l = c.model.answerRead;
  return !!l && answered(c) && readAtTod(c, l.readAt) < TIDE;
}

function navigatorSetup(thread: Parameters<NonNullable<MissionDef['setup']>>[0]): void {
  thread.setPlaces({ you: 'Deptford, your room by the river', friend: 'aboard ship, Deptford Reach' });
  thread.write(NAV_LETTER, { from: 'friend', to: 'you', station: 'm7', who: 'the navigator' });
}

function navigatorStart(c: Ctx): void {
  c.sim.clockStart = 14;
  c.model.post.people = { you: 'you', friend: 'the navigator', carrier: 'a boy' };
  c.model.post.places = { ...c.model.post.places, there: 'the ship' };
  c.model.letterArrives(20);
}

export const tablesMission: MissionDef<M7Model> = {
  id: 'navigator',
  version: 'v1',
  brief: `A ship's navigator needs the product of two large numbers, ${NAVIGATOR.a} × ${NAVIGATOR.b}, before the ship sails on the tide at half past three. Work it by the table of logarithms (press "Work it" or step through it), then send the answer back with the boy.`,
  setup: navigatorSetup,
  start: navigatorStart,
  goals: [
    { text: "Read the navigator's letter", done: (c) => c.model.questionRead },
    { text: 'Work the product by the tables: two logarithms, their sum, its antilogarithm', done: (c) => !!c.model.tables?.job?.product },
    {
      text: 'The product agrees with the true one to the table’s seven figures',
      done: (c) => {
        const j = c.model.tables?.job;
        return !!j?.product && Math.abs(j.product / (j.a * j.b) - 1) <= c.model.tables!.table.productTolerance();
      },
    },
    { text: 'Your answer reaches the ship before the tide', done: beforeTide },
  ],
  wall: {
    text(c) {
      const j = c.model.tables?.job;
      const took = j?.finishedAt ? formatDuration(j.finishedAt - j.startedAt) : null;
      const l = c.model.answerRead;
      return (
        `${took ? `Your computer took ${took} at the tables` : 'The tables'} for ${j ? `${fmt(j.a)} × ${fmt(j.b)} = ${fmt(j.product ?? 0)}` : 'the product'}` +
        `${j ? `, against the true ${fmt(j.a * j.b)}: right to the table's seven figures` : ''}` +
        `${l ? `, and the boy had it aboard at ${formatTimeOfDay(readAtTod(c, l.arrivesAt))}` : ''}. ` +
        'Adding two logarithms is far quicker and safer than multiplying seven figures by seven. But every figure came out of a printed book that people had computed by hand and set in type, and books carried their errors to everyone who used them: ' +
        "Vlacq's table of 1628 was later found to hold 603. Every human computer makes mistakes, and every table carries them."
      );
    },
  },
  next: 'm8',
};

export const ruleMission: MissionDef<M7Model> = {
  id: 'rule',
  version: 'v2',
  brief: `The same navigator, the same question: ${NAVIGATOR.a} × ${NAVIGATOR.b} before the tide. This time take the slide rule: set the slide, move the hairline, read the product (or let the computer do it), and send it.`,
  setup: navigatorSetup,
  start: navigatorStart,
  goals: [
    { text: "Read the navigator's letter", done: (c) => c.model.questionRead },
    { text: 'Set the rule and read the product', done: (c) => !!c.model.rule?.job?.product },
    {
      text: 'It is right to about three figures (within half of one per cent)',
      done: (c) => {
        const j = c.model.rule?.job;
        return !!j?.product && Math.abs(j.product / (j.a * j.b) - 1) < 0.005;
      },
    },
    { text: 'Your answer reaches the ship before the tide', done: beforeTide },
  ],
  wall: {
    text(c) {
      const j = c.model.rule?.job;
      const took = j?.finishedAt ? formatDuration(j.finishedAt - j.startedAt) : null;
      const err = j?.product ? Math.abs(j.product / (j.a * j.b) - 1) * 100 : null;
      return (
        `${took ? `${took} on the rule` : 'Seconds on the rule'} for ${j?.product ? fmt(j.product) : 'the product'} against the true ${fmt(exact)}` +
        `${err !== null ? `: ${err.toFixed(2)}% out` : ''}. Quick, and good enough to lay a course; ` +
        'but a rule reads to three figures at best, and a table of logarithms must be right to seven or more. For tables, people still had to work every figure by hand, and every figure could slip.'
      );
    },
  },
  next: 'm8',
};

export const pronyMission: MissionDef<M7Model> = {
  id: 'prony',
  version: 'v3',
  brief:
    "The Cadastre wants the logarithms of 10,000 to 10,199 to seven places, every figure checked. Run Prony's room: give the first section, the planners and the workers their numbers (the Code lens or the panel), begin, and watch the sheets go round. Send the table when it is done.",
  setup(thread) {
    thread.setPlaces({ you: 'Paris, the Bureau du Cadastre', friend: 'Paris, the Commission' });
    thread.write(TABLE_LETTER, { from: 'friend', to: 'you', station: 'm7', who: 'the Commission' });
  },
  start(c) {
    c.sim.clockStart = 8;
    c.model.post.people = { you: 'Prony', friend: 'the Commission', carrier: 'a messenger' };
    c.model.post.places = { ...c.model.post.places, there: 'the Commission' };
    c.model.letterArrives(15);
  },
  goals: [
    { text: 'Give the three sections their people and begin', done: (c) => !!c.model.workshop && c.model.workshop.phase !== 'not begun' },
    { text: 'Every sheet is added and checked by differences', done: (c) => !!c.model.workshop && c.model.workshop.phase === 'done' },
    {
      text: 'Every slip that reached a sheet was found by its differences',
      done: (c) => !!c.model.workshop && c.model.workshop.phase === 'done' && c.model.workshop.harmful().every((s) => s.foundAt !== null),
    },
    { text: 'The table goes back to the Commission', done: answered },
  ],
  wall: {
    text(c) {
      const w = c.model.workshop;
      if (!w) return '';
      const s = w.stats;
      const took = s.startedAt !== null && s.finishedAt !== null ? s.finishedAt - s.startedAt : null;
      const people = w.config.mathematicians + w.config.planners + w.config.workers;
      return (
        `${people} people made ${w.config.rows} logarithms in ${took !== null ? (took > hours(24) ? formatDuration(took) : formatDuration(took)) : 'a day'}: ` +
        `${s.additions} additions by the workers, ${s.subtractions} subtractions by the planners checking them. ` +
        `The workers slipped ${s.slips} time${s.slips === 1 ? '' : 's'}${s.additions ? ` (one in ${Math.round(s.additions / Math.max(1, s.slips))})` : ''}, ` +
        `and the differences found every slip that mattered; ${s.redos} sheet${s.redos === 1 ? ' was' : 's were'} added again. ` +
        'But the checks only test the adding. The table must still be copied out and set in type, and every copy can slip; Prony\'s was never printed in full, and printed tables carried their errors for centuries. ' +
        'Charles Babbage, who saw Prony\'s manuscripts in Paris, set out to build an engine that would compute a table by differences and print it, with no hand in between.'
      );
    },
  },
  next: 'm8',
};

export const missions = [tablesMission, ruleMission, pronyMission];
