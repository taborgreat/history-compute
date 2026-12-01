/**
 * H5's mission (spec: "Send your message from home at 300 baud through a
 * noisy line. The wall: Slow, and noise garbles it."). Goals are read from
 * the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { H5Model } from './model';

export const MISSION_TEXT = 'Calling from home. The line crackles, but you can read me.';

type Ctx = MissionContext<H5Model>;

/** How much of the message reached the computer: characters in order (garbled ones count as missing). */
function share(c: Ctx): number {
  const m = c.message;
  if (!m) return 0;
  const want = m.text.toUpperCase().replace(/\s+/g, ' ').trim();
  const got = m.received.toUpperCase().replace(/\s+/g, ' ').trim();
  if (!want.length) return 0;
  // the longest common subsequence: what survived the noise, in order
  const a = want;
  const b = got.slice(0, want.length * 2);
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length] / a.length;
}

export const modemMission: MissionDef<H5Model> = {
  id: 'noisy-call',
  brief:
    'An evening at home in the early 1970s: your VT05, an acoustic coupler and the telephone. Dial the computer centre (555-3100), wait for its whistle, press the handset into the coupler, and send your message at 300 baud. Tonight the line is noisy.',
  setup(thread) {
    thread.setPlaces({ you: 'home', friend: 'the computer centre' });
    thread.write(MISSION_TEXT);
  },
  start(c) {
    c.model.setNoise('noisy');
  },
  goals: [
    { text: 'Dial the computer: your pulses are counted at the exchange, and the computer’s data set answers with its whistle', done: (c) => c.model.dialled === '5553100' && (c.model.stage === 'answered' || c.model.stage === 'connected') },
    { text: 'Press the handset into the coupler: both carrier lamps light', done: (c) => c.model.stage === 'connected' && c.model.line.up },
    {
      text: 'Send your message: it crosses as tones and prints at the computer centre, noise and all',
      done: (c) => c.courier.allSent && c.model.messages.length > 0 && share(c) >= 0.6,
    },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const msg = c.message?.text.length ?? 0;
      const secs = msg / 30;
      return (
        `Your ${msg} characters took ${secs.toFixed(1)} s on the line alone at 300 baud, 30 characters a second${s.typingTime !== null ? ` (${formatDuration(s.typingTime)} from your first key to the last character in)` : ''}; ` +
        `a page of text would take over a minute. And the line garbled ${s.garbledOut} character${s.garbledOut === 1 ? '' : 's'} on the way to the computer and ${s.garbledEcho} on the way back (${s.clicks} click${s.clicks === 1 ? '' : 's'}, ${s.dropouts} drop-out${s.dropouts === 1 ? '' : 's'}). ` +
        `Nothing on this call notices a wrong character: the computer stores what it hears. Slow, and noise garbles it. Programs that called each other at night would pack their bytes into packets with checksums, and send again whatever the noise spoiled.`
      );
    },
  },
  next: 'h6',
};

export const missions = [modemMission];
