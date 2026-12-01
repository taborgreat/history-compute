/** The ratchet's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'ratchet',
  name: 'Ratchet and pawl',
  bornAt: 'a3',
  showsUpAt: ['b3'],
  carried: false,
  rule: 'A toothed wheel that a pawl on a lever pushes on by exactly one tooth at every stroke, while a check pawl stops it turning back. Its position is a count of strokes: miss one, and every position after it is one short until someone sets the wheel again.',
};
