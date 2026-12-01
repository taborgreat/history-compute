/**
 * The runner: a stored-program machine on the sim clock. One sim event per
 * instruction, at the END of its real time; the instruction's effects happen
 * there, atomically. Run, stop and step one instruction; breakpoints; one
 * Paper row per cycle (the desk-check sheet: PC, instruction, accumulator,
 * memory changed, and whatever the machine adds).
 *
 * Slow motion is the sim's own speed control (the time bar): the runner always
 * uses the real machine's instruction times, so the Paper and Wire times are
 * real. While an instruction is under way, `current` holds its preview and
 * start time, for the Inside lens to animate fetch, decode and execute.
 *
 *   const runner = new CpuRunner(sim, baby, { paper });
 *   runner.run();                 // until a stop order, a breakpoint or stop()
 *   runner.step();                // exactly one instruction
 *   runner.cycle.on((rec) => …);  // every instruction, as it completes
 *
 * A cycle-level machine (the PDP-8: one step a memory cycle) marks the steps
 * that end an instruction (`Executed.endsInstruction`) and the ones that go on
 * with one (`Preview.continues`): the runner then writes one Paper row per
 * instruction and stops on breakpoints only before an instruction's first
 * cycle. `execute(preview)` gets back the preview it scheduled.
 *
 * Fast machines (the microprocessors, the PDP-1: hundreds of thousands of
 * instructions a second) have three options, all off by default:
 *
 *  - `ahead` (µs): between events the machine runs ahead of the clock,
 *    instruction by instruction at their own times, as long as each one ends
 *    before the next event anything else has scheduled (a character arriving,
 *    a key, a person), so nothing in the world can see it early, and does not
 *    act on the world outside the machine (`Machine.touchesOutside`: an output
 *    to a line, a point on a display runs as an event at its exact time, as
 *    without `ahead`). Every event still finds the machine exactly where one
 *    event per instruction would. `time` is the machine's own time (up to
 *    `ahead` past sim.now), and the runner keeps the machine's `execTime` on
 *    it: a machine that runs ahead times everything by that, never by sim.now.
 *    A halt or a stop met while running ahead changes `state` at once, at
 *    most `ahead` before the machine's own time for it (`time`).
 *  - wait-loop skipping, while running ahead, for a machine that gives
 *    `stateInto` and `repeated`: a backward jump that comes round to the same
 *    place with the same state, nothing written or sent out, is a loop that
 *    can only go round until an event changes something; its whole rounds up
 *    to the next event are skipped and counted (`repeated`, `skipped`).
 *  - `lean`: an instruction's record is built only when a Paper row or a
 *    `cycle` listener wants it (`last` is then the last one built), and the
 *    machine is told (`Machine.lean`) so it may leave out the registers it
 *    changed. Attach `cycle` listeners only while you need them.
 *
 * A view that runs the machine ahead sets `ahead` from the clock's speed (0
 * when the clock is slow enough to follow single instructions); when it slows
 * the clock it can `sim.runUntil(runner.time)`, so the clock catches up with
 * the machine at once.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { PaperSheets } from './trace';
import type { CycleRecord, Machine, Phase, Preview } from './types';

export type RunnerState = 'stopped' | 'running' | 'halted' | 'waiting';

export interface RunnerOptions {
  /** Where the desk-check sheet goes (one row per cycle; per instruction for a machine that marks where its instructions end). */
  paper?: PaperRecorder;
  /** Rows per sheet before a fresh one (see PaperSheets). */
  rowsPerSheet?: number;
  /**
   * What one runner step is called on the sheet: 'cycle' (the default: "one row
   * per cycle", "… 1,234 cycles ran too fast to write down") or 'instruction'.
   * A machine that marks where its instructions end counts instructions.
   */
  stepName?: 'cycle' | 'instruction';
  /** Run ahead of the clock, µs (the `ahead` field; default 0). */
  ahead?: Time;
  /** Lean records (the `lean` field; default false). */
  lean?: boolean;
}

export interface InFlight {
  t0: Time;
  t1: Time;
  preview: Preview;
  /** How long it waited for a device before it could begin, µs (t0 is when the wait began); absent if it did not wait. */
  waitUs?: Time;
}

const NO_PHASES: Phase[] = [];

