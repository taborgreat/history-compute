/**
 * M1 · Tally marks (tens of thousands of years ago): a bone, a flint blade, a
 * moon through the days, and a second person who carries the count on from
 * the bone alone.
 *
 *   model.ts     the bone, the blades, the moon, the two people, the adapter
 *   view.ts      the bench in 3D: the bone on its stone, the sky, the people
 *   code.ts      the Code lens (how the count is kept: grouping, effort per notch)
 *   missions.ts  count to the full moon; then.ts the Then panel
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { createTally, type TallyModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildTallyView } from './view';

export default defineStation<TallyModel>({
  id: 'm1',
  model: createTally,
  view: buildTallyView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  tour: [
    { target: 'bone', view: 'The bone', text: 'The bone: one notch for each day. Hold the space bar (or press on the bone) and your flint blade saws to and fro; about twenty strokes cut a notch clean.' },
    { target: 'blade', view: 'The bone', text: 'A flint blade: a flake struck from a flint core, its edge thinner than a steel knife’s.' },
    { target: 'sky', view: 'The sky', text: 'The moon through the days: a thin crescent on the first evening, full about two weeks later. Run the clock at 1 h/s or 1 day/s to let the days pass.' },
    { target: 'person:the second person', text: 'The second person: hand them the bone and they carry the count on, knowing only what the bone shows.' },
  ],
  speeds: { presets: [1, 10, 60, 3600, 86400], initial: 1 },
  then: THEN,
});
