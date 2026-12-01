/**
 * D6's mission (spec: "Read the intercepted message before the deadline. The
 * wall: It does one job, set by switches and plugs.").
 *
 * The goals are read from the model's state: which settings Colossus's best
 * scores gave and whether they are the message's own, and when the decrypt
 * was read.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay } from '../../core/time';
import { RUNS, VALVES_MK2 } from './colossus';
import { DEADLINE_HOURS, INTERCEPT_TEXT } from './message';
import { CHI_NAMES, type D6Model } from './model';

type Ctx = MissionContext<D6Model>;

const truthOf = (c: Ctx) => c.model.transmission()?.settings ?? null;
const chiRight = (c: Ctx, names: string[]) => {
  const t = truthOf(c);
  return !!t && names.every((n) => c.model.found[n] === t[CHI_NAMES.indexOf(n)]);
};
const readBy = (c: Ctx) => {
  const at = c.model.log.readAt;
  if (at === null) return null;
  return c.sim.clockStart! + at / 3.6e9; // hours from the night's midnight
};

export const interceptMission: MissionDef<D6Model> = {
  id: 'read-the-intercept',
  brief:
    'Read the intercepted message before the deadline. Tonight the German high command sends its daily situation report on the Tunny link; Knockholt will take it down and send it on to you at Bletchley Park. Put the tape loop on Colossus and run the 1+2 break in (the Code lens has the switches): the highest score is the setting of the χ1 and χ2 wheels. Take it, run the short runs for χ3, χ4 and χ5, take those, and send the settings to the Testery, who set the rest by hand; Tunny then prints the plain text. The report says what happens at dawn: it has to be read by 05:30.',
  setup(thread) {
    thread.setPeople([
      { id: 'you', name: 'German Army high command', place: 'Zossen, near Berlin' },
      { id: 'friend', name: 'an army group headquarters', place: 'the front' },
    ]);
    thread.write(INTERCEPT_TEXT);
  },
  start(c) {
    c.sim.clockStart = 0 + 40 / 60;
    c.sim.calendar = { year: 1944, month: 6, day: 2 };
    // the German operator starts sending at once; Bletchley's part is yours
    c.model.send();
  },
  goals: [
    {
      text: 'The highest count of the 1+2 run gives χ1 and χ2, and it is the right setting',
      done: (c) => chiRight(c, ['χ1', 'χ2']) && c.model.colossus.runsDone.some((r) => r.run === '1+2'),
    },
    { text: 'All five χ wheels are set right', done: (c) => chiRight(c, CHI_NAMES) },
    {
      text: 'Tunny prints the plain text and it is read before 05:30',
      done: (c) => {
        const h = readBy(c);
        return h !== null && h < DEADLINE_HOURS && c.model.decrypt.trim().length > 0 && c.message?.received.trim() === c.message?.text.trim();
      },
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const col = m.colossus;
      const runs = col.runsDone;
      const r12 = runs.find((r) => r.run === '1+2');
      const tape = col.z.length;
      const best = col.best('1+2');
      const h = readBy(c);
      return (
        `Colossus read your ${tape.toLocaleString('en-GB')}-character tape ${RUNS['1+2'].passes} times for the 1+2 run${r12 ? ` (${formatDuration(r12.t1 - r12.t0)})` : ''} and counted ${(RUNS['1+2'].settings).toLocaleString('en-GB')} settings; ` +
        `${best ? `the best scored ${best.count} of ${col.places} places, ${col.sigma(best.count).toFixed(1)} standard deviations above chance` : 'no score stood out'}. ` +
        `${h !== null ? `The report was read at ${formatTimeOfDay(h % 24)}. ` : ''}` +
        `To do it, the Wrens set ${col.switchesSet} switches and plugs across ${runs.length} runs, and every run was a new setting-up: ${VALVES_MK2.toLocaleString('en-GB')} valves that could count one condition at electronic speed, but only the one the switches and plugs set. ` +
        'Colossus held no program and did no arithmetic beyond counting; to do another job it had to be set up again by hand. The next machines would keep their instructions inside, as numbers.'
      );
    },
  },
  next: 'd7',
};

export const missions = [interceptMission];
