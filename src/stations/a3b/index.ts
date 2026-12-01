/**
 * A3b · The typewriter and QWERTY (1874): the Sholes & Glidden Type-Writer.
 * It births the keyboard (QWERTY), the carriage and platen, and the typebar
 * basket, which A5, A6, A7 and I1 reuse. See docs/BUILDING.md.
 */
import { defineStation } from '../../contracts/station';
import { mountTypewriterCode } from './code';
import { missions } from './missions';
import { createTypewriter, type TypewriterModel } from './model';
import { THEN } from './then';
import { buildTypewriterView } from './view';

export default defineStation<TypewriterModel>({
  id: 'a3b',
  model: createTypewriter,
  view: buildTypewriterView,
  code: { kind: 'configuration', mount: mountTypewriterCode },
  missions,
  tour: [
    { target: 'keyboard', text: 'The keyboard: forty-four keys in four banks, capitals only, in the arrangement that became QWERTY. Type on your own keyboard, or click the keys.' },
    { target: 'typebars', text: 'The typebar basket: forty-four bars in a ring under the carriage, each swinging up to strike one point on the underside of the platen. Open it up with Inside.' },
    { target: 'carriage', text: 'The carriage: a spring pulls it along, and the escapement lets it move one letter space each time a key comes up. The bell rings near the end of the line.' },
    { target: 'treadle', text: 'The treadle (Enter): its cord first turns the platen one line, then draws the carriage back to the margin. Two motions, which became CR and LF.' },
    { target: 'page', text: 'The page: what you have typed, in capitals. To send it anywhere, a person has to carry it.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 10, 60], initial: 1 },
  then: THEN,
});
