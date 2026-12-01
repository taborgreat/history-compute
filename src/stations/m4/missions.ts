/**
 * M4's mission (spec: "A letter asks when Easter falls next year. Work it out
 * from the tables, and wake for the night prayers by the water clock. The wall:
 * every answer is worked by hand, and one slip spreads to everyone who copies
 * it."). Goals are read from the message, the clock and the model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay } from '../../core/time';
import { after22March, concurrent, daysFrom22March, easter, epact, plainDate, type DayMonth } from './computus';
import { inEighth } from './clock';
import type { M4Model } from './model';

type Ctx = MissionContext<M4Model>;

export const QUESTION =
  'To the most reverend brother Bede, from the brothers of Lindisfarne: we pray you, tell us on what day the holy feast of Easter falls next year, the year of the Lord 726, that our house may keep it with yours.';

/** Easter with the epact off by `de`: what one slip in the working gives. */
function easterWithEpactSlip(year: number, de: number): DayMonth {
  const e = (((epact(year) + de) % 30) + 30) % 30;
  const term = after22March(e <= 15 ? 14 - e : 44 - e);
  const c = concurrent(year);
  const f = ((((c - 1 + daysFrom22March(term) - 2) % 7) + 7) % 7) + 1;
  return after22March(daysFrom22March(term) + 8 - f);
}

/** The worst a slip of one in the epact does to this year's Easter, in words. */
export function slipText(year: number): string {
  const right = easter(year).easter;
  let worst: { de: number; d: DayMonth; days: number } | null = null;
  for (const de of [1, -1]) {
    const d = easterWithEpactSlip(year, de);
    const days = Math.abs(daysFrom22March(d) - daysFrom22March(right));
    if (!worst || days > worst.days) worst = { de, d, days };
  }
  if (!worst || worst.days === 0) return 'a slip in the concurrent would move it by days';
  const e = (((epact(year) + worst.de) % 30) + 30) % 30;
  return `an epact of ${e || 'nullae'} instead of ${epact(year) || 'nullae'} would have put it on ${plainDate(worst.d)}, ${worst.days >= 21 ? 'a month' : `${Math.round(worst.days / 7)} week${worst.days >= 14 ? 's' : ''}`} out`;
}

export const easterMission: MissionDef<M4Model> = {
  id: 'easter-letter',
  brief:
    'A letter from Lindisfarne asks when Easter falls next year, 726. Work it out by Bede’s rules (or from the Easter table), write the answer and send it back by messenger. Tonight, set the water clock’s alarm so the brothers rise for the night office in the eighth hour of the night, as the Rule of St Benedict asks. Mind: the pot is marked in twelve even steps.',
  setup(thread) {
    thread.setPlaces({ you: 'Jarrow', friend: 'Lindisfarne' });
    thread.write(QUESTION, { from: 'friend', to: 'you', who: 'the brothers of Lindisfarne' });
  },
  start(c) {
    c.model.setQuestion(726);
  },
  goals: [
    { text: 'Work out Easter for 726 by the rules of the computus', done: (c) => c.model.computist.done.some((d) => d.year === 726) },
    { text: 'The answer reaches Lindisfarne by messenger', done: (c) => c.model.answerDelivered },
    { text: 'The water clock wakes the brothers in the eighth hour of the night', done: (c) => c.model.clock.roseInEighth },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const job = m.computist.done.find((d) => d.year === 726) ?? m.computist.done[0];
      const r = easter(job?.year ?? 726);
      const j = m.letter.journey;
      const days = j ? (j.arrivesAt - j.departsAt) / 8.64e10 : null;
      const rises = m.clock.risings;
      const good = rises.find((x) => inEighth(x.hour));
      const first = m.clock.passings.filter((x) => x.night === (good?.night ?? rises[0]?.night ?? 0));
      const h = m.clock.night.hour * 60;
      const firstHour = first.find((x) => x.k === 1);
      const lastTwo = first.filter((x) => x.k >= 11);
      const longest = lastTwo.length === 2 ? (lastTwo[1].t - lastTwo[0].t) / 6e7 : null;
      return (
        `Bede worked out Easter for ${r.year} by hand${job ? ` in ${formatDuration(job.took)}` : ''}: ${plainDate(r.easter)}. ` +
        `${days !== null ? `The answer took ${days.toFixed(1)} days on foot to reach Lindisfarne. ` : ''}` +
        `Every house that copies it gets the same date, and the same slips: ${slipText(r.year)}. ` +
        `${firstHour ? `The water clock's even marks drifted: its first "hour" lasted ${Math.round(firstHour.hour * h)} minutes${longest ? ` and its last ${Math.round(longest)}` : ''}. ` : ''}` +
        `${good ? `The brothers rose at ${formatTimeOfDay(c.sim.timeOfDay(good.t) ?? 0)}, hour ${good.hour.toFixed(1)} of the night. ` : ''}` +
        `Every answer was worked by a person, and every copy of it was made by hand.`
      );
    },
  },
  next: 'm5',
};

export const missions = [easterMission];
