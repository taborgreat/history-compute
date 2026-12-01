/** The transistor's entries for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'transistor',
    name: 'Transistor',
    bornAt: 'e3',
    showsUpAt: ['g2', 'j1', 'j2', 'j3'],
    carried: false,
    rule: 'A crystal in three layers: an n-type emitter, a thin p-type base, an n-type collector. A small current into the base opens the emitter junction, and electrons pour across the thin base into the collector: a collector current β times the base current (tens of times). No base current, and nothing flows: the switch is open. Enough base current, and the transistor is fully on with a tenth of a volt across it: the switch is closed. Nothing moves but charge in the crystal, so it switches in nanoseconds, with no heater and no vacuum.',
  },
  {
    id: 'integrated-circuit',
    name: 'Integrated circuit (chip)',
    bornAt: 'e3',
    showsUpAt: ['j1', 'j2', 'j3'],
    carried: false,
    rule: 'Transistors, resistors and the wiring between them made together, at once, on one piece of silicon: the parts are regions of the crystal doped through masks, and the wires are a layer of aluminium printed over an insulating oxide. Kilby (Texas Instruments, 1958) made the parts in one crystal; Noyce (Fairchild, 1959) printed the wiring on it too, with Hoerni’s planar process. Nothing is soldered by hand: a whole circuit is made as one part.',
  },
];
