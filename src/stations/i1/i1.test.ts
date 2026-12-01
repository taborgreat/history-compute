/**
 * I1's Done-when list, headless:
 *  - a program draws a box and moves the cursor using only escape sequences
 *  - the same session works on a Unix host instead of a Model 33 (a host on
 *    the shared TerminalPort; G5 itself comes later)
 * plus the message, the editor, auto-carry from mid-message, and the mission.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { Model33, TerminalLine, Typist } from '../../systems/terminal';
import { GlassTerminal, GlassTypist, glassFormat, seqText, type GlassAct } from '../../systems/terminal/glass';
import { BoxProgram, boxPlace } from './box';
import { ScreenEditor, wrapText } from './editor';
import { BenchHost } from './host';
import station from './index';
import { FIX_DRAFT, FIX_MESSAGE } from './missions';

describe('Done when: a program draws a box and moves the cursor using only escape sequences', () => {
  it('on the VT100: `box` at the shell draws it with the line-drawing set, and every move is a CUP', () => {
    const b = mountHeadless(station, { version: 'v3' });
    const { term, typist } = b.model;
    const acts: GlassAct[] = [];
    term.acted.on((a) => acts.push(a));
    typist.type('box\n');
    b.sim.runFor(sec(3));
    const box = b.model.lastBox!;
    expect(box).toBeInstanceOf(BoxProgram);
    const p = box.place!;
    // the box is on the screen where the program put it: corners, edges, sides
    const s = term.screen;
    expect(s.rowText(p.top)).toBe(' '.repeat(p.left) + '┌' + '─'.repeat(p.width - 2) + '┐');
    for (let r = 1; r < p.height - 1; r++) {
      const row = s.rowText(p.top + r);
      expect(row[p.left]).toBe('│');
      expect(row[p.left + p.width - 1]).toBe('│');
    }
    expect(s.rowText(p.top + p.height - 1)).toBe(' '.repeat(p.left) + '└' + '─'.repeat(p.width - 2) + '┘');
    expect(s.find('drawn with escape sequences')).not.toBeNull();
    // only escape sequences moved the cursor: no CR, LF, BS or TAB in what the program sent
    expect(box.sent).not.toMatch(/[\r\n\b\t]/);
    // it cleared the screen, chose the special graphics set, and moved the cursor with CUP, into the box and then below it
    const seqs = acts.filter((a) => a.kind === 'sequence');
    expect(seqs.some((a) => a.name === 'ED')).toBe(true);
    expect(seqs.some((a) => a.name === 'SCS')).toBe(true);
    const cups = seqs.filter((a) => a.name === 'CUP');
    expect(cups.length).toBeGreaterThanOrEqual(2 * (p.height - 2) + 3);
    expect(cups.some((a) => a.row === box.inside!.row && a.col === box.inside!.col)).toBe(true);
    const lastCup = cups[cups.length - 1];
    expect([lastCup.row, lastCup.col]).toEqual([box.after!.row, box.after!.col]);
    // and the shell's prompt came back there
    expect(s.rowText(box.after!.row)).toBe('$');
    b.dispose();
  });

  it('on the VT52: the same program with ESC Y moves and + - | sides', () => {
    const b = mountHeadless(station, { version: 'v2' });
    b.model.typist.type('box\n');
    b.sim.runFor(sec(3));
    const p = b.model.lastBox!.place!;
    expect(b.model.term.screen.rowText(p.top)).toBe(' '.repeat(p.left) + '+' + '-'.repeat(p.width - 2) + '+');
    expect(b.model.lastBox!.sent).toContain('\x1bY');
    expect(b.model.lastBox!.sent).not.toMatch(/[\r\n\b\t]/);
    b.dispose();
  });

  it('on the VT05, which has no escape sequences, the box can only be printed line by line', () => {
    const b = mountHeadless(station, { version: 'v1' });
    b.model.typist.type('box\n');
    b.sim.runFor(sec(6));
    expect(b.model.lastBox!.sent).toContain('\n');
    expect(b.model.lastBox!.sent).not.toContain('\x1b');
    expect(b.model.term.screen.find('+----')).not.toBeNull();
    expect(b.model.term.lost).toBe(0); // the host sent the fills the VT05 needs at 2400 baud
    b.dispose();
  });
});

describe('Done when: the same session works on a Unix host instead of a Model 33', () => {
  /** The same Unix-style session (the shell, who, echo, tty) from a Model 33 and from a VT100 on one host. */
  it('a Model 33 and a VT100 on one host: the same commands give the same answers, at 10 and at 960 characters a second', () => {
    const sim = new Sim({ seed: 3 });
    sim.clockStart = 10;
    const host = new BenchHost(sim, 'the host');
    const tty = new Model33(sim, { set: 'KSR', ascii: 1967, name: 'tty0' });
    const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty1') });
    // both attach to the host the same way: through their TerminalPort
    const l33 = host.attach(tty.port, { tty: 'tty0', user: 'ken', term: 'tty33', baud: 110 });
    const l100 = host.attach(vt.port, { tty: 'tty1', user: 'dmr', term: 'vt100', baud: 9600 });
    const op33 = new Typist(sim, tty, { cps: 5 });
    const op100 = new GlassTypist(sim, vt, { cps: 5 });
    const session = ['who', 'echo hello from the terminal room', 'tty'];
    // the Model 33 types capitals (the host's LCASE mode reads them as small letters), each line ended with RETURN
    op33.type(session.map((c) => c.toUpperCase()).join('\r') + '\r');
    op100.type(session.join('\n') + '\n');
    sim.runFor(sec(60));
    expect(l33.lastCommand).toBe('tty');
    expect(l100.lastCommand).toBe('tty');
    const paper = tty.paperText();
    const screen = vt.text();
    // the same answers, the Model 33's in capitals
    for (const want of ['ken      tty0     tty33  10:00', 'dmr      tty1     vt100  10:00', 'hello from the terminal room', '/dev/tty']) {
      expect(screen).toContain(want);
      expect(paper).toContain(want.toUpperCase());
    }
    expect(screen).toContain('/dev/tty1');
    expect(paper).toContain('/DEV/TTY0');
    // the VT100 shows it at 9600 baud: its whole session reached the screen long before the Model 33's
    expect(vt.port.charUs).toBeLessThan(tty.port.charUs / 80);
  });

  it('the VT100 takes the Model 33’s place on the same line discipline: echo, erase, kill and RETURN behave the same', () => {
    const sim = new Sim();
    const host = new BenchHost(sim);
    const vt = new GlassTerminal(sim, { kind: 'vt100' });
    const line = host.attach(vt.port, { tty: 'tty0', user: 'you', term: 'vt100', baud: 9600 });
    const op = new GlassTypist(sim, vt, { cps: 10 });
    op.type('echo helo\x7flo\n');
    sim.runFor(sec(5));
    expect(line.lastCommand).toBe('echo hello');
    expect(vt.screen.rowText(1)).toBe('hello');
  });
});

