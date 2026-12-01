/**
 * A Sun workstation and its file server, headless: logging in at the
 * console, SunView coming up from ~/.suntools on the server, a shell in a
 * window, the screen's bits, the mouse on its serial line moving windows,
 * and mail written on one Sun and read on another.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { ETHERNET_1980, Network } from '../net';
import { SunFileServer, SunWorkstation, syncByte } from './index';
import { MailWindow, TtyWindow } from '../windows';

export const HOSTS = '127.0.0.1 localhost\n192.0.2.10 fs mailhost\n192.0.2.21 sun1\n192.0.2.22 sun2\n';
export const FSTAB = 'fs:/home /home nfs rw,hard 0 0\nfs:/usr/spool/mail /usr/spool/mail nfs rw,hard 0 0\n';
const SUNTOOLS = 'shelltool -Wp 16 40 -Ww 80 -Wh 24 -Wl "shell"\nmailtool -Wp 690 40 -Ws 446 600\n';

export function sunLab(seed = 5) {
  const sim = new Sim({ seed });
  sim.calendar = { year: 1986, month: 10, day: 14 };
  sim.clockStart = 10;
  const net = new Network(sim);
  const segment = net.segment(ETHERNET_1980, { lengthM: 80 });
  const users = [
    { name: 'you', uid: 101, gid: 10, home: '/home/you' },
    { name: 'friend', uid: 102, gid: 10, home: '/home/friend' },
  ];
  const fs = new SunFileServer(sim, { hostname: 'fs', net, segment, tapAt: 5, addr: '192.0.2.10', hosts: HOSTS, users, exports: '/home\n/usr/spool/mail\n' });
  for (const u of users) {
    fs.unix.fs.writeFile(`${u.home}/.profile`, `MAIL=/usr/spool/mail/${u.name}\nsuntools\n`, { uid: u.uid, gid: 10 });
    fs.unix.fs.writeFile(`${u.home}/.suntools`, SUNTOOLS, { uid: u.uid, gid: 10 });
  }
  fs.unix.fs.writeFile('/home/you/notes', 'Lunch Thursday at noon.\n', { uid: 101, gid: 10 });
  const sun = (hostname: string, addr: string, tapAt: number) => new SunWorkstation(sim, { hostname, net, segment, tapAt, addr, hosts: HOSTS, users, fstab: FSTAB });
  const sun1 = sun('sun1', '192.0.2.21', 30);
  const sun2 = sun('sun2', '192.0.2.22', 60);
  return { sim, net, fs, sun1, sun2, users };
}

type Lab = ReturnType<typeof sunLab>;

/** Log in at a Sun's console and wait for its windows. */
export function logIn(lab: Lab, sun: SunWorkstation, user: string) {
  lab.sim.runUntilTrue(() => sun.mounted && sun.consoleText().includes('login:'), { within: sec(20) });
  const done = sun.login(user);
  lab.sim.runUntilTrue(() => lab.sim.now > done && sun.ws.tools.size >= 2 && !sun.queue.busy, { within: sec(60) });
}

const ttyOf = (sun: SunWorkstation) => [...sun.ws.tools.values()].find((t) => t.content instanceof TtyWindow)!.content as TtyWindow;
const mailOf = (sun: SunWorkstation) => [...sun.ws.tools.values()].find((t) => t.content instanceof MailWindow)!.content as MailWindow;

