/**
 * The Intel chips (4004, 8008, 8080), their assemblers, the runner running ahead and the
 * 88-SIO, headless: real encodings, real instruction times, the instructions'
 * effects, and running ahead of the clock without anything outside noticing.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { ms, sec } from '../../../core/time';
import { PaperRecorder } from '../../../core/paper';
import { Model33 } from '../../terminal/model33';
import { Sio88 } from '../../terminal/sio88';
import { CpuRunner, type RunnerOptions } from '../runner';
import { decode4004, I4004, I4004_CYCLE_US, kbp } from './i4004';
import { assemble4004 } from './i4004-asm';
import { I8008, I8008_STATE_US } from './i8008';
import { assemble8008 } from './i8008-asm';
import { decode8080, I8080, I8080_STATE_US, I8080_STATES } from './i8080';
import { assemble8080 } from './i8080-asm';
import { assembleIntel, parseIntelNumber } from './intel-asm';
import { encode8080 } from './i8080-asm';

/** The runner as the chips' stations use it: lean records, one row per instruction. */
const CHIP: RunnerOptions = { stepName: 'instruction', lean: true, rowsPerSheet: 3000 };

function load(mem: { write(a: number, v: number, by?: string): number }, image: { addr: number; value: number }[]) {
  for (const b of image) mem.write(b.addr, b.value, 'load');
}

// Two 8-digit numbers in the 4002's register 0 and 1, least significant digit first; the sum into register 0.
const BCD_ADD_4004 = `
        FIM P1,00H      ; P1 → register 0, character 0 (the total)
        FIM P2,10H      ; P2 → register 1, character 0 (the number to add)
        LDM 8           ; eight digits: ISZ counts R6 from 8 up to 16 (0)
        XCH R6
        CLB             ; A = 0, no carry
LOOP:   SRC P2
        RDM             ; a digit of the number to add
        SRC P1
        ADM             ; plus the total's digit, plus the carry
        DAA             ; decimal adjust: back to 0–9, carry out
        WRM             ; into the total
        INC R3
        INC R5
        ISZ R6,LOOP
DONE:   JUN DONE
`;

function digitsInto(cpu: I4004, reg: number, n: number) {
  const s = String(n).padStart(8, '0');
  for (let i = 0; i < 8; i++) cpu.ram.write(reg * 16 + i, Number(s[7 - i]));
}

function digitsOf(cpu: I4004, reg: number): number {
  let s = '';
  for (let i = 7; i >= 0; i--) s += cpu.ram.read(reg * 16 + i);
  return Number(s);
}

describe('the Intel assembler', () => {
  it('reads numbers the way Intel wrote them', () => {
    expect(parseIntelNumber('0FFH')).toBe(255);
    expect(parseIntelNumber('377Q')).toBe(255);
    expect(parseIntelNumber('377O')).toBe(255);
    expect(parseIntelNumber('1010B')).toBe(10);
    expect(parseIntelNumber('99')).toBe(99);
    expect(parseIntelNumber('$1F')).toBe(31);
  });

  it('lays out labels, EQU, ORG, DB, DW and DS, and reports errors by line', () => {
    const r = assembleIntel(
      `CR      EQU 0DH
              ORG 100H
      START:  MVI A,CR      ; 3E 0D
              JMP NEXT
      MSG:    DB 'HI',CR,0
              DS 2
      NEXT:   DW START,MSG+1
              END START`,
      encode8080,
      { addressBits: 16 },
    );
    expect(r.errors).toEqual([]);
    expect(r.start).toBe(0x100);
    expect(r.symbols.get('NEXT')).toBe(0x100 + 2 + 3 + 4 + 2);
    const bytes = r.image.map((b) => b.value);
    expect(bytes.slice(0, 5)).toEqual([0x3e, 0x0d, 0xc3, 0x0b, 0x01]);
    expect(bytes.slice(5, 9)).toEqual([0x48, 0x49, 0x0d, 0x00]);
    expect(bytes.slice(9)).toEqual([0x00, 0x01, 0x06, 0x01]);
    const bad = assemble8080(' MOV A,Q\n JMP NOWHERE');
    expect(bad.errors.map((e) => e.line)).toEqual([1, 2]);
  });
});

