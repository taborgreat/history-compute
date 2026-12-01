/**
 * DEC's RP06 disk pack drive (added for Z, the 1986 lab's VAX), on the disk
 * file part's rule: a removable pack of eleven 14-inch disks (IBM's 3336
 * pattern), a head on every recording face moving in and out together on
 * one carriage (`access: 'comb'`), so a seek only changes the cylinder; 3,600
 * rpm. The real drive had 815 cylinders of 19 tracks of 22 sectors of 512
 * bytes (176 Mbytes) and averaged 28.5 ms to reach a sector (VAX-11/780
 * Hardware User's Guide, 1979; the Unix kernel's own figures are in
 * systems/unix/disk.ts). The part's addresses hold only 100 tracks a face:
 * here they stand for the 815 cylinders, eight apart, and the arm's voice
 * coil is fitted so that a third of the stroke takes about 20 ms.
 *
 *   import { RP06_PACK, DiskFile } from '../../parts/disk-drive';
 *   const f = new DiskFile(sim, { spec: RP06_PACK });
 */
import { RAMAC_DISK_CODE, type DiskFileSpec } from './model';

export const RP06_PACK: DiskFileSpec = {
  name: 'DEC RP06 disk pack',
  disks: 11,
  tracks: 100,
  recordsPerFace: 5,
  recordChars: 100,
  charPlaces: RAMAC_DISK_CODE.places,
  rpm: 3600,
  diameterIn: 14,
  bandIn: 2.2,
  trackPitchIn: 0.022,
  diskPitchIn: 0.4,
  clearIn: 0.3,
  topIps: 200,
  armAccel: 8000,
  carriageAccel: 8000,
  clutchMs: 0,
  diskDetentMs: 0,
  trackDetentMs: 4,
  access: 'comb',
  source: 'DEC VAX-11/780 Hardware User’s Guide (1979) and RP06 manuals: 815 cylinders, 19 data surfaces, 22 sectors of 512 bytes, 3,600 rpm, 28.5 ms average access; the pack’s eleven 14-inch disks (IBM 3336 pattern); the arm’s figures fitted here',
};

/** The cylinder of a block on the real RP06 (19 tracks of 22 sectors a cylinder), as one of the part's 100 tracks. */
export function rp06Track(block: number): number {
  const cyl = Math.floor(block / (19 * 22));
  return Math.min(99, Math.floor((cyl * 100) / 815));
}
