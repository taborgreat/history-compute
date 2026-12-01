/**
 * C3's mission (spec): "Sort 200 telegram cards by destination before the
 * trains leave. The wall: it counts and sorts, but it can't do anything else."
 * Goals read the model and the message only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, formatTimeOfDay } from '../../core/time';
import { CITIES } from './card';
import type { C3Model } from './model';

type Ctx = MissionContext<C3Model>;

export const TELEGRAM_TEXT = 'Wire down here. Arriving Saturday on the noon train. Meet me at Camden Station.';
/** The first mail train (Baltimore) leaves at 5:00. */
export const FIRST_TRAIN = Math.min(...CITIES.map((c) => c.train));

const tod = (c: Ctx, t: number) => c.sim.timeOfDay(t) ?? 0;

export const telegramMission: MissionDef<C3Model> = {
  id: 'telegrams',
  version: 'v1',
  brief:
    'The wire to the north and west is down. 199 telegrams have been copied onto cards, each with its city punched as one hole, and the clerk is writing yours. Wire the sorting box to sort by destination (the Code lens), then put every card through the press: the lid for its city flies open and the clerk drops it in. Each city’s cards go on its mail train; the first, for Baltimore, leaves at 5:00.',
  setup(thread) {
    thread.setPlaces({ you: 'Washington', friend: 'Baltimore' });
    thread.write(TELEGRAM_TEXT);
  },
  start(c) {
    const m = c.model;
    m.setFriendCity(c.thread.person('friend')?.place ?? 'Baltimore');
    m.setJob('telegrams');
    m.sortOn(null);
    m.emptyBox();
    m.clearStack();
    m.loadTelegrams(199);
    m.writeTelegram(c.courier.remaining());
  },
  goals: [
    { text: 'Wire the sorting box to sort by destination: a lid for each city', done: (c) => c.model.sortBy === 'city' },
    {
      text: 'Every one of the 200 telegram cards in the compartment for its city',
      done: (c) => {
        const s = c.model.telegramStats();
        return s.total >= 200 && s.right === s.total;
      },
    },
    {
      text: 'All of them sorted before the first mail train leaves at 5:00',
      done: (c) => {
        const s = c.model.telegramStats();
        const t = c.model.stackDoneAt;
        return s.total >= 200 && s.right === s.total && t !== null && tod(c, t) < FIRST_TRAIN;
      },
    },
    { text: 'Your telegram reaches your friend in Baltimore', done: (c) => !!c.message && c.message.received === c.message.text },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const s = m.telegramStats();
      const per = m.tab.counters
        .map((k) => ({ label: k.label, n: k.count }))
        .filter((k) => k.label && k.n)
        .map((k) => `${k.label} ${k.n}`)
        .join(', ');
      const t = m.stackDoneAt;
      return (
        `${m.pressed} cards through the press${t !== null ? `, the last at ${formatTimeOfDay(tod(c, t))}` : ''}, ${s.right} of ${s.total} in the right compartment` +
        `${m.strays ? ` (${m.strays} opened no lid)` : ''}${per ? `; the counters read ${per}` : ''}. ` +
        `At ${m.clerkCpm} cards a minute that is ${formatDuration((m.pressed / Math.max(1, m.clerkCpm)) * 60e6)} of a clerk’s hands, and every card was set in and dropped by one. ` +
        `The machine read each hole, counted it and opened a lid: that is all it can do. It could not read the telegram, add up the charges, print a list for the mail car, or decide anything a hole did not wire it to. To do more, the machine had to add, print, and be set up for each job without rebuilding it.`
      );
    },
  },
  next: 'c4',
};

export const missions = [telegramMission];
