/**
 * Sun's machines of 1982–86, as the bench runs them, with their sources.
 *
 *   Sun-1   (1982)  MC68000, 10 MHz; a 1024 × 800 bitmapped display on a 17-inch
 *                   Ball monitor (Sun-1 System Reference Manual, 800-0345, July 1982)
 *   Sun-2   (1983)  MC68010, 10 MHz; 1152 × 900, 19-inch, 66 Hz non-interlaced
 *                   (The Sun-2 Product Family: A Technical Overview, BB-100-04, 1983)
 *   Sun-3   (announced 10 September 1985)  MC68020; the 3/75, 3/160 and 3/180 at
 *                   16.67 MHz and "2 MIPS"; the 3/50 at 15 MHz, "1.5 MIPS", four
 *                   megabytes, 1152 × 900 at 66 Hz on a 19-inch monitor, its screen
 *                   in main memory, "an inexpensive node in a computer network"
 *                   (Configuration Guide, Sun-3 Product Family, October 1986)
 *
 * The bench's workstation is a Sun-3/50 with the desktop "shoebox" holding a
 * 71 MB SCSI disk (Sun called that a Sun-3/52): its root and its swap are
 * its own, its users' home directories and their mail are the server's,
 * over NFS. Most 3/50s were bought diskless and booted from the server (by
 * Sun's ND protocol, not built here). The server is a Sun-3/160S with a
 * Fujitsu Eagle on a Xylogics 450 controller.
 *
 * Speed: the Unix system counts work in PDP-11-sized instructions and runs
 * the VAX-11/780 (rated 1 MIPS) at 1.0 µs each; Sun's ratings, 1.5 and 2
 * MIPS, are taken against that: 0.667 and 0.5 µs (an estimate).
 */
import type { DiskSpec } from '../unix/disk';
import { ms } from '../../core/time';
import type { Edition } from '../unix/editions';
import type { UnixMachineSpec } from '../unix/machines';
import { bsdEdition } from '../unix/net/bsd';
import type { RasterSpeed } from '../windows/raster';

/** The Sun-2 and Sun-3 monochrome screen (bwtwo): "1152x900x1", "66 Hz, non-interlaced". */
export const SUN_SCREEN = { width: 1152, height: 900, hz: 66.66, inches: 19, bytes: (1152 * 900) / 8 } as const;
/** The Sun-1's: "a 1024 by 800 pixel bit-map display". */
export const SUN1_SCREEN = { width: 1024, height: 800, inches: 17 } as const;

/** An a + b√d seek curve. */
const seekCurve = (a: number, b: number) => (d: number) => (d <= 0 ? 0 : ms(a + b * Math.sqrt(d)));

/**
 * The 71 MB SCSI disk in the 3/50's shoebox: 35 ms average seek, 8.3 ms
 * average latency (3600 rpm), 5 Mbit/s (the Sun-2 overview's figures for its
 * 71 MB drive). Its make and geometry were not found: 1000 cylinders of 139
 * blocks are assumed, and a one-cylinder seek of 8 ms.
 */
export const SCSI_71MB: DiskSpec = {
  id: 'sd0',
  name: '71 MB SCSI disk (the 3/50’s shoebox)',
  blocks: 1000 * 139,
  cylinders: 1000,
  blocksPerCylinder: 139,
  rotation: ms(16.67),
  // 5 Mbit/s: 3.2 µs a 16-bit word
  perWord: 3.2,
  // 8 ms for one cylinder, 35 ms on average (E[√d] for random seeks is 0.533 √1000)
  seek: seekCurve(6.3, 1.7),
  describe: '35 ms average seek, 8.3 ms average wait for the disk to turn (3600 rpm), 5 Mbit/s',
};

/**
 * The Fujitsu M2351A "Eagle" (manual B03P-4655-0001A, December 1984, table
 * 1.3-1): 474 MB unformatted, 842 cylinders, 20 heads, 3,961 rpm, 1.859
 * MB/s, positioning 5.5 ms (one cylinder), 18 ms average, 35 maximum. As
 * Sun formatted it: 46 sectors a track, 380 MB.
 */
