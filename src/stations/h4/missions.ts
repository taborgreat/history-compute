/**
 * H4's mission (spec: "Deliver the message over a link that loses one packet
 * in five. The wall: Addresses are numbers people can't remember: it needs
 * names."). Goals are read from the message and the model's state only.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { H4Model } from './model';

export const MISSION_TEXT = 'Got here over a noisy line: every byte numbered, acknowledged, and sent again when lost.';

type Ctx = MissionContext<H4Model>;

function arrivedWhole(c: Ctx): boolean {
  const m = c.message;
  if (!m || !c.courier.allSent) return false;
  const want = decodeAscii(encodeAscii(m.text, { version: 1967, substitute: '?' }), { version: 1967 });
  return m.received === want;
}

export const tcpMission: MissionDef<H4Model> = {
  id: 'noisy-line',
  version: 'v3',
  brief:
    'It is 1 January 1983 and the ARPANET runs on TCP/IP alone. Your computer is on an Ethernet; your friend’s is at the far end of a leased line that loses one packet in five. Send your message: TCP numbers every byte, and whatever the line loses it sends again.',
  setup(thread) {
    thread.setPlaces({ you: 'your lab', friend: 'the far end of the leased line' });
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.setLoss(0.2);
  },
  goals: [
    { text: 'The handshake: SYN, SYN-ACK, ACK, and both computers know each other’s starting numbers', done: (c) => c.model.everOpened },
    {
      text: 'The line loses a packet, and TCP sends it again when no acknowledgment comes (watch the Wire lens)',
      done: (c) => c.model.transfers.some((t) => t.lost > 0 && t.resent > 0),
    },
    {
      text: 'Your whole message arrives byte for byte, over a line losing one packet in five',
      done: (c) => arrivedWhole(c) && c.model.loss >= 0.2 && c.model.transfers.some((t) => t.kind === 'message' && t.identical === true),
    },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const last = [...m.transfers].reverse().find((t) => t.kind === 'message' && t.doneAt !== null) ?? m.current;
      const all = m.transfers;
      const lost = all.reduce((s, t) => s + t.lost, 0);
      const resent = all.reduce((s, t) => s + t.resent, 0);
      const bytes = last?.bytes.length ?? 0;
      const took = last && last.doneAt !== null ? formatDuration(last.doneAt - last.startedAt) : null;
      return (
        `Your ${bytes} bytes arrived in order and exact${took ? ` in ${took}` : ''}: the line lost ${lost} packet${lost === 1 ? '' : 's'} on the way and TCP sent ${resent} segment${resent === 1 ? '' : 's'} again. ` +
        `But to reach your friend you gave a number: ${m.shown('B')}, through a gateway at ${m.shown('G1')}. Every host on the internet had a number like it, and people kept a list of names for the numbers ` +
        `(HOSTS.TXT, one file copied from the Network Information Center to every host by hand and by FTP). By 1983 there were hundreds of hosts and the list could not keep up. Addresses are numbers people can’t remember: the internet needs names.`
      );
    },
  },
  next: 'z',
};

export const missions = [tcpMission];
