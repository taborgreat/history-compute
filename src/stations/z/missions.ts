/**
 * Z's mission (spec: "A day in the lab: get the team's message to another
 * university by morning. The wall: Names still kept by hand, and no way to
 * just put something up for anyone to read: DNS and the Web."). Goals are
 * read from the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration, hours } from '../../core/time';
import { FAR_NAME, START_HOUR } from './lab';
import type { ZModel } from './model';

export const MISSION_TEXT = 'Everything compiles. The tape goes out on Friday, and the printer driver is fixed.';

type Ctx = MissionContext<ZModel>;

/** 8 tomorrow morning, in sim time (the bench starts at 9 on Tuesday). */
export const TOMORROW_8AM = hours(24 - START_HOUR + 8);

const arrived = (c: Ctx) => {
  const s = c.model.stats();
  return s.arrivedAt !== null && s.arrivedAt <= TOMORROW_8AM;
};

export const dayMission: MissionDef<ZModel> = {
  id: 'by-morning',
  brief:
    'Tuesday 14 October 1986, nine in the morning. Five of you share the VAX from VT100s, and pat has the Sun. Some time today, write the team’s letter to your friend at another university: on your terminal, Mail team hostvax!friend (team is everyone here, by sendmail’s aliases; hostvax!friend is the path for UUCP). Your friend must have it by 8 tomorrow morning. The VAX calls hostvax only at night, through the modem, when the calls are cheap.',
  setup(thread) {
    thread.setPlaces({ you: 'the lab (labvax)', friend: `another university (${FAR_NAME})` });
    thread.write(MISSION_TEXT);
  },
  goals: [
    {
      text: 'Mail the letter to team hostvax!friend: a copy for each of you, one by SMTP to the Sun, and a job in the UUCP spool',
      done: (c) => c.courier.allSent && c.model.stats().queuedAt !== null,
    },
    {
      text: 'At night labvax dials hostvax through the modem, and the letter goes out',
      done: (c) => c.model.uucp.calls.some((k) => k.ok && k.out > 0),
    },
    { text: 'It is in your friend’s mailbox at hostvax by 8 tomorrow morning', done: arrived },
  ],
  wall: {
    hit: (c) => c.sim.now > TOMORROW_8AM && !arrived(c),
    text(c) {
      const s = c.model.stats();
      const waited = s.queuedAt !== null && s.arrivedAt !== null ? formatDuration(s.arrivedAt - s.queuedAt) : null;
      const speed =
        s.aloneS !== null && s.togetherS !== null
          ? `A compile took ${s.aloneS.toFixed(1)} s alone and ${s.togetherS.toFixed(1)} s with five at once${s.nightS !== null ? `, ${s.nightS.toFixed(1)} s at night` : ''}; the load average reached ${s.peakLoad.toFixed(2)}. `
          : '';
      return (
        speed +
        (waited
          ? `Your letter waited ${waited} between the spool and your friend’s mailbox, and crossed in ${s.callMinutes} minute${s.callMinutes === 1 ? '' : 's'} of night calls at 300 bits a second, billed like ${s.cost.toFixed(1)} minutes at the day rate. `
          : 'Your letter is still waiting for the night’s call. ') +
        `And every name it needed was kept by hand: ${s.handKept} lines of /etc/hosts, the aliases and L.sys, and you had to know the path to hostvax. ` +
        'There was no way to look a machine up by name across the network, and no way to put the letter up once, at a name, for anyone to come and read. Next: names in a tree, each part answered by its own server (DNS), and then the Web.'
      );
    },
  },
  next: 'h8',
};

export const missions = [dayMission];
