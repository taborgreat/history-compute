/**
 * M6's mission (spec: "Get a notice to every house in town by tomorrow.
 * Copying by hand can't do it; the press can. The wall: the press copies, but
 * it can't calculate."). Goals are read from the message, the clock and the
 * model only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay, hours } from '../../core/time';
import { SCRIBE_CHARS_PER_MINUTE, type M6Model } from './model';

type Ctx = MissionContext<M6Model>;

export const NOTICE =
  'Notice from the council to every house: from Monday the town wells are shut for three days for cleaning. Draw your water at the cistern by the market, one bucket a household each morning. Whoever fouls a well shall pay five shillings. Let every house take heed.';

/** The afternoon the council's notice comes to the shop. */
export const START_HOUR = 15;
/** Every house must have it by seven tomorrow morning. */
export const DEADLINE = hours(24 - START_HOUR + 7);
export const HOUSES = 100;

export const noticeMission: MissionDef<M6Model> = {
  id: 'notice',
  brief:
    'The council wants its notice in every house in town, a hundred houses, by seven tomorrow morning. Set it in type, lock up the forme, print a hundred copies, and send the boys out with them. A scribe copying by hand could not do it in time.',
  setup(thread) {
    thread.setPlaces({ you: 'the print shop, Mainz', friend: 'a house in town' });
    thread.write(NOTICE, { who: 'the town clerk' });
  },
  start(c) {
    c.sim.clockStart = START_HOUR;
    c.model.configure({ copies: HOUSES });
  },
  goals: [
    { text: 'Set the notice in type and lock up the forme', done: (c) => (c.model.job?.lockedAt ?? null) !== null },
    { text: 'Print a hundred copies', done: (c) => c.model.press.printed.length >= HOUSES },
    { text: 'Every copy reads the same', done: (c) => c.model.press.printed.length >= HOUSES && c.model.identical() },
    {
      text: 'A notice at every house before seven tomorrow morning',
      done: (c) => {
        const j = c.model.job;
        return !!j && j.phase === 'delivered' && j.deliveredAt !== null && j.deliveredAt <= DEADLINE && j.doors >= HOUSES;
      },
    },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const j = m.job;
      const letters = Array.from(j?.settable ?? '').filter((x) => x.trim()).length;
      const setFor = j?.setAt != null ? formatDuration(j.setAt - j.startedAt) : null;
      const run = j?.printStartedAt != null && j.printedAt != null ? formatDuration(j.printedAt - j.printStartedAt) : null;
      const at = j?.deliveredAt != null ? formatTimeOfDay(c.sim.timeOfDay(j.deliveredAt) ?? 0) : null;
      return (
        `${setFor ? `The compositor set ${letters} letters in ${setFor}, every one backwards. ` : ''}` +
        `${run ? `The press pulled ${m.press.printed.length} copies in ${run} (${m.press.pulls} pulls of the bar), ${m.identical() ? 'every one the same' : 'not all alike'}. ` : ''}` +
        `${at ? `Two boys had one at every door by ${at}. ` : ''}` +
        `By hand, at ${SCRIBE_CHARS_PER_MINUTE} letters a minute, ${HOUSES} copies would have taken ${formatDuration(m.handTime(HOUSES))} of one scribe’s writing, and each would have differed a little. ` +
        `The press copies, perfectly and fast. But it cannot add up a single column: every figure in the notice was still worked out by a person.`
      );
    },
  },
  next: 'm7',
};

export const missions = [noticeMission];
