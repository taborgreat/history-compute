/**
 * D3 · The relay adder: Stibitz's Model K (1937). The kitchen-table original
 * (two relays, two flashlight bulbs, two tobacco-tin strips), then a 4-bit
 * ripple adder built from relays with real relay timing, so the carry visibly
 * ripples from column to column. The office counts the day's messages on it.
 *
 *   adder.ts    the 4-bit adder (the logic part's relay recipes on A2's relay)
 *   modelk.ts   the Model K; office.ts the day sheet and the clerk (the operator keys at
 *               the shared sending position, src/parts/office)
 *   schematic.ts one column's contacts, drawn live; view.ts the bench; code.ts the lens
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD3, type D3Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD3View } from './view';

export default defineStation<D3Model>({
  id: 'd3',
  model: createD3,
  view: buildD3View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'model-k', view: 'The Model K', text: 'The Model K: two relays, two flashlight bulbs, two strips cut from a tobacco can. Press a strip (or hold A or B): its relay pulls in and the bulbs show the sum in binary, the 2s on the left.' },
    { target: 'adder', view: 'The adder', text: 'The same idea in four columns: a relay for every bit of A and of B, and the switches that work them. The lamps show the sum, most significant on the left.' },
    { target: 'carry-C1', view: 'The carry', text: 'Each column’s carry works the next column’s carry relay (green). The carry ripples: one relay time a column. Try 15 + 1 at 1/100× speed.' },
    { text: 'In the Inside lens, each column’s contacts are drawn live behind it: the path the current takes to the lamp and to the carry.' },
    { view: 'Overview', text: 'The clerk keeps the day’s count on a sheet, copying each total back onto the A switches: the adder itself remembers nothing. The Code lens sets A and B by number.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 10, 60, 600], initial: 1 },
  then: THEN,
});
