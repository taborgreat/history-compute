/**
 * M1's mission (spec: "Keep count of the days until the full moon, and hand
 * the bone to someone else to finish. The wall: a notch says how many, never
 * of what."). Goals are read from the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { TallyModel } from './model';

type Ctx = MissionContext<TallyModel>;

/** Nights you must keep the count yourself before handing it on. */
export const OWN_NIGHTS = 3;

export const fullMoonMission: MissionDef<TallyModel> = {
  id: 'full-moon',
  brief:
    'A thin new moon hangs over the hills at dusk. Cut one notch in the bone every evening at nightfall (hold the space bar, or press on the bone) to count the days. After a few nights, hand the bone to someone else: from the bone alone, they must carry the count on to the night of the full moon. Run the clock at 1 h/s or 1 day/s to let the days pass.',
  goals: [
    {
      text: `Cut a notch every evening for at least ${OWN_NIGHTS} nights, so the count matches the days`,
      done: (c: Ctx) => {
        const h = c.model.atHandOver;
        if (h) return h.nights >= OWN_NIGHTS && h.count === h.nights;
        return c.model.purpose === 'days' && c.model.nights() >= OWN_NIGHTS && c.model.countMatches();
      },
    },
    {
      text: 'Hand the bone to the second person, with the count right',
      done: (c: Ctx) => {
        const h = c.model.atHandOver;
        return !!h && h.nights >= OWN_NIGHTS && h.count === h.nights && c.model.holder === 'second';
      },
    },
    {
      text: 'From the bone alone, they finish the count on the night of the full moon',
      done: (c: Ctx) => c.model.secondDone && c.model.purpose === 'days' && c.model.bone.count === c.model.fullMoonNight + 1,
    },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const s = m.stats();
      const per = s.perNotch !== null ? formatDuration(s.perNotch) : 'a few seconds';
      return (
        `The bone holds ${m.bone.count} notches: ${s.byYou} cut by you, ${s.bySecond} by the second person, who knew only what the bone showed. ` +
        `Each took ${per} of sawing, ${s.strokes} strokes of flint in all, and the count came out right on the night of the full moon. ` +
        `But hand that bone to a stranger and it says only "${m.bone.count}". Nothing on it says these were nights, or which moon, or that a full moon came at the end. ` +
        `A notch says how many, never of what. To say what was counted, the mark itself had to change: a token for a sheep, a sign for grain.`
      );
    },
  },
  next: 'm2',
};

export const missions = [fullMoonMission];