describe('the 4004', () => {
  it('assembles the MCS-4 encodings', () => {
    const r = assemble4004(' FIM P1,23H\n SRC P1\n LDM 9\n JCN AN,0\n ISZ R6,0\n JMS 123H\n DAA\n KBP\n BBL 1\n FIN P2\n JIN P3');
    expect(r.errors).toEqual([]);
    expect(r.image.map((b) => b.value)).toEqual([0x22, 0x23, 0x23, 0xd9, 0x1c, 0x00, 0x76, 0x00, 0x51, 0x23, 0xfb, 0xfc, 0xc1, 0x34, 0x37]);
    expect(assemble4004(' ORG 0F0H\n JCN AZ,200H').errors[0].message).toMatch(/not on this page/);
    expect(decode4004(0x1c, 0x05, 0).text).toBe('JCN AN,005H');
  });

  it('adds two eight-digit numbers in decimal with ADM and DAA, and takes its real time', () => {
    const sim = new Sim();
    const cpu = new I4004();
    const r = assemble4004(BCD_ADD_4004);
    expect(r.errors).toEqual([]);
    load(cpu.rom, r.image);
    digitsInto(cpu, 0, 12345678);
    digitsInto(cpu, 1, 87654329);
    const runner = new CpuRunner(sim, cpu, CHIP);
    runner.breakpoints.add(r.symbols.get('DONE')!);
    runner.run();
    sim.runToIdle();
    expect(digitsOf(cpu, 0)).toBe((12345678 + 87654329) % 1e8);
    expect(cpu.C).toBe(1); // 99,999,999 + 7: a carry out of the top digit
    // 2 FIM (2 cycles each), LDM, XCH, CLB; then 8 × (8 one-cycle + ISZ's 2)
    const cycles = 2 * 2 + 3 + 8 * (8 + 2);
    expect(cpu.cycles).toBe(cycles);
    expect(sim.now).toBeCloseTo(cycles * I4004_CYCLE_US, 6);
    expect(I4004_CYCLE_US).toBeCloseTo(10.8, 9);
  });

  it('does what the manual says for SUB, DAA, TCS, KBP, RAL and the stack', () => {
    const sim = new Sim();
    const cpu = new I4004();
    const r = assemble4004(`
        LDM 3
        XCH R0
        LDM 5
        CLC
        SUB R0          ; 5 − 3 = 2, no borrow: carry 1
        XCH R1
        TCC             ; A ← carry
        XCH R2
        LDM 3
        STC
        SUB R1          ; 3 − 2 − borrow(carry 1 = borrow in) = 0
        XCH R3
        LDM 8
        KBP             ; one line of four: the fourth → 4
        XCH R4
        JMS SUBR
        XCH R5
        JUN 0FFFH
SUBR:   JMS SUB2
        BBL 7
SUB2:   BBL 9
        `);
    expect(r.errors).toEqual([]);
    load(cpu.rom, r.image);
    const runner = new CpuRunner(sim, cpu, CHIP);
    runner.breakpoints.add(0xfff);
    runner.run();
    sim.runFor(ms(5));
    expect(cpu.R[1]).toBe(2);
    expect(cpu.R[2]).toBe(1);
    expect(cpu.R[3]).toBe(0);
    expect(cpu.R[4]).toBe(4);
    expect(cpu.R[5]).toBe(7);
    expect([0, 1, 2, 4, 8, 3, 15].map(kbp)).toEqual([0, 1, 2, 3, 4, 15, 15]);
  });
});

