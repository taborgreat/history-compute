/**
 * A4's mission (spec: "Four clerks must each send a message in the same
 * minute on one wire. Then the distributors drift."). Goals are read from the
 * message, the clock and the model only.
 */
import { decodeBaudot, encodeBaudot } from '../../codes';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, type Time } from '../../core/time';
import type { BaudotModel } from './model';

/** Your telegram: from Paris to your friend in Bordeaux. */
export const YOUR_TELEGRAM = 'Arriving Friday on the 6.40 train. Meet me at the station.';
/** Bordeaux's governor loses this many turns a minute, each minute, once the first round is in (assumed: dry bearings). */
export const DRIFT_RATE = 6;
/** 10:00 in the morning at the Paris central telegraph office. */
const CLOCK_START = 10;

type Ctx = MissionContext<BaudotModel>;

/** What a printer in step prints for a text. */
export function printedForm(text: string): string {
  return decodeBaudot(encodeBaudot(text));
}

function roundSpan(c: Ctx): Time | null {
  const r = c.model.firstRound;
  if (r.some((x) => x === null)) return null;
  const starts = r.map((x) => x!.start);
  const ends = r.map((x) => x!.end);
  return Math.max(...ends) - Math.min(...starts);
}

function arrivedWhole(c: Ctx): boolean {
  const r = c.model.firstRound;
  if (r.some((x) => x === null)) return false;
  return r.every((x, s) => {
    const want = printedForm(x!.text).trim();
    if (s === 0) return (c.message?.received ?? '').trim() === want;
    return c.model.receivers[s].printed.trimStart().startsWith(want);
  });
}

export const fourClerksMission: MissionDef<BaudotModel> = {
  id: 'four-clerks',
  brief:
    'Four clerks in Paris each have a telegram for Bordeaux, and there is one wire. Send yours on sector 1 of the distributor, playing the chords on your keyboard in time with the cadence (or let your clerk do it), while the other three send theirs on sectors 2, 3 and 4.',
  setup(thread) {
    thread.setPlaces({ you: 'Paris', friend: 'Bordeaux' });
    thread.write(YOUR_TELEGRAM);
  },
  start(c) {
    c.sim.clockStart = CLOCK_START;
    c.model.othersWaitForYou();
    c.model.roundDone.on(() => c.model.drift(DRIFT_RATE));
  },
  goals: [
    { text: 'Your telegram goes out on sector 1', done: (c) => c.courier.allSent && c.model.forms[0].finishedAt !== null },
    {
      text: 'All four telegrams cross the one wire in the same minute',
      done: (c) => {
        const span = roundSpan(c);
        return span !== null && span <= 60e6;
      },
    },
    { text: 'Each one prints whole at Bordeaux', done: (c) => arrivedWhole(c) },
    {
      text: 'Then Bordeaux’s distributor drifts, and the printers garble',
      done: (c) => c.model.driftFrom !== null && c.model.garbledSinceDrift >= 6,
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const r = m.firstRound.filter((x): x is NonNullable<typeof x> => x !== null);
      const letters = r.reduce((n, x) => n + Array.from(printedForm(x.text)).length, 0);
      const span = roundSpan(c);
      const tod = span !== null && r.length ? c.sim.timeOfDay(Math.max(...r.map((x) => x.end))) : null;
      const slow = m.bordeaux.rpm;
      const wrong = m.garbledSinceDrift;
      const outBy = Math.abs(m.worstLead);
      return (
        `Four clerks sent ${letters} letters down one wire${span !== null ? ` in ${formatDuration(span)}` : ''}${tod !== null ? `, done by ${formatTimeOfDay(tod)}` : ''}: ` +
        `${Math.round(m.paris.baud)} units a second, ${Math.round(m.paris.rpm)} letters a minute for each of them, with no one decoding by ear. ` +
        `It held only while Bordeaux's brushes kept within a fraction of a unit of Paris's: Bordeaux's corrector worked ${m.corrections} times to hold it there. ` +
        `Then its governor slowed to ${slow.toFixed(1)} turns a minute. The corrector can hold a fast distributor back but cannot push a slow one on, so Bordeaux slipped ` +
        `${outBy >= 1 ? `${outBy.toFixed(1)} units` : 'out of step'} and ${wrong} letters printed wrong${m.misrouted ? `, ${m.misrouted} units on another clerk's printer` : ''}. ` +
        `Two clockworks turning in step at both ends of a line, all day, was the hard part.`
      );
    },
    hit: (c) => c.model.driftFrom !== null && c.model.garbledSinceDrift >= 6,
  },
  next: 'a5',
};

export const missions = [fourClerksMission];
