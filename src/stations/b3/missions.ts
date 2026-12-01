/**
 * B3's mission (spec: "Dial your friend's two-digit number. Dial too fast
 * between digits and see what happens. The wall: one call holds one whole
 * circuit, and it carries only voice."). Goals read the message and the model.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { ExchangeModel } from './model';

type Ctx = MissionContext<ExchangeModel>;

export const DIAL_MESSAGE = 'Supper at seven on Friday? Bring your cousin.';

export const dialMission: MissionDef<ExchangeModel> = {
  id: 'dial',
  version: 'v2',
  brief:
    'An evening about 1910, in a town with an automatic exchange: no operator. Lift the receiver and dial your friend, 47, on the dial (or let the hand do it with “Call 47”). When they answer, tell them the message. Then try sending the two digits too close together: a dial won’t let you (its plate must run home first), so tap them out on the hook (hold H, or “Tap 47 fast”) with hardly a pause between, and watch where the wipers go.',
  setup(thread) {
    thread.setPlaces({ you: 'your house on Elm Street', friend: 'across town' });
    thread.write(DIAL_MESSAGE);
  },
  start(c) {
    c.sim.clockStart = 19.5;
  },
  goals: [
    { text: 'Dial 47: the wipers stop on your friend’s line and it rings', done: (c) => c.model.reachedFriend },
    { text: 'Tell your friend the message', done: (c) => c.courier.allSent && (c.message?.received.length ?? 0) > 0 },
    { text: 'Send two digits too close together and see them run into one', done: (c) => c.model.merges > 0 },
  ],
  wall: {
    text(c: Ctx) {
      const m = c.model;
      const s = m.stats();
      const merged = m.sentDigits.find((d) => d.merged);
      const prev = merged ? m.sentDigits[m.sentDigits.indexOf(merged) - 1] : null;
      const run =
        merged && prev && prev.digit !== null && merged.digit !== null
          ? `When you sent ${prev.digit} and ${merged.digit} with too short a pause, the switch counted ${prev.pulses + merged.pulses} pulses as one digit: it knows where a digit ends only by the pause after it. `
          : merged
            ? 'When your taps ran together, the switch counted them as one digit: it knows where a digit ends only by the pause after it. '
            : '';
      const words = s.wordsSaid;
      return (
        run +
        `Your call held your switch, its relays and its magnets for ${formatDuration(s.heldFor)}; they moved for about ${formatDuration(s.movingFor)} of that (${s.strokes} strokes up and round). ` +
        `For all the rest the whole circuit sat waiting, yours alone: while you talked nobody else could use your connector, and nobody else could reach your friend. ` +
        `And all it carried was a voice: ${words} word${words === 1 ? '' : 's'}, gone as they were said. Nothing was written down and nothing was kept; had your friend been out, the message would have waited nowhere. ` +
        `One call, one whole circuit, and only voice: the crossbar would share the deciding (B4), and much later the lines themselves would be shared, a packet at a time.`
      );
    },
  },
  next: 'b4',
};

export const missions = [dialMission];
