/**
 * M2 · Clay tokens and cuneiform (from about 8000 BCE; writing about 3200 BCE):
 * v1 tokens sealed in a clay envelope, v2 their shapes pressed on its outside,
 * v3 cuneiform pressed into a tablet and sealed in a clay case. A messenger
 * walks it from Uruk to Ur, and the trader there breaks it open.
 *
 *   model.ts     the tokens, tablet, stylus, envelope, messenger and the adapter
 *   view.ts      the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 * The sign set is src/codes/cuneiform.ts; the clay parts are src/parts/writing.
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { createClay, type ClayModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildClayView } from './view';

export default defineStation<ClayModel>({
  id: 'm2',
  model: createClay,
  view: buildClayView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['tokens', 'envelope'] },
    v2: { glow: ['envelope'] },
    v3: { glow: ['tablet', 'stylus'] },
  },
  tour: [
    { target: 'tokens', view: 'The tokens', versions: ['v1', 'v2'], text: 'Tokens: one small clay shape for each thing counted. In Schmandt-Besserat’s reading a disk with a cross is a sheep. Ten sheep are ten tokens.' },
    { target: 'envelope', view: 'The envelope', versions: ['v1', 'v2'], text: 'The envelope: a hollow ball of clay. The tokens go in and it is sealed; only breaking it shows what is inside.' },
    { target: 'envelope', view: 'The envelope', versions: ['v2'], text: 'v2: each token is pressed into the wet outside first, so the outside says what is inside without breaking it.' },
    { target: 'tablet', view: 'The tablet', versions: ['v3'], text: 'The tablet: wet clay. Hold the space bar and the reed stylus presses the signs wedge by wedge: numbers, word signs, and syllables.' },
    { target: 'stylus', view: 'The tablet', versions: ['v3'], text: 'The stylus: a reed cut square at the end. Its corner leaves the wedge’s head, its edge the tail.' },
    { target: 'person:the messenger', view: 'The road', text: 'The messenger walks it to Ur, about 60 km: two days on foot, sleeping on the road.' },
    { target: 'person:the trader at Ur', view: 'Ur', text: 'At Ur the trader breaks the envelope open and counts the tokens, or a scribe reads the signs.' },
  ],
  speeds: { presets: [1, 10, 60, 3600, 86400], initial: 1 },
  then: THEN,
});
