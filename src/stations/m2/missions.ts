/**
 * M2's mission (spec: "Send a letter on a tablet to a trader in another city:
 * ten sheep owed. The envelope must arrive unbroken. The wall: days of
 * walking, and only a trained scribe can write or read it.").
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { ROUTE, type ClayModel } from './model';

type Ctx = MissionContext<ClayModel>;

export const LETTER = 'Ten sheep owed.';
const WANT = 'ten sheep owed';

export const letterMission: MissionDef<ClayModel> = {
  id: 'letter',
  version: 'v3',
  brief: `Write to a trader in Ur, ${ROUTE.km} km away: "ten sheep owed". Press the signs into the wet tablet with the reed (hold the space bar, or press on the tablet), wrap it in its clay envelope and seal it, and give it to a messenger. The envelope must arrive unbroken. Run the clock at 1 h/s or 1 day/s while he walks.`,
  setup(thread) {
    thread.setPlaces({ you: ROUTE.from, friend: ROUTE.to });
    thread.write(LETTER);
  },
  goals: [
    { text: 'Press "ten sheep owed" into the wet clay, sign by sign', done: (c: Ctx) => c.model.phase !== 'encoding' && c.model.tablet?.readBack() === WANT },
    { text: 'Wrap the tablet in its clay envelope and seal it', done: (c: Ctx) => c.model.envelope.closed && !!c.model.envelope.tablet },
    { text: `A messenger walks it to ${ROUTE.to}, and it arrives unbroken`, done: (c: Ctx) => c.model.arrivedWhole === true },
    { text: 'The trader at Ur breaks it open and reads: ten sheep owed', done: (c: Ctx) => c.model.readAtFarEnd === WANT },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const s = m.stats();
      const tb = m.tablet;
      const j = m.journey;
      return (
        `Your letter is ${s.signs} signs, ${s.wedges} wedges pressed one at a time${s.writing !== null ? ` in ${formatDuration(s.writing)}` : ''}: ${tb ? tb.translit() : ''}. ` +
        `The messenger carried it ${ROUTE.km} km ${j?.by === 'donkey' ? 'with his donkey' : 'on foot'}${s.road !== null ? ` and took ${formatDuration(s.road)}, sleeping on the road` : ''}; ` +
        `it reached Ur ${m.arrivedWhole ? 'unbroken' : 'broken'}, and a scribe there read it: "${m.readAtFarEnd ?? '…'}". ` +
        `Days of walking for a few words, and only a trained scribe, years at school, could press it or read it: one at each end. ` +
        `The signs got lighter to carry and quicker to make: ink, and an alphabet of a few letters.`
      );
    },
  },
  next: 'm3',
};

export const missions = [letterMission];
