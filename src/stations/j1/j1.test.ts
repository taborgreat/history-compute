/**
 * J1's Done-when list, headless:
 *  - the calculator adds two numbers on a simulated 4004
 *  - (the brief) the 8080 prints on the teletype
 * and the message: the adapter's real codes (4-bit characters on the 4004,
 * bytes on the 8008 and 8080), auto-carry from mid-message through the real
 * message program, and the mission.
 */
import { describe, expect, it } from 'vitest';
import { days, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { J1Model } from './model';

const run = (b: ReturnType<typeof mountHeadless<J1Model>>, keys: string, wait = sec(0.4 * keys.length + 1)) => {
  b.model.typeKeys(keys);
  b.sim.runFor(wait);
};

describe('J1 · the calculator adds two numbers on a simulated 4004', () => {
  it('1971 + 1974 = 3945, keyed in, scanned with KBP, added in decimal with ADM and DAA, shown on the display', () => {
    const b = mountHeadless<J1Model>(station, { version: 'v1' });
    const m = b.model;
    expect(m.chip).toBe('4004');
    expect(m.program.id).toBe('calculator');
    run(b, '1971');
    expect(m.board.display.text()).toBe('    1971');
    run(b, '+1974=');
    expect(m.board.display.value()).toBe(3945);
    // the add itself: eight digits, ten instruction cycles each, about 0.9 ms at 10.8 µs a cycle
    const add = m.lastAdd!;
    expect(add.instructions).toBe(5 + 8 * 9 + 1);
    expect(add.us).toBeCloseTo((2 * 2 + 3 + 8 * 10 + 1) * 10.8, 3);
    b.dispose();
  });

  it('the 8008 runs the same adding machine more slowly, the 8080 much faster', () => {
    const times: Record<string, number> = {};
    for (const v of ['v1', 'v2', 'v3']) {
      const b = mountHeadless<J1Model>(station, { version: v });
      run(b, '12345678+87654321=');
      expect(b.model.board.display.value()).toBe(99999999);
      times[b.model.chip] = b.model.lastAdd!.us;
      b.dispose();
    }
    expect(times['8008']).toBeGreaterThan(times['4004']);
    expect(times['8080']).toBeLessThan(times['4004'] / 4);
  });
});

describe('J1 · the 8080 prints on the teletype', () => {
  it('the message program sends each byte to the UART and the Model 33 prints the message', () => {
    const b = mountHeadless<J1Model>(station, { version: 'v3', message: 'Hello from an 8080' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.sent === 18 && b.model.state().carrying === false, { maxTime: sec(10) });
    expect(b.model.board.tty.paperText()).toContain('HELLO FROM AN 8080');
    expect(b.message.received).toBe('HELLO FROM AN 8080');
    expect(b.message.trail.some((t) => t.step === 'send' && t.station === 'j1')).toBe(true);
    b.dispose();
  });

  it('the 4004 sends the same message bit by bit, timing every unit itself', () => {
    const b = mountHeadless<J1Model>(station, { version: 'v1', message: 'HI 4004' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.model.state().carrying === false && b.message.sent === 7, { maxTime: sec(10) });
    expect(b.model.board.tty.paperText()).toContain('HI 4004');
    b.dispose();
  });
});

describe('J1 · the message', () => {
  it('the codes: two 4-bit characters a letter on the 4004, a byte on the 8008 and 8080, capitals as the Model 33 prints', () => {
    const v1 = mountHeadless<J1Model>(station, { version: 'v1' });
    const u = v1.model.adapter.encode('Hi');
    expect(u.map((x) => x.code)).toEqual(['0100', '1000', '0100', '1001']);
    expect(v1.model.adapter.decode(u)).toBe('HI');
    const v3 = mountHeadless<J1Model>(station, { version: 'v3' });
    expect(v3.model.adapter.encode('Hi').map((x) => x.code)).toEqual(['0x48', '0x49']);
    expect(v3.model.adapter.decode(v3.model.adapter.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
    v1.dispose();
    v3.dispose();
  });

  it('auto-carry picks up mid-message, and a message longer than the 4004’s RAM goes in several runs', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    msg.sent = 5;
    const b = mountHeadless<J1Model>(station, { version: 'v3', thread });
    expect(b.courier.peek()).toBe('H');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => msg.sent >= 9 && b.model.state().carrying === false, { maxTime: days(1) });
    expect(msg.sent).toBe(9);
    expect(b.model.board.tty.paperText()).toContain('HATH');
    b.dispose();
    const long = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG. '.repeat(3);
    const v1 = mountHeadless<J1Model>(station, { version: 'v1', message: long });
    v1.model.adapter.carry!();
    v1.sim.runUntilTrue(() => v1.message.sent === long.length && v1.model.state().carrying === false, { maxTime: days(1), maxEvents: 2_000_000 });
    expect(v1.message.sent).toBe(long.length);
    expect(v1.model.stats().messageRuns).toBe(2); // 135 letters: 96, then 39
    expect(v1.message.received.replace(/\s+/g, ' ').trim()).toBe(long.trim());
    v1.dispose();
  });

  it('the mission: the 8080 prints the message, and the wall says the chip could not load it itself', () => {
    const b = mountHeadless<J1Model>(station, { mission: 'print-message', version: 'v3' });
    const run = b.mission();
    run.check();
    expect(run.state.complete).toBe(false);
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.model.state().carrying === false && b.message.sent > 0, { maxTime: sec(30) });
    run.check();
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/memory from the bench/);
    b.dispose();
  });
});
