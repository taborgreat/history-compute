/** The counting board and the bead frame in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'counting-board',
    name: 'Counting board',
    bornAt: 'm5',
    showsUpAt: ['m4'],
    carried: false,
    rule: 'Lines across the board are the places: units, tens, hundreds, thousands. A counter on a line is worth one of that place, a counter in the space above it five. To add, put down the next number’s counters, then reduce from the units up: five on a line become one in the space above, and two in a space become one on the next line, which is the carry. When no line holds more than four and no space more than one, read the number off.',
  },
  {
    id: 'bead-frame',
    name: 'Bead frame (hand abacus)',
    bornAt: 'm5',
    showsUpAt: [],
    carried: false,
    rule: 'One rod for each place. Above the bar one bead worth five, below it four beads worth one; a bead pushed to the bar counts. To add a digit that would take a rod past nine, take its complement to ten off this rod and push one bead up on the next rod: the carry, which may carry again.',
  },
];
