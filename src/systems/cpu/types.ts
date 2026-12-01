/**
 * The shape every stored-program machine in src/systems/cpu/machines has, so
 * the Baby, EDSAC, the Ferranti Mark 1, F1's 12-bit minicomputer, J1's 4004 and
 * 8080 and F4's System/360 subset all run on the same runner, write the same
 * Paper trace, and animate the same fetch-decode-execute cycle.
 *
 * The cycle is atomic in the model: an instruction's effects are applied at the
 * END of its real time (`CpuRunner` schedules one sim event per instruction).
 * While it is under way, the view animates its phases from `preview()`, which
 * reads the machine without changing it.
 */
import type { Emitter } from '../../core/emitter';
import type { PaperColumn, PaperValue } from '../../core/paper';
import type { Time } from '../../core/time';
import type { WordMemory } from './memory';

export type RegValue = number | bigint;

export interface RegisterSpec {
  id: string;
  /** 'Accumulator', 'Control (CI)' */
  label: string;
  bits: number;
  hint?: string;
}

/** One instruction, decoded. */
export interface Decoded {
  /** The operation ('LDN', 'A', 'TC'). */
  op: string;
  /** Modern mnemonic and operand: 'LDN 24'. */
  text: string;
  /** The machine's own notation, as its people wrote it: '-24 to C', 'A 40 S', 'TC'. */
  original?: string;
  /** The operand address, if the instruction has one. */
  addr?: number;
  /** What it does, in symbols: 'A ← −[24]'. */
  meaning?: string;
}

/** A part of the instruction cycle, for the Inside lens and the Wire lens. */
export interface Phase {
  /** The machine's own name for it ('S1', 'A1', 'fetch'). */
  name: string;
  kind: 'fetch' | 'decode' | 'execute' | 'wait' | 'other';
  /** Start, from the instruction's start (µs), and length (µs). */
  at: Time;
  dur: Time;
  /** The store address this phase reads or writes (the Baby's "action line"). */
  addr?: number;
  /** Plain words: 'CI + 1 → 5', 'read line 5 into PI'. */
  label?: string;
}

/** What the next instruction will be, read without changing anything. */
export interface Preview {
  /** Address it comes from. */
  pc: number;
  /** The word there now. */
  word: number;
  decoded: Decoded;
  phases: Phase[];
  /** Its real time, µs (including any wait already known, e.g. for a device). */
  duration: Time;
  /**
   * Set when the instruction cannot complete yet (waiting for a tape row that
   * is not under the reader, a printer still busy with no known end): the
   * runner waits for `wake` to fire, then previews again.
   */
  blocked?: { reason: string; wake: Emitter<void> };
  /**
   * A cycle-level machine (one runner step a memory cycle: the PDP-8): this
   * step goes on with an instruction already begun (its DEFER or EXECUTE
   * cycle), so the runner does not stop on a breakpoint at `pc` here. A
   * breakpoint stops before an instruction's first step only.
   */
  continues?: boolean;
}

export interface MemWrite {
  memory: string;
  addr: number;
  before: number;
  after: number;
}

export interface RegChange {
  id: string;
  before: RegValue;
  after: RegValue;
}

/** What one instruction did. */
export interface Executed {
  pc: number;
  word: number;
  decoded: Decoded;
  regs: RegChange[];
  writes: MemWrite[];
  /** The machine stopped: 'stop' (a stop order), or why it could not go on ('hang', 'unassigned order'). */
  halt?: string;
  /** For the Paper row's note column. */
  note?: string;
  /**
   * A cycle-level machine says whether this step finished an instruction:
   * false for a step that more of the same instruction follows (the PDP-8's
   * FETCH of a TAD, its DEFER). The runner then writes no Paper row for it:
   * one row per instruction, at the step that ends it. Leave it out on a
   * machine whose every step is a whole instruction.
   */
  endsInstruction?: boolean;
  /** The steps the machine took inside the instruction: ROS cycles (the System/360 Model 30), machine cycles (the Model 75). */
  steps?: number;
}

