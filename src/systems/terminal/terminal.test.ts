/**
 * The terminal system, headless: the Model 33's line, echo and local copy,
 * its speed, its typewheel, its punch and reader, and the port every host
 * attaches to.
 */
import { describe, expect, it } from 'vitest';
import { tapeRow8, withAsciiParity } from '../../codes/ascii';
import { charTime, frameUnits } from '../../core/serial';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import {
  asciiTape,
  codeAtSlot,
  EchoHost,
  MODEL33_LINE,
  Model33,
  model33Action,
  TapeRack,
  traceModel33,
  Typist,
  typewheelChart,
  typewheelSlot,
  type Model33Options,
  type PortChar,
} from './index';
import { WireRecorder } from '../../core/wire';

function setup(opts: Model33Options = {}, echo = true, cps = 20) {
  const sim = new Sim({ seed: 1 });
  const tty = new Model33(sim, opts);
  const host = new EchoHost(sim, tty.port, { echo });
  const op = new Typist(sim, tty, { cps });
  return { sim, tty, host, op };
}

describe('the line', () => {
  it('is eleven units at 110 baud: 100 ms a character, ten characters a second', () => {
    expect(frameUnits(MODEL33_LINE)).toBe(11);
    expect(charTime(MODEL33_LINE)).toBeCloseTo(100_000, 6);
  });
});

describe('echo: what prints is what comes back down the line', () => {
  it('full duplex, echo on: each key prints only after the far end has returned it', () => {
    const { sim, tty, host, op } = setup();
    op.type('HELLO');
    sim.runFor(sec(3));
    expect(host.text).toBe('HELLO');
    expect(tty.printedChars()).toBe('HELLO');
    // every character struck after the computer had it
    const strikes = tty.carriage.strikes;
    strikes.forEach((s, i) => expect(s.t).toBeGreaterThan(host.chars[i].t));
    // and the codes that came back are the ones that went: even parity in the eighth unit
    expect(host.chars.map((c) => c.byte)).toEqual([...'HELLO'].map((c) => withAsciiParity(c.charCodeAt(0), 'even')));
    expect(host.chars.every((c) => c.evenParity)).toBe(true);
  });

  it('full duplex, echo off: typed keys do not print, though the computer gets every one', () => {
    const { sim, tty, host, op } = setup({}, false);
    op.type('HELLO');
    sim.runFor(sec(3));
    expect(host.text).toBe('HELLO');
    expect(tty.printedChars()).toBe('');
    expect(tty.carriage.column).toBe(0);
  });

  it('half duplex (local copy): it prints as you type; with an echoing computer every character prints twice', () => {
    const { sim, tty, host, op } = setup({ duplex: 'half' }, true, 1);
    op.type('HI');
    sim.runFor(sec(4));
    expect(host.text).toBe('HI');
    expect(tty.printedChars()).toBe('HHII');
    const quiet = setup({ duplex: 'half' }, false, 1);
    quiet.op.type('HI');
    quiet.sim.runFor(sec(4));
    expect(quiet.tty.printedChars()).toBe('HI');
  });

  it('LOCAL: the keyboard prints straight onto its own roll and nothing goes down the line', () => {
    const { sim, tty, host, op } = setup();
    tty.setMode('local');
    op.type('OFFLINE');
    sim.runFor(sec(3));
    expect(tty.printedChars()).toBe('OFFLINE');
    expect(host.chars.length).toBe(0);
  });

  it('OFF: the motor is off and the keys will not go down', () => {
    const { tty } = setup();
    tty.setMode('off');
    expect(tty.keyboard.press('A', true)).toBe(false);
  });
});

