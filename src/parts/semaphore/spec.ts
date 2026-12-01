/** The Chappe semaphore's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'semaphore',
  name: 'Chappe semaphore',
  bornAt: 'a1',
  showsUpAt: [],
  carried: false,
  rule:
    'A long beam, the regulator, pivots at the top of a mast; at each end an indicator arm pivots on the beam. A lever and two cranks in the room below work them through cables and pulleys, and keep the same angles as the arms, so the operator sees in his hands what he is showing. A signal is formed with the regulator oblique, then counts when it is carried to horizontal or vertical: 2 × 7 × 7 = 98 positions, 92 of them numbered signals.',
};
