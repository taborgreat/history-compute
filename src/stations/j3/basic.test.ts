/**
 * BENCH BASIC on a 4K Altair: the tape's bytes loaded at 0100H, the 8080
 * started there, the 88-SIO at ports 0 and 1.
 *
 * The first test is the real thing: a Teletype Model 33 at 110 baud and a
 * person typing at ten characters a second, read off the paper. The others
 * put the same BASIC on a 9600-baud line (a glass terminal's speed) so that
 * dozens of commands take seconds rather than minutes; BASIC only polls the
 * status port, so it runs the same at any speed. The 8080 in the tests
 * answers the runner's preview() with only the next instruction's bytes and
 * time (the shared one also builds the Inside view's text and phases for
 * every instruction, which costs more than the instruction itself);
 * execute(), the instructions' effects, is the shared 8080's.
 */
import { describe, expect, it } from 'vitest';
import { type SerialFormat, SerialRx, SerialTx } from '../../core/serial';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { I8080, I8080_STATE_US } from '../../systems/cpu/machines/i8080';
import { CpuRunner } from '../../systems/cpu/runner';
import type { Preview } from '../../systems/cpu/types';
import { TerminalLine } from '../../systems/terminal/line';
import { Model33 } from '../../systems/terminal/model33';
import { Sio88 } from '../../systems/terminal/sio88';
import { Typist } from '../../systems/terminal/typist';
import { assembleBasic, basicBytes, BASIC_BANNER, BASIC_ORG, BASIC_PAGES, BASIC_PROMPT } from './basic';

/** The shared 8080 with a lighter preview(): the next instruction's bytes and its real time, nothing for the Inside view. */
class TestI8080 extends I8080 {
  preview(): Preview | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.peek(pc);
    return { pc, word: op | (this.peek(pc + 1) << 8) | (this.peek(pc + 2) << 16), decoded: { op: '', text: '' }, phases: [], duration: this.statesFor(op) * I8080_STATE_US };
  }
}

function boot(sim: Sim, sio: Sio88) {
  const cpu = new TestI8080({ memoryBytes: 4096 });
  cpu.io = { in: (p) => sio.in(p) ?? 0xff, out: (p, v) => void sio.out(p, v) };
  basicBytes().forEach((b, i) => cpu.memory.write(BASIC_ORG + i, b, 'tape'));
  cpu.PC = BASIC_ORG;
  const runner = new CpuRunner(sim, cpu, { stepName: 'instruction', lean: true });
  runner.ahead = ms(5);
  runner.run();
  return { cpu, runner };
}

/** The Altair with its Teletype Model 33, and a person at the keys. */
function teletypeAltair() {
  const sim = new Sim();
  const tty = new Model33(sim, { set: 'ASR', duplex: 'full', parity: 'even' });
  const sio = new Sio88(sim, tty.port);
  const { cpu } = boot(sim, sio);
  const typist = new Typist(sim, tty, { cps: 10 });
  const lines = () => tty.paperText().split('\n');
  const atPrompt = () => {
    const l = lines();
    return l[l.length - 1] === BASIC_PROMPT;
  };
  expect(sim.runUntilTrue(atPrompt, { maxTime: sec(5) }), 'no prompt after starting').toBe(true);
  /** Type a line (RETURN and LINE FEED after it); wait for the next prompt; the lines printed in between. */
  const type = (text: string): string[] => {
    const before = lines().length;
    let done = false;
    typist.type(text + '\n', () => (done = true));
    expect(sim.runUntilTrue(() => done && atPrompt(), { maxTime: sim.now + sec(30) }), `no prompt after typing ${text}`).toBe(true);
    const l = lines();
    return l.slice(before, l.length - 1);
  };
  return { sim, cpu, tty, lines, type, atPrompt };
}

const FAST: SerialFormat = { baud: 9600, dataBits: 8, parity: 'none', stopBits: 1 };