describe('the 8080', () => {
  it('has the 1975 manual’s state counts', () => {
    const s = (op: number) => I8080_STATES[op];
    expect([s(0x00), s(0x41), s(0x7e), s(0x77), s(0x06), s(0x36), s(0x34), s(0x80), s(0x86), s(0xc6)]).toEqual([4, 5, 7, 7, 7, 10, 10, 4, 7, 7]);
    expect([s(0xc3), s(0xc2), s(0xcd), s(0xc4), s(0xc9), s(0xc0), s(0xc7), s(0xe9)]).toEqual([10, 10, 17, 11, 10, 5, 11, 5]);
    expect([s(0x01), s(0xc5), s(0xc1), s(0x32), s(0x3a), s(0x22), s(0x2a), s(0xe3), s(0xd3), s(0xdb), s(0x09), s(0x03), s(0x76)]).toEqual([10, 11, 10, 13, 13, 16, 16, 18, 10, 10, 10, 5, 7]);
    expect(decode8080(0x21, 0x34, 0x12).text).toBe('LXI H,1234H');
  });

  it('runs a program: decimal arithmetic, flags, calls, the stack, at 500 ns a state', () => {
    const sim = new Sim();
    const cpu = new I8080();
    const r = assemble8080(`
        ORG 0
        LXI SP,1000H
        MVI A,38H
        ADI 45H         ; 38 + 45 = 7D: DAA makes 83
        DAA
        STA 200H
        MVI A,99H
        ADI 01H
        DAA             ; 99 + 1 = 100: 00 and carry
        PUSH PSW
        POP B           ; B = A, C = the flags
        CALL TWICE
        MOV D,A
        MVI A,0F0H
        ANI 0FH         ; zero: Z set, CY clear
        HLT
TWICE:  MVI A,21H
        ADD A
        RET
        `);
    expect(r.errors).toEqual([]);
    load(cpu.memory, r.image);
    const runner = new CpuRunner(sim, cpu, CHIP);
    runner.run();
    sim.runToIdle();
    expect(cpu.halted).toBe(true);
    expect(cpu.memory.read(0x200)).toBe(0x83);
    expect(cpu.B).toBe(0x00);
    expect(cpu.C & 1).toBe(1); // the carry from 99 + 1 in decimal
    expect(cpu.D).toBe(0x42);
    expect(cpu.fZ).toBe(1);
    expect(cpu.fCY).toBe(0);
    expect(cpu.SP).toBe(0x1000);
    // every instruction's states add up to the time on the clock
    expect(sim.now).toBeCloseTo(cpu.states * I8080_STATE_US, 6);
    const states = [10, 7, 7, 4, 13, 7, 7, 4, 11, 10, 17, 7, 4, 10, 5, 7, 7, 7];
    expect(cpu.states).toBe(states.reduce((a, b) => a + b, 0));
  });

  it('puts the address, the data and the status word on the bus for every machine cycle', () => {
    const cpu = new I8080({ memoryBytes: 4096 });
    load(cpu.memory, assemble8080(' LXI D,8000H\n LDAX D\n OUT 0FEH\n CALL 0\n').image);
    const seen: string[] = [];
    cpu.busHook = (k, a, d, s) => seen.push(`${k} ${a.toString(16)} ${d.toString(16)} ${s}`);
    for (let i = 0; i < 4; i++) {
      cpu.execTime = 0;
      cpu.execute();
    }
    expect(seen).toEqual([
      'fetch 0 11 4', 'read 1 0 3', 'read 2 80 3',
      'fetch 3 1a 4', 'read 8000 ff 3', // no memory answers at 8000H: the bus floats high
      'fetch 4 d3 4', 'read 5 fe 3', 'out fefe ff 3',
      'fetch 6 cd 5', 'read 7 0 3', 'read 8 0 3', 'stack-write ffff 0 3', 'stack-write fffe 9 3',
    ]);
  });
});

describe('the 8008', () => {
  it('assembles its own mnemonics and runs at 4 µs a state', () => {
    const sim = new Sim();
    const cpu = new I8008();
    const r = assemble8008(`
        LAI 5           ; A ← 5
        LBA             ; B ← A
        ADB             ; A ← A + B = 10
        LHI 1
        LLI 0
        LMA             ; [0100] ← A
        CPI 10
        JTZ OK          ; zero is true: jump
        HLT
OK:     INB
        CAL SUBR
        HLT
SUBR:   LCI 7
        RET
        `);
    expect(r.errors).toEqual([]);
    expect(r.image.slice(0, 3).map((b) => b.value)).toEqual([0x06, 0x05, 0xc8]);
    load(cpu.memory, r.image);
    const runner = new CpuRunner(sim, cpu, CHIP);
    runner.run();
    sim.runToIdle();
    expect(cpu.memory.read(0x100)).toBe(10);
    expect(cpu.r[1]).toBe(6);
    expect(cpu.r[2]).toBe(7);
    // LAI 8, LBA 5, ADB 5, LHI 8, LLI 8, LMA 7, CPI 8, JTZ (taken) 11, INB 5, CAL 11, LCI 8, RET 5, HLT 4
    const states = 8 + 5 + 5 + 8 + 8 + 7 + 8 + 11 + 5 + 11 + 8 + 5 + 4;
    expect(cpu.states).toBe(states);
    expect(sim.now).toBe(states * I8008_STATE_US);
    expect(I8008_STATE_US).toBe(4); // two clock periods at 500 kHz
  });
});

