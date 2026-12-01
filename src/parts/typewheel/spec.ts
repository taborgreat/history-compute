/** The type wheel's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'typewheel',
  name: 'Type wheel',
  bornAt: 'a3',
  showsUpAt: ['a4', 'a7'],
  carried: false,
  rule: 'A wheel with the type cut round its rim, back to front. It is turned step by step until the wanted character faces the paper; then a platen presses the paper against it and the paper moves on one space. Which character prints depends only on how far the wheel has been turned.',
};
