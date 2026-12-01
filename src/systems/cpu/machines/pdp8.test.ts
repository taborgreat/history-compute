/**
 * The PDP-8 (1965), headless: its instructions and their times (F-85), the
 * console's keys and switches, the Teletype's two devices, DEC's RIM loader
 * toggled in by hand reading a RIM tape through the Model 33's reader, the
 * program interrupt, and the wait loops run as one step giving exactly the
 * same machine.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { minutes, sec } from '../../../core/time';
import { Typist } from '../../terminal/typist';
import { CpuRunner } from '../runner';
import { assemble } from './pal';
import { decodePdp8, oct, Pdp8, Pdp8Console, PDP8_CYCLE_US, PDP8_IOT_US, readRim, RIM_LOADER, RIM_LOADER_START, rimFrames, rimTape } from './pdp8';
import { assembled, HI, MESSAGE, MESSAGE_AT, programWords, RIM, runsOf } from './pdp8-programs';
import { Pdp8Rig } from './pdp8-rig';

/** A bare machine with a program put in at once, run from `start` until it halts. */
function run(src: string, setup?: (m: Pdp8) => void, start?: number, sr?: number) {
  const sim = new Sim();
  const m = new Pdp8(sim);
  const r = assemble(src);
  expect(r.errors).toEqual([]);
  for (const w of r.words) m.core.write(w.addr, w.value, 'load');
  setup?.(m);
  const runner = new CpuRunner(sim, m);
  const con = new Pdp8Console(sim, m, runner);
  m.sr.setValue(start ?? r.start);
  con.key('load-add');
  con.key('start');
  if (sr !== undefined) m.sr.setValue(sr);
  sim.runUntilTrue(() => !m.run, { maxEvents: 200_000 });
  return { sim, m, runner, con, r };
}

describe('PDP-8 instructions (F-85)', () => {
  it('TAD adds in two’s complement and a carry out of AC 0 complements the link', () => {
    const { m } = run('*200\n CLA CLL\n TAD A\n TAD B\n HLT\nA, 7777\nB, 1\n$');
    expect(m.AC).toBe(0);
    expect(m.L).toBe(1);
  });

  it('AND masks; DCA stores and clears; ISZ counts up and skips at zero', () => {
    const { m } = run('*200\n CLA\n TAD X\n AND M\n DCA Y\n ISZ C\n JMP .-1\n HLT\nX, 1234\nM, 0770\nY, 0\nC, 7775\n$');
    expect(m.core.read(0o211)).toBe(0o1234 & 0o770);
    expect(m.AC).toBe(0);
    expect(m.core.read(0o212)).toBe(0);
  });

  it('JMS stores the return address in the subroutine’s first word; JMP I returns through it', () => {
    const { m } = run('*200\n CLA\n JMS SUB\n HLT\nSUB, 0\n IAC\n JMP I SUB\n$');
    expect(m.core.read(0o203)).toBe(0o202);
    expect(m.AC).toBe(1);
    expect(m.PC).toBe(0o203);
  });

  it('auto-index: 0010–0017 addressed indirectly go up by one before use', () => {
    const { m } = run('*200\n CLA\n TAD P\n DCA 12\n TAD K\n DCA I 12\n TAD K\n DCA I 12\n HLT\nP, 0277\nK, 5\n$');
    expect(m.core.read(0o12)).toBe(0o301);
    expect(m.core.read(0o300)).toBe(5);
    expect(m.core.read(0o301)).toBe(5);
  });

  it('group 1: CLA CLL CMA CML IAC and the rotates through the link; CIA makes the two’s complement', () => {
    expect(run('*200\n CLA CLL CMA\n HLT\n$').m.AC).toBe(0o7777);
    expect(run('*200\n CLA\n TAD X\n CIA\n HLT\nX, 5\n$').m.AC).toBe(0o7773);
    const rl = run('*200\n CLA CLL\n TAD X\n RAL\n HLT\nX, 4001\n$').m;
    expect([rl.AC, rl.L]).toEqual([0o0002, 1]);
    const rtr = run('*200\n CLA CLL CML\n TAD X\n RTR\n HLT\nX, 0001\n$').m;
    // L,AC = 1 0000 0000 0001 rotated right two: AC = 1010 0000 0000 (L into AC 1, AC 11 into AC 0), L = 0
    expect([oct(rtr.AC), rtr.L]).toEqual(['6000', 0]);
    expect(run('*200\n CLA CLL\n TAD X\n RTL\n RTL\n RTL\n HLT\nX, 0073\n$').m.AC).toBe(0o7300);
  });

  it('group 2: skips on the AC and link (OR, or with bit 8 the AND of the opposites), then CLA, OSR, HLT', () => {
    expect(run('*200\n CLA\n SZA\n HLT\n HLT\n$').m.PC).toBe(0o204); // skipped the first HLT
    expect(run('*200\n CLA CMA\n SPA\n HLT\n HLT\n$').m.PC).toBe(0o203); // AC < 0: no skip
    expect(run('*200\n CLA CLL\n SPA SNA\n HLT\n HLT\n$').m.PC).toBe(0o203); // AC = 0: not > 0
    expect(run('*200\n CLA CLL IAC\n SPA SNA SZL\n HLT\n HLT\n$').m.PC).toBe(0o204); // AC > 0 and L = 0
    expect(run('*200\n SKP\n HLT\n HLT\n$').m.PC).toBe(0o203);
    const sza = run('*200\n CLA IAC\n SZA CLA\n HLT\n HLT\n$').m; // the test sees the AC before CLA clears it
    expect([sza.PC, sza.AC]).toEqual([0o203, 0]);
    const las = run('*200\n CLA IAC\n LAS\n HLT\n$', undefined, 0o200, 0o1234);
    expect(las.m.AC).toBe(0o1234);
    expect(las.m.haltReason).toBe('HLT');
  });

  it('decodes words as PAL writes them, addresses resolved', () => {
    expect(RIM_LOADER.map((w) => decodePdp8(w.word, w.at).text)).toEqual([
      'KCC', 'KSF', 'JMP 7757', 'KRB', 'CLL RTL', 'RTL', 'SPA', 'JMP 7757', 'RTL', 'KSF', 'JMP 7767', 'KRS', 'SNL', 'DCA I 7776', 'DCA 7776', 'JMP 7756',
    ]);
    expect(decodePdp8(0o7041).text).toBe('CIA');
    expect(decodePdp8(0o7640).text).toBe('SZA CLA');
    expect(decodePdp8(0o7604).text).toBe('LAS');
    expect(decodePdp8(0o1410, 0o203).text).toBe('TAD I 0010');
  });
});

