/**
 * 4.3BSD's own programs (the BSD package) and Berkeley Mail's reading:
 * getty's greeting, ls in columns and -l, sccs edit and delget (System
 * III's get -e words), uptime, and Mail's headers, & prompt and mbox.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, ms, sec } from '../../core/time';
import { TerminalLine } from '../terminal';
import { GlassTerminal, GlassTypist, glassFormat } from '../terminal/glass';
import { EDITIONS, newSFile, UnixSystem, writeSFile } from './index';
import { bsdPackage } from './bsd';
import { mailPackage } from './mail';

const PROFILE = 'PATH=:/usr/ucb:/bin:/usr/bin\nPROJECTDIR=/usr/proj\nexport PATH PROJECTDIR\n';
const NL = String.fromCharCode(10);

function bsd(prompt?: string) {
  const sim = new Sim({ seed: 9 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 14;
  const unix = new UnixSystem(sim, {
    hostname: 'labvax',
    edition: prompt ? { ...EDITIONS['4.3bsd'], login: { ...EDITIONS['4.3bsd'].login, prompt } } : '4.3bsd',
    users: [{ name: 'ann', uid: 20, files: { '.profile': PROFILE, 'a.c': 'main() { }\n', 'bb.c': 'x\n', 'ccc.h': 'y\n', notes: 'z\n' } }],
    lines: 1,
    packages: [bsdPackage(), mailPackage({ aliases: '', hosts: '127.0.0.1 localhost\n' })],
  });
  unix.fs.mkdir('/usr/proj/SCCS', { mode: 0o777 });
  unix.fs.writeFile('/usr/proj/SCCS/s.table.c', writeSFile(newSFile(['int n;', 'main() { }'], 'ann', '86/09/15 10:00:00')), { mode: 0o444, uid: 20 });
  const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty00') });
  unix.attach(0, vt.port);
  const typist = new GlassTypist(sim, vt, { cps: 20 });
  let out = '';
  vt.port.sentByte.on(({ byte }) => (out += String.fromCharCode(byte)));
  const line = (text: string) => {
    const t = unix.tty(0);
    sim.runUntilTrue(() => t.wantsLine && !typist.busy && vt.port.idle, { maxTime: sim.now + minutes(5) });
    typist.type(text + '\r');
    sim.runUntilTrue(() => !typist.busy, { maxTime: sim.now + minutes(1) });
    // the last key must reach the machine before it can be said to want the next line
    sim.runFor(ms(100));
    sim.runUntilTrue(() => t.wantsLine, { maxTime: sim.now + minutes(5) });
  };
  return { sim, unix, line, transcript: () => out.replace(/\r/g, '') };
}

describe('4.3BSD: what the lab’s users see', () => {
  it('getty names the machine and the line (gettytab’s %h and %t); DELETE erases', () => {
    const m = bsd(`${NL}${NL}4.3 BSD UNIX (%h) (%t)${NL}${NL}\rlogin: `);
    m.line('ann');
    expect(m.transcript().startsWith(`${NL}${NL}4.3 BSD UNIX (labvax) (tty00)${NL}${NL}login: ann${NL}`)).toBe(true);
    m.line('echo abd\x7fc');
    expect(m.transcript()).toContain(`${NL}abc${NL}`);
  });

  it('ls: columns to a terminal, sorted down them; -l with the owner in nine places and a total in kilobytes', () => {
    const m = bsd();
    m.line('ann');
    m.line('ls');
    m.line('ls -l');
    const t = m.transcript();
    expect(t).toContain('$ ls\na.c    bb.c   ccc.h  notes\n');
    expect(t).toMatch(/\$ ls -l\ntotal \d+\n-rw-r--r-- {2}1 ann {6} {6}11 Oct 14 14:\d\d a\.c\n/);
  });

  it('sccs edit: System III’s get says the new delta; sccs info; sccs delget asks for comments and gets the file back', () => {
    const m = bsd();
    m.line('ann');
    m.line('sccs edit table.c');
    m.line('sccs info');
    m.unix.fs.writeFile('/usr/ann/table.c', 'int n;\nmain() { n = 1; }\n', { uid: 20, mode: 0o644 });
    m.line('sccs delget table.c');
    m.line('one');
    m.sim.runFor(sec(10));
    const t = m.transcript();
    expect(t).toContain('$ sccs edit table.c\n1.1\nnew delta 1.2\n2 lines\n');
    expect(t).toMatch(/\$ sccs info\ntable\.c {5}: being edited: 1\.1 1\.2 ann 86\/10\/14 14:\d\d:\d\d\n/);
    expect(t).toMatch(/comments\? one\n(No id keywords \(cm7\)\n)?1\.2\n1 inserted\n1 deleted\n1 unchanged\n1\.2\n2 lines\n/);
    expect(m.unix.fs.find('/usr/ann/table.c')!.mode & 0o222).toBe(0);
  });

  it('uptime: the time, how long up, the users and the three load averages', () => {
    const m = bsd();
    m.line('ann');
    m.line('uptime');
    expect(m.transcript()).toMatch(/\$ uptime\n *2:0\dpm {2}up \d+ mins?, {2}1 user, {2}load average: \d\.\d\d, \d\.\d\d, \d\.\d\d\n/);
  });

  it('Berkeley Mail: the greeting, a header line for each letter, & ; q saves what was read in mbox', () => {
    const m = bsd();
    m.unix.fs.writeFile('/usr/spool/mail/ann', 'From sam Tue Oct 14 10:18:09 1986\nSubject: lunch\n\nNoon?\n\nFrom liz Tue Oct 14 11:02:44 1986\nSubject: coffee\n\nNow?\n\n', { uid: 20, mode: 0o600 });
    m.line('ann');
    m.line('mail');
    m.line('');
    m.line('q');
    const t = m.transcript();
    expect(t).toContain('Mail version 5.2 6/21/85.  Type ? for help.\n"/usr/spool/mail/ann": 2 messages 2 new\n');
    expect(t).toMatch(/>N {2}1 sam {6}Tue Oct 14 10:18 {2}5\/\d+ +"lunch"\n N {2}2 liz {6}Tue Oct 14 11:02 {2}5\/\d+ +"coffee"\n& /);
    expect(t).toContain('Message  1:\nFrom sam Tue Oct 14 10:18:09 1986\nSubject: lunch\n\nNoon?\n');
    expect(t).toContain('Saved 1 message in /usr/ann/mbox\nHeld 1 message in /usr/spool/mail/ann\n');
    expect(m.unix.fs.readFile('/usr/ann/mbox')).toContain('Noon?');
    expect(m.unix.fs.readFile('/usr/spool/mail/ann')).toContain('Now?');
  });
});
