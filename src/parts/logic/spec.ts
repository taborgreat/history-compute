/** The logic part's entries for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'gate',
    name: 'Logic gate',
    bornAt: 'd2',
    showsUpAt: ['d3', 'd4', 'd5', 'd6', 'd7', 'e1', 'e3', 'j1'],
    carried: false,
    rule: 'A switch circuit whose output is a rule of its inputs. AND: 1 only when every input is 1 (contacts in series). OR: 1 when any input is 1 (contacts in parallel). NOT: the opposite of its input (a relay\'s back contact, which opens when the coil pulls). Every gate is the same rule whether it is built from relays, tubes or transistors, or drawn as a symbol; only its speed changes.',
  },
  {
    id: 'adder',
    name: 'Binary adder',
    bornAt: 'd3',
    showsUpAt: ['d4', 'e1', 'j1'],
    carried: false,
    rule: 'A half adder adds two bits: the sum is their exclusive or (1 when they differ), the carry their AND. A full adder also takes the carry from the column before: the sum is 1 when an odd number of the three are 1, the carry when two or more are. Chain full adders and the carry passes from column to column, as in adding by hand.',
  },
];