describe('PDP-8 timing (F-85: 1.5 µs cycles; 3.75 µs device IOTs)', () => {
  it('OPR 1.5 µs; TAD 3.0 µs, indirect 4.5; JMP 1.5, indirect 3.0; ISZ 3.0; IOT 3.75; ION 1.5', () => {
    const t = (src: string) => run(src).sim.now;
    const hlt = t('*200\n HLT\n$');
    expect(hlt).toBeCloseTo(1.5, 9);
    expect(t('*200\n TAD X\n HLT\nX, 0\n$') - hlt).toBeCloseTo(3.0, 9);
    expect(t('*200\n TAD I P\n HLT\nP, X\nX, 0\n$') - hlt).toBeCloseTo(4.5, 9);
    expect(t('*200\n JMP .+1\n HLT\n$') - hlt).toBeCloseTo(1.5, 9);
    expect(t('*200\n JMP I P\nP, Q\nQ, HLT\n$') - hlt).toBeCloseTo(3.0, 9);
    expect(t('*200\n ISZ X\n HLT\nX, 1\n$') - hlt).toBeCloseTo(3.0, 9);
    expect(t('*200\n TCF\n HLT\n$') - hlt).toBeCloseTo(PDP8_IOT_US, 9);
    expect(t('*200\n IOF\n HLT\n$') - hlt).toBeCloseTo(PDP8_CYCLE_US, 9);
  });
});

