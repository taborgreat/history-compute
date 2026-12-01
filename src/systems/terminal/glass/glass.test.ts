/**
 * The glass terminals, headless: the VT100's ANSI sequences, the VT52's
 * codes, the VT05's codes and its fill characters, the silo and XON/XOFF,
 * the keys, and the same TerminalPort a Model 33 offers its host.
 */
import { describe, expect, it } from 'vitest';
import { charTime } from '../../../core/serial';
import { Sim } from '../../../core/sim';
import { ms, sec } from '../../../core/time';
import { WireRecorder } from '../../../core/wire';
import { EchoHost } from '../hosts';
import { TerminalLine } from '../line';
import { ATTR, GlassTerminal, GlassTypist, glassFormat, termCaps, traceGlass, vt05Codes, vt05Fills, type GlassKind } from './index';

function rig(kind: GlassKind = 'vt100', setup = {}) {
  const sim = new Sim({ seed: 1 });
  const vt = new GlassTerminal(sim, { kind, setup });
  const send = (s: string) => {
    vt.port.send(s);
    sim.runFor(charTime(vt.line.format) * (s.length + 2) + ms(1));
  };
  return { sim, vt, send };
}

describe('the line', () => {
  it('runs at 9600 baud, 10 units a character: about 1 ms each (the VT05 at 2400)', () => {
    const { vt } = rig('vt100');
    expect(vt.baud).toBe(9600);
    expect(charTime(vt.line.format)).toBeCloseTo(1041.67, 1);
    const old = rig('vt05').vt;
    expect(old.baud).toBe(2400);
    expect(old.columns).toBe(72);
    expect(old.rows).toBe(20);
  });

  it('a host attaches to the same TerminalPort as a Model 33: A7’s echo host works unchanged', () => {
    const { sim, vt } = rig('vt100');
    const host = new EchoHost(sim, vt.port, { echo: true, ascii: 1967 });
    const op = new GlassTypist(sim, vt, { cps: 20 });
    op.type('Hello, world');
    sim.runFor(sec(2));
    expect(host.text).toBe('Hello, world');
    expect(vt.screen.rowText(0)).toBe('Hello, world');
  });
});