export class CpuRunner<M extends Machine = Machine> {
  state: RunnerState = 'stopped';
  /** Instructions completed since the runner was built (or `resetCount`). */
  count = 0;
  /** Every completed instruction. */
  readonly cycle = new Emitter<CycleRecord>();
  /** Fires when the state changes (running, stopped, halted, waiting). */
  readonly changed = new Emitter<RunnerState>();
  /** Stop BEFORE executing an instruction at one of these addresses. */
  readonly breakpoints = new Set<number>();
  /** The instruction under way (for the Inside view), or null. */
  current: InFlight | null = null;
  /** The last instruction completed (with `lean`: the last one whose record was built). */
  last: CycleRecord | null = null;
  /** Write one Paper row per cycle (a view may turn this off while the machine runs too fast to read). */
  trace = true;
  /**
   * At most `rows` Paper rows in each `windowUs` of the machine's time (a
   * fast loop would bury the sheet); the rest are counted and noted like rows
   * while `trace` is off. Null (the default): no limit.
   */
  rowLimit: { rows: number; windowUs: Time } | null = null;
  /** The desk-check sheet (null without `paper`). A station may write rows of its own on it too (a console key). */
  readonly sheets: PaperSheets | null;
  /** How far ahead of the clock the machine may run within one event, µs (0, the default: one event per instruction). */
  ahead: Time = 0;
  /** Build an instruction's record only when a Paper row or a `cycle` listener wants it (default false: always). */
  lean = false;
  /** The machine's own time: the end of the last instruction it executed (up to `ahead` past sim.now while it runs ahead). */
  time: Time;
  /** Instructions skipped as rounds of a pure wait loop (counted in `count`). */
  skipped = 0;
  /** Cycles completed while `trace` was off and not yet noted on the sheet. */
  private untraced = 0;
  private pending: EventHandle | null = null;
  private stopAfter = false;
  private resumeAt: number | null = null;
  private wakeOff: (() => void) | null = null;
  /** The machine marks where its instructions end (a cycle-level machine): the sheet's rows are instructions. */
  private cycleLevel = false;
  private rowWindow = { t: 0, n: 0 };
  private readonly offMachine: () => void;
  private readonly stepName: 'cycle' | 'instruction';
  /** The machine keeps its own time (`execTime`), which the runner sets. */
  private readonly timed: boolean;
  /** The machine wants to know when nothing will read a record (`lean`). */
  private readonly told: boolean;
  // the pure-wait-loop watch: the loop head last seen, the state there, and whether anything was written since
  private headPc = -1;
  private headCount = 0;
  private headTime = 0;
  private readonly headState = new Float64Array(16);
  private readonly nowState = new Float64Array(16);
  private clean = false;
  private lastWrote = false;

  constructor(
    readonly sim: Sim,
    readonly machine: M,
    opts: RunnerOptions = {},
  ) {
    this.stepName = opts.stepName ?? 'cycle';
    this.ahead = opts.ahead ?? 0;
    this.lean = opts.lean ?? false;
    this.time = sim.now;
    this.timed = 'execTime' in machine;
    this.told = 'lean' in machine;
    this.sheets = opts.paper ? new PaperSheets(opts.paper, opts.rowsPerSheet) : null;
    this.sheets?.define(this.title(), machine.paperColumns());
    // a halt cleared from outside (a restart key) lets the runner go again
    this.offMachine = machine.changed.on(() => {
      if (this.state === 'halted' && !machine.halted) this.setState('stopped');
    });
  }

  get running(): boolean {
    return this.state === 'running' || this.state === 'waiting';
  }

  /** Run until a stop order, a breakpoint, or `stop()`. */
  run(): void {
    if (this.machine.halted) return;
    this.stopAfter = false;
    if (this.current) {
      this.setState('running');
      return;
    }
    // starting from a breakpoint: execute that instruction rather than stopping on it again
    if (this.timed) this.machine.execTime = Math.max(this.sim.now, this.time);
    this.resumeAt = this.machine.preview()?.pc ?? null;
    this.setState('running');
    this.begin();
  }

  /** Stop after the instruction under way (the machine finishes its cycle; nothing is cut short). */
  stop(): void {
    if (this.current) {
      this.stopAfter = true;
      return;
    }
    this.cancelWait();
    if (this.state !== 'halted') this.setState('stopped');
  }

  /** Execute exactly one instruction, taking its real time. */
  step(): void {
    if (this.machine.halted) return;
    if (this.current) {
      this.stopAfter = true;
      return;
    }
    this.stopAfter = true;
    this.resumeAt = null;
    this.setState('running');
    this.begin(false);
  }

