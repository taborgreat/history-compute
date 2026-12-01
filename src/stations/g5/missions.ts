/**
 * G5's mission (spec: "Send mail to another user. Then set up a script that
 * answers while you're asleep. The wall: only people on this machine: it
 * needs a network."). Goals are read from state only: the files on the
 * disk, the message, the model's counts.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, hours } from '../../core/time';
import { localtime } from '../../systems/unix';
import { USERS, type G5Model } from './model';

/** The message for the mission (it has no | { } ~ ` : the Model 33 has no keys for them). */
export const MAIL_MESSAGE = 'Meet me at the lab at nine tomorrow.';
/** Your friend's reply, which your script answers. */
export const FRIEND_REPLY = 'Got it. Lunch after?';

type Ctx = MissionContext<G5Model>;

const hhmm = (c: Ctx, t: number) => {
  const l = localtime(c.model.kernel.unixTime() - Math.round((c.sim.now - t) / 1e6), c.model.edition.tz);
  return `${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`;
};

export const answerMission: MissionDef<G5Model> = {
  id: 'mail-and-answer',
  version: 'v7',
  brief:
    'Tuesday 16 January 1979, 17:30, at Bell Labs in Murray Hill. Your friend sam is out until evening. At your Model 33 (tty00), log in as pat. ' +
    'Send the message with mail sam: type it, then a line holding only a full stop. ' +
    'Then leave a script to answer him while you are asleep: ed answer, a, the script’s lines (the Bench lists them), a full stop, w, q. ' +
    'Ask cron to run it every minute: su (root’s password is bell), ed /usr/lib/crontab, a, * * * * * sh /usr/pat/answer, a full stop, w, q, then ^D twice to log out. ' +
    'The Model 33 has no | key: type \\! for it.',
  setup(thread) {
    thread.setPlaces({ you: 'Bell Labs, Murray Hill: your office', friend: 'Bell Labs, Murray Hill: down the corridor' });
    thread.write(MAIL_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 17.5;
    // sam comes in at nine in the evening, reads it, and answers
    c.model.friendComes(hours(3.5), { reply: FRIEND_REPLY });
  },
  goals: [
    {
      text: 'Mail your message to sam: it waits in his mailbox file, /usr/spool/mail/sam',
      done: (c) => c.courier.allSent && c.model.stats().mailedAt !== null,
    },
    {
      text: 'Leave a script that answers, and a line in /usr/lib/crontab that runs it every minute',
      done: (c) => c.model.stats().cronLine !== null && (c.model.unix.fs.readFile(`/usr/${USERS.you.name}/answer`) ?? '').includes('mail'),
    },
    {
      text: 'While you are logged out, sam replies, and your script answers him by itself',
      done: (c) => c.model.stats().answeredAt !== null && c.model.stats().answeredWhileAway,
    },
  ],
  wall: {
    text(c: Ctx) {
      const s = c.model.stats();
      const waited = s.mailedAt !== null && s.readAt !== null ? formatDuration(s.readAt - s.mailedAt) : 'until he logged in';
      const answered = s.answeredAt !== null ? ` At ${hhmm(c, s.answeredAt)}, with you asleep, cron ran your script: it saw sam’s reply in your mailbox and mailed him an answer, signed From daemon, the user cron runs commands as.` : '';
      return (
        `Your letter waited ${waited} in sam’s mailbox, a file on the PDP-11’s disk, until he logged in on the same machine and ran mail.${answered} ` +
        `Everything here happened inside one computer: ${s.loggedIn.length || 2} people logged in, a mailbox per person, a clock daemon. ` +
        `Mail could reach anyone with an account on this PDP-11 and no one else: a friend at another university, on another Unix machine, was out of reach. It needs a network.`
      );
    },
  },
  next: 'g6',
};

export const missions = [answerMission];
