/**
 * sendmail over sockets (mailPackage({ sockets: true })): on a 4.3BSD
 * machine with TCP/IP (systems/unix/net), sendmail's SMTP mailer opens a
 * socket to the far machine's port 25 and speaks SMTP itself, every step a
 * system call of its own process (4.3BSD's IPC mailer: daemon.c's
 * makeconnection, usersmtp.c's conversation). What the far end refuses, or a
 * machine nobody answers at, comes back to the sender.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { ETHERNET_1980, Network } from '../net';
import { SmtpServer, type Received } from '../net/smtp';
import { IpNode, Tcp } from '../net/tcpip';
import { TerminalLine } from '../terminal';
import { GlassTerminal, GlassTypist, glassFormat } from '../terminal/glass';
import { UnixSystem } from './index';
import { mailPackage } from './mail';
import { UnixInet, type SockEvent } from './net';

const HOSTS = '127.0.0.1\tlocalhost\n192.0.2.2\tlabvax vax\n192.0.2.5\tsun\n';

function lab(o: { listening?: boolean } = {}) {
  const sim = new Sim({ seed: 3 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 14;
  const net = new Network(sim);
  const cable = net.segment(ETHERNET_1980, { lengthM: 50 });
  const profile = 'PATH=:/usr/ucb:/bin:/usr/bin\n';
  const unix = new UnixSystem(sim, {
    hostname: 'labvax',
    edition: '4.3bsd',
    users: [
      { name: 'ann', uid: 20, files: { '.profile': profile } },
      { name: 'sam', uid: 21, files: { '.profile': profile } },
    ],
    lines: 1,
    packages: [mailPackage({ sockets: true, aliases: 'team: ann, sam, pat@sun\n', hosts: HOSTS })],
  });
  const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty00') });
  unix.attach(0, vt.port);
  const vaxNode = new IpNode(net, 'labvax', 'labvax');
  vaxNode.addEthernet(cable.attach(vaxNode, 5, { mac: '08-00-2b-00-00-02' }), { addr: '192.0.2.2' });
  const inet = new UnixInet(unix, { node: vaxNode, hosts: HOSTS, sendspace: 4096, recvspace: 4096 });
  // the far machine: a TCP host with an SMTP server on port 25 (or nothing listening)
  const sunNode = new IpNode(net, 'sun', 'sun');
  sunNode.addEthernet(cable.attach(sunNode, 40, { mac: '08-00-20-00-00-05' }), { addr: '192.0.2.5' });
  const sunTcp = new Tcp(sunNode);
  const got: Received[] = [];
  const heard: { dir: 'in' | 'out'; line: string }[] = [];
  if (o.listening !== false) new SmtpServer(sunTcp, { hostname: () => 'sun', users: ['pat'], date: () => 'Tue, 14 Oct 86 14:00:00 EDT', onMessage: (r) => got.push(r), onLine: (dir, line) => heard.push({ dir, line }) });
  const calls: SockEvent[] = [];
  inet.events.on((e) => {
    if (e.prog === 'sendmail') calls.push(e);
  });
  const typist = new GlassTypist(sim, vt, { cps: 20 });
  const line = (text: string) => {
    const t = unix.tty(0);
    sim.runUntilTrue(() => t.wantsLine && !typist.busy, { within: minutes(5) });
    typist.type(text + '\r');
    sim.runUntilTrue(() => !typist.busy, { within: minutes(1) });
    sim.runUntilTrue(() => t.wantsLine, { within: minutes(5) });
  };
  return { sim, unix, inet, line, got, heard, calls };
}

describe('sendmail over sockets (4.3BSD’s IPC mailer)', () => {
  it('Mail to the team: the copies here go in the mailboxes; pat@sun goes by SMTP over sendmail’s own TCP socket', () => {
    const m = lab();
    m.line('ann');
    m.line('Mail team');
    m.line('the release');
    m.line('Tape goes out Friday.');
    m.line('.');
    m.sim.runFor(sec(30));
    expect(m.unix.fs.readFile('/usr/spool/mail/sam')).toContain('Tape goes out Friday.');
    expect(m.got.length).toBe(1);
    expect(m.got[0].from).toBe('ann@labvax');
    expect(m.got[0].rcpt).toBe('pat@sun');
    expect(m.got[0].data).toMatch(/^Date: Tue, 14 Oct 86 14:\d\d:\d\d EDT\nFrom: ann@labvax\nTo: team\nSubject: the release\n\nTape goes out Friday\.$/);
    // the conversation, as 4.3BSD's usersmtp.c spoke it
    expect(m.heard.filter((h) => h.dir === 'in').map((h) => h.line)).toEqual(['HELO labvax', 'MAIL From:<ann@labvax>', 'RCPT To:<pat@sun>', 'DATA', 'Date: ' + m.got[0].data.split('\n')[0].slice(6), 'From: ann@labvax', 'To: team', 'Subject: the release', '', 'Tape goes out Friday.', '.', 'QUIT']);
    // every step a system call of the sendmail process: a socket, connect to port 25 (from /etc/services), then writes and reads
    const names = m.calls.map((c) => c.call);
    expect(names.slice(0, 2)).toEqual(['socket', 'connect']);
    expect(m.calls.find((c) => c.call === 'connect' && /^0$/.test(c.result))?.args).toMatch(/192\.0\.2\.5, port 25$/);
    expect(m.calls.some((c) => c.call === 'write' && c.data === 'HELO labvax\r\n')).toBe(true);
    expect(m.calls.some((c) => c.call === 'read' && /^220 sun Sendmail/.test(c.data ?? ''))).toBe(true);
    expect(m.calls.some((c) => c.call === 'write' && c.data === 'QUIT\r\n')).toBe(true);
  });

  it('a recipient the far machine refuses comes back to the sender, with its reply', () => {
    const m = lab();
    m.line('ann');
    m.line('Mail bob@sun');
    m.line('hello');
    m.line('hi');
    m.line('.');
    m.sim.runFor(sec(40));
    expect(m.got.length).toBe(0);
    const box = m.unix.fs.readFile('/usr/spool/mail/ann') ?? '';
    expect(box).toContain('From MAILER-DAEMON');
    expect(box).toContain('550 bob@sun... Addressee unknown');
  });

  it('a machine with nothing listening on port 25: the connection is refused, and the letter comes back', () => {
    const m = lab({ listening: false });
    m.line('ann');
    m.line('Mail pat@sun');
    m.line('hello');
    m.line('hi');
    m.line('.');
    m.sim.runFor(sec(40));
    expect(m.calls.some((c) => c.call === 'connect' && /ECONNREFUSED/.test(c.result))).toBe(true);
    expect(m.unix.fs.readFile('/usr/spool/mail/ann') ?? '').toContain('pat@sun... Connection refused (sun)');
  });
});
