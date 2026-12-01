/**
 * M7 · Logarithms, tables and human computers (1614–1790s).
 *
 *   v1 Napier's tables: a computer multiplies with a book of (Briggs's) logarithms
 *   v2 the slide rule (parts/slide-rule): the same product in seconds, to three figures
 *   v3 Prony's table factory: three ranks of people make a whole table and check it by differences
 *
 *   model.ts     the bench: the machine in front of you, the letter post (post.ts), the adapter
 *   logtable.ts  the printed table and how it is read; tables.ts, rule.ts, workshop.ts the three jobs
 *   view*.ts     the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountM7Code } from './code';
import { createM7, type M7Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildM7View } from './view';

export default defineStation<M7Model>({
  id: 'm7',
  model: createM7,
  view: buildM7View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountM7Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['log-table'] },
    v2: { glow: ['slide-rule'] },
    v3: { glow: ['workshop'] },
  },
  tour: [
    { target: 'log-table', view: 'The page', versions: ['v1'], text: "A book of seven-figure logarithms of the kind Briggs began in 1617: each line a number's first four figures, each column the fifth, each entry the last figures of its logarithm. The computer finds a number here, and adds the proportional part for its last two figures." },
    { target: 'napier-1614', view: "Napier's book", versions: ['v1'], text: "Napier's own book of 1614 tabulated the logarithms of sines, and his logarithms fall as the number rises. Briggs's base-10 logarithms, the ones in the open book, are what people used for three centuries." },
    { target: 'tables', view: 'The worksheet', versions: ['v1'], text: 'The worksheet: two logarithms looked up, added, and the sum looked up backwards. A multiplication has become an addition and four look-ups. Press Work it through, or step it.' },
    { target: 'slide-rule', view: 'The slide rule', versions: ['v2'], text: 'The slide rule: its scales are logarithms laid out as lengths, so sliding one along another adds them. Drag the slide and the cursor; open Inside to see the two lengths that add.' },
    { target: 'workshop', view: 'The room', versions: ['v3'], text: "Prony's workshop: a few mathematicians choose the formulas, planners turn them into starting values and differences, and the workers, many of them out-of-work hairdressers by one account, only add. Set the ranks and begin." },
    { view: 'The board', versions: ['v3'], text: 'The board: the table as it is made, sheet by sheet. A planner checks each sheet by its differences; where a slip got in, the rows after it are added again.' },
    { target: 'letters', view: 'The letter', text: 'The question came by letter, and the answer goes back the same way: written in ink, carried by a boy.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 3600, 86400], initial: 1 },
  then: THEN,
});