describe('ten characters a second', () => {
  it('the keys lock while a character goes out', () => {
    const { sim, tty } = setup();
    expect(tty.keyboard.press('A', true)).toBe(true);
    tty.keyboard.press('A', false);
    sim.runFor(ms(50));
    expect(tty.keyboard.press('B', true)).toBe(false);
    sim.runFor(ms(60));
    expect(tty.keyboard.press('B', true)).toBe(true);
  });

  it('a typist faster than the machine is held to 10 a second: 100 characters take 10 s on the line', () => {
    const { sim, tty, host, op } = setup({}, true, 50);
    const line = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 0123456789 '.repeat(2).slice(0, 100);
    const starts: number[] = [];
    tty.sent.on((c) => starts.push(c.t));
    op.type(line);
    sim.runFor(sec(20));
    expect(host.text).toBe(line);
    expect(starts.length).toBe(100);
    const lineTime = starts[99] + charTime(MODEL33_LINE) - starts[0];
    expect(lineTime).toBeGreaterThanOrEqual(sec(10));
  });

  it('100 characters from the computer take 10 s on the line, and the last prints just after', () => {
    const { sim, tty } = setup();
    const text = 'ABCDEFGHIJ'.repeat(10);
    let first: number | null = null;
    tty.line.hostTx.started.on(({ t }) => (first ??= t));
    let lastDone = 0;
    tty.line.hostTx.sent.on(({ t }) => (lastDone = t));
    tty.port.send(text);
    sim.runFor(sec(12));
    expect(lastDone - first!).toBeCloseTo(sec(10), -1);
    const strikes = tty.carriage.strikes;
    expect(strikes.length).toBe(100);
    expect(strikes[99].t - first!).toBeGreaterThan(sec(10));
    expect(strikes[99].t - first!).toBeLessThan(sec(10.2));
  });
});

describe('the printer', () => {
  it('CR and LF are two motions: CR brings the head back, LF turns the platen', () => {
    const { sim, tty } = setup();
    tty.port.send('ABC');
    sim.runFor(sec(1));
    expect(tty.carriage.column).toBe(3);
    tty.port.send(0x8d); // CR, even parity
    sim.runFor(sec(1));
    expect(tty.carriage.column).toBe(0);
    expect(tty.carriage.line).toBe(0);
    tty.port.send(0x0a); // LF
    sim.runFor(sec(1));
    expect(tty.carriage.line).toBe(1);
    expect(tty.carriage.column).toBe(0);
    tty.port.send('XY');
    sim.runFor(sec(1));
    expect(tty.paperText()).toBe('ABC\nXY');
  });

  it('a character sent straight after CR, without LF, strikes while the head is still coming back', () => {
    const { sim, tty } = setup();
    tty.port.send('X'.repeat(60) + '\rY');
    sim.runFor(sec(8));
    const y = tty.carriage.strikes.find((s) => s.ch === 'Y')!;
    expect(y.line).toBe(0);
    expect(y.column).toBeGreaterThan(5);
  });

  it('at the right margin the head stops and letters pile up in the last column', () => {
    const { sim, tty } = setup();
    tty.port.send('Z'.repeat(80));
    sim.runFor(sec(9));
    expect(tty.carriage.column).toBe(71);
    expect(tty.paperText().length).toBe(72);
    // the 72nd and the eight after it all struck in the last column
    expect(tty.carriage.strikes.slice(71).every((s) => s.column === 71)).toBe(true);
    expect(tty.carriage.strikes.slice(71).length).toBe(9);
  });

  it('lower case, RUB OUT and NUL print nothing and do not move the head', () => {
    const { sim, tty } = setup();
    tty.port.send([0x61, 0x7f, 0x00, 0x7a]);
    sim.runFor(sec(1));
    expect(tty.printedChars()).toBe('');
    expect(tty.carriage.column).toBe(0);
    expect(model33Action(0x61).kind).toBe('none');
    expect(model33Action(0x41)).toEqual({ kind: 'print', ch: 'A' });
    expect(model33Action(0x5e).ch).toBe('↑');
    expect(model33Action(0x5e, 1967).ch).toBe('^');
  });

  it('the bell rings on BELL, and a space moves the head without printing', () => {
    const { sim, tty } = setup();
    let rang = 0;
    tty.bell.on(() => rang++);
    tty.port.send([0x87, 0xa0, 0x41]);
    sim.runFor(sec(1));
    expect(rang).toBe(1);
    expect(tty.paperText()).toBe(' A');
  });

  it('the typewheel: b4 picks the field, b1–b3 the row, b5 and b7 the character in it (Teletype chart 321942)', () => {
    expect(typewheelSlot(0x41)).toEqual({ field: 'cw', row: 2, tier: 2 }); // A
    expect(typewheelSlot(0x48)).toEqual({ field: 'ccw', row: 1, tier: 2 }); // H
    expect(typewheelSlot(0x37)).toEqual({ field: 'cw', row: 8, tier: 3 }); // 7
    expect(typewheelSlot(0x57)).toEqual({ field: 'cw', row: 8, tier: 4 }); // W
    expect(typewheelSlot(0x5f)).toEqual({ field: 'ccw', row: 8, tier: 4 }); // ← (_)
    expect(typewheelSlot(0x20)).toEqual({ field: 'cw', row: 1, tier: 1 }); // the blank for SPACE
    const chart = typewheelChart(1963);
    expect(chart.cw[0]).toEqual([' ', '@', '0', 'P']);
    expect(chart.ccw[7]).toEqual(['/', 'O', '?', '←']);
    expect(chart.cw[7]).toEqual(["'", 'G', '7', 'W']);
    const all = new Set([...chart.cw.flat(), ...chart.ccw.flat()]);
    expect(all.size).toBe(64);
    for (let c = 0x20; c < 0x60; c++) expect(codeAtSlot(typewheelSlot(c))).toBe(c);
  });

  it('lifts and turns the wheel for every code, functions too, and strikes only for characters', () => {
    const { sim, tty } = setup();
    tty.port.send('W');
    sim.runFor(ms(86 + 9 + 36 + 1));
    expect(tty.wheelLift.at()).toBeCloseTo(4, 3);
    expect(tty.wheelTurn.at()).toBeCloseTo(-7.5, 3);
    sim.runFor(sec(1));
    expect(tty.wheelLift.at()).toBe(0);
    expect(tty.wheelTurn.at()).toBe(0);
  });
});

