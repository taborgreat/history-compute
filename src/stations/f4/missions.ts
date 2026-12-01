/**
 * F4's mission (spec: "Move your mailing program to the bigger model without
 * changing it. The wall: still one central machine, still batch."). Goals are
 * read from the two models' runs: the same program bytes, the same output
 * bytes, and the numbers that differ.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { F4Model } from './model';

export const MISSION_MESSAGE = 'Our new System/360 prints the letters now. Same program, any model.';

type Ctx = MissionContext<F4Model>;

const done = (c: Ctx, which: '30' | '75') => (which === '30' ? c.model.m30 : c.model.m75).runs.some((r) => r.done && r.letters > 0);

export const moveMission: MissionDef<F4Model> = {
  id: 'bigger-model',
  brief:
    'Your mailing program runs on the Model 30, the small machine of the family. The company has a Model 75 now. Run the program on the Model 30, then move it to the Model 75 without changing a byte, and check that the two printouts are the same.',
  setup(thread) {
    thread.setPlaces({ you: 'the data centre', friend: 'Anytown' });
    thread.write(MISSION_MESSAGE);
  },
  goals: [
    { text: 'Run the mailing program on the Model 30', done: (c) => done(c, '30') },
    { text: 'Run the same program, unchanged, on the Model 75', done: (c) => done(c, '75') && !!c.model.compare()?.sameProgram },
    { text: 'The two printouts are the same, byte for byte', done: (c) => !!c.model.compare()?.identical },
  ],
  wall: {
    hit: (c) => !!c.model.compare()?.identical,
    text(c) {
      const k = c.model.compare();
      if (!k) return 'Still one central machine, still batch.';
      const [i30, i75] = k.instr;
      const [s30, s75] = k.steps;
      const [b30, b75] = k.busyUs;
      const [e30, e75] = k.elapsed;
      return (
        `Both models obeyed the same ${i30.toLocaleString('en-US')} instructions${i30 === i75 ? '' : ` (${i75.toLocaleString('en-US')} on the 75)`} and printed the same bytes. ` +
        `The Model 30 did them in ${s30.toLocaleString('en-US')} microinstructions of 0.75 µs, ${formatDuration(b30)} of its CPU; the Model 75 in ${s75.toLocaleString('en-US')} machine cycles of 195 ns, ${formatDuration(b75)}: ${Math.round(b30 / Math.max(1, b75))} times faster. ` +
        `Yet the letters took ${formatDuration(e30)} on one and ${formatDuration(e75)} on the other: the card reader and the printer set the pace. ` +
        'Moving up the family cost nothing: no program rewritten, which is what IBM had bet the company on. But it is still one central machine in a room, run one job at a time by its operators; your deck still waits its turn in the queue, and nobody can sit at it and ask a question. The answers came two ways: share the big machine (time-sharing), and make machines small and cheap enough for one person, down to a processor on a single chip.'
      );
    },
  },
  next: 'j1',
};

export const missions = [moveMission];