describe('PDP-8 console (F-85 Table 3)', () => {
  function bench() {
    const sim = new Sim();
    const m = new Pdp8(sim);
    const runner = new CpuRunner(sim, m);
    const con = new Pdp8Console(sim, m, runner);
    const sw = (v: number) => m.sr.setValue(v);
    return { sim, m, runner, con, sw };
  }

  it('LOAD ADD puts the switches in the PC; DEP stores them and steps the PC; EXAM shows a word in MB and AC and steps', () => {
    const { m, con, sw } = bench();
    sw(0o200);
    con.key('load-add');
    expect(m.PC).toBe(0o200);
    sw(0o7300);
    con.key('dep');
    sw(0o7402);
    con.key('dep');
    expect([m.core.read(0o200), m.core.read(0o201), m.PC, m.MA, m.MB]).toEqual([0o7300, 0o7402, 0o202, 0o201, 0o7402]);
    sw(0o200);
    con.key('load-add');
    con.key('exam');
    expect([m.MA, m.MB, m.AC, m.PC]).toEqual([0o200, 0o7300, 0o7300, 0o201]);
  });

  it('START clears AC, L, MB, IR and runs from the PC; the other keys do nothing while it runs; STOP stops at the end of the cycle in progress', () => {
    const { sim, m, runner, con, sw } = bench();
    const r = assemble('*200\nLOOP, TAD X\n JMP LOOP\nX, 1\n$');
    for (const w of r.words) m.core.write(w.addr, w.value);
    m.AC = 0o5555;
    sw(0o200);
    con.key('load-add');
    con.key('start');
    expect(m.AC).toBe(0);
    expect(con.key('dep')).toBe(false);
    // stop during the TAD's FETCH (it is the first of its two cycles)
    sim.runFor(PDP8_CYCLE_US * 0.5);
    expect(runner.current?.preview.phases[0].name).toBe('FETCH');
    con.key('stop');
    sim.runToIdle();
    expect(m.run).toBe(false);
    expect(m.state).toBe('E'); // the lamps show EXECUTE: the TAD is half done
    expect(m.AC).toBe(0);
    con.key('cont');
    sim.runFor(PDP8_CYCLE_US);
    expect(m.AC).toBe(1); // CONTINUE finished it
    con.key('stop');
    sim.runToIdle();
  });

  it('SINGLE STEP: each CONT is one memory cycle; SINGLE INSTRUCTION: each CONT one instruction', () => {
    const { sim, m, con, sw } = bench();
    for (const w of assemble('*200\n TAD I P\n HLT\nP, X\nX, 7\n$').words) m.core.write(w.addr, w.value);
    sw(0o200);
    con.key('load-add');
    con.setSingleStep(true);
    con.key('start');
    sim.runToIdle();
    expect([m.state, m.MA, m.haltReason]).toEqual(['D', 0o200, 'SINGLE STEP']);
    con.key('cont');
    sim.runToIdle();
    expect([m.state, m.MA, m.MB]).toEqual(['E', 0o202, 0o203]);
    con.key('cont');
    sim.runToIdle();
    expect([m.state, m.MA, m.AC]).toEqual(['F', 0o203, 7]);
    con.setSingleStep(false);
    con.setSingleInst(true);
    con.key('cont');
    sim.runToIdle();
    expect(m.haltReason).toBe('HLT');
  });

  it('PANEL LOCK leaves only the switch register working', () => {
    const { m, con, sw } = bench();
    con.setPanelLock(true);
    sw(0o1234);
    expect(con.key('load-add')).toBe(false);
    expect(m.PC).toBe(0);
    expect(m.switches).toBe(0o1234);
  });
});

describe('PDP-8 and its Teletype', () => {
  it('TLS prints on the Model 33 (ASCII + 200, ten characters a second); TSF waits for the flag', () => {
    const rig = new Pdp8Rig(new Sim());
    rig.loadAtOnce(programWords(HI));
    rig.m.sr.setValue(0o200);
    rig.console.key('load-add');
    rig.console.key('start');
    rig.sim.runUntilTrue(() => !rig.m.run, { maxTime: sec(2) });
    rig.sim.runFor(sec(0.3));
    expect(rig.tty.printedChars()).toBe('HI');
    expect(rig.m.haltReason).toBe('HLT');
    // two characters at 10 a second: the HLT comes when the second has gone out
    expect(rig.sim.now).toBeGreaterThan(sec(0.2));
    expect(rig.tty.cycles.map((c) => oct(c.byte, 3))).toEqual(['310', '311']);
  });

  it('KSF and KRB read what is typed on the keyboard (ECHO prints it back)', () => {
    const rig = new Pdp8Rig(new Sim());
    rig.loadAtOnce(programWords(('*200\nSTART, KCC\nLOOK, KSF\n JMP LOOK\n KRB\n TLS\n TSF\n JMP .-1\n JMP LOOK\n$')));
    rig.m.sr.setValue(0o200);
    rig.console.key('load-add');
    rig.console.key('start');
    const typist = new Typist(rig.sim, rig.tty, { cps: 5 });
    typist.type('PDP');
    rig.sim.runFor(sec(2));
    expect(rig.tty.printedChars()).toBe('PDP');
    expect(rig.m.tti).toBe(0o320); // P with the eighth unit marking
  });

  it('the program interrupt: ION takes effect after the next instruction; a flag then does JMS 0', () => {
    const rig = new Pdp8Rig(new Sim());
    rig.loadAtOnce(programWords(('*1\n HLT\n*200\n ION\nLOOP, JMP LOOP\n$')));
    rig.m.sr.setValue(0o200);
    rig.console.key('load-add');
    rig.console.key('start');
    rig.sim.runFor(PDP8_CYCLE_US * 2);
    expect(rig.m.IE).toBe(true);
    new Typist(rig.sim, rig.tty, { cps: 5 }).type('X');
    rig.sim.runUntilTrue(() => !rig.m.run, { maxTime: sec(1) });
    expect(rig.m.haltReason).toBe('HLT');
    expect(rig.m.core.read(0)).toBe(0o201); // where it was interrupted
    expect(rig.m.PC).toBe(2);
    expect(rig.m.IE).toBe(false);
    expect(rig.m.kbFlag).toBe(true);
  });
});

