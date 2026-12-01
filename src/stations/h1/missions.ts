/**
 * H1's mission (spec: "Get the message through when two links are cut
 * mid-send. The wall: An idea until someone builds the network.").
 * Goals are read from the message and the model's state only.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { H1Model } from './model';

export const MISSION_TEXT = 'The lines may be cut. Sent in blocks, this still arrives.';

type Ctx = MissionContext<H1Model>;

/** What your friend's teleprinter can print of the message (ASCII of 1963: capitals). */
function expected(c: Ctx): string {
  const m = c.message;
  return m ? decodeAscii(encodeAscii(m.text, { version: 1963 }), { version: 1963 }) : '';
}

function whole(c: Ctx): boolean {
  const m = c.message;
  return !!m && c.courier.allSent && m.received.length > 0 && m.received === expected(c);
}

export const survivalMission: MissionDef<H1Model> = {
  id: 'survive',
  setup(thread) {
    thread.setPlaces({ you: 'Node A', friend: 'Node H' });
    thread.write(MISSION_TEXT);
  },
  goals: [
    { text: 'Send the message from A: it leaves as numbered blocks', done: (c) => c.courier.allSent && (c.message?.sent ?? 0) > 0 },
    { text: 'Cut two links (click them) while its blocks are on their way', done: (c) => c.model.stats().cutsMidSend >= 2 },
    { text: 'It arrives whole at H, put back in order by number', done: whole },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const took = s.took !== null ? formatDuration(s.took) : 'a few milliseconds';
      return (
        `Your message went as ${s.blocks} blocks of 1024 bits. ${s.cutsMidSend} link${s.cutsMidSend === 1 ? ' was' : 's were'} cut while they were on their way; ` +
        `${s.resent} carbon cop${s.resent === 1 ? 'y' : 'ies'} went out again another way, ${s.detours} block${s.detours === 1 ? '' : 's'} took a longer path than the shortest (${s.shortest} hops), ` +
        `${s.outOfOrder} arrived ahead of a lower number and waited at H, and the whole message was there, in order, in ${took}. ` +
        `But only here. In 1964 Baran’s network was eleven volumes of reports and a computer simulation, and Davies’s 1966 proposal was a design: ` +
        `no one had built a network of computers that stored and forwarded blocks. That needed money, sites, leased lines and machines to do the switching; from 1968, ARPA paid for them.`
      );
    },
  },
  next: 'h2',
};

export const missions = [survivalMission];