/** The same Altair with a terminal on a 9600-baud line: keys sent 3 ms apart, what comes back kept as lines. */
function fastAltair() {
  const sim = new Sim();
  const line = new TerminalLine(sim, FAST, 'a fast terminal');
  const sio = new Sio88(sim, line.port);
  const { cpu } = boot(sim, sio);
  const keys = new SerialTx(sim, FAST, line.toHost);
  const display = new SerialRx(sim, FAST, line.toTerminal);
  const out: string[] = [''];
  display.received.on(({ code }) => {
    const c = code & 0x7f;
    if (c === 0x0a) out.push('');
    else if (c >= 0x20 && c < 0x7f) out[out.length - 1] += c === 0x5f ? '←' : String.fromCharCode(c);
  });
  /** The lines as a page shows them (trailing spaces are not seen). */
  const screen = () => out.map((l) => l.replace(/\s+$/, ''));
  const atPrompt = () => out[out.length - 1] === BASIC_PROMPT;
  const send = (text: string, then?: () => void) => {
    const codes = [...text].map((ch) => (ch === '←' ? 0x5f : ch === '\n' ? 0x0d : ch.charCodeAt(0)));
    let i = 0;
    const next = () => {
      if (i < codes.length) {
        keys.send(codes[i++]);
        sim.after(ms(3), next);
      } else then?.();
    };
    next();
  };
  expect(sim.runUntilTrue(atPrompt, { maxTime: sec(1) }), 'no prompt after starting').toBe(true);
  const type = (text: string): string[] => {
    const before = out.length;
    let sent = false;
    send(text + '\n', () => (sent = true));
    expect(sim.runUntilTrue(() => sent && keys.idle && atPrompt(), { maxTime: sim.now + sec(10) }), `no prompt after typing ${text}`).toBe(true);
    return screen().slice(before, out.length - 1);
  };
  return { sim, cpu, screen, send, type, atPrompt };
}

