/**
 * H7's Done-when list, headless:
 *  - a client's write on a socket arrives as the server's read, through a visible TCP handshake
 *  - logging in remotely gives a shell on the other machine
 * and the message carried through the real programs, the C programs, the
 * echo server, and the mission.
 */
import { describe, expect, it } from 'vitest';
import { minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { H7Model, Host } from './model';

type B = ReturnType<typeof mountHeadless<H7Model>>;

const screen = (h: Host) => h.vt.screen.text();
const lastLine = (h: Host) =>
  screen(h)
    .split('\n')
    .map((r) => r.trimEnd())
    .filter(Boolean)
    .pop() ?? '';

/** Wait for the shell's prompt (or a program waiting for a line), then type a line. */
function typeLine(b: B, h: Host, text: string) {
  const tty = h.unix.tty(0);
  b.sim.runUntilTrue(() => tty.wantsLine && !h.desk.busy, { within: minutes(2) });
  h.typist.type(`${text}\r`);
  b.sim.runUntilTrue(() => !h.typist.busy, { within: minutes(1) });
}

/** Over rlogin the local line always wants input: wait for the far prompt on the screen. */
function typeAtPrompt(b: B, h: Host, prompt: string, text: string) {
  b.sim.runUntilTrue(() => lastLine(h).endsWith(prompt) && !h.typist.busy, { within: minutes(1) });
  h.typist.type(`${text}\r`);
  b.sim.runUntilTrue(() => !h.typist.busy, { within: minutes(1) });
}

/** The bench at rest: both people logged in, recv waiting on birch. */
function ready(b: B) {
  b.sim.runUntilTrue(() => !b.model.alder.desk.busy && !b.model.birch.desk.busy && /recv: waiting on port 2000/.test(screen(b.model.birch)), { within: minutes(2) });
}

describe('H7 · sockets: done when', () => {
  it('a client’s write on a socket arrives as the server’s read, through a visible TCP handshake', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    ready(b);
    typeLine(b, b.model.alder, 'cc send.c -o send');
    typeLine(b, b.model.alder, 'send birch');
    typeLine(b, b.model.alder, 'hello from alder');
    b.sim.runFor(sec(2));
    // the client wrote, the server read the same bytes
    const writes = b.model.calls.filter((e) => e.host === 'alder' && e.call === 'write' && e.prog === 'send');
    const reads = b.model.calls.filter((e) => e.host === 'birch' && e.call === 'read' && e.prog === 'recv' && e.data);
    expect(writes.map((e) => e.data).join('')).toBe('hello from alder\n');
    expect(reads.map((e) => e.data).join('')).toBe('hello from alder\n');
    expect(screen(b.model.birch)).toContain('hello from alder');
    // the handshake, segment by segment, on the Wire lens (each hop drawn on the sequence track)
    const seq = b.wire.sequences.find((s) => s.def.id === 'segments')!;
    const labels = seq.msgs.map((m) => m.label);
    const syn = labels.findIndex((l) => /SYN seq=/.test(l) && !/ACK/.test(l));
    const synAck = labels.findIndex((l, i) => i > syn && /SYN/.test(l) && /ACK/.test(l));
    expect(syn).toBeGreaterThanOrEqual(0);
    expect(synAck).toBeGreaterThan(syn);
    expect(seq.msgs[syn].from).toContain('alder');
    expect(seq.msgs[synAck].from).toContain('birch');
    // the data went after the handshake, numbered from the next byte after the SYN
    expect(labels.slice(synAck).some((l) => /len=17/.test(l))).toBe(true);
    // the Paper lens has the calls: socket, connect on alder; accept and read on birch
    const rows = b.paper.rows.map((r) => `${r.cells.host} ${r.cells.call}`);
    expect(rows.some((r) => r.startsWith('alder socket('))).toBe(true);
    expect(rows.some((r) => r.startsWith('alder connect('))).toBe(true);
    expect(rows.some((r) => r.startsWith('birch accept('))).toBe(true);
    expect(b.model.connected).toBe(true);
    b.dispose();
  });

  it('logging in remotely gives a shell on the other machine (rlogin, rlogind, a pseudo-terminal)', () => {
    const b = mountHeadless(station);
    ready(b);
    const alder = b.model.alder;
    typeLine(b, alder, 'rlogin birch');
    typeAtPrompt(b, alder, 'birch$', 'hostname');
    typeAtPrompt(b, alder, 'birch$', 'who');
    b.sim.runUntilTrue(() => lastLine(alder).endsWith('birch$') && /you +ttyp0/.test(screen(alder)), { within: sec(30) });
    const s = screen(alder);
    expect(s).toMatch(/birch\$ hostname\s+birch\n/);
    expect(s).toMatch(/friend +tty00/);
    expect(s).toMatch(/you +ttyp0/);
    expect(b.model.remoteShell).toBe(true);
    // the shell runs on birch, on its pseudo-terminal, as you
    const sh = b.model.birch.unix.kernel.live.find((p) => p.tty?.name === 'ttyp0' && /sh$/.test(p.name));
    expect(sh?.uid).toBe(100);
    expect(b.model.stats().rlogins).toBe(1);
    // ~. at the start of a line closes it, and alder's own shell is back
    alder.typist.type('~.');
    b.sim.runUntilTrue(() => /Connection closed\./.test(screen(alder)), { within: sec(30) });
    typeLine(b, alder, 'hostname');
    b.sim.runFor(sec(2));
    expect(screen(alder)).toMatch(/alder\$ hostname\s+alder/);
    b.dispose();
  });
});

