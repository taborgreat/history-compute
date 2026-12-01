/**
 * C4 · Plugboard accounting machines (1920s–1950s): a mail room's IBM 082
 * sorter and IBM 402 accounting machine, run by the control panel in it.
 * Uses the plugboard part (born at C3 with the 1906 wiring panel); the cards
 * are the punched card part's IBM 80-column cards in the card code.
 *
 *   cards.ts       the delivery cards: fields, streets, the day's mail, impulses per punch row
 *   panel.ts       the 402's hubs as a PanelLayout, and the boards in the rack
 *   sorter.ts      the IBM 082 (one brush, 13 pockets)
 *   accounting.ts  the IBM 402: reading, comparing, counters, total cycles, typebars
 *   model.ts       the bench: the operator, the deck, the courier
 *   view.ts        the mail room in 3D; code.ts the board, the cards, the list; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountC4Code } from './code';
import { createC4, type C4Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildC4View } from './view';

export default defineStation<C4Model>({
  id: 'c4',
  model: createC4,
  view: buildC4View,
  code: { kind: 'program', mount: (el, ctx, model) => mountC4Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'tray', view: 'The mail room', text: 'The day’s mail: one IBM card for each item to deliver, punched in the card code. Column 1 is the street; the charges to collect are in columns 20–25.' },
    { target: 'sorter', view: 'The sorter', text: 'The IBM 082 sorter: one brush reads one column and drops each card into the pocket for its hole, 650 cards a minute. Sort on column 1 and gather the pockets: the deck is in street order (S, then G).' },
    { target: 'accounting-machine', view: 'The 402', text: 'The IBM 402 accounting machine reads each card at two stations, adds into its counters, compares, and prints, at up to 150 cards a minute. Press its green key, or R, to run the deck.' },
    { target: 'control panel (in the machine)', view: 'The panel in the 402', text: 'Everything it does is set by the control panel standing in its frame at the left end. Take it out (O) and it lies on the wiring table.' },
    { target: 'control panel', view: 'The control panel', text: 'The wiring table: drag from hub to hub to plug a wire, or click one hub and then another; click a wire to pull it out. Put the board back with I. The Code lens has the same board flat, its wires listed as fields.' },
    { target: 'printed list', view: 'The printed list', text: 'What the 402 printed: a line for each card and, if the board says so, a total after each street. Inside, watch the impulses light the wires as each card passes.' },
  ],
  speeds: { presets: [0.1, 0.5, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
