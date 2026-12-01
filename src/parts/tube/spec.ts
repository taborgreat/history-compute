/** The tube's entry for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'tube',
  name: 'Vacuum tube (triode)',
  bornAt: 'd5',
  showsUpAt: ['d6', 'd7', 'e1', 'e2', 'e3'],
  carried: false,
  rule: 'A heater makes the cathode hot enough to give off electrons; the positive plate pulls them across the vacuum, so current flows. The grid, a wire mesh close round the cathode, turns them back when it is made negative: a few volts on the grid do what many volts on the plate would, and enough of them cut the tube off altogether. The current goes as the three-halves power of (plate volts + µ × grid volts). Nothing moves but electrons, so a tube switches in about a microsecond, where a relay takes milliseconds; but every tube burns a couple of watts in its heater, all the time.',
};
