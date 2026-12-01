/**
 * G2's mission (spec: "Type a message and see it on the scope immediately;
 * then play Spacewar." Changed by the lead: then fly an orbit, in an original
 * demonstration, not the game. The wall: one person at a time on a machine
 * that costs a fortune). Goals are read from the machine's state only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import { typeable, type G2Model } from './model';

type Ctx = MissionContext<G2Model>;

/** The message as this typewriter can type it (no colon, no exclamation mark on the Soroban). */
function wanted(c: Ctx): string {
  return typeable(c.message?.text ?? '').trim();
}

/** Is the whole message on the scope, as typed? */
function onScope(c: Ctx): boolean {
  const want = wanted(c);
  if (!want) return false;
  const shown = c.model.screenText().replace(/\s+/g, ' ').trim();
  return shown.includes(want.replace(/\s+/g, ' '));
}

export const typeAndFly: MissionDef<G2Model> = {
  id: 'type-and-fly',
  brief:
    'You have the PDP-1 to yourself tonight. Type your message on the console typewriter: the typewriter program puts every letter on the scope as you strike it. Then read in the orbit tape and fly the rocket once round the star with control box 1 (turn with the arrow keys, thrust with the up arrow, or use the box itself).',
  setup(thread) {
    thread.setPlaces({ you: 'MIT, Building 26', friend: 'Cambridge' });
  },
  goals: [
    { text: 'Type your message: every letter is on the scope', done: onScope },
    {
      text: 'Each letter was on the scope within a tenth of a second of the key',
      done: (c) => onScope(c) && c.model.latencies.length > 0 && Math.max(...c.model.latencies) < 100_000,
    },
    { text: 'Read in the orbit tape', done: (c) => c.model.program === 'orbit' },
    { text: 'Fly the rocket once round the star', done: (c) => c.model.program === 'orbit' && c.model.orbit.best >= 1 },
  ],
  wall: {
    text(c) {
      const m = c.model;
      const lat = m.latencies.length ? Math.max(...m.latencies) : null;
      const used = formatDuration(c.sim.now);
      return (
        `Every letter was on the scope ${lat !== null ? `within ${(lat / 1000).toFixed(0)} ms of its key` : 'as you typed it'}, and the rocket went round the star at ${m.frame.fps.toFixed(0)} frames a second, ` +
        `${m.frame.pointsPerFrame} points a frame at 50 µs each, with the arithmetic in between. No batch, no operator, no waiting: you typed, it answered. ` +
        `But for ${used} the whole machine was yours alone: ${m.runner.count.toLocaleString('en-GB')} instructions, all for one person. ` +
        `A PDP-1 cost $120,000 in 1960, and DEC sold 53 of them. At MIT students signed up for it an hour at a time, and the hackers worked through the night to get more. ` +
        `One person at a time, on a machine that cost a fortune: what if it could switch between many people, many times a second?`
      );
    },
    hit: (c) => c.model.program === 'orbit' && c.model.orbit.best >= 1,
  },
  next: 'g3',
};

export const missions = [typeAndFly];