describe('a Sun workstation', () => {
  it('boots to the console’s login:, mounts the server’s files, and a person logs in: SunView comes up from ~/.suntools', () => {
    const lab = sunLab();
    const { sim, sun1 } = lab;
    sim.runUntilTrue(() => sun1.mounted, { within: sec(20) });
    expect(sun1.consoleText()).toContain('login:');
    logIn(lab, sun1, 'you');
    expect(sun1.sessionUser).toBe('you');
    const titles = sun1.ws.desk.windows.map((w) => w.title);
    expect(titles).toContain('shell');
    expect(titles.some((t) => t.startsWith('mailtool'))).toBe(true);
    // the screen's bits are what the windows say they are (the rops kept up)
    expect(sun1.screen.equals(sun1.ws.desk.composed())).toBe(true);
    // the shell's prompt is in its window
    sim.runUntilTrue(() => ttyOf(sun1).term.text().includes('$'), { within: sec(10) });
  });

  it('a shell in a window: cat reads a file from the server, drawn into the window by rasterops', () => {
    const lab = sunLab();
    const { sim, sun1 } = lab;
    logIn(lab, sun1, 'you');
    const tty = ttyOf(sun1);
    sim.runUntilTrue(() => tty.term.text().includes('$'), { within: sec(10) });
    const shell = tty.win;
    // point at the shell window (the keyboard follows the pointer), then type
    sun1.pointTo(shell.rect.x + 200, shell.rect.y + 100);
    sim.runFor(ms(200));
    expect(sun1.ws.desk.focus).toBe(shell);
    const done = sun1.type('cat notes\r');
    sim.runUntilTrue(() => sim.now > done && tty.term.text().includes('Lunch Thursday at noon.'), { within: sec(20) });
    expect(tty.term.text()).toMatch(/\$ cat notes\nLunch Thursday at noon\.\n\$/);
    sim.runUntilTrue(() => !sun1.queue.busy, { within: sec(5) });
    expect(sun1.screen.equals(sun1.ws.desk.composed())).toBe(true);
    expect(sun1.queue.log.some((r) => r.purpose === 'text' && r.label.includes('Lunch Thursday'))).toBe(true);
  });

  it('the mouse sends three-byte samples at 1200 baud; dragging a title bar moves the window by rasterop', () => {
    const lab = sunLab();
    const { sim, sun1 } = lab;
    logIn(lab, sun1, 'you');
    expect(syncByte([true, false, false])).toBe(0x83);
    expect(syncByte([false, false, true])).toBe(0x86);
    const samples: number[][] = [];
    sun1.mouse.received.on((s) => samples.push(s.bytes));
    const win = ttyOf(sun1).win;
    const from = { ...win.rect };
    sun1.pointTo(from.x + 60, from.y + 8);
    sim.runFor(ms(200));
    sun1.button(0, true);
    sim.runFor(ms(100));
    for (let k = 1; k <= 10; k++) {
      sun1.pointTo(from.x + 60 + k * 12, from.y + 8 + k * 9);
      sim.runFor(ms(60));
    }
    sim.runFor(ms(300));
    sun1.button(0, false);
    sim.runUntilTrue(() => !sun1.queue.busy && !sun1.mouse.link.tx.queue.length, { within: sec(5) });
    sim.runFor(ms(200));
    expect(win.rect.x).toBe(from.x + 120);
    expect(win.rect.y).toBe(from.y + 90);
    expect(samples.length).toBeGreaterThan(5);
    expect(samples.every((b) => b[0] >= 0x80 && b[0] <= 0x87)).toBe(true);
    expect(sun1.queue.log.some((r) => r.purpose === 'move' && r.from === 'screen' && r.to === 'screen')).toBe(true);
    expect(sun1.screen.equals(sun1.ws.desk.composed())).toBe(true);
  });

  it('mail: written in the mail tool on sun1, handed to the mail host by SMTP, read on sun2 over NFS', () => {
    const lab = sunLab();
    const { sim, sun1, sun2, fs } = lab;
    logIn(lab, sun1, 'you');
    logIn(lab, sun2, 'friend');
    const mail1 = mailOf(sun1);
    const mail2 = mailOf(sun2);
    expect(mail2.view.headers.length).toBe(0);
    // You: Write, type, Send
    mail1.click('write');
    sim.runUntilTrue(() => mail1.view.mode === 'write', { within: sec(5) });
    sun1.pointTo(mail1.win.rect.x + 100, mail1.win.rect.y + 400);
    sim.runFor(ms(200));
    const done = sun1.type('friend\rLunch Thursday?\r');
    sim.runUntilTrue(() => sim.now > done, { within: sec(30) });
    expect(mail1.draft).toBe('To: friend\nLunch Thursday?\n');
    mail1.click('send');
    sim.runUntilTrue(() => mail1.view.status.startsWith('Sent'), { within: sec(10) });
    expect(fs.unix.fs.readFile('/usr/spool/mail/friend')).toMatch(/^From you@sun1 Tue Oct 14 10:\d\d:\d\d 1986\n/);
    // the friend's mail tool finds it on its next look (every 30 s), over NFS
    sim.runUntilTrue(() => mail2.view.headers.length === 1, { within: sec(40) });
    expect(mail2.view.letter).toContain('Lunch Thursday?');
    expect(mail2.view.headers[0]).toMatch(/^you@sun1/);
    const reads = sun2.rpc.events;
    expect(reads).toBeDefined();
  });
});
