/** PartSpecs for the carriage part (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'carriage',
    name: 'Carriage and platen',
    bornAt: 'a3b',
    showsUpAt: ['a5', 'a6', 'a7'],
    carried: false,
    rule: 'The paper is wrapped round a rubber roller, the platen, on a carriage. After each letter the escapement lets the carriage move one letter space. Carriage return draws it back to the left margin; line feed turns the platen one line. They are two separate motions, which is why CR and LF became two separate codes. A bell rings a few spaces before the right margin.',
  },
  {
    id: 'typebars',
    name: 'Typebars',
    bornAt: 'a3b',
    showsUpAt: ['a5'],
    carried: false,
    rule: 'Each key swings one bar, with its letter cast on the end, up to a single printing point, where it strikes the paper through an inked ribbon and falls back. All the bars meet at that one point, so two in the air at once can catch each other and tangle, most easily when they are neighbours in the basket.',
  },
];
