/**
 * The PDP-8 on the runner's cycle-level features, and its reader under program
 * control, headless: the wait-loop plan travels in the preview (no
 * cache), a breakpoint stops before an instruction's FETCH only, the runner
 * writes the one-row-per-instruction sheet, and KCC and KRB (not KRS) let the
 * Teletype's reader feed the next row (F-85, Keyboard/Reader and Table 4).
 */
import { describe, expect, it } from 'vitest';
import { PaperRecorder } from '../../../core/paper';
import { Sim } from '../../../core/sim';
import { minutes, sec } from '../../../core/time';
import { PaperTape } from '../../../parts/paper-tape';
import { CpuRunner } from '../runner';
import { assemble } from './pal';
import { Pdp8, Pdp8Console, PDP8_CYCLE_US, PDP8_IOT_US, RIM_LOADER, RIM_LOADER_START, rimTape, type Pdp8Preview } from './pdp8';
import { HI, programWords } from './pdp8-programs';
import { Pdp8Rig } from './pdp8-rig';

function bare(src: string) {
  const sim = new Sim();
  const m = new Pdp8(sim);
  for (const w of assemble(src).words) m.core.write(w.addr, w.value);
  const runner = new CpuRunner(sim, m);
  const con = new Pdp8Console(sim, m, runner);
  return { sim, m, runner, con };
}

function rigWith(src: string) {
  const sim = new Sim();
  const paper = new PaperRecorder(sim);
  const rig = new Pdp8Rig(sim, { paper });
  rig.loadAtOnce(assemble(src).words.map((w) => ({ addr: w.addr, value: w.value })));
  return { sim, paper, rig };
}

function start(rig: Pdp8Rig, at: number) {
  rig.m.sr.setValue(at);
  rig.console.key('load-add');
  rig.console.key('start');
}

describe('the PDP-8 on the cycle-level runner', () => {
  it('a run of wait loops is planned in the preview, which changes nothing; execute() without it does one cycle', () => {
    const { sim, m } = bare('*200\nLOOK, KSF\n JMP LOOK\n$');
    m.PC = 0o200;
    m.startKey();
    sim.after(sec(1), () => {}, 'something later on the clock');
    const a = m.preview()!;
    const b = m.preview()!;
    expect(a.idle?.loops).toBeGreaterThan(100);
    expect(b).toEqual(a);
    expect([m.PC, m.MA, m.instructions]).toEqual([0o200, 0o200, 0]);
    // handed back, the plan runs every loop at once …
    const plan = (a as Pdp8Preview).idle!;
    sim.runFor(plan.loops * (PDP8_IOT_US + PDP8_CYCLE_US));
    m.execute(a);
    expect(m.instructions).toBe(plan.loops * 2);
    // … without it, a single FETCH
    const n = m.instructions;
    m.execute();
    expect(m.instructions).toBe(n + 1);
    expect(m.PC).toBe(0o201);
  });

  it('a breakpoint on a TAD I stops before its FETCH, never between its DEFER and EXECUTE', () => {
    const { sim, m, runner, con } = bare('*200\n CLA\nLOOP, TAD I P\n JMP LOOP\nP, X\nX, 1\n$');
    runner.breakpoints.add(0o201);
    m.sr.setValue(0o200);
    con.key('load-add');
    con.key('start');
    sim.runToIdle();
    expect([runner.state, m.state, m.PC, m.AC]).toEqual(['stopped', 'F', 0o201, 0]);
    // (the console's CONT waits for RUN to be cleared; a breakpoint is the runner's, so go on with the runner)
    runner.run();
    sim.runToIdle();
    // the whole TAD I (F D E) and the JMP: stopped again before the next FETCH of the TAD
    expect([runner.state, m.state, m.PC, m.AC]).toEqual(['stopped', 'F', 0o201, 1]);
    expect(runner.count).toBe(1 + 3 + 1);
  });

  it('the runner writes the sheet: one row per instruction, its cycles and the Teletype notes; the console keys write theirs', () => {
    const { sim, paper, rig } = rigWith('*200\n CLA\n TAD I P\n TLS\n TSF\n JMP .-1\n HLT\nP, X\nX, 310\n$');
    start(rig, 0o200);
    sim.runUntilTrue(() => !rig.m.run, { within: sec(1) });
    expect(paper.title).toBe('PDP-8: one row per instruction');
    expect(paper.columns.map((c) => c.label)).toEqual(['at', 'word', 'instruction', 'cycles', 'AC', 'L', 'PC', 'core changed', 'Teletype and notes']);
    const rows = paper.rows.map((r) => r.cells);
    expect(rows.slice(0, 2).map((r) => r.instr)).toEqual(['LOAD ADD', 'START']);
    expect(rows.find((r) => r.instr === 'TAD I 0206')).toMatchObject({ at: '0201', cycles: 'F D E', ac: '0310' });
    expect(rows.find((r) => r.instr === 'TLS')?.io).toBe('sends 310 (H) to the teleprinter');
    expect(rows.some((r) => /^TSF · JMP 0203 ×\d+$/.test(r.instr) && /^F F ×\d+$/.test(r.cycles))).toBe(true);
    expect(rows[rows.length - 1].instr).toBe('HLT');
    // a row for each instruction (and the two keys): the TAD I's DEFER and EXECUTE are steps without rows of their own
    expect(rig.runner.count).toBe(rows.length - 2 + 2);
  });
});

