/** The plugboard's entries for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'plugboard',
    name: 'Plugboard (control panel)',
    // born with the wiring panel of Hollerith's 1906 Type I tabulator (C3, v3); the heart of IBM's
    // unit-record machines (C4); ENIAC's program cables are the same idea (D7)
    bornAt: 'c3',
    showsUpAt: ['c4', 'd7'],
    carried: false,
    rule: 'A board of hubs, each the end of a circuit inside the machine: exits give out impulses (a brush feeling a hole, a counter reading out, the start of a cycle), entries take them in (a counter, a typebar, a program start). A wire plugged between two hubs makes them one conductor, so an impulse goes wherever the wires lead it and nowhere else. The machine does what the board is wired to do: to change the job, take the board out and put in another, wired for the new job.',
  },
  {
    id: 'patch-wire',
    name: 'Control-panel wire',
    bornAt: 'c3',
    showsUpAt: ['c4', 'd7'],
    carried: false,
    rule: 'A short insulated wire with a metal tip at each end, plugged from one hub to another. It carries an impulse both ways, so two exits wired together feed each other. IBM colour-coded the wires by length.',
  },
];
