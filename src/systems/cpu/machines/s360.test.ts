/**
 * System/360: real encodings, the assembler, and the mailing program on the
 * Model 30 and the Model 75 with byte-identical results.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { PunchedCard } from '../../../parts/punched-card';
import { CpuRunner } from '../runner';
import { assemble360, listingLine } from './s360-asm';
import { mailer, startPsw } from './s360-programs';
import { decode360, MODEL_30, MODEL_75, System360, type ModelSpec } from './s360';
import { Printer1403, Reader2540 } from './s360-devices';

function run(model: ModelSpec, cards: string[]) {
  const sim = new Sim();
  const cpu = new System360(model);
  const reader = new Reader2540(sim);
  const printer = new Printer1403(sim);
  cpu.attach(reader);
  cpu.attach(printer);
  reader.load(cards.map((t) => PunchedCard.ibm(t, '029')));
  const prog = mailer();
  expect(prog.errors).toEqual([]);
  cpu.load(prog.bytes, prog.origin);
  cpu.start(startPsw(prog.entry));
  const runner = new CpuRunner(sim, cpu);
  runner.run();
  sim.runToIdle(5_000_000);
  return { sim, cpu, printer, reader, runner };
}

const LETTER = ['MEET ME AT NOON.', 'BRING THE FIGURES.', '/*', 'MRS. A. LOVELACE', 'MR. C. BABBAGE', 'YOUR FRIEND'];

describe('System/360 instructions, as the Principles of Operation encodes them', () => {
  it('decodes RR, RX, RS, SI and SS formats from their bytes', () => {
    expect(decode360([0x18, 0x12]).text).toBe('LR 1,2');
    expect(decode360([0x58, 0x30, 0xc0, 0x10]).text).toBe('L 3,16(0,12)');
    expect(decode360([0x41, 0x55, 0x00, 0x3c]).text).toBe('LA 5,60(5,0)');
    expect(decode360([0x92, 0x40, 0xc1, 0x00]).text).toBe("MVI 256(12),X'40'");
    expect(decode360([0xd2, 0x27, 0xc1, 0x00, 0xc0, 0x80]).text).toBe('MVC 256(40,12),128(12)');
    expect(decode360([0x89, 0x30, 0x00, 0x08]).text).toBe('SLL 3,8(0)');
    expect(decode360([0x18, 0x12]).len).toBe(2);
    expect(decode360([0xd2, 0, 0, 0, 0, 0]).len).toBe(6);
  });

  it('assembles with USING base registers and prints an Assembler F listing', () => {
    const a = assemble360(`T        START X'1000'
         BALR  12,0
         USING *,12
         L     3,WORD
         A     3,WORD
         ST    3,SUM
         LPSW  STOP
         DS    0D
STOP     DC    X'0002000000000000'
WORD     DC    F'21'
SUM      DS    F
         END`);
    expect(a.errors).toEqual([]);
    expect(a.bytes.slice(0, 2)).toEqual([0x05, 0xc0]);
    // L 3,WORD: base 12 (= X'1002'), displacement to WORD
    const l = a.lines.find((x) => x.source.includes('L     3,WORD'))!;
    expect(l.bytes[0]).toBe(0x58);
    expect(l.bytes[2] >> 4).toBe(12);
    expect(listingLine(l)).toMatch(/^001002 5830 C\w{3}/);
    // run it
    const cpu = new System360(MODEL_75);
    cpu.load(a.bytes, a.origin);
    cpu.start(startPsw(a.entry));
    const sim = new Sim();
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(cpu.halted).toBe(true);
    expect(cpu.word(a.symbols.get('SUM')!.value)).toBe(42);
  });

  it('a word is four bytes, the most significant at the lowest address; a fullword operand must be on a multiple of 4', () => {
    const cpu = new System360(MODEL_30);
    cpu.putWord(0x400, 0xc1c2c3c4, 'test');
    expect(cpu.bytes(0x400, 4)).toEqual([0xc1, 0xc2, 0xc3, 0xc4]);
    expect(cpu.word(0x400)).toBe(0xc1c2c3c4);
    // L 1,X'401' is a specification exception: the program new PSW (a disabled wait) stops the machine
    cpu.load([0x58, 0x10, 0x04, 0x01], 0x200);
    cpu.load([0, 2, 0, 0, 0, 0, 0x0b, 0xad], 104);
    cpu.start(startPsw(0x200));
    const sim = new Sim();
    const r = new CpuRunner(sim, cpu);
    r.run();
    sim.runToIdle();
    expect(cpu.haltReason).toMatch(/program check 6/);
  });
});

describe('the mailing program on two models of the family', () => {
  it('prints a letter for each name card through the channel (SIO, CCWs, the wait state, I/O interruptions)', () => {
    const { printer, cpu } = run(MODEL_30, LETTER);
    const pages = printer.printer.pages.filter((p) => p.length);
    expect(pages.length).toBe(3);
    expect(pages[0]).toEqual(['MRS. A. LOVELACE', '', 'DEAR FRIEND,', '', 'MEET ME AT NOON.', 'BRING THE FIGURES.']);
    expect(pages[2][0]).toBe('YOUR FRIEND');
    expect(cpu.haltReason).toMatch(/disabled wait/);
  });

  it('the same program gives byte-identical results on the Model 30 and the Model 75, and the step counts differ', () => {
    const a = run(MODEL_30, LETTER);
    const b = run(MODEL_75, LETTER);
    // byte for byte: every line the channel sent to the printer, and the storage the program used
    expect(b.printer.records).toEqual(a.printer.records);
    const used = mailer().bytes.length + 0x200;
    expect(b.cpu.bytes(0, used)).toEqual(a.cpu.bytes(0, used));
    expect(b.cpu.gr).toEqual(a.cpu.gr);
    // the same instructions, in different numbers of steps
    expect(b.cpu.instructions).toBe(a.cpu.instructions);
    expect(a.cpu.steps).toBeGreaterThan(b.cpu.steps * 3);
    // and the small model's CPU took far longer for them
    expect(a.cpu.busyUs).toBeGreaterThan(b.cpu.busyUs * 15);
  });
});
