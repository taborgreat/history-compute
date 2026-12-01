/**
 * H2's mission (spec: "Log in from UCLA to SRI, then send the first mail
 * between machines. The wall: One network, one protocol."). Goals are read
 * from the message and the model's state only.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { MissionContext, MissionDef } from '../../contracts/mission';
import type { H2Model } from './model';

export const MISSION_TEXT = 'Logged in to SRI from UCLA. Now mail goes between machines too.';

type Ctx = MissionContext<H2Model>;

function mailed(c: Ctx): boolean {
  const m = c.message;
  if (!m || !c.courier.allSent || !m.received) return false;
  const want = decodeAscii(encodeAscii(m.text.toUpperCase(), { version: 1967 }), { version: 1967 });
  return m.received.replace(/\s+/g, ' ').trim() === want.replace(/\s+/g, ' ').trim();
}

export const arpanetMission: MissionDef<H2Model> = {
  id: 'login-and-mail',
  brief: 'It is 29 October 1969, 22:30, and this time it works. At UCLA, log in to SRI’s computer through the IMPs: type LOG, a name ending in a full stop, a password ending in a full stop. Then, in 1971, mail your message to your friend at SRI, with an @.',
  setup(thread) {
    thread.setPlaces({ you: 'UCLA', friend: 'SRI' });
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.setEra('after-fix');
  },
  goals: [
    { text: 'Type LOG at UCLA: each letter crosses to SRI and comes back, and SRI types the rest of LOGIN', done: (c) => c.model.exec.state !== 'command' && !c.model.crashed },
    { text: 'Give a name and a password, each ending in a full stop: SRI says OK', done: (c) => c.model.loggedIn },
    { text: 'Mail your message to FRIEND@SRI (1971): it lands in the mailbox at SRI', done: mailed },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const rt = s.meanRoundTrip !== null ? Math.round(s.meanRoundTrip / 1000) : null;
      return (
        `${s.echoed} character${s.echoed === 1 ? '' : 's'} crossed from UCLA to SRI and came back` +
        `${rt !== null ? `, each in about ${rt} ms, most of it on the Model 33’s 110-baud line` : ''}; ` +
        `the IMPs carried ${s.packets} packets over ${s.hops} hops of leased line, acknowledging every one` +
        `${s.mails ? `, and your mail went to SRI as ${s.mailPackets} packet${s.mailPackets === 1 ? '' : 's'} with an @ in its address` : ''}. ` +
        `But every host here hands its messages to the same kind of IMP, over the same kind of line, and speaks the same host protocol, NCP. ` +
        `By 1973 ARPA had packet networks of other kinds coming, by radio and by satellite, each with its own rules, and a host on one could not reach a host on another. ` +
        `One network, one protocol: to join networks together, packets needed a protocol of their own that every network could carry.`
      );
    },
  },
  next: 'h3',
};

export const missions = [arpanetMission];
