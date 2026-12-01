/**
 * I2 · Sketchpad and the light pen (1963): Ivan Sutherland's drawing program
 * on the TX-2. A side station: it shows the message but doesn't carry it.
 * It uses the crt part's point-plotting face and the light-pen part (G1's).
 *
 *   sketch.ts    the drawing: points, lines, circles, instances, constraints; relaxation
 *   display.ts   the display file, the display program, pen tracking
 *   model.ts     the buttons, the pen, the pseudo pen location, relaxation on the clock
 *   view.ts      the TX-2 console; code.ts the ring structure; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountI2Code } from './code';
import { missions } from './missions';
import { createI2, type I2Model } from './model';
import { THEN } from './then';
import { buildI2View } from './view';

export default defineStation<I2Model>({
  id: 'i2',
  model: createI2,
  view: buildI2View,
  code: { kind: 'configuration', mount: mountI2Code },
  missions,
  sideStation: true,
  tour: [
    { target: 'scope', view: 'The scope', text: 'The TX-2’s scope: everything on it is spots, shown one after another from the display file, 20 µs each, over and over.' },
    { target: 'light-pen', view: 'The scope', text: 'The light pen: press and drag on the scope to hold it there. It sees only light; the little cross that follows it is the program finding it a hundred times a second.' },
    { target: 'buttons', view: 'The button box', text: 'The push buttons (keys d c m x i s p r e h f u): DRAW, CIRCLE CENTER, MOVE, DELETE, INSTANCE, STOP and the constraints. Each acts on what the pen is aimed at.' },
    { target: 'toggles', view: 'The button box', text: 'Toggle switches: SATISFY keeps the constraints true as you move things; MASTER shows the house master: change it and every house on the page changes.' },
    { text: 'The Paper lens follows relaxation, a point at a time: the errors of its constraints before and after each move.' },
  ],
  speeds: { presets: [0.001, 0.01, 0.1, 1], initial: 1 },
  then: THEN,
});