describe('the editor', () => {
  it('word-wraps the text into display lines', () => {
    const lines = wrapText('aaaa bbbb cccc dddd', 10);
    expect(lines.map((l) => 'aaaa bbbb cccc dddd'.slice(l.start, l.end))).toEqual(['aaaa bbbb ', 'cccc dddd']);
    expect(wrapText('', 10)).toEqual([{ start: 0, end: 0 }]);
    expect(wrapText('ab\n', 10).length).toBe(2);
  });

  it('fixing a word in the middle sends only the changed part of the line, by escape sequences', () => {
    const b = mountHeadless(station, { version: 'v3', message: FIX_MESSAGE });
    const ed = b.model.openDraft(FIX_DRAFT) as ScreenEditor;
    b.sim.runFor(sec(1));
    expect(b.model.term.screen.rowText(1)).toBe(FIX_DRAFT);
    // the cursor is at the end: back to just after "lib"
    const back = FIX_DRAFT.length - FIX_DRAFT.indexOf('ary at');
    b.model.typist.keys(Array.from({ length: back }, () => 'left'));
    b.sim.runFor(sec(back / 4 + 1));
    expect(b.model.term.col).toBe(FIX_DRAFT.indexOf('ary at'));
    const before = ed.counts.bytesOut;
    b.model.typist.type('r');
    b.sim.runFor(sec(1));
    expect(ed.text).toBe(FIX_MESSAGE);
    expect(b.model.term.screen.rowText(1)).toBe(FIX_MESSAGE);
    // the arrow keys went as ESC O D (the editor turned on cursor-key mode), and the redraw was short
    expect(b.model.term.cursorKeys).toBe(true);
    // one letter put in: the rest of that line rewritten from the change on, the status line's column, the cursor
    expect(ed.counts.bytesOut - before).toBeLessThan(FIX_MESSAGE.length - FIX_DRAFT.indexOf('ary at') + 40);
    expect(b.message.sent).toBe(Array.from(FIX_MESSAGE).length);
    b.dispose();
  });

  it('on the VT05 there is no going back: the line editor can only rub out to the mistake and type the rest again', () => {
    const b = mountHeadless(station, { version: 'v1', message: FIX_MESSAGE });
    b.model.typist.type('edit\n');
    b.sim.runFor(sec(4));
    expect(b.model.editor()?.constructor.name).toBe('LineEditor');
    b.model.typist.type(FIX_DRAFT);
    b.sim.runFor(sec(30));
    // the VT05's cursor keys send its own codes: C↑ and C→ mean nothing to a line at a time,
    // and C← is BS, which the host's line discipline takes as a rub-out
    b.model.typist.keys(['up', 'right']);
    b.sim.runFor(sec(2));
    const ed = b.model.editor()!;
    expect(ed.text).toBe(FIX_DRAFT);
    b.model.typist.keys(['left']);
    b.model.typist.type('.');
    b.sim.runFor(sec(2));
    expect(ed.text).toBe(FIX_DRAFT);
    const rubs = FIX_DRAFT.length - FIX_DRAFT.indexOf('ary at');
    b.model.typist.keys(Array.from({ length: rubs }, () => 'delete'));
    b.model.typist.type(FIX_MESSAGE.slice(FIX_MESSAGE.indexOf('rary at')));
    b.sim.runFor(sec(60));
    expect(ed.text).toBe(FIX_MESSAGE);
    expect(ed.counts.typed).toBeGreaterThan(FIX_MESSAGE.length + 40);
    b.dispose();
  });
});

