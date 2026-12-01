/** The telephone set and its parts, born at B1 (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'telephone',
    name: 'Telephone (desk set)',
    bornAt: 'b1',
    showsUpAt: ['b2', 'b3', 'h5'],
    carried: false,
    rule: 'A mouthpiece that turns sound into a varying current, an earpiece that turns a varying current back into sound, a hook that closes the talking circuit when the receiver is lifted, and a bell for calling. In the candlestick desk set the transmitter sits on the stand and the receiver hangs on the hook; the bell (and, on a magneto set, the hand generator) is in a separate box.',
  },
  {
    id: 'carbon-transmitter',
    name: 'Carbon transmitter',
    bornAt: 'b1',
    showsUpAt: ['b2', 'b3', 'h5'],
    carried: false,
    rule: 'Sound pushes a thin diaphragm in and out. The diaphragm presses a small cell of carbon granules between two carbon electrodes: pressed harder they touch better and conduct better, so the resistance falls; released, it rises. With a battery in the circuit the current rises and falls in the shape of the sound wave: a continuous wave, not on and off. (Edison, 1877, a carbon button; Hunnings, 1878, loose granules; White\'s solid-back, 1890–92.)',
  },
  {
    id: 'telephone-receiver',
    name: 'Telephone receiver',
    bornAt: 'b1',
    showsUpAt: ['b2', 'b3', 'h5'],
    carried: false,
    rule: 'A permanent magnet holds a thin iron diaphragm bowed toward two pole pieces wound with fine wire. The varying current adds to the magnet\'s pull or takes from it, so the diaphragm moves with the current and moves the air: the sound comes back. The permanent magnet keeps the pull in proportion to the current. It answers currents of less than a millionth of an ampere.',
  },
  {
    id: 'hook-switch',
    name: 'Switch hook',
    bornAt: 'b1',
    showsUpAt: ['b2', 'b3'],
    carried: false,
    rule: 'The receiver\'s weight holds the hook down and the talking circuit open. Lift the receiver and a spring raises the hook, closing the circuit through the transmitter and receiver. On a common-battery line that closed loop is the signal: current flows, and the exchange sees it.',
  },
  {
    id: 'ringer',
    name: 'Telephone bell (polarized ringer)',
    bornAt: 'b1',
    showsUpAt: ['b2', 'b3'],
    carried: false,
    rule: 'A polarized electromagnet: a permanent magnet holds the armature, and the coil\'s current throws it one way or the other by its direction. An alternating ringing current (about 17 times a second) throws the clapper back and forth between two gongs at every reversal. A condenser in series lets the ringing current through and keeps the steady talking current out.',
  },
  {
    id: 'magneto',
    name: 'Magneto generator',
    bornAt: 'b1',
    showsUpAt: [],
    carried: false,
    rule: 'Turning the crank spins a coil between permanent horseshoe magnets, through gears, so it makes an alternating current: about 70 volts at about 17 cycles a second when turned about 200 times a minute. It rings the bell at the other end of the line. Common-battery exchanges did away with it: lifting the receiver was the signal.',
  },
];