describe('VT100: the ANSI sequences', () => {
  it('CUP moves the cursor; characters go where it is', () => {
    const { vt, send } = rig();
    send('\x1b[5;10Hhello');
    expect(vt.screen.rowText(4)).toBe('         hello');
    expect([vt.row, vt.col]).toEqual([4, 14]);
    send('\x1b[H');
    expect([vt.row, vt.col]).toEqual([0, 0]);
    send('\x1b[;H\x1b[0;0f');
    expect([vt.row, vt.col]).toEqual([0, 0]);
  });

  it('ESC [ 2 J clears the screen without moving the cursor; ED 0 and 1 erase part of it', () => {
    const { vt, send } = rig();
    send('\x1b[3;1Hline three\x1b[4;1Hline four\x1b[3;5H');
    send('\x1b[J');
    expect(vt.screen.rowText(2)).toBe('line');
    expect(vt.screen.rowText(3)).toBe('');
    send('\x1b[1;1Htop\x1b[3;1Hline three\x1b[3;5H\x1b[1J');
    expect(vt.screen.rowText(0)).toBe('');
    expect(vt.screen.rowText(2)).toBe('     three');
    send('\x1b[2J');
    expect(vt.screen.text().trim()).toBe('');
    expect([vt.row, vt.col]).toEqual([2, 4]);
  });

  it('EL erases to the end of the line, from its start, or all of it', () => {
    const { vt, send } = rig();
    send('\x1b[1;1Habcdefgh\x1b[1;4H\x1b[K');
    expect(vt.screen.rowText(0)).toBe('abc');
    send('\x1b[1;1Habcdefgh\x1b[1;4H\x1b[1K');
    expect(vt.screen.rowText(0)).toBe('    efgh');
    send('\x1b[2K');
    expect(vt.screen.rowText(0)).toBe('');
  });

  it('CUU CUD CUF CUB move and stop at the edges', () => {
    const { vt, send } = rig();
    send('\x1b[10;10H\x1b[3A');
    expect([vt.row, vt.col]).toEqual([6, 9]);
    send('\x1b[B');
    expect(vt.row).toBe(7);
    send('\x1b[5C\x1b[2D');
    expect(vt.col).toBe(12);
    send('\x1b[99A\x1b[99D');
    expect([vt.row, vt.col]).toEqual([0, 0]);
    send('\x1b[99B\x1b[99C');
    expect([vt.row, vt.col]).toEqual([23, 79]);
  });

  it('SGR sets bold, underline, blink and reverse on the characters that follow; 0 clears them', () => {
    const { vt, send } = rig();
    send('\x1b[1;4mA\x1b[0;7mB\x1b[5mC\x1b[mD');
    expect(vt.screen.attr(0, 0)).toBe(ATTR.bold | ATTR.underline);
    expect(vt.screen.attr(0, 1)).toBe(ATTR.reverse);
    expect(vt.screen.attr(0, 2)).toBe(ATTR.reverse | ATTR.blink);
    expect(vt.screen.attr(0, 3)).toBe(0);
  });

  it('wraparound: the 81st character goes to the next line (the last-column flag)', () => {
    const { vt, send } = rig();
    send('x'.repeat(80));
    expect([vt.row, vt.col, vt.wrapPending]).toEqual([0, 79, true]);
    send('y');
    expect(vt.screen.rowText(1)).toBe('y');
    const off = rig('vt100', { wraparound: false });
    off.send('x'.repeat(80) + 'y');
    expect(off.vt.screen.rowText(0)).toBe('x'.repeat(79) + 'y');
    expect(off.vt.screen.rowText(1)).toBe('');
  });

  it('LF at the bottom scrolls the screen; a scrolling region scrolls only its lines (DECSTBM, IND, RI)', () => {
    const { vt, send } = rig();
    send('\x1b[1;1Hfixed top\x1b[24;1Hfixed bottom');
    send('\x1b[2;23r');
    expect([vt.top, vt.bottom, vt.row, vt.col]).toEqual([1, 22, 0, 0]);
    send('\x1b[2;1Hfirst\x1b[23;1Hlast\n');
    expect(vt.screen.rowText(0)).toBe('fixed top');
    expect(vt.screen.rowText(23)).toBe('fixed bottom');
    expect(vt.screen.rowText(1)).toBe('');
    expect(vt.screen.rowText(21)).toBe('last');
    send('\x1b[2;1H\x1bM');
    expect(vt.screen.rowText(2)).toBe('');
    expect(vt.screen.rowText(22)).toBe('last');
  });

  it('special graphics: ESC ( 0 turns l q k x m j into the box pieces from the character ROM', () => {
    const { vt, send } = rig();
    send('\x1b(0lqqk\x1b[2;1Hx  x\x1b[3;1Hmqqj\x1b(B ok');
    expect(vt.screen.rowText(0)).toBe('┌──┐');
    expect(vt.screen.rowText(1)).toBe('│  │');
    expect(vt.screen.rowText(2)).toBe('└──┘ ok');
    expect(vt.screen.code(0, 0)).toBe(0x0d);
  });

  it('double-width and double-height lines hold 40 characters', () => {
    const { vt, send } = rig();
    send('\x1b[1;1H\x1b#3Big\x1b[2;1H\x1b#4Big\x1b[3;1H\x1b#6' + 'w'.repeat(45));
    expect(vt.screen.sizes.slice(0, 3)).toEqual(['double-top', 'double-bottom', 'double-width']);
    expect(vt.screen.rowText(2)).toBe('w'.repeat(40));
    send('\x1b[3;1H\x1b#5');
    expect(vt.screen.sizes[2]).toBe('normal');
  });

  it('DECSC and DECRC save and restore the cursor; DSR 6 reports where it is', () => {
    const { sim, vt, send } = rig();
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    send('\x1b[7;12H\x1b7\x1b[H\x1b8');
    expect([vt.row, vt.col]).toEqual([6, 11]);
    send('\x1b[6n');
    sim.runFor(ms(20));
    expect(String.fromCharCode(...got)).toBe('\x1b[7;12R');
  });

  it('DA: a VT100 with the Advanced Video Option answers ESC [ ? 1 ; 2 c', () => {
    const { sim, vt, send } = rig();
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    send('\x1b[c');
    sim.runFor(ms(20));
    expect(String.fromCharCode(...got)).toBe('\x1b[?1;2c');
  });

  it('a control character inside a sequence acts at once and the sequence goes on; CAN abandons it', () => {
    const { vt, send } = rig();
    send('\x1b[5\r;10H');
    expect([vt.row, vt.col]).toEqual([4, 9]);
    send('\x1b[1;1H\x1b[5\x18');
    expect(vt.screen.code(0, 0)).toBe(0x02); // the checkerboard error character
  });

  it('RM ?2 puts it in VT52 mode, and ESC < brings it back', () => {
    const { vt, send } = rig();
    send('\x1b[?2l');
    expect(vt.setup.ansi).toBe(false);
    send('\x1bY%*hi');
    expect(vt.screen.rowText(5)).toBe('          hi');
    send('\x1b<\x1b[1;1HA');
    expect(vt.setup.ansi).toBe(true);
    expect(vt.screen.rowText(0)).toBe('A');
  });
});

