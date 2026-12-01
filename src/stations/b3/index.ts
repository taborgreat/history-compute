/**
 * B3 · The Strowger automatic exchange and the rotary dial (1891 onward), with
 * v1 push buttons (La Porte, 1892), v2 the rotary dial, v3 banks of selectors.
 * See docs/BUILDING.md.
 *
 *   common.ts    numbers, the people's pace
 *   exchange.ts  the circuits for each version, on the shared parts
 *   voice.ts     the message as a voice
 *   model.ts     the people's hands, the auto-caller, the lenses, the message
 *   view.ts      the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 * Births src/parts/selector/ (the two-motion Strowger switch and its relay sets).
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { missions } from './missions';
import { createExchangeModel, type ExchangeModel } from './model';
import { THEN } from './then';
import { buildB3View } from './view';

export default defineStation<ExchangeModel>({
  id: 'b3',
  model: createExchangeModel,
  view: buildB3View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['push-buttons', 'magneto'] },
    v2: { glow: ['dial', 'relay-set'] },
    v3: { glow: ['first-selector', 'connectors'] },
  },
  tour: [
    { target: 'telephone', view: 'Your telephone', text: 'Your telephone. Lift the receiver (click it) and the loop through your line closes: at the exchange a relay pulls in, and that is all the exchange knows of you.' },
    { target: 'dial', view: 'Your telephone', versions: ['v2', 'v3'], text: 'The dial: click a hole. Your finger winds the plate round to the stop; let go and a governed spring runs it back, breaking your line once for each unit of the digit: one break for 1, ten for 0, ten a second.' },
    { target: 'push-buttons', view: 'Your telephone', versions: ['v1'], text: 'La Porte, 1892: no dial. Press the tens button four times and the units button seven: each press sends a pulse down its own wire to a magnet at the exchange. Then ring with the magneto, and press the release button when you are done.' },
    { target: 'selector', view: 'The switch', text: 'The Strowger switch. Each pulse to the vertical magnet lifts the shaft one level; each to the rotary magnet turns the wipers one contact round the bank. A double dog holds it wherever it is put: its place is a count of pulses.' },
    { target: 'relay-set', view: 'The relays', versions: ['v2', 'v3'], text: 'Its relays: the line relay follows your line; the hold relay holds through the breaks; the series relay holds through one train of pulses and falls back in the pause, sending the next train round instead of up. That pause is the only thing that tells one digit from the next.' },
    { target: 'first-selector', view: 'The exchange', versions: ['v3'], text: 'Banks of selectors: your first selector takes the first digit, then hunts by itself along that level for a free trunk to a connector serving that hundred. The connector takes the last two digits.' },
    { target: 'friend-telephone', view: 'Your friend', text: 'Your friend’s telephone. When the wipers land on their line and it is free, the exchange rings it; when they lift the receiver, you can talk. Open Inside to see the currents and the relays at work, and the Paper lens for one row per pulse.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 4, 20], initial: 1 },
  then: THEN,
});
