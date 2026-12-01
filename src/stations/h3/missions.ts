/**
 * H3's mission (spec: "Send while everyone else is sending. The wall: Local
 * only."). Goals are read from the message and the model's state only.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { STATIONS, type H3Model } from './model';

export const MISSION_TEXT = 'Everyone is on the Ether at once. Did this get through?';

type Ctx = MissionContext<H3Model>;

function whole(c: Ctx): boolean {
  const m = c.message;
  if (!m || !c.courier.allSent || !m.received) return false;
  return m.received === decodeAscii(encodeAscii(m.text, { version: 1967 }), { version: 1967 });
}

export const busyEtherMission: MissionDef<H3Model> = {
  id: 'busy-ether',
  version: 'v2',
  brief: 'Every other station on the cable is sending. Send your message to your friend’s station at the far end anyway (click your station, or press the space bar).',
  setup(thread) {
    thread.setPlaces({ you: 'Station 1', friend: `Station ${STATIONS}` });
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.everyoneElse(true);
  },
  goals: [
    { text: `Every other station is sending (${STATIONS - 1} of them)`, done: (c) => c.model.load >= STATIONS - 1 || c.model.stats().othersSending >= STATIONS - 1 },
    { text: 'Your frame goes out whole, collisions and all', done: (c) => c.model.stats().framesOut > 0 && c.model.stats().othersSending >= STATIONS - 1 },
    { text: 'Your friend’s station keeps it: the whole message arrives', done: whole },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const s = m.stats();
      const spec = m.spec;
      const pts = m.points();
      const best = pts.length ? Math.max(...pts.map((p) => p.throughput)) : null;
      const at = pts.length ? pts[pts.length - 1] : null;
      return (
        `With ${s.othersSending} other stations sending, your frame collided ${s.collisions} time${s.collisions === 1 ? '' : 's'}` +
        `${s.longestBackoff ? `, waited up to ${formatDuration(s.longestBackoff)} in backoff` : ''}` +
        `${s.givenUp ? `, was given up ${s.givenUp} time${s.givenUp === 1 ? '' : 's'} and sent again` : ''}` +
        `, and got through${s.took !== null ? ` in ${formatDuration(s.took)}` : ''}. ` +
        (best !== null && at ? `The cable carried good frames ${Math.round(at.throughput * 100)}% of the time at ${Math.round(at.load * 100)}% load (at best ${Math.round(best * 100)}%). ` : '') +
        `But all of it happened on ${m.segment.lengthM} m of coax. A collision has to reach the farthest station and come back within one slot, ${spec.slotUs} µs, ` +
        `which is what limits an Ethernet to a building or a campus: 2.5 km and 1024 stations at most. Your friend in another city, or a machine on the ARPANET, ` +
        `can’t be reached by a longer cable. Networks of different kinds have to be joined, and a packet passed from one to the next: TCP/IP.`
      );
    },
  },
  next: 'h4',
};

export const missions = [busyEtherMission];
