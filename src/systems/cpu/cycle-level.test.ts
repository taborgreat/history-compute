/**
 * The runner for cycle-level and microcoded machines, headless:
 * `Executed.endsInstruction` (one Paper row per instruction), `Preview.continues`
 * (no breakpoint stop on a DEFER or EXECUTE cycle), `execute(preview)`,
 * `Executed.steps`, `CycleRecord.waitUs` (a wait recorded on its own, t0 as it
 * was), `runner.rowLimit` and `runner.sheets`. A machine that uses none of them
 * runs as before (cpu.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { Emitter } from '../../core/emitter';
import { PaperRecorder, type PaperColumn, type PaperValue } from '../../core/paper';
import { Sim } from '../../core/sim';
import { CpuRunner, WordMemory, type CycleRecord, type Decoded, type Executed, type Machine, type Preview } from './index';
import { Toy, toyWord, TOY_ORDER_US } from './machines/toy';

type CyclerPreview = Preview & { plan: string };

/**
 * A cycle-level machine for these tests: one runner step a 1 µs cycle. INC a
 * takes a FETCH and an EXECUTE (which adds 1 to [a], in three microsteps);
 * NOP, JMP a and HALT one cycle each. Its preview carries a plan that
 * execute() is handed back.
 */
class Cycler implements Machine {
  readonly name = 'CYCLER';
  readonly memory = new WordMemory('memory', 16, 8);
  readonly memories = [this.memory];
  readonly registers = [{ id: 'PC', label: 'Program counter', bits: 4 }];
  readonly changed = new Emitter<void>();
  PC = 0;
  halted = false;
  haltReason: string | null = null;
  /** Leave `continues` off the EXECUTE preview (as a machine that does not mark its cycles). */
  noContinues = false;
  /** What execute() was handed, step by step. */
  readonly got: (Preview | undefined)[] = [];
  private inst: { at: number; addr: number } | null = null;

  reg(): number {
    return this.PC;
  }

  resume(): void {
    this.halted = false;
  }

  decode(w: number): Decoded {
    const op = w >> 4;
    if (op === 1) return { op: 'INC', text: `INC ${w & 15}`, addr: w & 15 };
    if (op === 2) return { op: 'JMP', text: `JMP ${w & 15}`, addr: w & 15 };
    if (op === 15) return { op: 'HALT', text: 'HALT' };
    return { op: 'NOP', text: 'NOP' };
  }

  preview(): CyclerPreview | null {
    if (this.halted) return null;
    if (this.inst) {
      const w = this.memory.read(this.inst.at);
      return { pc: this.inst.at, word: w, decoded: this.decode(w), duration: 1, continues: this.noContinues ? undefined : true, phases: [{ name: 'EXECUTE', kind: 'execute', at: 0, dur: 1 }], plan: `execute ${this.inst.at}` };
    }
    const w = this.memory.read(this.PC);
    return { pc: this.PC, word: w, decoded: this.decode(w), duration: 1, phases: [{ name: 'FETCH', kind: 'fetch', at: 0, dur: 1 }], plan: `fetch ${this.PC}` };
  }

  execute(preview?: Preview): Executed {
    this.got.push(preview);
    if (this.inst) {
      const { at, addr } = this.inst;
      this.inst = null;
      const before = this.memory.read(addr);
      const after = this.memory.write(addr, before + 1, 'INC');
      const w = this.memory.read(at);
      return { pc: at, word: w, decoded: this.decode(w), regs: [], writes: [{ memory: 'memory', addr, before, after }], endsInstruction: true, steps: 3 };
    }
    const at = this.PC;
    const w = this.memory.read(at);
    const d = this.decode(w);
    this.PC = (at + 1) & 15;
    const base = { pc: at, word: w, decoded: d, regs: [], writes: [], steps: 1 };
    if (d.op === 'INC') {
      this.inst = { at, addr: d.addr! };
      return { ...base, endsInstruction: false };
    }
    if (d.op === 'JMP') this.PC = d.addr!;
    if (d.op === 'HALT') {
      this.halted = true;
      this.haltReason = 'HALT';
      return { ...base, halt: 'HALT', endsInstruction: true };
    }
    return { ...base, endsInstruction: true };
  }