describe('the Teletype’s reader under program control', () => {
  function readerRig(src: string, codes: number[]) {
    const { sim, rig } = rigWith(src);
    const t = new PaperTape(8, 'test');
    for (const c of codes) t.append(c);
    rig.tty.loadReader(t);
    const got: number[] = [];
    rig.tty.port.received.on((c) => got.push(c.byte));
    start(rig, 0o200);
    rig.tty.setReaderLever('start');
    return { sim, rig, got };
  }

  it('KRB lets the reader feed every row; KRS reads but leaves the tape where it is', () => {
    const krb = readerRig('*200\n KCC\nLOOK, KSF\n JMP LOOK\n KRB\n JMP LOOK\n$', [0o301, 0o302, 0o303]);
    krb.sim.runFor(sec(2));
    expect(krb.got).toEqual([0o301, 0o302, 0o303]);
    expect(krb.rig.m.tti).toBe(0o303);
    const krs = readerRig('*200\n KCC\nLOOK, KSF\n JMP LOOK\n KRS\n HLT\n$', [0o301, 0o302, 0o303]);
    krs.sim.runFor(sec(2));
    expect(krs.rig.m.haltReason).toBe('HLT');
    // the KCC at the start let the first row go; nothing has let the second go: it waits under the pins
    expect(krs.got).toEqual([0o301]);
    expect(krs.rig.tty.readerHolding).toBe(true);
    expect(krs.rig.tty.reader!.position).toBe(1);
  });

  it('nothing reads while no program runs: the reader at START waits; KCC at START lets the first row go', () => {
    const { sim, rig } = rigWith('*200\n KCC\nLOOK, KSF\n JMP LOOK\n KRB\n TLS\n TSF\n JMP .-1\n JMP LOOK\n$');
    const t = new PaperTape(8, 'test');
    for (const c of [0o310, 0o311]) t.append(c);
    rig.tty.loadReader(t);
    rig.tty.setReaderLever('start');
    sim.runFor(sec(2));
    expect(rig.tty.reader!.count).toBe(1);
    expect(rig.tty.readerHolding).toBe(true);
    start(rig, 0o200);
    sim.runFor(sec(2));
    expect(rig.tty.printedChars()).toBe('HI');
  });

  it('the RIM loader, toggled in, reads a tape at ten rows a second under program control', () => {
    const rig = new Pdp8Rig(new Sim());
    const op = rig.operator;
    op.toggleIn(RIM_LOADER_START, RIM_LOADER.map((w) => w.word));
    const tape = rimTape(programWords(HI), 'HI', { leader: 20, trailer: 20 });
    op.threadTape(tape);
    op.startAt(RIM_LOADER_START);
    let lever = 0;
    op.then(() => (lever = rig.sim.now));
    op.readerLever('start');
    let through = 0;
    rig.tty.reader!.stoppedE.on((e) => (through = e.t));
    op.waitFor(() => !rig.tty.readerRunning, 'the tape has gone through');
    op.stop();
    op.startAt(0o200);
    rig.sim.runUntilTrue(() => rig.tty.printedChars() === 'HI', { maxTime: minutes(10), maxEvents: 6_000_000 });
    expect(rig.tty.printedChars()).toBe('HI');
    // from the lever (0.8 s after START) to tape out: every row in 100 ms, back to back
    expect((through - lever) / 1e6).toBeCloseTo(0.8 + tape.length * 0.1, 6);
  }, 30_000);
});
