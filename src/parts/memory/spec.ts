/**
 * PartSpecs for the memories born at E2 (magnetic recording, the carried part,
 * is 'magnetic-recording' in src/parts/registry.ts).
 */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'mercury-delay-line',
    name: 'Mercury delay line',
    bornAt: 'e2',
    showsUpAt: ['e1'],
    carried: false,
    rule: 'A quartz crystal turns each pulse into a ripple of sound in a tube of mercury; it crawls to the far end (about 1,450 metres a second: 1.1 ms down EDSAC’s 5 ft 4 in tube), where a second crystal turns it back into a pulse, which is amplified, re-timed against the clock and sent in again. 576 pulse places go round and round: 32 words. To read a word you wait for it to come round, up to a whole trip. Switch off the amplifier and everything in the tube is gone in one trip.',
  },
  {
    id: 'williams-tube',
    name: 'Williams tube',
    bornAt: 'e2',
    showsUpAt: ['e1'],
    carried: false,
    rule: 'The beam of a cathode-ray tube leaves a small spot of charge where it strikes the screen: a dot for 0, a short dash for 1. A metal plate on the face feels the charge change as the beam passes each spot again. The charge leaks away in about a fifth of a second, so the machine reads every line and writes it back, over and over (the Baby: the whole tube every 20 ms or so). The beam can jump to any line at once: no waiting for it to come round.',
  },
  {
    id: 'magnetic-drum',
    name: 'Magnetic drum',
    bornAt: 'e2',
    showsUpAt: ['e1'],
    carried: false,
    rule: 'A cylinder coated with magnetic oxide spins past a row of fixed heads, one per track. Each bit is a patch magnetized one way or the other. To read a word, wait for it to come round under the head: half a turn on average (the Ferranti Mark 1’s drum turned once in about 30 ms). The magnetism stays with the power off.',
  },
  {
    id: 'core-plane',
    name: 'Magnetic core plane',
    bornAt: 'e2',
    showsUpAt: ['f1', 'g1', 'g2'],
    carried: false,
    rule: 'Ferrite rings sit where X and Y wires cross; one plane per bit of the word. Half the switching current goes down one X wire and half down one Y wire: only the core at the crossing gets enough to flip. To read, try to flip it to 0: if it held a 1 it flips and a pulse comes out on the sense wire. That destroys the 1, so the machine writes it back at once, with an inhibit current in the planes whose bit is 0. Whirlwind’s cycle took about 9 µs. The magnetism stays with the power off.',
  },
];
