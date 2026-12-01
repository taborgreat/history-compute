/**
 * I5's Done-when list, headless:
 *  - a file on the server opens on the workstation, and the Wire lens shows the NFS request:
 *    the RPC call and its reply on UDP, decoded;
 * and the station's other promises: the Sun on the bench with a shell, an editor and the mail
 * tool open; the message carried by mail (SMTP to the server, read back over NFS on the other
 * Sun), from mid-message too; the mission, and its wall from the run.
 */
import { describe, expect, it } from 'vitest';
import { minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { MailWindow, TtyWindow } from '../../systems/windows';
import station from './index';
import type { I5Model } from './model';

type B = ReturnType<typeof mountHeadless<I5Model>>;

/** Run until both people have logged in and their windows are up. */
function morning(b: B) {
  b.sim.runUntilTrue(() => b.model.lab.sun1.sessionUser === 'you' && b.model.lab.sun2.sessionUser === 'friend' && b.model.lab.sun1.ws.tools.size >= 3 && b.model.lab.sun2.ws.tools.size >= 3, { within: sec(60) });
  b.sim.runUntilTrue(() => !b.model.lab.sun1.queue.busy && !b.model.lab.sun2.queue.busy, { within: sec(30) });
}

const shellOf = (b: B) => [...b.model.lab.sun1.ws.tools.values()].map((t) => t.content).find((c): c is TtyWindow => c instanceof TtyWindow && c.win.title.startsWith('shell'))!;

describe('I5 · Sun workstations', () => {
  it('on the bench: your Sun with a shell, an editor and the mail tool open, its screen the windows’ bits', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    morning(b);
    const sun = b.model.lab.sun1;
    const titles = sun.ws.desk.windows.map((w) => w.title);
    expect(titles).toEqual(expect.arrayContaining(['shell: you', 'editor: ed plan']));
    expect(titles.some((t) => t.startsWith('mailtool: you@sun1'))).toBe(true);
    expect(sun.screen.equals(sun.ws.desk.composed())).toBe(true);
    // ed has read your notes, from the server: it says how many bytes
    const editor = [...sun.ws.tools.values()].map((t) => t.content).find((c) => c instanceof TtyWindow && c.win.title.startsWith('editor')) as TtyWindow;
    b.sim.runUntilTrue(() => /\d+/.test(editor.term.text()), { within: sec(10) });
    expect(editor.term.text()).toMatch(/^\s*\d+/m);
    b.dispose();
  });

  it('DONE WHEN: a file on the server opens on the workstation, and the Wire lens shows the NFS request (the RPC call and reply on UDP, decoded)', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    morning(b);
    const sun = b.model.lab.sun1;
    const tty = shellOf(b);
    b.sim.runUntilTrue(() => tty.term.text().includes('$'), { within: sec(10) });
    // a person points at the shell window and types
    sun.pointTo(tty.win.rect.x + 200, tty.win.rect.y + 120);
    b.sim.runFor(ms(300));
    const t0 = b.sim.now;
    const done = sun.type('cat notes\r');
    b.sim.runUntilTrue(() => b.sim.now > done && tty.term.text().includes('- lunch Thursday?'), { within: sec(20) });
    // the file is the server's (only the server's disk has it)
    expect(b.model.lab.fs.unix.fs.readFile('/home/you/notes')).toContain('- lunch Thursday?');
    expect(sun.unix.fs.readFile('/home/you/notes')).toBe(null);
    expect(tty.term.text()).toContain('$ cat notes\nNotes\n- ask about the Eagle disk\n- lunch Thursday?\n$');
    // the Wire lens: the NFS calls and replies, decoded, between sun1 and fs
    const seq = b.wire.sequences.find((s) => s.def.id === 'rpc')!;
    const ours = seq.msgs.filter((m) => m.t0 >= t0);
    const calls = ours.filter((m) => m.from === 'sun1' && m.to === 'fs').map((m) => m.label);
    const replies = ours.filter((m) => m.from === 'fs' && m.to === 'sun1').map((m) => m.label);
    expect(calls.some((l) => /^CALL [0-9a-f]{8} NFS LOOKUP fh 1\.\d+ "notes"$/.test(l))).toBe(true);
    expect(calls.some((l) => /^CALL [0-9a-f]{8} NFS READ fh 1\.\d+ at 0, 8192 bytes$/.test(l))).toBe(true);
    const size = b.model.lab.fs.unix.fs.readFile('/home/you/notes')!.length;
    expect(replies.some((l) => new RegExp(`^REPLY [0-9a-f]{8} READ ⇠ NFS_OK ${size} bytes$`).test(l))).toBe(true);
    // every arrow is a datagram that crossed the cable: it arrives after it leaves
    for (const m of ours) expect(m.t1).toBeGreaterThan(m.t0);
    // the Paper lens has the call as a row
    const rows = b.paper.rows.map((r) => r.cells);
    expect(rows.some((r) => r.call.startsWith('READ') && r.reply.startsWith('NFS_OK'))).toBe(true);
    // and the ethernet carried UDP: the bytes of the file in the byte log
    const log = b.wire.byteLogs.find((l) => l.def.id === 'nfs-data')!;
    expect(String.fromCharCode(...log.events.map((e) => e.byte))).toContain('- lunch Thursday?');
    b.dispose();
  });

  it('the message: written in your mail tool, by SMTP to the server, read over NFS on your friend’s Sun', () => {
    const b = mountHeadless(station, { message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.step === 'understand' && b.message.received.length > 0, { within: minutes(3) });
    expect(b.message.sent).toBe('Meet me at noon.'.length);
    expect(b.message.received).toBe('Meet me at noon.');
    const steps = b.message.trail.filter((t) => t.station === 'i5').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'hold', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    // the friend's mailbox is on the server's disk; their mail tool on sun2 shows it
    expect(b.model.lab.fs.unix.fs.readFile('/usr/spool/mail/friend')).toContain('Meet me at noon.');
    const mw = [...b.model.lab.sun2.ws.tools.values()].map((t) => t.content).find((c): c is MailWindow => c instanceof MailWindow)!;
    expect(mw.view.letter).toContain('Meet me at noon.');
    // SMTP on the wire, and NFS reads from sun2
    const smtp = b.wire.sequences.find((s) => s.def.id === 'smtp')!;
    expect(smtp.msgs.some((m) => m.label.startsWith('RCPT TO:<friend>'))).toBe(true);
    expect(b.model.stats().callsFrom.sun2).toBeGreaterThan(0);
    b.dispose();
  });

  it('auto-carry picks up mid-message on a shared thread', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = mountHeadless(station, { thread });
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { within: minutes(2) });
    expect(first.message.sent).toBe(5);
    first.dispose();
    const second = mountHeadless(station, { thread });
    // five characters went from the first visit ('WHAT '): the second picks up at the 'H' of HATH
    expect(second.courier.peek()).toBe('WHAT HATH GOD WROUGHT'[5]);
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { within: minutes(3) });
    expect(second.message.sent).toBe(21);
    second.sim.runUntilTrue(() => second.message.received.length >= 16, { within: minutes(2) });
    expect(second.message.received).toContain('HATH GOD WROUGHT');
    second.dispose();
  });

  it('the adapter: ASCII both ways (a character with no ASCII code loses its accent)', () => {
    const b = mountHeadless(station, { message: 'x' });
    const a = b.model.adapter;
    expect(a.decode(a.encode('Lunch, Thursday?'))).toBe('Lunch, Thursday?');
    expect(a.does.understand).toBe('person');
    expect(a.does.deliver).toBe('machine');
    b.dispose();
  });

  it('the mission: your friend writes from sun2 and goes home; you log in there and read it; the wall names /etc/hosts', () => {
    const b = mountHeadless(station, { mission: 'read-elsewhere' });
    const run = b.mission('read-elsewhere');
    // your friend writes, sends, leaves the window system and logs out
    b.sim.runUntilTrue(() => b.model.stats().smtpLetters > 0 && !b.model.desks.sun2.person && /login: *$/.test(b.model.lab.sun2.consoleText().trimEnd() + ' '), { within: minutes(3) });
    expect(b.model.lab.sun2.sessionUser).toBe(null);
    // you sit down at sun2 and type your name at its login
    b.model.logIn('sun2', 'you');
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { within: minutes(2) });
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.wallHit).toBe(true);
    // your windows came from your ~/.suntools, read from the server by sun2
    expect(b.model.lab.sun2.ws.desk.windows.map((w) => w.title)).toEqual(expect.arrayContaining(['shell: you', 'editor: ed plan']));
    expect(b.message.received).toBe(b.message.text);
    const wall = run.wallText('');
    expect(wall).toContain('192.0.2.10 fs mailhost');
    expect(wall).toMatch(/sun2 made \d+ NFS calls/);
    b.dispose();
  });
});
