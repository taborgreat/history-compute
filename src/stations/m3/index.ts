/**
 * M3 · Ink, the alphabet, and the copied book (about 3000 BCE to the 1400s):
 * v1 a Roman copyist's papyrus roll, v2 the monastery scriptorium. The scribe
 * writes letter by letter at a sourced pace; slips come at a sourced rate; a
 * corrector checks the copy against its exemplar letter by letter; a courier
 * carries it; the library grows only as fast as hands copy.
 *
 *   model.ts   the copyist, the corrector, the courier, the library, the adapter
 *   script.ts  how each script writes a modern text; copy.ts the letter-by-letter check
 *   view.ts    the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { createCopy, type CopyModel } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildCopyView } from './view';

export default defineStation<CopyModel>({
  id: 'm3',
  model: createCopy,
  view: buildCopyView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['exemplar', 'copy', 'pen'] },
    v2: { glow: ['exemplar', 'copy', 'pen', 'library'] },
  },
  tour: [
    { target: 'exemplar', view: 'The exemplar', text: 'The exemplar: the page you copy from. The highlight shows the letter the scribe has reached.' },
    { target: 'copy', view: 'The copy', text: 'Your copy: hold the space bar and the pen writes one letter at a time, at about 750 letters an hour. A page takes over an hour.' },
    { target: 'pen', view: 'The copy', versions: ['v1'], text: 'A reed pen and a pot of soot ink: the Roman copyist’s tools.' },
    { target: 'pen', view: 'The copy', versions: ['v2'], text: 'A quill and an ink horn: the monk’s tools. The same penknife that cuts the quill scrapes away a slip.' },
    { target: 'person:the corrector', view: 'The copy', text: 'The corrector compares the copy with the exemplar letter by letter and finds the slips: a misread letter, a doubled word, a word or a whole line left out.' },
    { target: 'library', view: 'The library', text: 'The library grows only as fast as hands copy: a volume every few weeks or months.' },
  ],
  speeds: { presets: [1, 10, 60, 3600, 86400], initial: 10 },
  then: THEN,
});
