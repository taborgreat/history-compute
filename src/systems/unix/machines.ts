/**
 * The computers Unix ran on, with real-ish speeds. A program's computing is
 * counted in PDP-11-sized instructions (`sys.compute(instr)`); each machine
 * takes its average time per instruction, so the same compile takes longer
 * on a PDP-11/20 than on an 11/45, and longer still while five people share
 * the processor (the accounting in kernel.ts).
 *
 * Average instruction times are from Snow and Siewiorek's table of average
 * PDP-11 execution times, weighted by Strecker's traces of 7.6 million
 * instructions (Bell, Mudge and McNamara, Computer Engineering, 1978,
 * p. 346): PDP-11/20 3.529 µs, 11/40 2.087 µs, 11/45 with bipolar memory
 * 0.863 µs. The Bell Labs 11/45 had core memory (850 ns cycle); no average
 * was found for it, so 1.8 µs is used, a little faster than the 11/40 with
 * the same core (an estimate). The 11/70's cache gave an effective cycle of
 * 0.41 µs against the 11/45 bipolar's 0.30 (11/70 Handbook 1977): 1.2 µs
 * (an estimate scaled from the 11/45). The VAX-11/780 averaged 10.6 cycles
 * of 200 ns, 2.12 µs, per VAX instruction (Emer and Clark 1984), but each
 * did more work: DEC rated it at about one million instructions a second, the
 * "VAX MIPS" the decade measured machines against, so it runs a PDP-11-sized
 * instruction in 1.0 µs (an estimate, a little faster than the 11/70).
 */
import { ms, type Time } from '../../core/time';
import { RF11, RK03, RK05, RP06, type DiskSpec } from './disk';

export interface UnixMachineSpec {
  /** 'PDP-11/45' */
  name: string;
  wordBits: 16 | 32;
  /** Average time for one PDP-11-sized instruction, µs. */
  instrUs: number;
  /** Bytes of core in all; the kernel's own share (with its buffers); what is left for user processes. */
  coreBytes: number;
  kernelBytes: number;
  /** Memory management: several processes in core at once, each in its own space (the 11/20 had none). */
  memoryManagement: boolean;
  /** The clock interrupt: the line clock (KW11-L) at the mains frequency. */
  hz: number;
  /** The root file system's drive, and where processes are swapped. */
  rootDisk: DiskSpec;
  swapDisk: DiskSpec;
  /** A second drive for /usr, if separate. */
  usrDisk?: DiskSpec;
  describe: string;
}

export const userBytes = (m: UnixMachineSpec) => m.coreBytes - m.kernelBytes;

/** The First Edition's machine (Ritchie, "The Evolution of the Unix Time-sharing System"). */
export const PDP11_20: UnixMachineSpec = {
  name: 'PDP-11/20',
  wordBits: 16,
  instrUs: 3.529,
  coreBytes: 24 * 1024,
  kernelBytes: 16 * 1024,
  memoryManagement: false,
  hz: 60,
  rootDisk: RF11,
  swapDisk: RF11,
  usrDisk: RK03,
  describe:
    '24K bytes of core (16K for the system, 8K for one user program at a time: there was no memory protection), a 512K-byte RF11 fixed-head disk for the root, /bin and swapping, an RK03 cartridge for /usr; 3.5 µs an average instruction',
};

/** The Bell Labs PDP-11/45 of 1973–74 (Ritchie and Thompson, CACM 1974: 144K bytes, UNIX 42K). */
export const PDP11_45: UnixMachineSpec = {
  name: 'PDP-11/45',
  wordBits: 16,
  instrUs: 1.8,
  coreBytes: 144 * 1024,
  kernelBytes: 42 * 1024,
  memoryManagement: true,
  hz: 60,
  rootDisk: RF11,
  swapDisk: RK05,
  usrDisk: RK05,
  describe:
    '144K bytes of core (UNIX 42K), memory management so several processes share core, a fixed-head disk for the root, RK05 cartridges for swapping and users; about 1.8 µs an average instruction with core memory',
};

/** The 11/45 as the Sixth Edition's paper described it in 1975: 112K bytes, UNIX 53K. */
export const PDP11_45_1975: UnixMachineSpec = { ...PDP11_45, coreBytes: 112 * 1024, kernelBytes: 53 * 1024, describe: '112K bytes of core (UNIX 53K), memory management, a fixed-head disk for the root, RK05 cartridges for swapping and users; about 1.8 µs an average instruction' };

/** The research PDP-11/70 of 1978 (BSTJ 1978: 768K bytes, kernel 90K, two 200-Mbyte disks). */
export const PDP11_70: UnixMachineSpec = {
  name: 'PDP-11/70',
  wordBits: 16,
  instrUs: 1.2,
  coreBytes: 768 * 1024,
  kernelBytes: 90 * 1024,
  memoryManagement: true,
  hz: 60,
  rootDisk: RP06,
  swapDisk: RP06,
  describe: '768K bytes of core (kernel 90K), a cache in front of it, two 200-Mbyte disk packs for files and swapping; about 1.2 µs an average instruction',
};

/** For Z (a VAX running 4.3BSD): 4 Mbytes, RP06 packs, a 100 Hz clock. */
export const VAX_11_780: UnixMachineSpec = {
  name: 'VAX-11/780',
  wordBits: 32,
  instrUs: 1.0,
  coreBytes: 4 * 1024 * 1024,
  kernelBytes: 600 * 1024,
  memoryManagement: true,
  hz: 100,
  rootDisk: RP06,
  swapDisk: RP06,
  describe: '32-bit, 4 Mbytes of memory, RP06 disk packs, a 100 Hz clock; its average instruction took 2.12 µs (10.6 cycles of 200 ns) but did more than a PDP-11 one',
};

export const MACHINES = { PDP11_20, PDP11_45, PDP11_45_1975, PDP11_70, VAX_11_780 };

/** µs for `instr` instructions on a machine. */
export const instrTime = (m: UnixMachineSpec, instr: number): Time => instr * m.instrUs;

/** One clock tick. */
export const tickOf = (m: UnixMachineSpec): Time => ms(1000 / m.hz);
