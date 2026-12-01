/**
 * I2's mission (spec: "Draw a map to your house with the light pen. The
 * wall: one machine in a lab."). A side station: the map goes with the
 * message; it doesn't carry it. Goals are read from the drawing only.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import type { I2Model } from './model';

type Ctx = MissionContext<I2Model>;

const page = (c: Ctx) => c.model.stats();

export const mapMission: MissionDef<I2Model> = {
  id: 'map-to-your-house',
  brief:
    'Draw a map to your house to go with your message. Hold the light pen to the scope (press and drag on it), press DRAW (or d) to start a street and lift the pen to end it; DRAW again goes on from where you are. ' +
    'Make two streets parallel: aim at one, press PARALLEL (p), aim at the other, press PARALLEL again. Put your house at the end with INSTANCE (i), and mark a landmark with CIRCLE CENTER (c) and DRAW.',
  setup(thread) {
    thread.setPlaces({ you: 'Lincoln Laboratory, Lexington', friend: 'Cambridge' });
  },
  start(c) {
    c.model.clearPage();
  },
  goals: [
    { text: 'Draw at least four streets (lines) on the page', done: (c) => page(c).lines >= 4 },
    { text: 'Keep two of them parallel (a P constraint)', done: (c) => [...c.model.drawing.constraints.values()].some((k) => k.type === 'P' && k.picture === c.model.page) },
    { text: 'Put your house on the map (an instance of the house)', done: (c) => page(c).instances >= 1 },
    { text: 'Mark a landmark with a circle', done: (c) => page(c).circles >= 1 },
  ],
  wall: {
    text(c) {
      const s = page(c);
      const ms = s.cycleUs / 1000;
      return (
        `Your map is ${s.lines} streets, ${s.circles} circle${s.circles === 1 ? '' : 's'}, ${s.instances} house${s.instances === 1 ? '' : 's'} and ${s.constraints} constraint${s.constraints === 1 ? '' : 's'}: ${s.spots} spots in the display file, shown at 20 µs each, so the scope goes round it every ${ms.toFixed(1)} ms (${(1000 / Math.max(1, ms)).toFixed(0)} times a second${ms > 40 ? ', and it flickers' : ''}). ` +
        `The computer kept your parallel streets parallel by relaxation: ${s.sweeps} sweeps, ${s.steps} steps so far. ` +
        'But it is all in the memory of one machine in one lab: the TX-2 at Lincoln Laboratory, with its 70,000 words of core and its one scope. Your friend can’t see the map unless they come to Lexington, or you photograph the screen or plot it on paper. ' +
        'Drawing by pointing had to wait for machines more people could have, and for a pointer that didn’t need the beam to find it.'
      );
    },
  },
  next: 'i3',
};

export const missions = [mapMission];
