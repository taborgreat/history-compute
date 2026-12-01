/**
 * E4 · Magnetic tape and the first disk: UNIVAC (1951) and RAMAC (1956). One
 * archive of 1,000 messages held on a UNIVAC tape (v1) and on IBM's 350 disk
 * file (v2), both live side by side, so the same lookup and the same update run
 * on both.
 *
 *   model.ts   the bench (the drives, the lookups, the updates, the message); archive.ts the records
 *   view.ts    the bench in 3D; code.ts the Code lens; missions.ts; then.ts
 *   The drives are parts: src/parts/tape-drive (UNISERVO), src/parts/disk-drive (the 350),
 *   both on magnetic recording (src/parts/memory).
 */
import { defineStation } from '../../contracts/station';
import { mountE4Code } from './code';
import { createE4, type E4Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildE4View } from './view';

export default defineStation<E4Model>({
  id: 'e4',
  model: createE4,
  view: buildE4View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountE4Code(el, ctx, model) },
  missions,
  versions: { v1: { glow: ['uniservo-1', 'uniservo-2'] }, v2: { glow: ['disk-file'] } },
  tour: [
    { target: 'uniservo-1', view: 'The tapes', text: 'UNIVAC’s UNISERVO: metal tape from the left reel, down into a loop, over the head and the capstan, into the other loop and onto the right reel. 100 inches a second, a block of 720 characters at a time, stopping in the gap after each.', versions: ['v1'] },
    { target: 'uniservo-2', view: 'The tapes', text: 'A second UNISERVO with a blank reel: to change one record, the whole archive is copied onto it, the change made on the way.', versions: ['v1'] },
    { target: 'disk-file', view: 'The disk file', text: 'IBM’s 350: fifty disks, 24 inches across, turning 1,200 times a minute. The arm comes out of the stack, rides to the disk, slides in to the track; then wait for the record to come round.' },
    { target: 'timer', view: 'Overview', text: 'The race: the same lookup on both at once, timed. Press F to find last March’s message on both; 9 finds record 900; U updates it.' },
    { view: 'Overview', text: 'The Code lens picks the record and shows each lookup’s cost; the Paper lens has one row per block read or record reached.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
