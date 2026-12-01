/**
 * B2 · The manual switchboard (1878 onward): a common-battery lamp board of
 * about 1910, an operator in the middle of every call.
 *
 *   model.ts     the exchange: board, telephones, the voice through cords, the subscribers, the operator
 *   common.ts    settings, subscribers, figures, the adapter
 *   view.ts      the bench in 3D: the board, the people, the telephones
 *   code.ts      the Code lens; missions.ts; then.ts
 *
 * The switchboard is a part, born here (src/parts/switchboard/); the
 * telephones are B1's (src/parts/telephone/).
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createExchange, type ExchangeModel } from './model';
import { THEN } from './then';
import { buildExchangeView } from './view';

export default defineStation<ExchangeModel>({
  id: 'b2',
  model: createExchange,
  view: buildExchangeView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  tour: [
    {
      target: 'switchboard',
      view: 'The switchboard',
      text: 'The switchboard: every subscriber’s line ends at a jack, with its number above and a lamp below. Lift a receiver anywhere in town and that lamp lights.',
    },
    {
      target: 'cord-pair-1',
      view: 'The keyshelf',
      text: 'A cord pair: the rear plug answers, the front plug calls. The lamp in front of each is lit while that subscriber’s receiver is on the hook. Behind them, the listening key (it locks) and the ringing key (it springs back).',
    },
    { target: 'your-telephone', view: 'Your telephone', text: 'Your telephone, number 12. No crank: the exchange’s battery feeds it, and lifting the receiver is the signal.' },
    { target: 'operator-headset', text: 'The operator, with her breastplate transmitter and head receiver: both hands free for the cords. She hears every call she plugs into, for as long as her listening key is thrown.' },
    { text: 'Lift your receiver and ask for your friend (15), or take the operator’s seat (Code lens) and drag the plugs yourself. Inside shows the relays behind the panel; the Wire lens shows the call step by step.' },
  ],
  speeds: { presets: [0.1, 1, 4, 10], initial: 1 },
  then: THEN,
});
