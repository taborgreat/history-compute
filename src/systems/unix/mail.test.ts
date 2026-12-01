/**
 * Mail on 4.3BSD: Mail and sendmail deliver here, expand aliases, hand bang
 * paths to UUCP and name@host to SMTP (through the package's hooks), return
 * what can't be delivered; rmail takes in what UUCP brought; uucico calls
 * only in the hours L.sys allows.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { hours, minutes, sec } from '../../core/time';
import { TerminalLine } from '../terminal';
import { GlassTerminal, GlassTypist, glassFormat } from '../terminal/glass';
import { UnixSystem } from './index';
import { callAllowed, mailPackage, parseAliases, type MailHooks } from './mail';

function lab(start = 14) {
  const sim = new Sim({ seed: 8 });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = start;
  const calls: { uux: string[][]; smtp: string[][]; call: string[] } = { uux: [], smtp: [], call: [] };
  const hooks: MailHooks = {
    uux: (from, address, letter) => {
      calls.uux.push([from, address, letter]);
      return address.startsWith('hostvax!') ? '' : `no line to ${address.split('!')[0]}`;
    },
    smtp: (addr, host, from, to, data, done) => {
      calls.smtp.push([addr, host, from, to, data]);
      sim.after(sec(2), () => done(true, '250 Ok'));
    },
    work: () => 1,
    call: (system, done) => {
      calls.call.push(system);
      sim.after(minutes(4), () => done(true, '1 job sent'));
    },
  };
  const profile = 'PATH=:/usr/ucb:/bin:/usr/bin\n';
  const unix = new UnixSystem(sim, {
    hostname: 'labvax',
    edition: '4.3bsd',
    users: [
      { name: 'ann', uid: 20, files: { '.profile': profile } },
      { name: 'sam', uid: 21, files: { '.profile': profile } },
      { name: 'pat', uid: 22, files: { '.profile': profile } },
    ],
    lines: 1,
    crontab: '0,30 * * * * /usr/lib/uucp/uucico -r1\n',
    packages: [
      mailPackage({
        hooks,
        aliases: 'team: ann, sam, pat@sun\n',
        hosts: '127.0.0.1\tlocalhost\n192.0.2.2\tlabvax vax\n192.0.2.5\tsun\n',
        lsys: 'hostvax Night ACU 300 5552010 ogin:--ogin: uucp ssword: mypasswd\n',
      }),
    ],
  });
  const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), 'tty00') });
  unix.attach(0, vt.port);
  const typist = new GlassTypist(sim, vt, { cps: 20 });
  let out = '';
  vt.port.sentByte.on(({ byte }) => (out += String.fromCharCode(byte)));
  const line = (text: string) => {
    const t = unix.tty(0);
    sim.runUntilTrue(() => t.wantsLine && !typist.busy, { maxTime: sim.now + minutes(5) });
    typist.type(text + '\r');
    sim.runUntilTrue(() => !typist.busy, { maxTime: sim.now + minutes(1) });
    sim.runUntilTrue(() => t.wantsLine, { maxTime: sim.now + minutes(5) });
  };
  return { sim, unix, line, calls, transcript: () => out.replace(/\r/g, '') };
}

describe('mail on 4.3BSD: the pieces', () => {
  it('aliases and L.sys hours', () => {
    expect(parseAliases('team: ann, sam,\n  pat@sun\nroot: ann\n').get('team')).toEqual(['ann', 'sam', 'pat@sun']);
    // Tuesday: Night is 23:00 to 08:00
    expect(callAllowed('Night', 2, 23, 30)).toBe(true);
    expect(callAllowed('Night', 2, 7, 59)).toBe(true);
    expect(callAllowed('Night', 2, 14, 0)).toBe(false);
    expect(callAllowed('Night', 6, 14, 0)).toBe(true);
    expect(callAllowed('Any', 2, 14, 0)).toBe(true);
    expect(callAllowed('Wk1700-0800', 3, 18, 0)).toBe(true);
    expect(callAllowed('Wk1700-0800', 3, 12, 0)).toBe(false);
  });
});

describe('mail on 4.3BSD', () => {
  it('Mail to the team: a copy in each mailbox here, one to the Sun by SMTP; a bang path goes to UUCP', () => {
    const m = lab();
    m.line('ann');
    m.line('Mail team hostvax!friend');
    m.line('the release');
    m.line('Everything compiles. Tape goes out Friday.');
    m.line('.');
    m.sim.runFor(sec(20));
    expect(m.transcript()).toContain('Subject: the release');
    const box = m.unix.fs.readFile('/usr/spool/mail/sam') ?? '';
    expect(box).toMatch(/^From ann Tue Oct 14 14:\d\d:\d\d 1986\nDate: Tue, 14 Oct 86 14:\d\d:\d\d EDT\nFrom: ann@labvax\nTo: team, hostvax!friend\nSubject: the release\n\nEverything compiles\. Tape goes out Friday\.\n/);
    expect(m.unix.fs.readFile('/usr/spool/mail/ann')).toContain('Tape goes out Friday.');
    expect(m.calls.smtp.map((c) => [c[0], c[1], c[3]])).toEqual([['192.0.2.5', 'sun', 'pat@sun']]);
    expect(m.calls.uux.map((c) => [c[0], c[1]])).toEqual([['ann', 'hostvax!friend']]);
    expect(m.calls.uux[0][2]).toContain('Everything compiles.');
  });

  it('an unknown user, or a machine UUCP has no line to, comes back as returned mail', () => {
    const m = lab();
    m.line('ann');
    m.line('Mail bob oak!friend');
    m.line('hello');
    m.line('hi');
    m.line('.');
    m.sim.runFor(sec(30));
    const box = m.unix.fs.readFile('/usr/spool/mail/ann') ?? '';
    expect(box).toContain('From MAILER-DAEMON');
    expect(box).toContain('550 bob... User unknown');
    expect(box).toContain('oak!friend... unknown host oak');
  });

  it('rmail takes in a letter UUCP brought: the sender becomes host!user', () => {
    const m = lab();
    m.unix.fs.writeFile('/tmp/in', 'From friend Wed Oct 15 01:12 1986 remote from hostvax\nSubject: got it\n\nThanks!\n', { mode: 0o644 });
    m.unix.kernel.spawn('/bin/sh', ['sh', '-c', 'rmail sam </tmp/in'], { uid: 0 });
    m.sim.runFor(sec(30));
    expect(m.unix.fs.readFile('/usr/spool/mail/sam')).toMatch(/^From hostvax!friend .*\n(.*\n)*Subject: got it\n\nThanks!\n/);
  });

  it('cron runs uucico every half hour; it calls hostvax only at night', () => {
    const m = lab(22);
    m.sim.runFor(hours(2));
    // 22:00 and 22:30: not yet; 23:00 and 23:30: called
    expect(m.calls.call.length).toBe(2);
    expect(m.unix.fs.readFile('/usr/spool/uucp/LOGFILE')).toMatch(/^hostvax \(Oct 14 23:00\) OK \(1 job sent\)\n/);
  });
});
