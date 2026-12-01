/**
 * F1's Done-when list, headless:
 *  - a hand-toggled loader reads a punched tape and runs the program on it
 *    (DEC's RIM loader deposited word by word through the switch register;
 *    a RIM tape in the Teletype's reader; the program it loads prints HI)
 * plus: an ASCII tape punched at A7 read by a program toggled in here; the
 * message toggled in by hand and printed; auto-carry from mid-message; the
 * mission (HI by the switches) and its wall; the Paper and Wire lenses.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { asciiTape, TapeRack } from '../../systems/terminal/tapes';
import { oct, RIM_LOADER } from '../../systems/cpu/machines/pdp8';
import { ECHO, HI, programWords } from '../../systems/cpu/machines/pdp8-programs';
import station from './index';

describe('F1 · a hand-toggled loader reads a punched tape and runs the program on it', () => {
  it('the RIM loader goes in by the switches; it reads HI’s RIM tape from the Teletype’s reader; START at 0200 prints HI', () => {
    const b = mountHeadless(station);
    const f = b.model;
    const by = new Map<number, string>();
    f.m.core.changed.on((c) => by.set(c.addr, c.by));
    f.loadWithRim(f.rimTapeOf(HI), () => f.runAt(0o200));
    b.sim.runUntilTrue(() => f.rig.printedText() === 'HI' && !f.m.run, { maxTime: minutes(10), maxEvents: 3_000_000 });
    expect(f.rig.printedText()).toBe('HI');
    // the loader: sixteen words, each set on the switches and deposited
    for (const w of RIM_LOADER) {
      expect(f.m.core.read(w.at)).toBe(w.word);
      expect(by.get(w.at)).toBe('switches');
    }
    expect(f.rig.console.stats.deposits).toBe(16);
    expect(f.rig.console.stats.flips).toBeGreaterThan(40);
    // the program: off the tape, stored by the loader's DCA I 7776
    for (const w of programWords(HI)) {
      expect(oct(f.m.core.read(w.addr))).toBe(oct(w.value));
      expect(by.get(w.addr)).toBe('DCA I 7776');
    }
    expect(f.rig.tapeWords).toBe(programWords(HI).length);
    expect(f.rig.shortcutWords).toBe(0);
    // a person's pace at the console, then ten rows a second through the reader (four rows a word)
    expect(b.sim.now).toBeGreaterThan(minutes(1));
    expect(f.m.instructions).toBeGreaterThan(1_000_000);
  }, 30_000);

  it('a tape punched at A7, kept on the rack, is read here by a program toggled in by hand (the echo prints it)', () => {
    const rack = new TapeRack(null);
    const kept = rack.put(asciiTape('HELLO FROM A7\n', { parity: 'mark', leader: 5, trailer: 5 }), 'a7');
    const b = mountHeadless(station);
    const f = b.model;
    f.toggleIn(ECHO);
    f.threadTape(rack.take(kept.id)!);
    f.runAt(0o200);
    f.operator.readerLever('start');
    b.sim.runUntilTrue(() => f.rig.printedText().includes('HELLO FROM A7'), { maxTime: minutes(10) });
    expect(f.rig.printedText()).toContain('HELLO FROM A7');
  }, 30_000);
});

describe('F1 · the message', () => {
  it('the codes are deposited by hand beside a print program, which sends them to the Teletype', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'understand'), { maxTime: minutes(30), maxEvents: 3_000_000 });
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(b.message.sent).toBe(16);
    const trail = b.message.trail.filter((t) => t.station === 'f1');
    expect(trail.find((t) => t.step === 'encode')?.form).toContain('315 305 305 324');
    expect(trail.find((t) => t.step === 'send')?.by).toBe('person');
    expect(trail.find((t) => t.step === 'decode')?.who).toContain('Teletype');
    // 12 words of program and 17 of message, all by the switches
    expect(b.model.rig.console.stats.deposits).toBe(12 + 17);
  }, 30_000);

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { thread });
    a.model.adapter.carry!({ maxChars: 4 });
    a.sim.runUntilTrue(() => thread.current!.received.length >= 4 && !a.model.operator.busy, { maxTime: minutes(20), maxEvents: 2_000_000 });
    expect(thread.current!.sent).toBe(4);
    expect(thread.current!.received).toBe('WHAT');
    const b = mountHeadless(station, { thread });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => thread.current!.received.length >= 21, { maxTime: days(1), maxEvents: 3_000_000 });
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  }, 30_000);

  it('the adapter round-trips through the Teletype code (capitals only)', () => {
    const b = mountHeadless(station);
    const a = b.model.adapter;
    expect(a.encode('Hi!').map((u) => u.code)).toEqual(['310', '311', '241']);
    expect(a.decode(a.encode('Meet at 10.\nYes'))).toBe('MEET AT 10.\nYES');
  });
});

describe('F1 · the mission', () => {
  it('HI by the switches alone: the goals are met and the wall counts the switches, the deposits and the minutes', () => {
    const b = mountHeadless(station, { mission: 'print-hi' });
    const run = b.mission('print-hi');
    expect(b.message.text).toBe('HI');
    b.model.toggleIn(HI);
    b.model.runAt(0o200);
    b.sim.runUntilTrue(() => b.model.rig.printedText() === 'HI' && !b.model.m.run, { maxTime: minutes(15) });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/set \d+ switches and lifted DEP 13 times/);
    expect(wall).toContain('assembler');
  }, 30_000);

  it('a program put in at once (the bench’s shortcut) does not count', () => {
    const b = mountHeadless(station, { mission: 'print-hi' });
    const run = b.mission('print-hi');
    b.model.putInAtOnce(HI);
    b.model.runAt(0o200);
    b.sim.runUntilTrue(() => b.model.rig.printedText() === 'HI' && !b.model.m.run, { maxTime: minutes(5) });
    run.check();
    expect(run.state.goals[1]).toBe(true);
    expect(run.state.complete).toBe(false);
  });
});

describe('F1 · the lenses', () => {
  it('Paper: a row for every key and every instruction; Wire: the line, the flags and RUN', () => {
    const b = mountHeadless(station);
    b.model.putInAtOnce(HI);
    b.model.runAt(0o200);
    b.sim.runUntilTrue(() => b.model.rig.printedText() === 'HI' && !b.model.m.run, { maxTime: minutes(1) });
    const rows = b.paper.rows.map((r) => r.cells.instr);
    expect(rows).toContain('LOAD ADD');
    expect(rows).toContain('START');
    expect(rows.slice(0, 8)).toContain('CLA CLL');
    expect(rows.some((r) => /TSF · JMP 0203 ×\d+/.test(r))).toBe(true);
    expect(b.paper.columns.map((c) => c.label)).toEqual(['at', 'word', 'instruction', 'cycles', 'AC', 'L', 'PC', 'core changed', 'Teletype and notes']);
    const ids = b.wire.tracks.map((t) => t.def.id);
    expect(ids).toEqual(expect.arrayContaining(['send', 'receive', 'kbflag', 'ttflag', 'run', 'cycles']));
    const recv = b.wire.tracks.find((t) => t.def.id === 'receive')!;
    expect(recv.marks.filter((mk) => mk.layer === 1).map((mk) => mk.text)).toEqual(['H', 'I']);
    expect(b.sim.now).toBeGreaterThan(sec(0.2));
  });
});
