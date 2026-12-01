/** The light gun and light pen's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'light-pen',
  name: 'Light gun and light pen',
  bornAt: 'g1',
  showsUpAt: ['i2'],
  carried: false,
  rule: 'A photocell in a hand-held tube, held against the face of a CRT that draws one point at a time. It does not know where it is: it only sends a pulse when the beam strikes the phosphor in the small patch it looks at, bright enough to see (only the blue flash of the strike, never the long afterglow). The computer knows which point it was drawing at that instant, so the timing of the pulse says what was picked. SAGE\'s light gun had a trigger: pull it, and it waits for the next bright spot to be drawn under it; a light pen is live all the time.',
};