  /** Abandon the instruction under way (a reset or a power cut). The machine is not changed. */
  abort(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.current = null;
    this.cancelWait();
    this.stopAfter = false;
    this.time = this.sim.now;
    this.setState(this.machine.halted ? 'halted' : 'stopped');
  }

  /** Start a fresh Paper sheet and count from 1 again (after loading a new program). */
  resetCount(): void {
    this.count = 0;
    this.untraced = 0;
    this.rowWindow = { t: 0, n: 0 };
    this.last = null;
    this.sheets?.define(this.title(), this.machine.paperColumns());
  }

  /** How far through the instruction under way we are (0–1), and which phase, at sim time t. */
  phaseAt(t: Time = this.sim.now): { u: number; phase: Preview['phases'][number] | null; index: number } {
    const c = this.current;
    if (!c) return { u: 0, phase: null, index: -1 };
    const dt = t - c.t0;
    const u = c.t1 > c.t0 ? Math.min(1, Math.max(0, dt / (c.t1 - c.t0))) : 1;
    const ph = c.preview.phases;
    for (let i = ph.length - 1; i >= 0; i--) if (dt >= ph[i].at) return { u, phase: ph[i], index: i };
    return { u, phase: ph[0] ?? null, index: 0 };
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.cancelWait();
    this.offMachine();
    this.cycle.clear();
    this.changed.clear();
  }

  // --- the cycle -------------------------------------------------------------------------
  private title(): string {
    return this.machine.paperTitle ?? `${this.machine.name}: one row per ${this.stepName}`;
  }

  private begin(checkBreak = true): void {
    const m = this.machine;
    // the machine starts its next instruction at its own time, or now if the clock has caught up with it
    const t0 = Math.max(this.sim.now, this.time);
    if (this.timed) m.execTime = t0;
    const p = m.preview();
    if (!p) {
      this.setState('halted');
      return;
    }
    if (p.blocked) {
      // a device is not ready: wait for it, then look again
      this.setState('waiting');
      this.cancelWait();
      const waitedFrom = t0;
      this.wakeOff = p.blocked.wake.on(() => {
        this.cancelWait();
        if (this.state !== 'waiting') return;
        this.setState('running');
        this.begin(false);
        // the time spent waiting belongs to the instruction that waited: t0 goes back to when the wait began, and waitUs says how long it was
        const cur = this.current;
        if (cur && waitedFrom < cur.t0) {
          cur.waitUs = cur.t0 - waitedFrom;
          cur.t0 = waitedFrom;
        }
      });
      return;
    }
    // a breakpoint stops before an instruction's first step (not on a cycle-level machine's DEFER or EXECUTE)
    if (checkBreak && !p.continues && this.breakpoints.has(p.pc) && this.resumeAt !== p.pc) {
      this.resumeAt = p.pc;
      this.setState('stopped');
      return;
    }
    this.resumeAt = null;
    const t1 = t0 + Math.max(0, p.duration);
    this.current = { t0, t1, preview: p };
    this.pending = this.sim.at(t1, () => this.finish(), p.decoded.text);
  }

  private finish(): void {
    const c = this.current;
    this.pending = null;
    if (!c) return;
    if (!this.complete(c.preview, c.preview.phases, c.t0, this.sim.now, c.waitUs)) return;
    if (this.ahead > 0 && !this.runAhead()) return;
    this.headPc = -1;
    this.begin();
  }

  /**
   * Run ahead of the clock: instruction by instruction at their own times, while
   * each ends within `ahead` of now and before the next event, and does not act
   * outside the machine. False if the runner has stopped.
   */
  private runAhead(): boolean {
    const m = this.machine;
    const limit = this.sim.now + this.ahead;
    const loops = m.stateInto !== undefined && m.repeated !== undefined;
    for (;;) {
      if (this.timed) m.execTime = this.time;
      let pc: number;
      let dur: Time;
      let outside: boolean;
      let phases = NO_PHASES;
      let p: Preview | undefined;
      if (m.peekNext) {
        const q = m.peekNext();
        if (!q) break;
        pc = q.pc;
        dur = q.duration;
        outside = q.outside;
      } else {
        const pv = m.preview();
        if (!pv || pv.blocked) break;
        pc = pv.pc;
        dur = pv.duration;
        outside = m.touchesOutside ? m.touchesOutside(pv) : false;
        phases = pv.phases;
        p = pv;
      }
      if (this.breakpoints.has(pc)) break;
      const t0 = this.time;
      const t1 = t0 + Math.max(0, dur);
      const nextEvent = this.sim.peek();
      if (t1 > limit || (nextEvent !== null && t1 >= nextEvent) || outside) break;
      if (!this.complete(p, phases, t0, t1)) return false;
      if (loops && !this.breakpoints.size) this.watchLoop(pc, limit, nextEvent);
    }
    return true;
  }