describe('the message', () => {
  for (const v of ['v1', 'v2', 'v3']) {
    it(`auto-carry on ${v}: typed in the editor, sent, and shown on your friend’s screen`, () => {
      const text = 'Arrived safely. Write back soon.';
      const b = mountHeadless(station, { version: v, message: text });
      b.model.adapter.carry!();
      b.sim.runUntilTrue(() => b.message.step === 'understand', { maxTime: sec(240) });
      const want = v === 'v1' ? text.toUpperCase() : text;
      expect(b.message.received.trim()).toBe(want);
      expect(b.message.sent).toBe(text.length);
      expect(b.model.friendTerm.text()).toContain(want);
      expect(b.message.trail.map((e) => e.step)).toEqual(expect.arrayContaining(['encode', 'send', 'carry', 'hold', 'route', 'deliver', 'decode', 'understand']));
      b.dispose();
    });
  }

  it('picks up mid-message: half sent elsewhere, the rest typed and delivered here', () => {
    const thread = new ThreadStore(null);
    thread.write('Meet me at noon by the clock.');
    const m = thread.current!;
    thread.courier('a7', null).advance(11);
    m.received = 'MEET ME AT ';
    const b = mountHeadless(station, { version: 'v3', thread });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.step === 'understand', { maxTime: sec(240) });
    expect(b.message.sent).toBe(m.text.length);
    expect(b.message.received).toBe('MEET ME AT noon by the clock.');
    b.dispose();
  });

  it('encode and decode use ASCII; the VT05 shows capitals', () => {
    const v3 = mountHeadless(station, { version: 'v3' }).model.adapter;
    expect(v3.decode(v3.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    const v1 = mountHeadless(station, { version: 'v1' }).model.adapter;
    expect(v1.decode(v1.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
  });

  it('the Paper lens has a row for each sequence, with the cursor after it', () => {
    const b = mountHeadless(station, { version: 'v3' });
    b.model.host.line('you')!.writeRaw('\x1b[5;10Hhi');
    // after the greeting and the prompt ahead of it on the line
    b.sim.runFor(ms(300));
    const row = b.paper.rows.find((r) => r.cells.what === 'CUP');
    expect(row?.cells.got).toBe('ESC [ 5 ; 1 0 H');
    expect([row?.cells.line, row?.cells.col]).toEqual(['5', '10']);
    expect(b.paper.rows.some((r) => r.cells.got === 'hi')).toBe(true);
    expect(seqText([0x1b, 0x5b, 0x48])).toBe('ESC [ H');
    b.dispose();
  });
});

describe('the mission: fix a word in the middle without retyping', () => {
  it('done with a few arrow keys, one letter and PF1; the wall counts them', () => {
    const b = mountHeadless(station, { version: 'v3', mission: 'fix-a-word' });
    const run = b.mission('fix-a-word');
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.complete).toBe(false);
    const back = FIX_DRAFT.length - FIX_DRAFT.indexOf('ary at');
    b.model.typist.keys(Array.from({ length: back }, () => 'left'));
    b.sim.runFor(sec(back / 4 + 2));
    b.model.typist.type('r');
    b.sim.runFor(sec(1));
    b.model.typist.keys(['pf1']);
    b.sim.runFor(sec(5));
    expect(b.message.received.trim()).toBe(FIX_MESSAGE);
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: b.model });
    expect(wall).toMatch(/\d+ cursor keys and 1 letter/);
    expect(wall).toContain('Text only, one font');
    b.dispose();
  });

  it('retyping the rest does not pass the second goal', () => {
    const b = mountHeadless(station, { version: 'v3', mission: 'fix-a-word' });
    const run = b.mission('fix-a-word');
    b.sim.runFor(sec(1));
    const keep = FIX_DRAFT.indexOf('ary at');
    b.model.typist.keys(Array.from({ length: FIX_DRAFT.length - keep }, () => 'delete'));
    b.model.typist.type(FIX_MESSAGE.slice(keep));
    b.sim.runFor(sec(60));
    run.check();
    const [fixed, without] = run.state.goals;
    expect(fixed).toBe(true);
    expect(without).toBe(false);
    b.dispose();
  });
});

describe('the place of the box', () => {
  it('fits the screen of every terminal', () => {
    for (const [cols, rows] of [
      [72, 20],
      [80, 24],
    ]) {
      const p = boxPlace(cols, rows);
      expect(p.left + p.width).toBeLessThanOrEqual(cols);
      expect(p.top + p.height + 1).toBeLessThan(rows);
    }
  });
});
