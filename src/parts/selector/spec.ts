/** The Strowger switch's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'selector',
  name: 'Strowger switch (two-motion selector)',
  bornAt: 'b3',
  showsUpAt: ['d2', 'h5'],
  carried: false,
  rule: 'A shaft carrying wipers over a bank of ten levels of ten contacts. Each stroke of the vertical magnet lifts it one level by a pawl on a ratchet; each stroke of the rotary magnet turns it one contact; a double dog holds it wherever it is put, so its place is a count of pulses. The first digit\'s pulses lift it to a level and the next digit\'s turn it to a line. Springs on the shaft tell its relays when it is off normal; the release magnet knocks the dog out, and the shaft spins home and drops.',
};
