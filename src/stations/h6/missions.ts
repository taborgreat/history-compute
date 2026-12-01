/**
 * H6's mission (spec: "Get mail to someone three machines away by tomorrow
 * morning. The wall: You have to know the whole path: it needs @ and
 * names."). Goals are read from the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, hours } from '../../core/time';
import { FRIEND_PATH, START_HOUR, type H6Model } from './model';

export const MISSION_TEXT = 'Writing on Monday night. Will this reach you by breakfast?';

type Ctx = MissionContext<H6Model>;

/** Tomorrow at 08:00, in sim time (the bench starts at 21:00 on Monday). */
export const TOMORROW_8AM = hours(24 - START_HOUR + 8);

function arrivedInTime(c: Ctx): boolean {
  const m = c.message;
  if (!m) return false;
  const letter = c.model.friendMail.find((l) => l.body === m.text);
  return !!letter && letter.arrivedAt <= TOMORROW_8AM;
}

export const uucpMission: MissionDef<H6Model> = {
  id: 'by-morning',
  brief:
    'Monday 19 November 1979, 9 pm. Your friend is on dogwood, three machines away: alder (yours) calls birch, birch calls cedar, cedar calls dogwood, each at its own hour of the night. Mail your letter to birch!cedar!dogwood!friend so that it is in your friend’s mailbox by 8 tomorrow morning. Look at when each machine calls the next (the Code lens) and change the hours if you must.',
  setup(thread) {
    thread.setPlaces({ you: 'alder', friend: 'dogwood' });
    thread.write(MISSION_TEXT);
  },
  goals: [
    { text: 'Mail your letter on alder to birch!cedar!dogwood!friend: it waits in alder’s spool', done: (c) => c.courier.allSent && c.model.events.some((e) => e.system === 'alder' && e.what === 'queued' && e.job?.what === 'mail') },
    { text: 'Arrange the night’s calls so each machine calls the next after the letter has reached it', done: (c) => c.model.calls.some((k) => k.ok && k.from === 'cedar' && k.to === 'dogwood' && k.startedAt < TOMORROW_8AM) && c.model.schedule.some((s) => s.from === 'birch') },
    { text: 'It is in your friend’s mailbox on dogwood by 8 tomorrow morning', done: arrivedInTime },
  ],
  wall: {
    hit: (c) => c.sim.now > TOMORROW_8AM && !arrivedInTime(c),
    text(c) {
      const s = c.model.stats();
      const l = s.last;
      const took = l ? formatDuration(l.arrivedAt - l.sentAt) : null;
      return (
        (l
          ? `Your letter went ${l.route.join(' → ')} in ${took}, on ${l.route.length - 1} calls, and arrived from ${l.from}. `
          : `Your letter is still on its way: it moves only when each machine calls the next. `) +
        `The machines made ${s.calls} calls, ${s.callMinutes} minutes on the telephone, billed like ${s.cost.toFixed(1)} minutes at the day rate. ` +
        `And you had to know the whole path, ${FRIEND_PATH}, and the hour each machine called the next. Get one name wrong and the letter comes back; let a machine call before the letter has reached it and it waits a whole day. ` +
        `On the ARPANET since 1971 an address was one name: friend@host. Mail needed that everywhere: an address that says who and where, and a network that finds the way itself. It needs @ and names.`
      );
    },
  },
  next: 'z',
};

export const missions = [uucpMission];
