/** The manual switchboard and its parts, born at B2 (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'switchboard',
    name: 'Manual switchboard',
    bornAt: 'b2',
    showsUpAt: [],
    carried: false,
    rule: 'Every subscriber\'s line ends at a jack on the board, with a lamp beneath it. An operator joins two lines by putting the two plugs of one cord pair into their jacks: the connection is made by hand, and the operator decides where every call goes. On a common-battery board one battery at the exchange (24 volts) feeds every telephone through the cords.',
  },
  {
    id: 'line-signal',
    name: 'Jack and line lamp',
    bornAt: 'b2',
    showsUpAt: [],
    carried: false,
    rule: 'Lifting the receiver closes the subscriber\'s loop; the current pulls in the line relay, whose contact lights the lamp under the jack. A plug put into the jack sends current through its sleeve to the cut-off relay, which takes the line relay off the line: the lamp goes out and the line now runs through the cord. (On older magneto boards the subscriber turned a crank and a shutter, the drop, fell instead.)',
  },
  {
    id: 'cord-pair',
    name: 'Cord pair and keys',
    bornAt: 'b2',
    showsUpAt: [],
    carried: false,
    rule: 'Two plugs on cords joined through a repeating coil: the rear plug answers the calling line, the front plug calls the wanted line. Each has a supervisory lamp, lit while that subscriber\'s receiver is on the hook and dark while it is off. The listening key locks over and puts the operator on the line; the ringing key springs back, and while held it sends ringing current down the calling plug. Both lamps lit: both have hung up, take the cords down.',
  },
  {
    id: 'operator-set',
    name: 'Operator\'s set',
    bornAt: 'b2',
    showsUpAt: [],
    carried: false,
    rule: 'A transmitter on a breastplate and a receiver on a headband (Western Electric\'s No. 234 transmitter and No. 128 receiver, 1900), so the operator has both hands free for the cords and keys. Through the listening key it is bridged across any cord pair: she hears both sides, and they hear her.',
  },
];
