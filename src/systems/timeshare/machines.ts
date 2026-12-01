/**
 * The machines CTSS ran on, and ready-made supervisor settings for each era.
 *
 *  - 1961: the IBM 709 of the MIT Computation Center. "Core storage is
 *    allocated such that all users operate in the upper 27,000 words with the
 *    time-sharing supervisor (TSS) permanently in the lower 5,000 words ...
 *    only one user was kept in core memory at a time ... user swaps are
 *    minimized by using 2-channel overlapped magnetic tape reading and
 *    writing" (Corbató, Daggett and Daley 1962). A 12 µs memory cycle.
 *  - 1963–65: the IBM 7090, then 7094, with a second 32,768-word bank: the
 *    supervisor in A-core, user programs in B-core; the 7320 drum and the 1301
 *    disk for swapping and files; the interval timer interrupting every
 *    200 ms (Programmer's Guide 1963; Saltzer 1965). A 2 µs memory cycle.
 */
import { ms, type Time } from '../../core/time';
import { OnionSkinCore, SingleImageCore } from './core';
import { DISK_1301, DRUM_7320A, TAPE_729_II } from './devices';
import { CtssMultiLevel, ExperimentalRoundRobin } from './policy';
import type { Session, SupervisorOptions } from './supervisor';

export interface MachineSpec {
  name: string;
  /** Bits in a word. */
  wordBits: number;
  /** Memory cycle, µs. An instruction takes one to several cycles. */
  cycle: Time;
  /** Words of core in all, and for user programs. */
  coreWords: number;
  userWords: number;
  supervisorWords: number;
  describe: string;
}

export const IBM_709: MachineSpec = {
  name: 'IBM 709',
  wordBits: 36,
  cycle: 12,
  coreWords: 32_768,
  userWords: 27_000,
  supervisorWords: 5_000,
  describe: 'vacuum tubes, 32,768 words of core (12 µs a cycle): the supervisor in the lower 5,000 words, one user at a time in the upper 27,000',
};

export const IBM_7094: MachineSpec = {
  name: 'IBM 7094',
  wordBits: 36,
  cycle: 2,
  coreWords: 65_536,
  userWords: 32_768,
  supervisorWords: 32_768,
  describe: 'transistors, two banks of 32,768 words (2 µs a cycle): the supervisor in A-core, user programs in B-core',
};

export type CtssEra = 1961 | 1965;

/** Supervisor settings for CTSS in an era; add `messages` and `command` from the system on top. */
export function ctssSupervisorOptions(era: CtssEra): Omit<SupervisorOptions, 'messages' | 'command'> & { machine: MachineSpec } {
  if (era === 1961) {
    return {
      name: 'the time-sharing supervisor (TSS) on the 709',
      machine: IBM_709,
      core: new SingleImageCore({ size: IBM_709.userWords, swapTo: [TAPE_729_II], commands: TAPE_729_II, overlap: true }),
      policy: new ExperimentalRoundRobin<Session>({ quantum: ms(200) }),
      clockPeriod: ms(200),
      overhead: { base: 0.005, perUser: 0.0015 },
      background: { label: 'background (FAP-MAD monitor)', words: IBM_709.userWords },
      outputBuffer: { chars: 216, resume: 72 },
    };
  }
  return {
    name: 'the CTSS supervisor on the 7094',
    machine: IBM_7094,
    core: new OnionSkinCore({ size: IBM_7094.userWords, swapTo: [DRUM_7320A, DISK_1301], commands: DISK_1301, statusWords: 500, maxSplit: 4 }),
    policy: new CtssMultiLevel<Session>(),
    clockPeriod: ms(200),
    overhead: { base: 0.005, perUser: 0.0015 },
    background: { label: 'background (FMS)', words: IBM_7094.userWords },
    outputBuffer: { chars: 216, resume: 72 },
  };
}
