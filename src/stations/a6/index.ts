/**
 * A6 · ASCII (1963): one shared seven-bit code for every machine. v1 is the
 * 1963 code (capitals only), v2 the 1967 code (with small letters). See model.ts.
 */
import { defineStation } from '../../contracts/station';
import { mountAsciiCode } from './code';
import { missions } from './missions';
import { createAscii, type AsciiModel } from './model';
import { THEN } from './then';
import { buildAsciiView } from './view';

export default defineStation<AsciiModel>({
  id: 'a6',
  model: createAscii,
  view: buildAsciiView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountAsciiCode(el, ctx, model) },
  missions,
  versions: { v1: { glow: ['chart'] }, v2: { glow: ['chart', 'printer'] } },
  tour: [
    { target: 'chart', view: 'The chart', text: 'The code: 128 places in 8 columns and 16 rows. The column is the top three bits, b7 b6 b5; the row is the bottom four, b4 b3 b2 b1. Click any square to send it.' },
    { target: 'terminal', view: 'Your terminal', text: 'Your terminal sets seven code bars for each key, b7 to b1, and adds an eighth, the parity bit, so the count of ones comes out even.' },
    { target: 'printer', view: 'The printer', text: 'Another firm’s printer at your friend’s end. It knows nothing of your terminal, only the same table. CR moves its carriage, LF its paper: two motions, two codes.' },
    { target: 'chart', view: 'The chart', versions: ['v2'], text: '1967: the small letters fill columns 6 and 7, each one bit (b6) away from its capital in column 4 or 5.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 4, 20], initial: 1 },
  then: THEN,
});
