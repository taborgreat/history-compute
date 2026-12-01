/**
 * G3's mission (spec: "Leave a message for a colleague who logs in later. The
 * wall: only people on the same computer can reach each other."). Goals are
 * read from state only: the message, the files, the model's counts.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, minutes } from '../../core/time';
import type { G3Model } from './model';

/** The message for the mission (the colon has no code in CTSS's six-bit BCD). */
export const MAIL_MESSAGE = 'Lunch at Walker, 12:15. Bring the listing.';

type Ctx = MissionContext<G3Model>;

export const leaveMessageMission: MissionDef<G3Model> = {
  id: 'leave-a-message',
  version: 'v2',
  brief:
    'Tuesday, 12 October 1965, 11:15. Your colleague COLE is at a seminar and will be back at a terminal around 11:40. Leave a message they will find. ' +
    'At your Model 33 (tty1), log in: LOGIN T0204 ADAMS, then your password, ROSE. Write the message into a file: EDL NOTE BCD, type it, an empty line, then FILE. ' +
    'Send it with MAIL NOTE BCD T0204 2970 (COLE’s problem and programmer numbers), and LOGOUT. Then watch tty4.',
  setup(thread) {
    thread.setPlaces({ you: 'the terminal room, Building 26, MIT', friend: 'a seminar at Tech Square, MIT' });
    thread.write(MAIL_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 11.25;
    c.model.colleagueComes(minutes(25));
  },
  goals: [
    {
      text: 'Write the message into a file of yours (EDL, then FILE)',
      done: (c) => c.courier.allSent && c.model.stats().filedAt !== null,
    },
    {
      text: 'MAIL it to your colleague, T0204 2970: it waits in their MAIL BOX file',
      done: (c) => c.model.stats().mailedAt !== null,
    },
    {
      text: 'Your colleague logs in later, is told YOU HAVE MAIL BOX, and prints it',
      done: (c) => c.model.stats().readAt !== null && (c.message?.received.trim().length ?? 0) > 0,
    },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const ctss = c.model.ctss;
      const waited = s.mailedAt !== null && s.readAt !== null ? formatDuration(s.readAt - s.mailedAt) : 'until they logged in';
      const when = s.toldAt !== null ? ` at ${ctss.clock(s.toldAt).replace(/^(\d\d)(\d\d)\.\d$/, '$1:$2')}` : '';
      const dropped = s.dropped ? ` The ${[...new Set(s.dropped)].map((ch) => (ch === ' ' ? 'space' : ch)).join(' ')} you typed never reached the file: CTSS kept text in six-bit BCD, which has no code for it.` : '';
      return (
        `Your message waited ${waited} in COLE’s MAIL BOX, a file on the 7094’s 1301 disk, until they logged in${when} on the same machine and printed it.${dropped} ` +
        `It could reach anyone with an account on this one computer: ${s.usersAtMail || s.loggedIn} people were logged in when you sent it, and CTSS let about 30 on at once. ` +
        `People at Bell Labs dialled in from New Jersey to use this very machine; but anyone on another computer was out of reach. There was no way for one computer’s mail to get to another: only people on the same computer could reach each other.`
      );
    },
  },
  next: 'g4',
};

export const missions = [leaveMessageMission];