describe('BENCH BASIC', () => {
  it('assembles to a short tape starting at 0100H', () => {
    const r = assembleBasic();
    expect(r.errors).toEqual([]);
    const bytes = basicBytes();
    let used = 0;
    for (const b of r.image) used = Math.max(used, b.addr + 1 - BASIC_ORG);
    expect(used).toBeLessThanOrEqual(1536);
    expect(bytes.length).toBe(BASIC_PAGES * 256);
    expect(BASIC_PAGES).toBe(Math.ceil(used / 256));
    expect(bytes[0]).not.toBe(0); // the loader skips blank leader: the program's first byte is not blank
    // its memory (variables, the line typed, the program) starts after the tape's bytes, well below the stack
    expect(r.symbols.get('COL')!).toBeGreaterThanOrEqual(BASIC_ORG + used);
    expect(r.symbols.get('PROG')!).toBeLessThan(0x1000 - 1024);
  });

  it('on a Teletype: the banner, the prompt, PRINT "HELLO" on its own line, and ← rubbing out', () => {
    const b = teletypeAltair();
    expect(b.lines()).toContain(BASIC_BANNER);
    expect(b.type('PRINT "HELLO"')).toEqual(['HELLO']);
    expect(b.lines()).toContain(`${BASIC_PROMPT}PRINT "HELLO"`); // full duplex: BASIC echoes what it takes
    expect(b.type('PRINT 12←3')).toEqual(['13']); // the arrow rubs out the 2
    expect(b.lines()).toContain(`${BASIC_PROMPT}PRINT 12←3`);
  }, 240_000);

  it('PRINTs strings and numbers, with ; and , and a bare PRINT', () => {
    const b = fastAltair();
    expect(b.type('PRINT "HELLO"')).toEqual(['HELLO']);
    expect(b.type('PRINT 2+3*4')).toEqual(['14']);
    expect(b.type('PRINT (7-2)*-3')).toEqual(['-15']);
    expect(b.type('PRINT 100/7')).toEqual(['14']);
    expect(b.type('PRINT -7/2, 32767+1')).toEqual(['-3      -32768']);
    expect(b.type('PRINT "A";"B",1;2')).toEqual(['AB      1 2']);
    expect(b.type('PRINT')).toEqual(['']);
    expect(b.type('PRINT "SAME LINE";')).toEqual(['SAME LINE']);
    expect(b.type('PRINT 1000*30, -(4-9)*(2+1)/5')).toEqual(['30000   3']);
  }, 120_000);

  it('keeps variables A to Z, with or without LET, and compares them in IF', () => {
    const b = fastAltair();
    expect(b.type('LET A=5')).toEqual([]);
    expect(b.type('PRINT A*A')).toEqual(['25']);
    expect(b.type('B = A - 7')).toEqual([]);
    expect(b.type('PRINT B, A+B, Z')).toEqual(['-2      3       0']);
    expect(b.type('IF A>B THEN PRINT "YES"')).toEqual(['YES']);
    expect(b.type('IF A<=B THEN PRINT "NO"')).toEqual([]);
    expect(b.type('IF A<>B THEN PRINT "DIFFERENT"')).toEqual(['DIFFERENT']);
    expect(b.type('IF A=5 THEN IF B=-2 THEN PRINT "BOTH"')).toEqual(['BOTH']);
    expect(b.type('IF B>=0 THEN PRINT "NO"')).toEqual([]);
  }, 120_000);

  it('stores numbered lines in order, LISTs them, RUNs them, replaces and deletes them, and NEW empties it', () => {
    const b = fastAltair();
    for (const l of ['50 PRINT "DONE"', '10 LET I=1', '30 LET I=I+1', '20 PRINT I;', '40 IF I<4 THEN 20']) expect(b.type(l)).toEqual([]);
    expect(b.type('RUN')).toEqual(['1 2 3 DONE']);
    expect(b.type('LIST')).toEqual(['10 LET I=1', '20 PRINT I;', '30 LET I=I+1', '40 IF I<4 THEN 20', '50 PRINT "DONE"']);
    expect(b.type('30 LET I=I+2')).toEqual([]); // replaced
    expect(b.type('RUN')).toEqual(['1 3 DONE']);
    expect(b.type('20')).toEqual([]); // deleted
    expect(b.type('LIST')).toEqual(['10 LET I=1', '30 LET I=I+2', '40 IF I<4 THEN 20', '50 PRINT "DONE"']);
    expect(b.type('GOTO 50')).toEqual(['DONE']);
    expect(b.type('NEW')).toEqual([]);
    expect(b.type('LIST')).toEqual([]);
    for (const l of ['10 PRINT "A"', '20 END', '30 PRINT "B"']) expect(b.type(l)).toEqual([]);
    expect(b.type('RUN')).toEqual(['A']);
    expect(b.type('PRINT I')).toEqual(['5']); // variables keep their values after a run
  }, 120_000);

  it('says what it cannot do, and on which line', () => {
    const b = fastAltair();
    expect(b.type('PRINT (2')).toEqual(['?HUH']);
    expect(b.type('FROB')).toEqual(['?HUH']);
    expect(b.type('GOTO 99')).toEqual(['?NO LINE']);
    expect(b.type('10 PRINT 1;')).toEqual([]);
    expect(b.type('20 PRINT 1/0')).toEqual([]);
    expect(b.type('RUN')).toEqual(['1', '?ZERO DIVIDE IN 20']);
    expect(b.type('20 X 5')).toEqual([]);
    expect(b.type('RUN')).toEqual(['1', '?HUH IN 20']);
    expect(b.type('20 GOTO 70')).toEqual([]);
    expect(b.type('RUN')).toEqual(['1', '?NO LINE IN 20']);
    expect(b.type('PRINT 3')).toEqual(['3']); // ready again after every error
  }, 120_000);

  it('rubs out with ←, ignores NULs (tape leader), and takes at most 72 characters', () => {
    const b = fastAltair();
    expect(b.type('PRINT 12←3')).toEqual(['13']);
    expect(b.screen()).toContain(`${BASIC_PROMPT}PRINT 12←3`);
    expect(b.type('←←PRINT\x00 4')).toEqual(['4']); // nothing to rub out yet; the NUL is dropped
    // 72 characters are kept: PRINT, a space, the quote and 65 X; the rest is not taken (nor echoed)
    expect(b.type(`PRINT "${'X'.repeat(80)}"`)).toEqual(['X'.repeat(65)]);
    expect(b.screen()).toContain(`${BASIC_PROMPT}PRINT "${'X'.repeat(65)}`);
  }, 120_000);

  it('stops a running program at CTRL C', () => {
    const b = fastAltair();
    expect(b.type('10 GOTO 10')).toEqual([]);
    b.send('RUN\n');
    b.sim.runFor(ms(200));
    expect(b.atPrompt()).toBe(false); // still going round line 10
    let sent = false;
    b.send('\x03', () => (sent = true));
    expect(b.sim.runUntilTrue(() => sent && b.atPrompt(), { maxTime: b.sim.now + sec(2) })).toBe(true);
    expect(b.screen()).toContain('?STOP IN 10');
  }, 120_000);
});
