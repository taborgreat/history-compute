/**
 * C1 · The Jacquard loom (1804). Births the punched card (src/parts/punched-card).
 *
 *   font.ts     the woven alphabet: letters on point paper, picks and threads, read back
 *   loom.ts     the Jacquard head and the hand loom, headless (needles via the part's CardReader)
 *   model.ts    the bench: point paper, the card cutter (the part's CardPunch), the chain, the courier
 *   view*.ts    the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountC1Code } from './code';
import { createC1, type C1Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildC1View } from './view';

export default defineStation<C1Model>({
  id: 'c1',
  model: createC1,
  view: buildC1View,
  code: { kind: 'program', mount: (el, ctx, model) => mountC1Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'loom', view: 'The loom', text: 'A hand loom with a Jacquard head on top: sixteen warp threads run from the warp beam at the back, through the heddles, to the cloth at the front.' },
    { target: 'jacquard-head', view: 'The Jacquard head', text: 'The head: sixteen needles in rows of eight, each with an eye round an upright hook. Open it up (Inside) to watch the needles feel each card.' },
    { target: 'card-chain', view: 'The cards', text: 'The cards are laced into a chain that hangs over the cylinder. Each pick, the cylinder swings in and presses the next card against the needles, then swings out and turns a quarter.' },
    { target: 'jacquard-head', view: 'Inside: needles and hooks', text: 'Where the card has a hole, the needle goes in and stays, so its hook stays over a blade of the griffe and is lifted with it. Where there is card, the needle is pushed back and its hook slips off the blade: that thread stays down.' },
    { target: 'card-punch', view: 'The card cutter', text: 'The card cutter lays each card between two drilled steel plates and drives a punch through for every square painted on the point paper.' },
    { target: 'ribbon', view: 'The ribbon', text: 'The woven ribbon: where a thread was lifted, the warp shows on the face. Weave the same chain again and you get the same ribbon. The Code lens has the point paper, the cards, and the loom’s settings.' },
  ],
  speeds: { presets: [0.1, 0.5, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
