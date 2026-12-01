/**
 * D1 · Boole's algebra (1847, 1854). A chalkboard: write an expression (today's
 * notation or Boole's own) and see its truth table and its simplification, law
 * by law. The routing rule as logic: a clerk works its table by hand and
 * applies it to the telegram on his desk; the operator sends it by that line.
 *
 *   board.ts   reading the board (the parts' algebra, src/parts/logic/expr.ts)
 *   model.ts   the clerk, the office, the lenses (the operator keys at the shared
 *              sending position, src/parts/office)
 *   chalk.ts   drawing the board; view.ts the bench; code.ts the lens
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD1, type D1Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD1View } from './view';

export default defineStation<D1Model>({
  id: 'd1',
  model: createD1,
  view: buildD1View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'chalkboard', view: 'The chalkboard', text: 'The chalkboard: an expression, its truth table (a column for every part, worked from the ones before), and on the right its simplification, each step with the law it used. Write on it in the panel below right, or in the Code lens.' },
    { view: 'The chalkboard', text: 'Under the expression, the same rule in Boole’s own notation of 1854: xy for AND, 1 − x for NOT, and a + that joins only classes with nothing in common.' },
    { view: 'The clerk', text: 'The clerk works the table by hand, row by row (the Paper lens is his sheet), and applies the rule to the telegram on his desk: its city and the clock.' },
    { view: 'The operator', text: 'The operator sends the telegram by the line the rule chose.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 600, 3600], initial: 1 },
  then: THEN,
});