describe('VT52: ESC and a letter', () => {
  it('ESC Y line column moves the cursor (each plus 32); ESC J and ESC K erase', () => {
    const { vt, send } = rig('vt52');
    const tc = termCaps('vt52');
    send(tc.cup!(3, 7) + 'here' + tc.cup!(3, 9) + tc.el!);
    expect(vt.screen.rowText(3)).toBe('       he');
    send('\x1bH');
    expect([vt.row, vt.col]).toEqual([0, 0]);
    send('\x1bJ');
    expect(vt.screen.text().trim()).toBe('');
  });

  it('no automatic wrap: the 81st character replaces the 80th', () => {
    const { vt, send } = rig('vt52');
    send('a'.repeat(80) + 'Z');
    expect(vt.screen.rowText(0)).toBe('a'.repeat(79) + 'Z');
    expect(vt.screen.rowText(1)).toBe('');
  });

  it('it ignores ANSI sequences it does not know: the bytes after ESC [ print as text', () => {
    const { vt, send } = rig('vt52');
    send('\x1b[5;10H');
    expect(vt.screen.rowText(0)).toBe('5;10H');
  });

  it('ESC Z: identifies itself as a VT52 (ESC / K)', () => {
    const { sim, vt, send } = rig('vt52');
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    send('\x1bZ');
    sim.runFor(ms(20));
    expect(String.fromCharCode(...got)).toBe('\x1b/K');
  });
});

describe('VT05: capitals, its own control codes, and fill characters', () => {
  it('shows small letters as capitals', () => {
    const { vt, send } = rig('vt05');
    send('Hello');
    expect(vt.screen.rowText(0)).toBe('HELLO');
  });

  it('has no escape sequences: ESC is ignored and the rest prints', () => {
    const { vt, send } = rig('vt05');
    send('\x1b[5;10H');
    expect(vt.screen.rowText(0)).toBe('[5;10H');
  });

  it('CTRL-N line column moves the cursor, with the fills it needs at 2400 baud', () => {
    const { vt, send } = rig('vt05');
    expect(vt05Fills(2400)).toBe(4);
    send(vt05Codes.cad(8, 34, 4) + 'X');
    expect([vt.row, vt.col]).toEqual([8, 35]);
    expect(vt.screen.rowText(8)).toBe(' '.repeat(34) + 'X');
  });

  it('without fill characters, what follows a line feed at 2400 baud is lost', () => {
    const { vt, send } = rig('vt05');
    send('A\r\nBCDEF');
    expect(vt.lost).toBeGreaterThan(0);
    expect(vt.screen.rowText(1)).not.toBe('BCDEF');
    const ok = rig('vt05');
    ok.send('A\r\n\0\0\0\0BCDEF');
    expect(ok.vt.lost).toBe(0);
    expect(ok.vt.screen.rowText(1)).toBe('BCDEF');
    // at 300 baud a character takes 33 ms: no fills are needed
    const sim = new Sim();
    const slow = new GlassTerminal(sim, { kind: 'vt05', baud: 300 });
    slow.port.send('A\r\nBC');
    sim.runFor(sec(1));
    expect(slow.lost).toBe(0);
    expect(slow.screen.rowText(1)).toBe('BC');
  });
});