describe('the RIM loader, toggled in by hand, reads a RIM tape from the Teletype’s reader', () => {
  it('PAL assembles DEC’s listing word for word', () => {
    expect(assembled(RIM).words.slice(0, 16).map((w) => [oct(w.addr), oct(w.value)])).toEqual(RIM_LOADER.map((w) => [oct(w.at), oct(w.word)]));
  });

  it('a RIM tape: leader of 200s, then address and word as pairs of six-bit frames (channel 7 marks an address)', () => {
    const f = rimFrames([{ addr: 0o200, value: 0o7300 }], { leader: 2, trailer: 2 });
    expect(f.map((x) => oct(x, 3))).toEqual(['200', '200', '102', '000', '073', '000', '200', '200']);
    expect(readRim(f)).toEqual([{ addr: 0o200, value: 0o7300 }]);
  });

  function loadByTape(fastIdle: boolean) {
    const rig = new Pdp8Rig(new Sim());
    rig.m.fastIdle = fastIdle;
    const op = rig.operator;
    // 1. the loader, by the switches, word by word
    op.toggleIn(RIM_LOADER_START, RIM_LOADER.map((w) => w.word));
    // 2. the program's RIM tape in the reader
    const hi = programWords(HI);
    op.threadTape(rimTape(hi, 'HI, in RIM format', { leader: 20, trailer: 20 }));
    // 3. LOAD ADDRESS 7756, START, the reader lever to START
    op.startAt(RIM_LOADER_START);
    op.readerLever('start');
    op.waitFor(() => !rig.tty.readerRunning, 'the tape has gone through');
    op.stop();
    // 4. the program's start address, LOAD ADD, START
    op.startAt(0o200);
    rig.sim.runUntilTrue(() => rig.tty.printedChars() === 'HI', { maxTime: minutes(10), maxEvents: 6_000_000 });
    return { rig, hi };
  }

  it('toggle in the loader, thread the tape, START at 7756: the program lands in core and runs, printing HI', () => {
    const { rig, hi } = loadByTape(true);
    expect(rig.tty.printedChars()).toBe('HI');
    for (const w of hi) expect(oct(rig.m.core.read(w.addr))).toBe(oct(w.value));
    // every word of the loader went in by the switch register
    expect(rig.console.stats.deposits).toBe(16);
    expect(rig.operator.deposited).toBe(16);
    for (const w of RIM_LOADER) expect(rig.m.core.read(w.at)).toBe(w.word);
    expect(rig.shortcutWords).toBe(0);
    // a person's pace for the toggling (minutes); ten frames a second for the tape
    expect(rig.sim.now).toBeGreaterThan(minutes(1));
    console.info(`RIM load: ${rig.m.instructions.toLocaleString('en-GB')} instructions, ${(rig.sim.now / 1e6).toFixed(1)} s, ${rig.sim.eventsRun.toLocaleString('en-GB')} events`);
  }, 30_000);

  it('running each wait loop one instruction at a time gives exactly the same machine', () => {
    const a = loadByTape(true).rig;
    const b = loadByTape(false).rig;
    expect(b.sim.now).toBe(a.sim.now);
    expect(b.m.instructions).toBe(a.m.instructions);
    expect(b.m.cycles).toBe(a.m.cycles);
    expect([b.m.PC, b.m.AC, b.m.L, b.m.MA, b.m.MB]).toEqual([a.m.PC, a.m.AC, a.m.L, a.m.MA, a.m.MB]);
    expect(b.m.core.snapshot()).toEqual(a.m.core.snapshot());
    expect(b.sim.eventsRun).toBeGreaterThan(a.sim.eventsRun * 20);
  }, 60_000);
});

describe('the message program', () => {
  it('prints the characters stored from 0300 until a zero word', () => {
    const rig = new Pdp8Rig(new Sim());
    rig.loadAtOnce(programWords(MESSAGE));
    const text = 'SOS';
    rig.loadAtOnce([...text].map((c, i) => ({ addr: MESSAGE_AT + i, value: c.charCodeAt(0) | 0o200 })).concat([{ addr: MESSAGE_AT + text.length, value: 0 }]));
    rig.m.sr.setValue(0o200);
    rig.console.key('load-add');
    rig.console.key('start');
    rig.sim.runUntilTrue(() => !rig.m.run, { maxTime: sec(5) });
    rig.sim.runFor(sec(0.3));
    expect(rig.tty.printedChars()).toBe('SOS');
    expect(runsOf(programWords(MESSAGE)).length).toBe(1);
  });
});
