/**
 * The PDP-8's console at a breakpoint and its Paper rows, headless: CONT after
 * a runner breakpoint goes on from the PC as after a stop, and each
 * instruction's row has every word its cycles wrote and their notes (a DEFER's
 * auto-index, an EXECUTE's DCA, ISZ or JMS), while each cycle's record keeps
 * its own.
 */
import { describe, expect, it } from 'vitest';
import { PaperRecorder } from '../../../core/paper';
import { Sim } from '../../../core/sim';
import { sec } from '../../../core/time';
import { CpuRunner } from '../runner';
import { assemble } from './pal';
import { Pdp8, Pdp8Console } from './pdp8';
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
  rig.m.sr.setValue(0o200);
  rig.console.key('load-add');
  rig.console.key('start');
  return { sim, paper, rig };
}

describe('the PDP-8 console at a breakpoint', () => {
  it('CONT after a breakpoint: the machine is stopped there, and CONT goes on from the PC as after STOP', () => {
    const { sim, m, runner, con } = bare('*200\n CLA\nLOOP, TAD I P\n JMP LOOP\nP, X\nX, 1\n$');
    runner.breakpoints.add(0o201);
    m.sr.setValue(0o200);
    con.key('load-add');
    con.key('start');
    sim.runToIdle();
    expect([runner.state, m.state, m.PC, m.AC, con.atBreakpoint]).toEqual(['stopped', 'F', 0o201, 0, true]);
    expect(con.blocked('cont')).toBeNull();
    expect(con.key('cont')).toBe(true);
    sim.runToIdle();
    // the TAD I at the breakpoint (F D E) and the JMP, and stopped there again
    expect([runner.state, m.state, m.PC, m.AC, runner.count]).toEqual(['stopped', 'F', 0o201, 1, 1 + 3 + 1]);
    // stopped there, the console works as after STOP: EXAM looks at 0201, and CONT goes on from 0202 (the JMP)
    expect(con.key('exam')).toBe(true);
    expect([m.MB, m.AC, m.PC]).toEqual([m.core.read(0o201), m.core.read(0o201), 0o202]);
    expect(con.key('cont')).toBe(true);
    sim.runToIdle();
    expect([runner.state, m.PC, runner.count]).toEqual(['stopped', 0o201, 1 + 3 + 1 + 1]);
    // STOP clears RUN as usual
    expect(con.key('stop')).toBe(true);
    expect([m.run, con.atBreakpoint, con.blocked('cont')]).toEqual([false, false, null]);
  });

  it('while it runs, the keys other than STOP still do nothing', () => {
    const { sim, m, con } = bare('*200\nLOOP, JMP LOOP\n$');
    m.sr.setValue(0o200);
    con.key('load-add');
    con.key('start');
    sim.runFor(100);
    expect([m.run, con.atBreakpoint]).toEqual([true, false]);
    expect(con.key('cont')).toBe(false);
    expect(con.blocked('exam')).toMatch(/running/);
  });
});

describe('the PDP-8’s Paper rows', () => {
  it('each instruction’s row has every word its cycles wrote and their notes: an auto-indexed TAD I, DCA, DCA I, ISZ, JMS', () => {
    const { sim, paper, rig } = rigWith(`*10
PTR, 277
*200
 CLA
 TAD I PTR
 DCA SAVE
 TAD SAVE
 DCA I PTR
 ISZ COUNT
 JMS SUB
 HLT
SUB, 0
 JMP I SUB
COUNT, 7776
SAVE, 0
*300
 1234
$`);
    sim.runUntilTrue(() => !rig.m.run, { within: sec(1) });
    const row = (instr: string) => paper.rows.map((r) => r.cells).find((r) => r.instr === instr)!;
    expect(row('TAD I 0010')).toMatchObject({ cycles: 'F D E', ac: '1234', mem: '0010 ← 0300', io: 'auto-index: 0010 now holds 0300' });
    expect(row('DCA 0213')).toMatchObject({ cycles: 'F E', ac: '0000', mem: '0213 ← 1234' });
    expect(row('DCA I 0010')).toMatchObject({ mem: '0010 ← 0301, 0301 ← 1234', io: 'auto-index: 0010 now holds 0301' });
    expect(row('ISZ 0212').mem).toBe('0212 ← 7777');
    expect(row('JMS 0210').mem).toBe('0210 ← 0207');
    expect(row('JMP I 0210').mem).toBe('');
  });

  it('the instruction keeps every cycle’s writes; each cycle’s own record keeps only its own', () => {
    const { sim, rig } = rigWith('*10\n 277\n*200\n DCA I 10\n HLT\n$');
    const cycles: string[] = [];
    rig.runner.cycle.on((rec) => cycles.push(`${rec.decoded.text}: ${rec.writes.map((w) => `${w.addr.toString(8)} ← ${w.after.toString(8)}`).join(', ')}`));
    const ins: string[] = [];
    rig.m.completed.on((i) => ins.push(`${i.decoded.text}: ${i.writes.map((w) => `${w.addr.toString(8)} ← ${w.after.toString(8)}`).join(', ')} / ${i.note ?? ''}`));
    sim.runUntilTrue(() => !rig.m.run, { within: sec(1) });
    expect(cycles).toEqual(['DCA I 0010: ', 'DCA I 0010: 10 ← 300', 'DCA I 0010: 300 ← 0', 'HLT: ']);
    expect(ins).toEqual(['DCA I 0010: 10 ← 300, 300 ← 0 / auto-index: 0010 now holds 0300', 'HLT:  / ']);
  });
});
