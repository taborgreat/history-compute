/** The disk file's entry for the parts library (collected by src/parts/registry.ts). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'disk-drive',
  name: 'Magnetic disk file',
  bornAt: 'e4',
  showsUpAt: ['g5', 'z'],
  carried: false,
  rule: 'Disks coated with magnetic oxide turn together on one shaft (IBM’s 350: fifty disks, 1,200 rpm). An arm moves its heads to any disk and any track: out of the stack, up or down to the disk, in to the track. Then you wait for the record to come round under the head, at most one turn, and read it as it passes. Any record can be reached directly by its address, and rewritten in place without touching the rest.',
};
