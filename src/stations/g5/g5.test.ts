/**
 * G5's Done-when list, headless:
 *  - two users log in on two teletypes; who shows both, and ps shows their processes
 *  - who | wc -l prints 2, and the Inside lens shows the pipe between the two processes
 *  - writing to the other user's /dev/tty prints on their roll
 * plus: every edition's words, the message carried by mail and read on the
 * friend's roll, auto-carry from mid-message, the Paper lens, the mission.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { FRIEND_REPLY, MAIL_MESSAGE } from './missions';
import type { G5Model } from './model';
import { line, until } from '../../systems/timeshare';

const mount = (version: string, message = 'HELLO', params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { version, message, params: { cps: 8, ...params } });
  return Object.assign(b, { m: b.model as G5Model });
};
type B = ReturnType<typeof mount>;
const paper = (b: B, i: number) => b.m.seats[i].tty.paperText();
const idle = (b: B, max = minutes(5)) => b.sim.runUntilTrue(() => !b.m.operatorBusy, { maxTime: b.sim.now + max });

describe('G5 · two users log in; who shows both, ps shows their processes', () => {
  for (const version of ['v7', 'v6', 'v4'] as const) {
    it(`${version}`, () => {
      const b = mount(version);
      b.m.twoLogIn();
      idle(b);
      b.sim.runFor(sec(10));
      const p = paper(b, 0);
      const tty0 = b.m.seats[0].label.toUpperCase();
      const tty1 = b.m.seats[1].label.toUpperCase();
      expect(p).toMatch(new RegExp(`PAT +${tty0}`));
      expect(p).toMatch(new RegExp(`SAM +${tty1}`));
      // ps a: both users' login shells (V6 and V4 show a login shell as "-", V7 as "-sh")
      const shell = version === 'v7' ? '-SH' : '-';
      const lines = p.split('\n').filter((l) => l.trim().endsWith(shell) && /\d/.test(l));
      expect(lines.length).toBeGreaterThanOrEqual(2);
      // and the kernel agrees: a login shell for each, on their own terminal
      const k = b.m.kernel;
      expect(k.live.some((q) => q.uid === 10 && q.tty?.name === b.m.seats[0].label && q.name.startsWith('-'))).toBe(true);
      expect(k.live.some((q) => q.uid === 11 && q.tty?.name === b.m.seats[1].label && q.name.startsWith('-'))).toBe(true);
    });
  }
});

describe('G5 · who | wc -l prints 2, and the Inside lens shows the pipe between them', () => {
  it('v7: who \\! wc -l (the Model 33 types | as \\!)', () => {
    const b = mount('v7');
    // the board's view sampled as the machine runs: the pipe with who writing and wc reading
    let seen: { who: number[]; wc: number[] } | null = null;
    b.m.kernel.changed.on(() => {
      const v = b.m.inspect();
      for (const pipe of v.pipes) {
        const w = pipe.writers.find((x) => x.name === 'who');
        const r = pipe.readers.find((x) => x.name === 'wc');
        if (w && r) seen = { who: w.fds.filter((f) => f.target === pipe.pipe).map((f) => f.fd), wc: r.fds.filter((f) => f.target === pipe.pipe).map((f) => f.fd) };
      }
    });
    b.m.pipeDemo();
    idle(b);
    b.sim.runFor(sec(10));
    expect(paper(b, 0)).toMatch(/WHO \\! WC -L\n +2\n/);
    expect(seen).not.toBeNull();
    // who's standard output and wc's standard input are the two ends of one pipe
    expect(seen!.who).toEqual([1]);
    expect(seen!.wc).toEqual([0]);
    expect(b.m.pipesSeen.some((s) => s.writers.includes('who') && s.readers.includes('wc'))).toBe(true);
  });

  it('v3: who >wc> (the Third Edition’s notation)', () => {
    const b = mount('v3');
    b.m.pipeDemo();
    idle(b);
    b.sim.runFor(sec(10));
    expect(paper(b, 0)).toMatch(/WHO >WC>\n +2 +10 *\n/);
    expect(b.m.pipesSeen.some((s) => s.writers.includes('who') && s.readers.includes('wc'))).toBe(true);
  });

  it('v1 has no pipes', () => {
    const b = mount('v1');
    expect(b.m.pipeCommand).toBe('');
  });
});

describe('G5 · writing to the other user’s /dev/tty prints on their roll', () => {
  for (const version of ['v6', 'v7', 'v1'] as const) {
    it(version, () => {
      const b = mount(version);
      b.m.twoLogIn();
      idle(b);
      const you = b.m.seats[0];
      you.op.run([line(`echo hello sam >/dev/${b.m.seats[1].label}`)]);
      idle(b);
      b.sim.runFor(sec(10));
      expect(paper(b, 1)).toContain('HELLO SAM');
      expect(paper(b, 0)).not.toContain('\nHELLO SAM');
    });
  }
});

describe('G5 · the editions', () => {
  it('v1: the @ prompt, the PDP-11/20, one program in core', () => {
    const b = mount('v1');
    b.m.twoLogIn();
    idle(b);
    b.sim.runFor(sec(5));
    expect(paper(b, 0)).toContain('@ WHO');
    expect(b.m.unix.machine.name).toBe('PDP-11/20');
    expect(b.m.kernel.multiprogramming).toBe(false);
  });
  it('v6: the % prompt, the 11/45, the V6 scheduler', () => {
    const b = mount('v6');
    expect(b.m.unix.machine.name).toBe('PDP-11/45');
    expect(b.m.kernel.policy.name).toContain('Sixth');
  });
});

describe('G5 · the message: mail to a friend who reads it later', () => {
  it('auto-carry mails it; the friend logs in, is told, and reads it on the roll', () => {
    const b = mount('v7', 'Meet me at noon.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
    b.sim.runUntilTrue(() => b.m.stats().readAt !== null, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('MEET ME AT NOON.');
    const steps = b.message.trail.filter((t) => t.station === 'g5').map((t) => t.step);
    for (const s of ['encode', 'send', 'carry', 'route', 'hold', 'deliver', 'decode', 'understand']) expect(steps).toContain(s);
    expect(paper(b, 1)).toContain('YOU HAVE MAIL.');
    expect(b.m.stats().toldAt).not.toBeNull();
  });

  it('v6 too (the letter in .mail, then Save?)', () => {
    const b = mount('v6', 'Back at four.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.stats().readAt !== null, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('BACK AT FOUR.');
    expect(paper(b, 1)).toContain('SAVE?');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('ARRIVED SAFELY');
    thread.current!.sent = 4;
    const b = mountHeadless(station, { version: 'v7', thread, params: { cps: 8 } });
    expect(b.courier.peek()).toBe('V');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => (b.message.sent ?? 0) >= 8, { maxTime: minutes(10) });
    expect(b.message.sent).toBe(8);
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: minutes(30) });
    b.sim.runFor(minutes(1));
    expect(b.message.received.trim()).toBe('VED');
  });

  it('the adapter: ASCII capitals, keys the Model 33 lacks dropped', () => {
    const b = mount('v7');
    const a = b.m.adapter;
    expect(a.decode(a.encode('Lunch at 12:15?'))).toBe('LUNCH AT 12:15?');
    expect(a.decode(a.encode('a|b{c}'))).toBe('ABC');
    expect(a.does.reply).toBe('machine');
    expect(mount('v1').m.adapter.does.reply).toBe('person');
  });
});

describe('G5 · the lenses', () => {
  it('Paper: a row for each fork, exec, pipe, close and wait, with the descriptors', () => {
    const b = mount('v7');
    b.m.pipeDemo();
    idle(b);
    b.sim.runFor(sec(10));
    const rows = b.paper.rows.map((r) => r.cells);
    expect(rows.some((r) => r.call === 'pipe' && /^\d+, \d+$/.test(r.result))).toBe(true);
    expect(rows.some((r) => r.call === 'exec' && r.args.startsWith('who'))).toBe(true);
    expect(rows.some((r) => r.call === 'exec' && r.args.startsWith('wc'))).toBe(true);
    expect(rows.some((r) => r.call === 'fork')).toBe(true);
    expect(rows.some((r) => r.cmd === 'wc' && /0 pipe \d+ r/.test(r.fds))).toBe(true);
  });

  it('Wire: four serial lines', () => {
    const b = mount('v6');
    b.m.twoLogIn();
    b.sim.runFor(sec(20));
    expect(b.wire.byteLogs.length).toBe(4);
  });
});

describe('G5 · the mission', () => {
  it('mail a friend, leave a script that answers by cron, and sleep: it answers', () => {
    const b = mountHeadless(station, { version: 'v7', mission: 'mail-and-answer', params: { cps: 8 } });
    const m = b.model as G5Model;
    const run = b.mission('mail-and-answer');
    expect(b.message.text).toBe(MAIL_MESSAGE);
    m.setUpAnswer();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: hours(6), maxEvents: 3_000_000 });
    expect(run.state.complete).toBe(true);
    const s = m.stats();
    expect(s.answeredWhileAway).toBe(true);
    // typed on a Model 33 in upper-case mode, the script (and so its answer) is in small letters
    expect(m.unix.fs.readFile('/usr/spool/mail/sam')).toMatch(/From daemon [^\n]*\nasleep\. back at nine\.\n/);
    expect(m.unix.fs.readFile('/usr/spool/mail/pat')).toContain(FRIEND_REPLY.toLowerCase());
    const wall = run.wallText('');
    expect(wall).toContain('It needs a network');
    expect(wall).toContain('From daemon');
  });
});

export { until };
