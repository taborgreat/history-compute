/**
 * B4's mission (spec: "Put through many calls at rush hour on one grid. The
 * wall: the deciding is still built of fixed relays. It wants to be a
 * program."). Goals read the message and the model.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { CrossbarModel } from './model';

type Ctx = MissionContext<CrossbarModel>;

export const RUSH_MESSAGE = 'Running late. Save me a seat on the 6:15.';
export const RUSH_CALLS = 12;

export const rushMission: MissionDef<CrossbarModel> = {
  id: 'rush',
  brief:
    'Five o’clock, 1938: rush hour at a crossbar office. Everyone on the switch starts calling at once (the town begins as the mission starts). Dial your friend, 47, and tell them the message; then watch the one marker and two registers put the town’s calls through on one 10 × 10 grid, each call on a free row, until it has set up a dozen.',
  setup(thread) {
    thread.setPlaces({ you: 'the office on Main Street', friend: 'home' });
    thread.write(RUSH_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 17;
    c.model.startRush();
  },
  goals: [
    { text: 'Your call to 47 goes through in the rush', done: (c) => c.model.reachedFriend },
    { text: 'Tell your friend the message', done: (c) => c.courier.allSent && (c.message?.received.length ?? 0) > 0 },
    { text: `The marker sets up ${RUSH_CALLS} calls on the one grid`, done: (c) => c.model.stats().callsSetUp >= RUSH_CALLS },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const mins = s.startedAt !== null ? formatDuration(c.sim.now - s.startedAt) : 'the rush';
      return (
        `In ${mins} of rush hour the one grid put through ${s.callsSetUp} calls (${s.connected} rang through, ${s.busy} found the line busy), up to ${s.maxRows} at once, each on a free row. ` +
        `The one marker decided every one of them, busy for only ${formatDuration(s.markerBusy)} in all, about ${formatDuration(s.markerPerCall)} a call; the two registers took the dialling (${formatDuration(s.registerBusy)} in all). ` +
        `Then both were free again, and only the crosspoints and the junctors held each call. Deciding was apart from connecting at last. ` +
        `But every decision was wiring: the translator that turns 47 into vertical 6, the order in which the marker tries the rows, what it does with a busy line. ` +
        `To give a subscriber a new number, try a new route or offer a new service, men rewired relays and cross-connections with soldering irons. The deciding wanted to be a program, stored where it could be changed.`
      );
    },
  },
  next: 'e1',
};

export const missions = [rushMission];