  /** After an instruction at `pc` run ahead: if it jumped back to a loop head and the loop is pure, skip whole rounds up to the limit. */
  private watchLoop(pc: number, limit: Time, nextEvent: Time | null): void {
    const m = this.machine;
    if (this.lastWrote) this.clean = false;
    const to = m.peekNext ? (m.peekNext()?.pc ?? -1) : (m.preview()?.pc ?? -1);
    if (to < 0 || to > pc) return; // only a jump back makes a loop
    m.stateInto!(this.nowState);
    if (to === this.headPc && this.clean && this.count > this.headCount) {
      let same = true;
      for (let i = 0; i < this.nowState.length; i++)
        if (this.nowState[i] !== this.headState[i]) {
          same = false;
          break;
        }
      if (same) {
        const n = this.count - this.headCount;
        const d = this.time - this.headTime;
        const until = Math.min(limit, nextEvent ?? Infinity);
        // whole rounds that end before the limit and strictly before the next event
        let k = Math.floor((until - this.time) / d);
        if (nextEvent !== null && this.time + k * d >= nextEvent) k--;
        if (d > 0 && k > 0) {
          m.repeated!(k, n, d);
          this.time += k * d;
          this.count += k * n;
          this.skipped += k * n;
          if (this.sheets) this.untraced += k * n;
        }
      }
    }
    this.headPc = to;
    this.headCount = this.count;
    this.headTime = this.time;
    this.headState.set(this.nowState);
    this.clean = true;
  }

  /** Execute one instruction (its effects at t1), record it, write its row. False if the runner should not go on. */
  private complete(p: Preview | undefined, phases: Phase[], t0: Time, t1: Time, waitUs?: Time): boolean {
    const m = this.machine;
    if (this.timed) m.execTime = t1;
    const wanted = !this.lean || (this.sheets !== null && this.trace) || this.cycle.size > 0;
    if (this.told) m.lean = !wanted;
    const ex = m.execute(p);
    this.lastWrote = ex.writes.length > 0;
    this.time = t1;
    this.count++;
    this.current = null;
    if (ex.endsInstruction !== undefined) this.cycleLevel = true;
    // one row per cycle, or per instruction on a machine that marks where its instructions end
    const row = this.sheets !== null && ex.endsInstruction !== false;
    if (wanted) {
      const rec: CycleRecord = { ...ex, n: this.count, t0, t1, phases };
      if (waitUs) rec.waitUs = waitUs;
      this.last = rec;
      if (row) {
        if (this.trace && this.rowAllowed()) {
          if (this.untraced) {
            this.sheets!.paper.row({}, `… ${this.untraced.toLocaleString('en-GB')} ${this.cycleLevel ? 'instructions' : `${this.stepName}s`} ran too fast to write down`);
            this.untraced = 0;
          }
          this.sheets!.row(m.paperRow(rec), rec.note);
        } else this.untraced++;
      }
      if (this.cycle.size) this.cycle.emit(rec);
    } else if (row) this.untraced++;
    if (ex.halt || m.halted) {
      this.setState('halted');
      return false;
    }
    if (this.stopAfter) {
      this.stopAfter = false;
      this.setState('stopped');
      return false;
    }
    return this.state === 'running';
  }

  /** Within `rowLimit` (counting this row)? */
  private rowAllowed(): boolean {
    const lim = this.rowLimit;
    if (!lim) return true;
    const now = this.sim.now;
    if (now - this.rowWindow.t > lim.windowUs) this.rowWindow = { t: now, n: 0 };
    return ++this.rowWindow.n <= lim.rows;
  }

  private cancelWait(): void {
    this.wakeOff?.();
    this.wakeOff = null;
  }

  private setState(s: RunnerState): void {
    if (s === this.state) return;
    this.state = s;
    this.changed.emit(s);
  }
}