describe('the ASR: punch and reader', () => {
  it('on LOCAL with the punch ON, every key is punched: eight holes, even parity in channel 8', () => {
    const { sim, tty, host, op } = setup();
    tty.setMode('local');
    tty.setPunch(true);
    op.type('HI\n');
    sim.runFor(sec(3));
    const tape = tty.tape!;
    expect(tape.channels).toBe(8);
    expect(tape.codes()).toEqual([0x48, 0x49, 0x0d, 0x0a].map((c) => withAsciiParity(c, 'even')));
    expect(tape.rowText(0)).toBe(tapeRow8(withAsciiParity(0x48, 'even')));
    expect(host.chars.length).toBe(0);
  });

  it('the punch takes what passes through the typing unit: in full duplex, the echo, not the key', () => {
    const off = setup({}, false);
    off.tty.setPunch(true);
    off.op.type('ABC');
    off.sim.runFor(sec(3));
    expect(off.tty.tape!.length).toBe(0);
    const on = setup({}, true);
    on.tty.setPunch(true);
    on.op.type('ABC');
    on.sim.runFor(sec(3));
    expect(on.tty.tape!.codes().map((b) => b & 0x7f)).toEqual([0x41, 0x42, 0x43]);
  });

  it('B.SP. and RUB OUT erase a row: every hole punched over it', () => {
    const { sim, tty, op } = setup();
    tty.setMode('local');
    tty.setPunch(true);
    op.type('AX');
    sim.runFor(sec(2));
    tty.punchBackspace();
    sim.runFor(ms(100));
    op.type('\u007f');
    sim.runFor(sec(1));
    expect(tty.tape!.row(1)).toBe(0xff);
    expect(tty.tape!.length).toBe(2);
  });

  it('the reader sends a tape exactly as if it were typed, at the line’s full speed, and stops when it runs out', () => {
    const { sim, tty, host } = setup();
    const tape = asciiTape('10 PRINT "HI"\n20 END\n', { leader: 5, trailer: 5 });
    tty.loadReader(tape);
    tty.setReaderLever('start');
    const t0 = sim.now;
    sim.runUntilTrue(() => !tty.readerRunning, { maxTime: sec(60) });
    const took = sim.now - t0;
    sim.runFor(sec(1));
    expect(host.chars.map((c) => c.byte)).toEqual(tape.codes());
    expect(host.text).toBe('10 PRINT "HI"\n20 END\n');
    expect(took).toBeGreaterThanOrEqual(tape.length * charTime(MODEL33_LINE) - 1);
    expect(took).toBeLessThan((tape.length + 1) * charTime(MODEL33_LINE));
    expect(tty.reader!.position).toBe(tape.length);
  });

  it('X-ON and X-OFF: with the automatic reader at AUTO, the computer starts and stops the tape', () => {
    const { sim, tty, host } = setup({ readerControl: 'auto' }, false);
    tty.loadReader(asciiTape('ABCDEFGHIJKLMNOPQRSTUVWXYZ', { leader: 0, trailer: 0 }));
    tty.setReaderLever('auto');
    sim.runFor(sec(1));
    expect(host.chars.length).toBe(0);
    tty.port.send(0x11); // X-ON
    sim.runFor(sec(1));
    expect(tty.readerRunning).toBe(true);
    tty.port.send(0x93); // X-OFF
    sim.runFor(sec(2));
    expect(tty.readerRunning).toBe(false);
    const got = host.chars.length;
    expect(got).toBeGreaterThan(5);
    expect(got).toBeLessThan(26);
    sim.runFor(sec(2));
    expect(host.chars.length).toBe(got);
    tty.port.send(0x11);
    sim.runFor(sec(5));
    expect(host.text).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });

  it('WRU from the far end trips the answer-back drum; the set’s own WRU does not', () => {
    const { sim, tty, host, op } = setup({ answerBack: '\nA7 BENCH', duplex: 'half' }, false, 2);
    tty.port.send(0x05);
    sim.runFor(sec(4));
    expect(host.text).toBe('\nA7 BENCH');
    expect(host.chars.length).toBe(19);
    const before = host.chars.length;
    op.type('\u0005');
    sim.runFor(sec(4));
    expect(host.chars.length).toBe(before + 1);
  });

  it('HERE IS on an uncoded drum sends nineteen blanks: blank leader for the punch', () => {
    const { sim, tty } = setup();
    tty.setMode('local');
    tty.setPunch(true);
    expect(tty.hereIs()).toBe(true);
    sim.runFor(sec(3));
    expect(tty.tape!.length).toBe(19);
    expect(tty.tape!.dataCodes().length).toBe(0);
  });

  it('a torn-off tape is a standard eight-hole ASCII tape that any Model 33 can read into any host', () => {
    const a = setup();
    a.tty.setMode('local');
    a.tty.setPunch(true);
    a.tty.hereIs();
    a.sim.runFor(sec(3));
    a.op.type('LOAD ME\n');
    a.sim.runFor(sec(5));
    a.tty.hereIs();
    a.sim.runFor(sec(3));
    const tape = a.tty.tearOffTape()!;
    expect(tape.dataCodes()).toEqual([...'LOAD ME\r\n'].map((c) => withAsciiParity(c.charCodeAt(0), 'even')));
    const rack = new TapeRack(null);
    const stored = rack.put(tape, 'a7');
    // another Bench, another machine, another host
    const b = setup({}, false);
    const loaded = rack.take(stored.id)!;
    expect(loaded.codes()).toEqual(tape.codes());
    b.tty.loadReader(loaded);
    b.tty.setReaderLever('start');
    b.sim.runFor(sec(10));
    expect(b.host.text).toBe('LOAD ME\n');
  });
});

