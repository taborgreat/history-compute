/**
 * J3's Done-when list, headless:
 *  - a toggled-in program blinks the lights in a pattern (the lights' sequence, from the model)
 *  - (the brief) the HELLO mission works
 * and the panel's rules, BASIC from tape through the bootstrap loader, the
 * message (ASCII through the 88-SIO), auto-carry from mid-message.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { assembled, programById } from './programs';
import station from './index';
import type { J3Model } from './model';

const bench = (opts: Parameters<typeof mountHeadless>[1] = {}) => mountHeadless<J3Model>(station, opts);

describe('J3 · a toggled-in program blinks the lights in a pattern', () => {
  it('the light show, toggled in by the switches, runs one light along A8–A15 and back', () => {
    const b = bench();
    const m = b.model;
    m.toggleIn('lights');
    b.sim.runUntilTrue(() => !m.operator.busy, { maxTime: minutes(10) });
    const { bytes } = assembled(programById('lights'));
    expect(m.altair.stats.deposits).toBe(bytes.length);
    expect(bytes.every((v, i) => m.altair.cpu.peek(i) === v)).toBe(true);
    expect(m.altair.running).toBe(true);
    b.sim.runFor(sec(4));
    // the brightest high address light, every 40 ms: a light running up and back
    const seq = m.lightTrail.map((x) => x.lit);
    expect(seq.join(',')).toContain('8,9,10,11,12,13,14,15,14,13,12,11,10,9,8');
    expect(m.lightsMoving()).toBe(true);
    // each step lasts 16 rounds of the delay: 16 × 256 × 43 states × 0.5 µs ≈ 88 ms
    const steps = m.lightTrail.slice(-8);
    const dt = (steps[steps.length - 1].t - steps[0].t) / (steps.length - 1);
    expect(dt).toBeGreaterThan(80_000);
    expect(dt).toBeLessThan(100_000);
    b.dispose();
  });

  it('the sense switches (A15–A8, read by IN 0FFH) slow it down', () => {
    const b = bench();
    const m = b.model;
    m.putInAtOnce('lights');
    for (let i = 0; i < 8; i++) m.altair.switches.set(i, i === 1); // A14 up: 40H, so 50H rounds a step
    b.sim.runFor(sec(6));
    const steps = m.lightTrail.slice(-6);
    const dt = (steps[steps.length - 1].t - steps[0].t) / (steps.length - 1);
    expect(dt).toBeGreaterThan(400_000); // 80 rounds: about 0.44 s a step
    b.dispose();
  });
});

describe('J3 · the front panel', () => {
  it('stopped, the lights show the address and the byte there, with WAIT, MEMR, M1 and WO lit', () => {
    const b = bench();
    const a = b.model.altair;
    a.switches.setValue(0o000101);
    a.keys.examine.press('up');
    a.keys.examine.release();
    expect(a.cpu.PC).toBe(0o101);
    a.switches.setValue(0o041);
    a.keys.deposit.press('up');
    a.keys.deposit.release();
    a.switches.setValue(0o303);
    a.keys.deposit.press('down'); // DEPOSIT NEXT
    a.keys.deposit.release();
    expect(a.cpu.peek(0o101)).toBe(0o041);
    expect(a.cpu.peek(0o102)).toBe(0o303);
    const d = a.lampDuty();
    expect(d.address.map(String).join('')).toBe((0o102).toString(2).padStart(16, '0'));
    expect(d.data.map(String).join('')).toBe((0o303).toString(2).padStart(8, '0'));
    const lit = ['INTE', 'PROT', 'MEMR', 'INP', 'M1', 'OUT', 'HLTA', 'STACK', 'WO', 'INT'].filter((_, i) => d.status[i] === 1);
    expect(lit).toEqual(['MEMR', 'M1', 'WO']);
    expect(d.wait).toBe(1);
    // PROTECT: DEPOSIT does nothing in a protected block
    a.keys.protect.press('up');
    a.keys.protect.release();
    a.switches.setValue(0o377);
    a.keys.deposit.press('up');
    a.keys.deposit.release();
    expect(a.cpu.peek(0o102)).toBe(0o303);
    expect(a.lampDuty().status[1]).toBe(1); // PROT
    b.dispose();
  });
});

describe('J3 · the HELLO mission', () => {
  it('HELLO toggled in by the switches prints HELLO on the Teletype, and the mission is done', () => {
    const b = bench({ mission: 'hello' });
    const run = b.mission('hello');
    b.model.toggleIn('hello');
    b.sim.runUntilTrue(() => b.model.hello, { maxTime: minutes(10), maxEvents: 2_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    expect(b.model.stats().helloBy).toBe('switches');
    expect(run.wallText('')).toMatch(/ready-made/);
    b.dispose();
  });

  it('or: the loader by the switches, BENCH BASIC from tape at ten rows a second, and PRINT "HELLO"', { timeout: 120_000 }, () => {
    const b = bench({ mission: 'hello' });
    const m = b.model;
    const run = b.mission('hello');
    m.loadBasic(() => m.typeLine('PRINT "HELLO"'));
    b.sim.runUntilTrue(() => m.hello, { maxTime: minutes(15), maxEvents: 3_000_000 });
    const s = m.stats();
    expect(s.helloBy).toBe('basic');
    expect(s.tapeRows).toBeGreaterThan(1536);
    expect(s.basicLoadUs! / 1e6).toBeGreaterThan(150); // 1,536 rows and a leader at 10 a second
    expect(m.stats().printed).toContain('BENCH BASIC');
    run.check();
    expect(run.state.complete).toBe(true);
    b.dispose();
  });
});

describe('J3 · the message', () => {
  it('ASCII with the Model 33’s even parity, capitals', () => {
    const b = bench();
    const u = b.model.adapter.encode('Hi');
    expect(u.map((x) => x.code)).toEqual(['0x48', '0x49']);
    expect(b.model.adapter.decode(b.model.adapter.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    b.dispose();
  });

  it('auto-carry from mid-message, the 1975 way: the codes by the switches behind a print program', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    msg.sent = 5;
    const b = mountHeadless<J3Model>(station, { thread });
    expect(b.courier.peek()).toBe('H');
    expect(b.model.adapter.does.send).toBe('person');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => msg.sent >= 9 && !b.model.carrying, { maxTime: days(1), maxEvents: 3_000_000 });
    expect(msg.sent).toBe(9);
    expect(msg.received).toContain('HATH');
    expect(b.model.stats().printed.split('\n').map((l) => l.trim())).toContain('HATH');
    expect(b.model.stats().deposits).toBe(21 + 4 + 3); // the print program, the four letters, CR LF and the end
    expect(msg.trail.some((t) => t.station === 'j3' && t.step === 'send' && t.by === 'person')).toBe(true);
    b.dispose();
  });

  it('with BASIC in: the person types PRINT "…" on the Teletype, BASIC prints it back', { timeout: 120_000 }, () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    msg.sent = 5;
    const b = mountHeadless<J3Model>(station, { thread });
    b.model.loadBasic();
    b.sim.runUntilTrue(() => b.model.basicReady && !b.model.operator.busy, { maxTime: minutes(15), maxEvents: 3_000_000 });
    expect(b.model.adapter.does.encode).toBe('machine');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => msg.sent >= 9 && !b.model.carrying, { maxTime: days(1), maxEvents: 3_000_000 });
    expect(msg.sent).toBe(9);
    expect(msg.received).toContain('HATH');
    const lines = b.model.stats().printed.split('\n').map((l) => l.trim());
    expect(lines).toContain('*PRINT "HATH"'); // BASIC's prompt, then the echo of what was typed
    expect(lines).toContain('HATH');
    expect(msg.trail.some((t) => t.station === 'j3' && t.step === 'hold')).toBe(true);
    b.dispose();
  });
});
