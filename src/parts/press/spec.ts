/** Movable type and the hand press in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'type-sort',
    name: 'Movable type (a sort)',
    bornAt: 'm6',
    showsUpAt: [],
    carried: false,
    rule: 'One letter cast on the end of a small block of type metal, all to the same height, so a page of them prints evenly. The letter is cut backwards, so it prints the right way round. Set them in any order to make any text; afterwards they go back into the case to be used again.',
  },
  {
    id: 'composing-stick',
    name: 'Composing stick',
    bornAt: 'm6',
    showsUpAt: [],
    carried: false,
    rule: 'A small tray set to the width of a line. The compositor picks sorts from the case one at a time and sets them in it, reading backwards. When the next word will not fit, he justifies the line, sharing the spare width out among the spaces, so every line is exactly as wide as the measure.',
  },
  {
    id: 'forme',
    name: 'Forme',
    bornAt: 'm6',
    showsUpAt: [],
    carried: false,
    rule: 'The lines of a page made up together and locked tight in an iron frame (the chase) with wedges, so the whole page of loose letters can be lifted, inked and pressed as one block. Every copy printed from it reads the same until it is unlocked and changed.',
  },
  {
    id: 'printing-press',
    name: 'Hand press',
    bornAt: 'm6',
    showsUpAt: [],
    carried: false,
    rule: 'A screw turned by a bar drives a flat platen down onto a sheet lying over the inked forme. The forme rides on a carriage that runs in and out under the platen. The platen covers half the forme, so one side of a sheet takes two pulls of the bar. Two men work it: one inks, one pulls, about 250 sheets an hour.',
  },
];
