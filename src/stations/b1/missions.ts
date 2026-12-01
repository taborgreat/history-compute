/**
 * B1's mission (spec: "Tell a friend your news. Then try it when they're not
 * home. The wall: There's nowhere for the message to wait."). Goals are read
 * from the message and the model's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { spokenWords } from './common';
import type { TelephoneLineModel } from './model';

export const NEWS = 'I got the job at the bank! I start on Monday. Come to dinner on Sunday and we will celebrate.';

type Ctx = MissionContext<TelephoneLineModel>;

/** Rings with nobody home that make the second call. */
export const RINGS_TO_GIVE_UP = 3;

const heardEnough = (c: Ctx) => {
  const words = spokenWords(c.message?.text ?? '').length;
  return c.courier.allSent && words > 0 && c.model.stats.messageWordsCaught >= Math.ceil(words * 0.9);
};

export const newsMission: MissionDef<TelephoneLineModel> = {
  id: 'news',
  brief:
    'Ring your friend in Cambridge: turn the crank on your bell box (or hold the space bar). When they answer, tell them your news, then hang up. Later your friend goes out for the evening: call again.',
  setup(thread) {
    thread.setPlaces({ you: 'Boston', friend: 'Cambridge' });
    thread.write(NEWS);
  },
  start(c) {
    c.model.configure({ friendHome: true });
    c.model.leavesAfterCall = true;
  },
  goals: [
    { text: 'Ring your friend and talk when they answer', done: (c) => c.model.stats.answered > 0 },
    { text: 'Tell your news: your friend hears it, word by word', done: heardEnough },
    {
      text: `Hang up. When your friend has gone out, call again: ring ${RINGS_TO_GIVE_UP} times`,
      done: (c) => c.model.stats.ringsWhileOut >= RINGS_TO_GIVE_UP,
    },
  ],
  wall: {
    hit: (c) => c.model.stats.ringsWhileOut >= RINGS_TO_GIVE_UP,
    text(c) {
      const s = c.model.stats;
      const secs = s.messageStartedAt !== null && s.messageEndedAt !== null ? (s.messageEndedAt - s.messageStartedAt) / 1e6 : null;
      const wpm = secs && secs > 0 ? Math.round(s.messageWords / (secs / 60)) : null;
      const mA = (c.model.workingCurrent() * 1000).toFixed(0);
      const said =
        s.messageWords > 0
          ? `You said ${s.messageWords} words${secs ? ` in ${secs.toFixed(1)} seconds (about ${wpm} words a minute)` : ''}, and your friend heard ${s.messageWordsCaught} of them as you said them` +
            `${s.repeats ? `, after asking ${s.repeats} time${s.repeats > 1 ? 's' : ''} "What was that?"` : ''}: your voice went down ${c.model.config.miles} miles of wire as a ${mA} mA current rising and falling with it. `
          : '';
      const dead = s.wordsIntoDeadLine ? ` The ${s.wordsIntoDeadLine} words you said into it went nowhere: with no one to lift the receiver, the circuit was open and no current flowed at all.` : '';
      return (
        said +
        `Then your friend went out. You rang ${s.ringsWhileOut} times, ${s.ringSecondsWhileOut.toFixed(0)} seconds of ringing, and the bell rang in an empty room.${dead} ` +
        'A telephone carries a voice only while someone is listening at the other end. Nothing on the line can hold a word: no paper, no clerk, no strip of tape. People sent a telegram instead, or a note by messenger, or called again later.'
      );
    },
  },
  next: 'b2',
};

export const missions = [newsMission];
