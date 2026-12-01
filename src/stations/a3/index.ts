/**
 * A3 · Printing telegraphs and the stock ticker (1850s–1870s): Calahan's
 * three-wire stock printer of 1867, three offices on the circuit. See
 * docs/BUILDING.md.
 *
 *   wheels.ts       the two type wheels and the "code": a count of pulses
 *   ticker.ts       one office's ticker: magnets, ratchets, type wheels, platen, tape
 *   transmitter.ts  the central office: the keyboard's pulse trains and the print key
 *   model.ts        the circuits, the offices, the inspector, the shared message, the lenses
 *   view.ts, instruments.ts, code.ts, missions.ts, then.ts
 * Births src/parts/ratchet/ (ratchet and pawl: reused by B3) and src/parts/typewheel/ (type wheel and printed tape).
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { missions } from './missions';
import { createTickerModel, type TickerModel } from './model';
import { THEN } from './then';
import { buildA3View } from './view';

export default defineStation<TickerModel>({
  id: 'a3',
  model: createTickerModel,
  view: buildA3View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { view: 'The circuit', text: 'The central office on the left sends; three offices on the right print. Three wires run from the transmitter through every office in turn to the earth: one turns the letter wheels, one the figure wheels, one prints.' },
    { target: 'transmitter', view: 'The keyboard', text: 'The keyboard: a key sends exactly as many pulses as it takes to bring a wheel round from where it stands to that character; then the print wire closes. Type on your keyboard, or click a key.' },
    { target: 'ticker-1', view: 'Office 1', text: 'A ticker under its glass dome: each pulse pulls a magnet, whose pawl pushes a ratchet on one tooth, turning a type wheel one place. When the wheel has the character at the bottom, the print magnet presses the paper tape up against it.' },
    { target: 'ticker-3', view: 'Inside a ticker', text: 'Open it up (Inside): the field round each magnet, the pawl on the ratchet, the character at the printing point. Nothing tells a ticker which character a pulse means: it only counts.' },
    { text: 'Lose a pulse at one office (top left) and watch its tape: every character after comes out one place wrong, until the inspector sets its wheels. The Code lens can fit Edison’s unison stop.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 5, 30], initial: 1 },
  then: THEN,
});