describe('the port', () => {
  it('the README’s example: a host that is one line long', () => {
    const sim = new Sim();
    const tty = new Model33(sim, { set: 'KSR' });
    const port = tty.port;
    port.received.on(({ code }) => port.send(code));
    tty.keyboard.press('H', true);
    sim.runFor(sec(1));
    expect(tty.printedChars()).toBe('H');
    expect(port.idle).toBe(true);
    expect(port.terminalOnLine).toBe(true);
  });

  it('BREAK holds the line open: the host sees a framing error', () => {
    const { sim, tty, host } = setup({}, false);
    const errs: PortChar[] = [];
    host.received.on((c) => c.framingError && errs.push(c));
    tty.breakKey(true);
    sim.runFor(ms(300));
    tty.breakKey(false);
    sim.runFor(ms(300));
    expect(errs.length).toBe(1);
    expect(errs[0].code).toBe(0);
  });

  it('REPT held with a key sends it again every cycle', () => {
    const { sim, tty, host } = setup({}, false);
    tty.keyboard.press('X', true);
    tty.repeatKey(true);
    sim.runFor(ms(1000));
    tty.repeatKey(false);
    tty.keyboard.press('X', false);
    sim.runFor(ms(300));
    expect(host.text).toMatch(/^X{10,11}$/);
  });

  it('REPT and BREAK are keys of the keyboard part: pressing them works the machine, and nothing locks them', () => {
    const { sim, tty, host } = setup({}, false);
    const errs: PortChar[] = [];
    host.received.on((c) => c.framingError && errs.push(c));
    // a character going out locks the character keys, but not BREAK
    tty.keyboard.press('Q', true);
    expect(tty.keyboard.press('break', true)).toBe(true);
    expect(tty.breakDown).toBe(true);
    sim.runFor(ms(300));
    tty.keyboard.press('break', false);
    tty.keyboard.press('Q', false);
    expect(tty.breakDown).toBe(false);
    sim.runFor(ms(300));
    expect(errs.length).toBeGreaterThan(0);
    // the old calls press the same keys
    tty.repeatKey(true);
    expect(tty.keyboard.isDown('rept')).toBe(true);
    expect(tty.repeatDown).toBe(true);
    tty.repeatKey(false);
    expect(tty.keyboard.isDown('rept')).toBe(false);
    // REPT held on the keyboard with X
    const before = host.text.length;
    tty.keyboard.press('X', true);
    tty.keyboard.press('rept', true);
    sim.runFor(ms(1000));
    tty.keyboard.press('rept', false);
    tty.keyboard.press('X', false);
    sim.runFor(ms(300));
    expect(host.text.slice(before)).toMatch(/^X{10,11}$/);
  });

  it('the keyboard is the one for the set’s code: 1963 ALT MODE, ↑ and ←; 1967 ESC', () => {
    const { tty } = setup();
    expect(tty.keyboard.key('esc')!.label).toBe('ALT MODE');
    expect(tty.keyboard.key('N')!.sub).toBe('↑');
    const later = setup({ ascii: 1967 });
    expect(later.tty.keyboard.key('esc')!.label).toBe('ESC');
    expect(later.tty.codeFor(later.tty.keyboard.key('esc')!, [])).toBe(0x1b);
  });

  it('SHIFT inverts the fifth unit and CTRL clears the seventh (bit-paired)', () => {
    const { tty } = setup();
    const k = (id: string) => tty.keyboard.key(id)!;
    expect(tty.codeFor(k('1'), ['shift'])).toBe(0x21); // !
    expect(tty.codeFor(k('N'), ['shift'])).toBe(0x5e); // ↑
    expect(tty.codeFor(k('G'), ['ctrl'])).toBe(0x07); // BELL
    expect(tty.codeFor(k('P'), ['ctrl', 'shift'])).toBe(0x00); // NUL
    expect(tty.codeFor(k('1'), ['ctrl'])).toBe(null); // blocked
    expect(tty.codeFor(k('esc'), [])).toBe(0x7d); // ALT MODE on a 1963 set
  });

  it('records both loops and the selector on the Wire lens', () => {
    const { sim, tty, op } = setup();
    const wire = new WireRecorder(sim);
    traceModel33(wire, tty);
    op.type('OK');
    sim.runFor(sec(2));
    expect(wire.tracks.length).toBe(3);
    expect(wire.tracks[0].marks.some((m) => m.text === 'O' && m.layer === 1)).toBe(true);
    expect(wire.tracks[1].marks.some((m) => m.text === 'K' && m.layer === 1)).toBe(true);
    expect(wire.byteLogs[0].events.map((e) => e.dir)).toEqual(['tx', 'rx', 'tx', 'rx']);
  });
});