export const EAGLE: DiskSpec = {
  id: 'xy0',
  name: 'Fujitsu M2351 “Eagle” on a Xylogics 450',
  blocks: 840 * 20 * 46,
  cylinders: 840,
  blocksPerCylinder: 20 * 46,
  rotation: ms(60_000 / 3961),
  // 1.859 MB/s: 1.08 µs a 16-bit word
  perWord: 2 / 1.859,
  // fitted to 5.5 ms for one cylinder and 18 ms on average (E[√d] = 0.533 √840); the curve gives 30 ms for the longest
  seek: seekCurve(4.64, 0.864),
  describe: '5.5 ms to the next cylinder, 18 ms on average, 7.5 ms average wait for the disk to turn (3,961 rpm), 1.859 MB/s',
};

/** The workstation: a Sun-3/50 with its shoebox disk (a Sun-3/52). */
export const SUN3_52: UnixMachineSpec = {
  name: 'Sun-3/50 (with the 71 MB shoebox: a Sun-3/52)',
  wordBits: 32,
  instrUs: 1 / 1.5,
  coreBytes: 4 * 1024 * 1024,
  // the kernel and its buffers (an estimate), and the 128 KB the kernel takes for the screen on a 3/50
  kernelBytes: 900 * 1024 + 128 * 1024,
  memoryManagement: true,
  hz: 100,
  rootDisk: SCSI_71MB,
  swapDisk: SCSI_71MB,
  describe: 'an MC68020 at 15 MHz (“1.5 MIPS”), 4 Mbytes, of which the kernel takes 128 Kbytes for the screen; 1152 × 900 dots on a 19-inch monitor; Ethernet; a 71 MB SCSI disk in the shoebox beside it',
};

/** The file server: a Sun-3/160S (16.67 MHz, "2 MIPS") with an Eagle. */
export const SUN3_160S: UnixMachineSpec = {
  name: 'Sun-3/160S',
  wordBits: 32,
  instrUs: 1 / 2,
  coreBytes: 4 * 1024 * 1024,
  kernelBytes: 1024 * 1024,
  memoryManagement: true,
  hz: 100,
  rootDisk: EAGLE,
  swapDisk: EAGLE,
  describe: 'an MC68020 at 16.67 MHz (“2 MIPS”), 4 Mbytes, a Fujitsu Eagle (380 Mbytes formatted) on a Xylogics 450 SMD controller; a file server for the workstations',
};

/**
 * SunOS 3.2 (September–October 1986), as the bench runs it: the Unix
 * system's BSD edition (the Seventh Edition's programs and words, Berkeley's
 * scheduler, BACKSPACE and ^U to erase and kill) under Sun's name. SunOS 3.x
 * was "derived from the 4.2BSD system" (Sun System Overview, 1986), with Sun's
 * NFS, Yellow Pages and window system added; its own messages were not
 * checked.
 */
export const SUNOS_3_2: Edition = bsdEdition('SunOS 3.2', 1986, { year: 1986, month: 10, day: 14 }, { machine: SUN3_52 });

/** The server's: the same system on its own machine. */
export const SUNOS_3_2_SERVER: Edition = { ...SUNOS_3_2, machine: SUN3_160S };

/**
 * How fast a Sun-3/50's processor does rasterops (an estimate: no figures
 * were found). Its screen is in main memory, so the 68020 moves every word
 * itself: about half a microsecond a 32-bit word when source and destination
 * line up, a microsecond when each word must be shifted into place, a
 * little over a microsecond for each scan line's loop, and some tens of
 * microseconds to set a rop up.
 */
export const SUN3_50_RASTER: RasterSpeed = {
  name: 'a Sun-3/50’s 68020 (an estimate)',
  setupUs: 30,
  lineUs: 1.2,
  longUs: 0.5,
  longShiftUs: 1.0,
  fillLongUs: 0.35,
  glyphUs: 6,
};

/** The arrow the bench draws for the pointer (16 × 16, its tip at the top left: the bench's own drawing). */
export const SUN_ARROW = [
  '#...............',
  '##..............',
  '###.............',
  '####............',
  '#####...........',
  '######..........',
  '#######.........',
  '########........',
  '#####...........',
  '##.##...........',
  '#...##..........',
  '....##..........',
  '.....##.........',
  '.....##.........',
  '................',
  '................',
];
