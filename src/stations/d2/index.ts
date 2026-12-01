/**
 * D2 · Shannon: relays compute logic (1937). A breadboard of switches, relays
 * (A2's, the carried part), lamps and wires you lay by dragging; the Code lens
 * reads the wiring back as Boolean algebra as you wire it. The routing rule
 * from D1, wired in relays, lights the lamp for the right line by itself.
 *
 *   model.ts    the board, the routing office, the Wire and Paper lenses
 *   office.ts   the clerk who sets the switches from the address (the operator keys at
 *               the shared sending position, src/parts/office)
 *   presets.ts  the gate drawer's circuits; view.ts the bench; code.ts the algebra
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD2, type D2Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD2View } from './view';

export default defineStation<D2Model>({
  id: 'd2',
  model: createD2,
  view: buildD2View,
  code: { kind: 'program', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'switch-1', view: 'The switches', text: 'The switches: knife switches the clerk throws. Closed, a switch joins its two posts. Press 1, 2 or 3, or click one.' },
    { target: 'mount-R1', view: 'The relays', text: 'A relay from A2, the carried part, on a mount: its coil, and two changeover contact sets. The front contact (NO) closes when it pulls; the back contact (NC) closes when it rests: that is NOT.' },
    { target: 'lamp-1', view: 'The lamps', text: 'The lamps light when a path of closed contacts joins them to the + rail. Series is AND, parallel is OR.' },
    { view: 'The board', text: 'Drag from post to post to lay a wire; click a wire to take it away. The Code lens reads your wiring as an expression as you go, and its gate drawer lays out AND, OR, NOT and exclusive or.' },
    { view: 'The clerk', text: 'The clerk reads the telegram’s city and the clock and sets the switches; the relays light the lamp for the right line.' },
    { view: 'The operator', text: 'The operator keys the telegram onto the line whose lamp lit.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 10, 60, 600], initial: 1 },
  then: THEN,
});
