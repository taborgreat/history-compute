/**
 * F2's Done-when list, headless:
 *  - a program with labels and a loop assembles, loads and runs on F1 (the
 *    PDP-8: the source punched at the Teletype, read twice by the assembler,
 *    its binary punched in RIM format, read in by the RIM loader toggled in by
 *    hand, and run)
 *  - the listing matches the memory contents word for word
 * plus: errors marked on their lines (an undefined label, an off-page
 * reference, a duplicate tag); literals; EDSAC's initial orders turning
 * letters and decimal addresses into binary as they load (v1); the message on
 * both versions; the mission and its wall.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { assemble, formatListing } from '../../systems/cpu/machines/pal';
import { oct, RIM_LOADER } from '../../systems/cpu/machines/pdp8';
import { LOOP_PAL } from '../../systems/cpu/machines/pdp8-programs';
import { edsacParse } from '../../systems/cpu/machines/edsac';
import station from './index';
import type { EdsacOrdersStation, PalStation } from './model';
import { MESSAGE_SHEET, orderBinary, parseSheet } from './edsac-station';

function pal(message?: string) {
  const b = mountHeadless(station, { version: 'v2', message });
  return { b, p: b.model as PalStation };
}

describe('F2 v2 · the two-pass assembler', () => {
  it('pass 1 notes where the labels land; pass 2 makes the numbers, page bits and all', () => {
    const r = assemble(LOOP_PAL);
    expect(r.errors).toEqual([]);
    expect(r.symbols.map((s) => `${s.name} ${oct(s.value)}`)).toEqual(['MSG 0214', 'NEXT 0203', 'PTR 0213', 'START 0200']);
    const code = (loc: number) => oct(r.words.find((w) => w.addr === loc)!.value);
    expect(code(0o201)).toBe('1213'); // TAD PTR: 1000 + this page 0200 + 013
    expect(code(0o203)).toBe('1410'); // TAD I 10: auto-index register 10 on page 0
    expect(code(0o212)).toBe('5203'); // JMP NEXT: the loop
    expect(code(0o213)).toBe('0213'); // PTR, MSG-1
    expect(code(0o214)).toBe('0310'); // "H
    expect(r.start).toBe(0o200);
    // pass 1 knew NEXT before pass 2 needed it, and PTR (used on line 4) though it is defined later
    expect(r.pass1.find((x) => x.defined.startsWith('PTR'))?.loc).toBe(0o213);
    expect(formatListing(r)).toContain('0212 5203         JMP NEXT');
  });

  it('PAL III’s diagnostics are marked on their lines: UA (undefined), DT (a tag twice), IR (off the page), IC (an illegal character)', () => {
    const r = assemble('*200\nA,  JMP LOOPX\nA,  TAD 4000\n  TAD 0400\n  8\n$');
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([
      [2, 'UA'],
      [3, 'DT'],
      [4, 'IR'],
      [5, 'IC'],
    ]);
    expect(r.errors[0].typed).toBe('UA LOOPX AT 0200');
    expect(r.listing.find((l) => l.line === 2)?.error).toMatch(/^UA/);
    // as PAL III did: an undefined name gets the last address of its page; an off-page address is assembled as if on this page
    expect(r.symbols.find((s) => s.name === 'LOOPX')?.value).toBe(0o377);
    expect(r.words.find((w) => w.line === 4)?.value).toBe(0o1200);
    expect(r.errors.find((e) => e.code === 'IR')?.typed).toBe('IR 0400 AT 0202');
  });

  it('literals go to the top of the page, shared when equal; names are significant to six characters', () => {
    const r = assemble('*200\n TAD (5)\n TAD (5)\n TAD [7]\n HLT\nCOUNTER1, 0\nCOUNTER2, 0\n$');
    const lits = r.listing.filter((l) => l.literal);
    expect(lits.map((l) => `${oct(l.loc!)} ${oct(l.code!)}`)).toEqual(['0177 0007', '0377 0005']);
    expect(oct(r.words[0].value)).toBe('1377');
    expect(oct(r.words[2].value)).toBe('1177');
    expect(r.errors.map((e) => e.code)).toEqual(['DT']); // COUNTE is defined twice
  });

  it('the editor reassembles as you type: an undefined label shows on its line', () => {
    const { p } = pal();
    p.setSource(LOOP_PAL.replace('JMP NEXT', 'JMP NEXTT'));
    expect(p.result.ok).toBe(false);
    const e = p.result.errors[0];
    expect(e.code).toBe('UA');
    expect(LOOP_PAL.split('\n')[e.line - 1]).toContain('JMP NEXT');
  });
});

describe('F2 v2 · a program with labels and a loop assembles, loads and runs on F1', () => {
  it('punched at the Teletype, read twice by the assembler, its binary punched, read in by the hand-toggled RIM loader, run: HELLO', () => {
    const { b, p } = pal();
    p.setSource(LOOP_PAL);
    let done = false;
    let passRows: Record<string, string>[] = [];
    p.punchSource(() => p.assembleOnMachine({ listing: true, then: () => ((passRows = b.paper.rows.map((r) => r.cells)), p.loadAndRun(() => (done = true))) }));
    b.sim.runUntilTrue(() => done, { maxTime: minutes(60), maxEvents: 3_000_000 });
    expect(done).toBe(true);
    expect(p.rig.printedText()).toContain('HELLO');
    // the binary came off the Teletype's punch and went back in through its reader
    expect(p.binaryTape).not.toBeNull();
    expect(p.rig.tapeWords).toBe(p.result.words.length);
    // the RIM loader went in by the switches
    expect(p.rig.console.stats.deposits).toBe(RIM_LOADER.length);
    // the passes took the Teletype's time: two readings of the source tape, the punching, the listing
    const spans = p.log.spans.map((s) => s.what);
    expect(spans).toEqual(['punching source', 'pass 1', 'symbol table', 'pass 2', 'pass 3', 'loading', 'running']);
    const pass1 = p.log.spans.find((s) => s.what === 'pass 1')!;
    expect(pass1.t1! - pass1.t0).toBeGreaterThan(p.log.sourceRows * 100_000 * 0.9);
    // the Paper sheet: pass 1 rows, then pass 2 rows with the codes
    expect(passRows.some((r) => r.pass === '1' && r.note.startsWith('NEXT = 0203'))).toBe(true);
    expect(passRows.some((r) => r.pass === '2' && r.loc === '0212' && r.code === '5203')).toBe(true);
    // what PAL III typed: the symbol table after pass 1, the listing in pass 3
    expect(p.tty.paperText()).toContain('NEXT   0203');
    expect(p.tty.paperText()).toContain('0212 5203');
    console.info(`F2: ${spans.map((s, i) => `${s} ${((p.log.spans[i].t1! - p.log.spans[i].t0) / 1e6).toFixed(0)} s`).join(', ')}`);
  }, 60_000);

  it('the listing matches the memory contents word for word', () => {
    const { b, p } = pal();
    let done = false;
    p.assembleOnMachine({ then: () => p.loadAndRun(() => (done = true)) });
    b.sim.runUntilTrue(() => done, { maxTime: minutes(60), maxEvents: 3_000_000 });
    const match = p.listingMatchesCore();
    expect(match.checked).toBe(p.result.listing.filter((l) => l.code !== null).length);
    expect(match.mismatches).toEqual([]);
    expect(match.ok).toBe(true);
    for (const l of p.result.listing) if (l.code !== null) expect(oct(p.m.core.read(l.loc!))).toBe(oct(l.code));
  }, 60_000);
});

describe('F2 v1 · EDSAC’s initial orders: letters for operations, decimal addresses made binary while loading', () => {
  it('the coding sheet: letter, decimal address, S or L; a bad line is marked', () => {
    const lines = parseSheet('A 40 S\nT 54 S [notes are not punched]\nQ 1 X\nA 99999 S');
    expect(lines[0].word).toBe(edsacParse('A40S'));
    expect(orderBinary(lines[0].word!)).toBe('11100 0 0000101000 0');
    expect(lines[1].order).toBe('T54S');
    expect(lines[2].error).toMatch(/letter, a decimal address and S or L/);
    expect(lines[3].error).toMatch(/too big/);
  });

  it('Initial Orders 1 read the punched sheet and store each order, in binary, from 32', () => {
    const b = mountHeadless(station, { version: 'v1' });
    const e = b.model as EdsacOrdersStation;
    e.start();
    b.sim.runUntilTrue(() => e.edsac.halted, { maxTime: minutes(10), maxEvents: 2_000_000 });
    b.sim.runFor(1_000_000); // the teleprinter is one character behind
    const sheet = parseSheet(MESSAGE_SHEET).filter((l) => l.order);
    // every order goes in from 31 (the first, T 54 S, also tells Initial Orders where the program ends)
    expect(e.assembled.map((a) => a.at)).toEqual(sheet.map((_, i) => 31 + i));
    for (const a of e.assembled) expect(a.word).toBe(sheet[a.at - 31].word);
    expect(e.edsac.printedText).toBe('HELLO');
    expect(b.paper.rows[1].cells.order).toBe('I50S');
    expect(b.paper.rows[1].cells.address).toBe('50 → 0000110010');
    expect(b.paper.rows[1].cells.function).toBe('I 01000');
    // each decimal digit costs Initial Orders a turn round its loop
    expect(Number(b.paper.rows[1].cells.obeyed)).toBeGreaterThan(20);
  });
});

describe('F2 · the message', () => {
  it('v2: written into a PAL program as "X lines, assembled, loaded with RIM and printed', () => {
    const { b, p } = pal('Meet me.');
    p.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'understand' && t.station === 'f2'), { maxTime: minutes(90), maxEvents: 3_000_000 });
    expect(b.message.received).toBe('MEET ME.');
    expect(b.message.sent).toBe(8);
    expect(p.result.ok).toBe(true);
  }, 60_000);

  it('v1: punched behind the message routine, read by Initial Orders, printed', () => {
    const b = mountHeadless(station, { version: 'v1', message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'deliver'), { maxTime: minutes(20), maxEvents: 3_000_000 });
    expect(b.message.received).toBe('MEET ME AT NOON.');
  });

  it('auto-carry picks up mid-message (v2)', () => {
    const thread = new ThreadStore(null);
    thread.write('HELLO WORLD');
    const a = mountHeadless(station, { version: 'v2', thread });
    a.model.adapter.carry!({ maxChars: 5 });
    a.sim.runUntilTrue(() => thread.current!.received.length >= 5, { maxTime: minutes(90), maxEvents: 3_000_000 });
    expect(thread.current!.received).toBe('HELLO');
    const b = mountHeadless(station, { version: 'v2', thread });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => thread.current!.received.length >= 11, { maxTime: days(1), maxEvents: 3_000_000 });
    expect(thread.current!.received).toBe('HELLO WORLD');
  }, 60_000);
});

describe('F2 · the mission', () => {
  it('HI’s program rewritten with labels and a loop: it assembles, loads, prints HELLO, and the wall names the machine’s instructions', () => {
    const b = mountHeadless(station, { version: 'v2', mission: 'labels-and-a-loop' });
    const run = b.mission('labels-and-a-loop');
    const p = b.model as PalStation;
    expect(b.message.text).toBe('HELLO');
    // the starting point is F1's straight-line program: labels, but no loop
    run.check();
    expect(run.state.goals[0]).toBe(true);
    expect(run.state.goals[1]).toBe(false);
    p.setSource(LOOP_PAL);
    run.check();
    expect(run.state.goals[1]).toBe(true);
    let done = false;
    p.assembleOnMachine({ then: () => p.loadAndRun(() => (done = true)) });
    b.sim.runUntilTrue(() => done, { maxTime: minutes(60), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/\d+ lines became \d+ words, with \d+ names/);
    expect(wall).toContain('pass 1');
    expect(wall).toContain('FORTRAN');
  }, 60_000);
});
