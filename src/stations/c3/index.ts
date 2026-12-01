/**
 * C3 · Hollerith's tabulator and the 1890 census. The punched card (the
 * carried part, born at C1) on its 1890 census card format; the relay (A2's)
 * for combinations; the battery; and, in v3, the plugboard part as the 1906
 * wiring panel.
 *
 *   card.ts     the 1890 card: 288 places, the questions, the telegram cities
 *   census.ts   500 generated people and their holes
 *   machine.ts  the press, mercury cups, counters, relays, sorting box, bell: real circuits
 *   plans.ts    what each counter counts and how the lids sort (switchboard and panel)
 *   model.ts    the bench: the clerks, the stack, the feed, the trains, the courier
 *   view.ts, code.ts, missions.ts, then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountC3Code } from './code';
import { createC3, type C3Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildC3View } from './view';

export default defineStation<C3Model>({
  id: 'c3',
  model: createC3,
  view: buildC3View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountC3Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'tabulator', view: 'The machine room', text: 'Hollerith’s electric tabulating machine, as the Census Office used it in 1890: the press on the desk, forty dial counters behind it, the sorting box at the clerk’s right hand.' },
    { target: 'pantograph punch', view: 'The pantograph punch', text: 'The punch clerk presses a stylus into the labelled hole on the keyboard; the pantograph carries the movement to a punch over the card. One hole a stroke, about 500 cards a day.' },
    { target: 'press', view: 'The press', text: 'The clerk sets a card in the press and pulls the handle: a plate of spring pins comes down. Where there is a hole a pin goes through into a cup of mercury and closes a circuit; elsewhere the card pushes it back. Space presses one card.' },
    { target: 'counters', view: 'The counters', text: 'Each closed circuit pulls a counter’s magnet and its long hand moves on one division; the short hand counts the long hand’s turns. Each dial counts to 9,999. Combinations go through relays (Inside).' },
    { target: 'sorting-box', view: 'The sorting box', text: 'A cup can also be wired to a lid’s latch: the lid for the card’s answer flies open and the clerk drops the card in. The Code lens sets what each counter counts and what the box sorts by.' },
    { target: 'feed', text: 'Around 1900 Hollerith added an automatic feed: the cards are fed down through the press with no clerk placing them (v2). In 1906 a wiring panel set the job (v3).', versions: ['v2', 'v3'] },
    { target: 'wiring-panel', view: 'The wiring panel (1906)', text: 'The 1906 wiring panel: a hub for every place on the card, every counter and every lid. A wire from a place to a counter makes it count that place. Change the job by changing the wires.', versions: ['v3'] },
  ],
  versions: {
    v1: { glow: ['press', 'sorting-box'] },
    v2: { glow: ['feed'] },
    v3: { glow: ['wiring-panel', 'feed'] },
  },
  speeds: { presets: [0.05, 0.25, 1, 4, 20, 60], initial: 1 },
  then: THEN,
});