  paperColumns(): PaperColumn[] {
    return [
      { key: 'pc', label: 'at' },
      { key: 'instr', label: 'instruction' },
      { key: 'steps', label: 'microsteps' },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    return { pc: rec.pc, instr: rec.decoded.text, steps: rec.steps };
  }
}

const INC = (a: number) => 0x10 | a;
const JMP = (a: number) => 0x20 | a;
const NOP = 0x00;
const HALT = 0xf0;

function cycler(program: number[]) {
  const sim = new Sim();
  const m = new Cycler();
  m.memory.load(program);
  const paper = new PaperRecorder(sim);
  const runner = new CpuRunner(sim, m, { paper });
  const records: CycleRecord[] = [];
  runner.cycle.on((r) => records.push(r));
  return { sim, m, paper, runner, records };
}

describe('the runner for cycle-level machines', () => {
  it('endsInstruction: one Paper row per instruction, at its last cycle; the cycle records stay one a cycle', () => {
    const { sim, m, paper, runner, records } = cycler([INC(9), NOP, INC(9), HALT]);
    runner.run();
    sim.runToIdle();
    expect(m.memory.read(9)).toBe(2);
    expect(records.map((r) => `${r.decoded.text}${r.endsInstruction ? '.' : ''}`)).toEqual(['INC 9', 'INC 9.', 'NOP.', 'INC 9', 'INC 9.', 'HALT.']);
    expect(runner.count).toBe(6);
    expect(paper.rows.map((r) => r.cells)).toEqual([
      { pc: '0', instr: 'INC 9', steps: '3' },
      { pc: '1', instr: 'NOP', steps: '1' },
      { pc: '2', instr: 'INC 9', steps: '3' },
      { pc: '3', instr: 'HALT', steps: '1' },
    ]);
    // each row is written as its instruction ends: the INCs at the end of their second microsecond
    expect(paper.rows.map((r) => r.t)).toEqual([2, 3, 5, 6]);
    expect(runner.last?.steps).toBe(1);
  });

  it('continues: a breakpoint stops before an instruction’s first cycle, never on its EXECUTE', () => {
    const { sim, m, runner } = cycler([NOP, INC(9), JMP(0)]);
    runner.breakpoints.add(1);
    runner.run();
    sim.runToIdle();
    expect([runner.state, runner.count, m.memory.read(9)]).toEqual(['stopped', 1, 0]);
    runner.run();
    sim.runToIdle();
    // the whole INC (FETCH and EXECUTE), the JMP, the NOP, and stopped again before the next FETCH at 1
    expect([runner.state, runner.count, m.memory.read(9), m.PC]).toEqual(['stopped', 5, 1, 1]);
    // a machine that does not say so is stopped half-way, between its FETCH and its EXECUTE
    const old = cycler([NOP, INC(9), JMP(0)]);
    old.m.noContinues = true;
    old.runner.breakpoints.add(1);
    old.runner.run();
    old.sim.runToIdle();
    old.runner.run();
    old.sim.runToIdle();
    expect([old.runner.count, old.m.memory.read(9)]).toEqual([2, 0]);
  });

  it('execute(preview): the runner hands back the very preview it scheduled', () => {
    const { sim, m, runner } = cycler([INC(9), NOP, HALT]);
    const scheduled: (Preview | null)[] = [];
    const preview = m.preview.bind(m);
    m.preview = () => {
      const p = preview();
      scheduled.push(p);
      return p;
    };
    runner.run();
    sim.runToIdle();
    expect(m.got.length).toBe(4);
    // each one is an object preview() returned (not a copy); run() also looks once, to know where it starts
    for (const p of m.got) expect(scheduled).toContain(p);
    expect(m.got.map((p) => (p as CyclerPreview).plan)).toEqual(['fetch 0', 'execute 0', 'fetch 1', 'fetch 2']);
  });

  it('rowLimit: at most so many rows in a window of the machine’s time; the rest counted, as instructions', () => {
    const { sim, paper, runner } = cycler([NOP, NOP, NOP, JMP(0)]);
    runner.rowLimit = { rows: 5, windowUs: 100 };
    runner.run();
    sim.runFor(300);
    runner.stop();
    sim.runToIdle();
    const data = paper.rows.filter((r) => !r.note);
    const notes = paper.rows.filter((r) => r.note).map((r) => r.note!);
    expect(data.length).toBeLessThanOrEqual(4 * 5);
    expect(data.length).toBeGreaterThanOrEqual(3 * 5);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0]).toMatch(/^… \d+ instructions ran too fast to write down$/);
    // every instruction is either a row or counted in a note
    const counted = notes.reduce((s, n) => s + Number(n.match(/\d+/)![0]), 0);
    expect(data.length + counted).toBeLessThanOrEqual(runner.count);
    expect(data.length + counted).toBeGreaterThan(runner.count - 100);
  });

  it('sheets: a station writes rows of its own on the runner’s sheet (a console key)', () => {
    const { paper, runner } = cycler([HALT]);
    runner.sheets!.row({ instr: 'START (a key)' });
    expect(paper.rows[paper.rows.length - 1].cells.instr).toBe('START (a key)');
    expect(new CpuRunner(new Sim(), new Cycler()).sheets).toBeNull();
  });
});

describe('the runner: a wait recorded on its own', () => {
  it('waitUs: the instruction that waited for a device keeps t0 at the wait’s start and says how long it waited', () => {
    const sim = new Sim();
    const toy = new Toy();
    toy.memory.load([toyWord('HALT')]);
    const wake = new Emitter<void>();
    let ready = false;
    const preview = toy.preview.bind(toy);
    toy.preview = (): Preview | null => {
      const p = preview();
      return p && !ready ? { ...p, blocked: { reason: 'waiting for the tape', wake } } : p;
    };
    const runner = new CpuRunner(sim, toy);
    runner.run();
    sim.after(500, () => {
      ready = true;
      wake.emit();
    });
    sim.runToIdle();
    const rec = runner.last!;
    expect(rec.t0).toBe(0);
    expect(rec.waitUs).toBe(500);
    expect(rec.t1 - (rec.t0 + rec.waitUs!)).toBe(TOY_ORDER_US);
  });

  it('a machine that never waits gets no waitUs, and the untraced note still counts cycles', () => {
    const sim = new Sim();
    const toy = new Toy();
    toy.memory.load([toyWord('LOAD', 20), toyWord('ADD', 21), toyWord('JNEG', 4), toyWord('JUMP', 1), toyWord('STORE', 22), toyWord('HALT')]);
    toy.memory.write(20, 3);
    toy.memory.write(21, 0xff);
    const paper = new PaperRecorder(sim);
    const runner = new CpuRunner(sim, toy, { paper });
    const recs: CycleRecord[] = [];
    runner.cycle.on((r) => recs.push(r));
    runner.trace = false;
    runner.step();
    sim.runToIdle();
    runner.trace = true;
    runner.run();
    sim.runToIdle();
    expect(recs.every((r) => !('waitUs' in r))).toBe(true);
    expect(paper.rows[0].note).toBe('… 1 cycles ran too fast to write down');
  });
});
