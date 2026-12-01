/** The mouse's entry in the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'mouse',
  name: 'Mouse',
  bornAt: 'i3',
  // the Alto's mouse, the workstations' and the lab's
  showsUpAt: ['i4', 'i5', 'z'],
  carried: false,
  rule: 'A box you push about the table. Underneath, two wheels stand at right angles: each one rolls only when the box moves along its direction and slides sideways when it moves across, so a diagonal move turns both. Each wheel turns a potentiometer, whose voltage an A/D converter turns into a number; the computer reads the two numbers every few milliseconds and puts the pointer there. Lift the box and the wheels stop turning, so the pointer stays put while you set it down somewhere else. Later mice counted the wheels\' turns with encoders instead, and had no end stops.',
};
