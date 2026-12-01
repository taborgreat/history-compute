/**
 * A1 · The optical telegraph (France, 1790s): Chappe's towers from Lille to
 * Paris. See docs/BUILDING.md.
 *
 *   codebook.ts   the vocabulary both directors share (division 1 signs, division 2 pages and lines)
 *   line.ts       the towers and their stationnaires: the copying rule, fog, daylight
 *   model.ts      the dispatch: the Lille director, the Paris director, the courier; lenses; the adapter
 *   sun.ts        sunrise and sunset in the period's solar time
 *   view.ts       the country, the towers, the desks; landscape.ts, telescope.ts, hud.ts
 *   code.ts       the Code lens; missions.ts; then.ts
 * Births src/parts/semaphore/ (the regulator, indicators and manipulator; the 98 positions).
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createOpticalTelegraph, type OpticalTelegraphModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildA1View } from './view';

export default defineStation<OpticalTelegraphModel>({
  id: 'a1',
  model: createOpticalTelegraph,
  view: buildA1View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { view: 'The line', text: 'The line from Lille (near right) to Paris (far left): fifteen towers on hills about 16 km apart, 230 km in all. On every tower a semaphore, and a stationnaire who copies the tower before him.' },
    { target: 'lille-desk', view: 'Lille', text: 'Lille: the director encodes the dispatch with the codebook (each word a page and a line: two signals) and hands the list of signals to the stationnaire. Choose how in the panel at the top left.' },
    { target: 'manipulator', view: 'The manipulator', text: 'The manipulator: a lever for the regulator and two cranks for the indicators, keeping the same angles as the arms above. Click it, or press R, A and B, to work Lille’s arms by hand.' },
    { target: 'tower-3', view: 'Tower 3', text: 'A signal is formed with the regulator oblique, then carried to horizontal or vertical, where it counts. A tower moves on only when the next tower has copied it, so nothing is lost; fog at one tower stops everything beyond it.' },
    { text: 'The telescope, lower left, shows what one stationnaire sees of his neighbour. Click a tower, or choose one in the line panel; fog turns it grey.' },
    { target: 'paris-desk', view: 'Paris', text: 'Paris: the director reads the signals back through the codebook and writes the dispatch out fair; a courier walks it to the door. The posts close a quarter of an hour after sunset.' },
  ],
  speeds: { presets: [0.1, 1, 10, 60, 600, 3600], initial: 1 },
  then: THEN,
});