/** One cycle, as the runner recorded it. */
export interface CycleRecord extends Executed {
  /** Cycle number, from 1 (since the machine was built or reset). */
  n: number;
  /** When it started and ended (µs). */
  t0: Time;
  t1: Time;
  phases: Phase[];
  /**
   * How long it waited before it could begin, µs (a device not ready:
   * `Preview.blocked`). The wait is inside t0…t1 (t0 is when the wait began),
   * so its own time began at t0 + waitUs. Absent when it did not wait.
   */
  waitUs?: Time;
}

/** A cheap look at the next instruction, for running ahead of the clock (`Machine.peekNext`). */
export interface NextStep {
  /** Address it comes from. */
  pc: number;
  /** Its real time, µs. */
  duration: Time;
  /** It acts on the world outside the machine (see `Machine.touchesOutside`). */
  outside: boolean;
}

/** A concrete machine (see machines/baby.ts for the pattern). */
export interface Machine {
  /** 'Manchester Baby (SSEM)' */
  readonly name: string;
  readonly registers: RegisterSpec[];
  /** The main store first. */
  readonly memories: WordMemory[];
  /** Halted (by a stop order or a fault); `resume()` clears it. */
  readonly halted: boolean;
  readonly haltReason: string | null;
  reg(id: string): RegValue;
  /** The next instruction, without side effects; null while halted. */
  preview(): Preview | null;
  /**
   * Do the next instruction now. Called by the runner at the end of its time,
   * with the preview it scheduled, so a machine can carry a plan in its own
   * preview (the PDP-8's run of wait loops) instead of caching it.
   */
  execute(preview?: Preview): Executed;
  /** Clear a halt so the machine can go on (a restart button, the Baby's KC after a stop). */
  resume(): void;
  /** Fires when something outside the cycle changed the machine (a key, a switch, a load). */
  readonly changed: Emitter<void>;
  /** The Paper sheet's columns, and one row for a cycle. */
  paperColumns(): PaperColumn[];
  paperRow(rec: CycleRecord): Record<string, PaperValue>;
  /** Title for the Paper sheet. */
  readonly paperTitle?: string;

  // ---- optional: for a machine the runner may run ahead of the clock (CpuRunner's `ahead`, `lean`, wait-loop skipping) ----
  /**
   * The machine's own time, kept by the runner: before `preview()` or
   * `peekNext()`, when the instruction would begin; before `execute()`, when
   * it ends (when its effects happen). While the runner runs ahead it is
   * later than sim.now, so a machine that runs ahead times what it does by
   * it, never by sim.now (a port written, a device's busy time). Declare it
   * with a value (`execTime: Time = 0`) and the runner sets it.
   */
  execTime?: Time;
  /**
   * Does this instruction act on the world outside the machine (an output to
   * a line, a point on a display)? It then runs at its exact time, never
   * ahead. A machine that runs ahead must say; without this, nothing does.
   */
  touchesOutside?(p: Preview): boolean;
  /** For running ahead: the next instruction's address, real time and whether it acts outside, without decoding or phases. Null while halted or waiting. Without it the runner uses preview(). */
  peekNext?(): NextStep | null;
  /**
   * Set by the runner (with `lean`) before execute(): true when nothing will
   * read this instruction's record (no Paper row, no `cycle` listener), so
   * the machine may leave out the registers it changed (`regs` may be empty).
   */
  lean?: boolean;
  /**
   * For skipping pure wait loops while running ahead: write every part of the
   * machine's state an instruction can read or change, except memory, into
   * `into` (at most 16 numbers). If a backward jump brings it to the same
   * place twice with the same state and nothing written or sent out between,
   * the loop can only go round until an event changes something outside, so
   * the runner skips whole rounds up to the next event (see `repeated`).
   */
  stateInto?(into: Float64Array): void;
  /** The last `instructions` instructions were run `k` more times, taking `us` µs each round: count them (and what they put on a bus). */
  repeated?(k: number, instructions: number, us: Time): void;
}