describe('the runner, running ahead', () => {
  it('runs ahead of the clock without changing what anything outside sees', () => {
    const run = (ahead: number) => {
      const sim = new Sim();
      const cpu = new I8080();
      const tty = new Model33(sim, { set: 'KSR' });
      const sio = new Sio88(sim, tty.port);
      cpu.io = { in: (p) => sio.in(p) ?? 0xff, out: (p, v) => void sio.out(p, v) };
      const r = assemble8080(`
              LXI H,MSG
      NEXT:   IN 0
              RAL             ; bit 7 (output not ready) into the carry
              JC NEXT
              MOV A,M
              ORA A
              JZ DONE
              OUT 1
              INX H
              JMP NEXT
      DONE:   HLT
      MSG:    DB 'HI THERE',0`);
      load(cpu.memory, r.image);
      const runner = new CpuRunner(sim, cpu, CHIP);
      runner.ahead = ahead;
      const times: number[] = [];
      sio.sent.on(({ t }) => times.push(t));
      // what the bus carried (an Altair's lights): states per kind of cycle and per address
      const bus = new Map<string, number>();
      cpu.busHook = (kind, addr, _d, states) => bus.set(`${kind} ${addr}`, (bus.get(`${kind} ${addr}`) ?? 0) + states);
      runner.run();
      sim.runFor(sec(2));
      return { printed: tty.paperText().trim(), times, instructions: cpu.instructions, states: cpu.states, events: sim.eventsRun, skipped: runner.skipped, bus: [...bus.entries()].sort() };
    };
    const exact = run(0);
    const fast = run(ms(5));
    expect(exact.printed).toBe('HI THERE');
    expect(fast.printed).toBe('HI THERE');
    expect(fast.times).toEqual(exact.times);
    expect(fast.instructions).toBe(exact.instructions);
    expect(fast.states).toBe(exact.states);
    // the wait loop's rounds were skipped up to each event, but the bus saw every one of them
    expect(exact.skipped).toBe(0);
    expect(fast.skipped).toBeGreaterThan(fast.instructions / 2);
    expect(fast.bus).toEqual(exact.bus);
    expect(fast.events).toBeLessThan(exact.events / 10);
  });
});

describe('the 88-SIO', () => {
  it('has active-low status bits: 0 in bit 0 when a character waits, 0 in bit 7 when it can send', () => {
    const sim = new Sim();
    const tty = new Model33(sim, { set: 'KSR' });
    const sio = new Sio88(sim, tty.port);
    expect(sio.in(0)! & 0x81).toBe(0x01); // nothing in; ready to send
    sio.out(1, 0x41);
    expect(sio.in(0)! & 0x80).toBe(0); // the UART took it: the holding register is free again
    sio.out(1, 0x42);
    expect(sio.in(0)! & 0x80).toBe(0x80); // one waiting behind the one going out
    tty.keyboard.press('Q', true);
    tty.keyboard.press('Q', false);
    sim.runFor(ms(400));
    expect(sio.in(0)! & 1).toBe(0);
    expect(sio.in(1)! & 0x7f).toBe(0x51);
    expect(sio.in(0)! & 1).toBe(1);
    expect(tty.printedChars()).toBe('AB');
  });
});

describe('the Paper sheet', () => {
  it('writes one row per instruction with the 4004’s registers', () => {
    const sim = new Sim();
    const cpu = new I4004();
    load(cpu.rom, assemble4004(' LDM 5\n XCH R3\n JUN 0').image);
    const paper = new PaperRecorder(sim);
    const runner = new CpuRunner(sim, cpu, { ...CHIP, paper });
    runner.step();
    sim.runToIdle();
    runner.step();
    sim.runToIdle();
    expect(paper.rows.length).toBe(2);
    expect(paper.rows[1].cells.instr).toBe('XCH R3');
    expect(paper.rows[1].cells.regs).toBe('R3=5');
  });
});