describe('the silo and XON/XOFF', () => {
  it('with smooth scroll the VT100 falls behind at 9600 baud, sends XOFF at 32 waiting, XON at 16', () => {
    const sim = new Sim();
    const vt = new GlassTerminal(sim, { kind: 'vt100', setup: { smoothScroll: true } });
    const fromTerm: number[] = [];
    let held = false;
    let pending = '';
    vt.port.received.on((c) => {
      fromTerm.push(c.code);
      if (c.code === 0x13) held = true;
      if (c.code === 0x11) {
        held = false;
        flush();
      }
    });
    // a host that honours XOFF: it stops feeding its output when held
    const flush = () => {
      while (pending && !held && vt.port.queued < 2) {
        vt.port.send(pending[0]);
        pending = pending.slice(1);
      }
    };
    vt.port.sentByte.on(() => flush());
    pending = Array.from({ length: 40 }, (_, i) => `line ${i}\r\n`).join('');
    flush();
    sim.runFor(sec(20));
    expect(fromTerm).toContain(0x13);
    expect(fromTerm).toContain(0x11);
    expect(vt.lost).toBe(0);
    expect(vt.screen.rowText(22)).toBe('line 39');
  });
});

describe('the keys', () => {
  it('arrows send ESC [ A … (ESC O A with DECCKM set; ESC A on a VT52; CTRL-Z on a VT05)', () => {
    const sent = (kind: GlassKind, pre = '') => {
      const { sim, vt, send } = rig(kind);
      if (pre) send(pre);
      const got: number[] = [];
      vt.port.received.on((c) => got.push(c.code));
      vt.press('up', true);
      vt.press('up', false);
      sim.runFor(ms(20));
      return String.fromCharCode(...got);
    };
    expect(sent('vt100')).toBe('\x1b[A');
    expect(sent('vt100', '\x1b[?1h')).toBe('\x1bOA');
    expect(sent('vt52')).toBe('\x1bA');
    expect(sent('vt05')).toBe('\x1a');
  });

  it('the typist types capitals with SHIFT and controls with CTRL; RETURN sends CR', () => {
    const { sim, vt } = rig();
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    new GlassTypist(sim, vt, { cps: 30 }).type('Hi!\n\x07');
    sim.runFor(sec(1));
    expect(got).toEqual([0x48, 0x69, 0x21, 0x0d, 0x07]);
  });

  it('XOFF from the host holds the keyboard (KBD LOCKED) until XON', () => {
    const { sim, vt, send } = rig();
    send('\x13');
    expect(vt.kbdLocked).toBe(true);
    const got: number[] = [];
    vt.port.received.on((c) => got.push(c.code));
    vt.press('A', true);
    sim.runFor(ms(20));
    expect(got).toEqual([]);
    send('\x11');
    sim.runFor(ms(20));
    expect(got).toEqual([0x61]);
  });
});

describe('several terminals on one host', () => {
  it('each terminal on its own line, at its own speed', () => {
    const sim = new Sim();
    const a = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty0') });
    const b = new GlassTerminal(sim, { kind: 'vt52', line: new TerminalLine(sim, glassFormat(4800), 'tty1') });
    a.port.send('to a');
    b.port.send('to b');
    sim.runFor(ms(50));
    expect(a.screen.rowText(0)).toBe('to a');
    expect(b.screen.rowText(0)).toBe('to b');
  });

  it('traces both directions and the sequences on the Wire lens', () => {
    const { sim, vt } = rig();
    const wire = new WireRecorder(sim);
    traceGlass(wire, vt, { host: 'the host' });
    vt.port.send('\x1b[5;10Hhi');
    vt.press('A', true);
    sim.runFor(ms(30));
    const screen = wire.tracks.find((t) => t.def.id.endsWith('screen'))!;
    expect(screen.marks.some((m) => m.layer === 2 && m.text.startsWith('CUP'))).toBe(true);
    expect(wire.byteLogs[0].events.length).toBeGreaterThan(5);
  });
});
