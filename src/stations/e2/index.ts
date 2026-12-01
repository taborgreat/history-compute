/**
 * E2 · Memory technologies: the same 32 words held four ways on one bench, a
 * mercury delay line (v1), a Williams tube (v2), a drum (v3) and magnetic
 * core (v4), each from the parts library (src/parts/memory).
 *
 *   model.ts     the four memories, the side-by-side, power, the message
 *   view.ts      the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountE2Code } from './code';
import { createE2, type E2Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildE2View } from './view';

export default defineStation<E2Model>({
  id: 'e2',
  model: createE2,
  view: buildE2View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountE2Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['delay-line'] },
    v2: { glow: ['williams-tube'] },
    v3: { glow: ['drum'] },
    v4: { glow: ['core-stack', 'buffer-register'] },
  },
  tour: [
    { target: 'delay-line', view: 'The mercury tank', text: 'A tube of mercury 5 ft 4 in long: pulses of sound crawl along it at 1,450 m/s and are sent in again at the far end. To read a word, wait for it to come round.' },
    { target: 'williams-tube', view: 'The Williams tube', text: 'A cathode-ray tube holding 32 lines of dots and dashes as charge on its face, read through the metal plate in front and written back over and over before the charge leaks away.' },
    { target: 'drum', view: 'The drum', text: 'A magnetic drum turning once in 30 ms under its heads: wait for your word to come round, but it keeps its bits with the power off.' },
    { target: 'core-stack', view: 'The core plane', text: 'Ferrite rings on a grid of wires, one plane per bit: half currents on one X and one Y wire flip only the core where they cross. Reading destroys the word, so it is written back at once.' },
    { target: 'buffer-register', view: 'The buffer register', text: 'Sixteen flip-flops, one for each plane, as Whirlwind had: the sense pulses set them to the word just read, and the write-back puts an inhibit current on every plane whose flip-flop holds 0. The word goes back into the cores from here.' },
    { text: 'Read the same word from all four in the Code lens, and compare what each costs in the side-by-side. Slow the clock right down (0.00001×) to watch a core cycle.' },
  ],
  speeds: { presets: [0.000001, 0.00001, 0.0001, 0.001, 0.01, 0.1, 1], initial: 0.001 },
  then: THEN,
});