describe('H7 · the machines', () => {
  it('the echo client in C: words to port 7 on birch come back', () => {
    const b = mountHeadless(station);
    ready(b);
    typeLine(b, b.model.alder, 'bounce birch hello over there');
    b.sim.runFor(sec(3));
    expect(screen(b.model.alder)).toMatch(/bounce birch hello over there\nhello over there\n/);
    b.dispose();
  });

  it('netstat on birch: the listening servers and recv', () => {
    const b = mountHeadless(station);
    ready(b);
    typeLine(b, b.model.alder, 'netstat');
    b.sim.runFor(sec(2));
    // alder runs the same servers (recv is only on birch)
    expect(screen(b.model.alder)).toMatch(/\*\.login +\*\.\* +LISTEN/);
    const rows = b.model.birch.inet.netstat().map((r) => `${r.local} ${r.state}`);
    expect(rows).toContain('*.2000 LISTEN');
    expect(rows).toContain('*.513 LISTEN');
    expect(rows).toContain('*.7 LISTEN');
    b.dispose();
  });
});

describe('H7 · the message', () => {
  it('auto-carry types the message into send; recv reads it; your friend sees it', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'understand'), { within: minutes(5) });
    expect(b.message.sent).toBe(16);
    expect(b.message.received).toBe('Meet me at noon.');
    expect(screen(b.model.birch)).toContain('Meet me at noon.');
    const steps = new Set(b.message.trail.filter((t) => t.station === 'h7').map((t) => t.step));
    for (const s of ['write', 'encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps.has(s as never), s).toBe(true);
    b.dispose();
  });

  it('auto-carry picks up mid-message, and sends only what it is asked to', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { thread });
    a.model.adapter.carry!({ maxChars: 5 });
    a.sim.runUntilTrue(() => a.message.sent >= 5 && a.message.received.length >= 5, { within: minutes(5) });
    expect(a.message.sent).toBe(5);
    expect(a.message.received).toBe('WHAT ');
    a.dispose();
    const b = mountHeadless(station, { thread });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length >= 21, { within: minutes(5) });
    expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
    b.dispose();
  });

  it('the mission: sent by your own typing, read on birch, seen by your friend; the wall counts the ports', () => {
    const b = mountHeadless(station, { mission: 'socket-message', message: 'Lunch?' });
    const run = b.mission('socket-message');
    ready(b);
    typeLine(b, b.model.alder, 'cc send.c -o send');
    typeLine(b, b.model.alder, 'send birch');
    typeLine(b, b.model.alder, 'Lunch?');
    b.model.alder.typist.type('\u0004');
    b.sim.runFor(sec(5));
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: b.model });
    expect(wall).toMatch(/listening on 3 ports/);
    b.dispose();
  });
});
