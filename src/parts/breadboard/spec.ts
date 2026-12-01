/** The breadboard's entries for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'breadboard',
    name: 'Relay breadboard',
    bornAt: 'd2',
    showsUpAt: [],
    carried: false,
    rule: 'A board of binding posts: a battery\'s + and − rails, switches, relays and lamps. Join two posts with a wire and current can flow between them. What the circuit computes is only how it is wired: change the wires and you change the logic.',
  },
  {
    id: 'hookup-wire',
    name: 'Hookup wire',
    bornAt: 'd2',
    showsUpAt: [],
    carried: false,
    rule: 'A short insulated copper wire from one post to another. Its resistance is next to nothing, so both posts are one conductor: whatever voltage one has, the other has.',
  },
];
