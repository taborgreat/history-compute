/** The tape drive's entry for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'tape-drive',
  name: 'Magnetic tape drive',
  bornAt: 'e4',
  showsUpAt: ['f3', 'f4', 'z'],
  carried: false,
  rule: 'A reel of tape runs past a head at 100 inches a second; each character is one line across the tape, its bits magnetized one way or the other (magnetic recording). Data goes in blocks with blank tape between them, where the tape stops and starts again. There are no addresses: the only block the drive can read is the one next to the head, so to reach a record you wind past every record before it. Writing starts where the last writing ended; to change one record you copy the whole tape onto a new one.',
};
