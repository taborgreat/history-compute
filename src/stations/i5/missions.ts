/**
 * I5's mission: read your mail from someone else's workstation.
 *
 * Your friend writes to you from their Sun (sun2), then leaves the window
 * system, logs out and goes home. You are in their room: log in at their
 * Sun as yourself. Their machine reads your ~/.profile and ~/.suntools from
 * the server, so your own windows come up; your mail tool reads your
 * mailbox from the server; the letter is there. The wall: the Sun found the
 * server by its name in /etc/hosts, a file kept by hand on every machine.
 */
import type { MissionDef } from '../../contracts/mission';
import { ETC_HOSTS, FS } from './lab';
import type { I5Model } from './model';

/** The friend's letter, when the thread has no message to you. */
export const FRIEND_LETTER = 'Lunch on Thursday? Meet me by the lab at noon.';

export const readElsewhere: MissionDef<I5Model> = {
  id: 'read-elsewhere',
  brief: 'Your friend writes to you from their Sun (sun2), then goes home. Their Sun is free: log in there as yourself (type “you” at its login, or press “Log in here”), and read the letter in your mail tool.',
  setup(thread) {
    const m = thread.current;
    if (!m || m.from !== 'friend' || m.to !== 'you' || m.sent > 0) thread.write(FRIEND_LETTER, { from: 'friend', to: 'you', station: 'i5', who: thread.person('friend')?.name ?? 'your friend' });
  },
  start({ model }) {
    model.arrangeMission();
  },
  goals: [
    { text: 'Your friend’s letter reaches the server (sent from sun2)', done: ({ model }) => model.stats().smtpLetters > 0 },
    { text: 'Log in at your friend’s Sun (sun2) as “you”', done: ({ model }) => model.desks.sun2.sun.sessionUser === 'you' },
    { text: 'Read the letter on sun2’s screen', done: ({ model }) => model.readAt('sun2', 'you') },
  ],
  wall: {
    text: ({ model }) => {
      const s = model.stats();
      const lines = ETC_HOSTS.split('\n').filter((l) => /^\d/.test(l));
      const fsLine = lines.find((l) => /\sfs\s/.test(l + ' ')) ?? '';
      return `Your home directory, your windows and your mail followed you to a desk that isn't yours: sun2 made ${s.callsFrom.sun2} NFS calls to the server for you (${Object.entries(s.byProc).map(([p, n]) => `${n} ${p}`).join(', ')}), ${s.nfsBytes.toLocaleString('en-US')} bytes of RPC. But sun2 found the server at all only because one line of its /etc/hosts says so: “${fsLine.replace(/\t+/g, ' ').trim()}”. That file is ${lines.length} lines typed by hand, and every machine keeps its own copy: add a machine to the lab and someone edits three files; a machine at another university isn't in it unless someone adds its name and number (the Internet's own list, HOSTS.TXT, was fetched from SRI-NIC and turned into /etc/hosts the same way, and it couldn't keep up). Names need a service of their own: the Domain Name System (1983–87).`;
    },
  },
  next: 'z',
};

export const missions = [readElsewhere];
export { FS };
