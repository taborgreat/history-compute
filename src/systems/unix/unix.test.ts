/**
 * The Unix system, headless: booting, logging in on Model 33s, the shells,
 * pipes, the commands, mail and write, cc and the C machine, ed, the
 * scheduler and swapper, and each edition's words.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { Model33, Typist } from '../terminal';
import { UnixSystem, type EditionId } from './index';

export function machine(edition: EditionId, opts: { lines?: number; crontab?: string; files?: Record<string, string> } = {}) {
  const sim = new Sim({ seed: 3 });
  sim.calendar = { year: 1979, month: 1, day: 16 };
  sim.clockStart = 10;
  const unix = new UnixSystem(sim, {
    hostname: 'research',
    edition,
    users: [
      { name: 'ken', uid: 6, password: 'bt' },
      { name: 'dmr', uid: 7 },
    ],
    lines: opts.lines ?? 2,
    crontab: opts.crontab,
    files: opts.files,
  });
  const ttys = [0, 1].map((i) => {
    const tty = new Model33(sim, { set: 'KSR', duplex: 'full', name: `tty${i}` });
    unix.attach(i, tty.port, { upperOnly: true });
    return { tty, typist: new Typist(sim, tty, { cps: 10 }) };
  });
  return { sim, unix, ttys };
}

export type M = ReturnType<typeof machine>;

/** Type a line (RETURN alone ends it) once the machine wants one, and wait until it wants the next. */
export function typeLine(m: M, i: number, text: string, wait = minutes(2)) {
  const { sim, unix, ttys } = m;
  const tty = unix.tty(i);
  sim.runUntilTrue(() => tty.wantsLine && ttys[i].tty.canType, { maxTime: sim.now + wait });
  ttys[i].typist.type(text);
  sim.runUntilTrue(() => !ttys[i].typist.busy, { maxTime: sim.now + wait });
  ttys[i].typist.strokes([{ key: 'cr', ch: '\r' }]);
  sim.runUntilTrue(() => !ttys[i].typist.busy, { maxTime: sim.now + wait });
  sim.runUntilTrue(() => tty.wantsLine, { maxTime: sim.now + wait });
}

/** Type characters without waiting for a prompt (a letter's lines, an end of file). */
export function typeRaw(m: M, i: number, text: string, wait = minutes(2)) {
  m.ttys[i].typist.type(text);
  m.sim.runUntilTrue(() => !m.ttys[i].typist.busy, { maxTime: m.sim.now + wait });
}

export function login(m: M, i: number, name: string, password?: string) {
  typeLine(m, i, name);
  if (password !== undefined) typeLine(m, i, password);
}

const paper = (m: M, i: number) => m.ttys[i].tty.paperText();

describe('unix: logging in, and each edition\'s words', () => {
  it('v6: login, the % prompt, who', () => {
    const m = machine('v6');
    login(m, 0, 'ken', 'bt');
    typeLine(m, 0, 'who');
    m.sim.runFor(sec(5));
    const p = paper(m, 0);
    expect(p).toContain('LOGIN: KEN');
    expect(p).toContain('PASSWORD:');
    expect(p).not.toContain('BT');
    expect(p).toMatch(/KEN     TTY0 JAN 16 10:0\d/);
    expect(p.trimEnd().endsWith('%')).toBe(true);
  });

  it('a wrong password: Login incorrect.', () => {
    const m = machine('v6');
    login(m, 0, 'ken', 'xx');
    expect(paper(m, 0)).toContain('LOGIN INCORRECT.');
    expect(paper(m, 0)).toContain('NAME:');
  });

  it('v7: the Bourne shell\'s $ prompt, and who in V7\'s columns', () => {
    const m = machine('v7');
    login(m, 0, 'dmr');
    typeLine(m, 0, 'who');
    m.sim.runFor(sec(5));
    const p = paper(m, 0);
    expect(p).toMatch(/DMR      TTY00   JAN 16 10:0\d/);
    expect(p).toContain('$ ');
  });

  it('v1: the @ prompt; no pipes yet', () => {
    const m = machine('v1');
    login(m, 0, 'dmr');
    typeLine(m, 0, 'who');
    m.sim.runFor(sec(5));
    expect(paper(m, 0)).toContain('@ ');
    expect(paper(m, 0)).toContain('DMR     TTY0');
  });
});

describe('unix: two users, who, ps, and a pipe', () => {
  it('v7: who shows both; ps a shows their processes; who | wc -l prints 2', () => {
    const m = machine('v7');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    typeLine(m, 0, 'who');
    typeLine(m, 0, 'ps a');
    typeLine(m, 0, 'who \\! wc -l');
    m.sim.runFor(sec(5));
    const p = paper(m, 0);
    expect(p).toMatch(/KEN      TTY00/);
    expect(p).toMatch(/DMR      TTY01/);
    expect(p).toContain('PID TTY TIME CMD');
    expect(p).toMatch(/\d+ 00 +\d+:\d\d -SH/);
    expect(p).toMatch(/\d+ 01 +\d+:\d\d -SH/);
    expect(p).toMatch(/WHO \\! WC -L\n +2\n/);
  });

  it('v6: who ^ wc (the Model 33 has no |)', () => {
    const m = machine('v6');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    typeLine(m, 0, 'who ^ wc');
    m.sim.runFor(sec(5));
    // the 1963 Model 33 prints ^ as an up arrow
    expect(paper(m, 0)).toMatch(/WHO ↑ WC\n +2 +10 *\n/);
  });

  it('v3: the filter notation: who >wc>', () => {
    const m = machine('v3');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    typeLine(m, 0, 'who >wc>');
    m.sim.runFor(sec(5));
    expect(paper(m, 0)).toMatch(/WHO >WC>\n +2 +10 *\n/);
  });

  it('writing to the other user\'s terminal prints on their roll', () => {
    const m = machine('v6');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    typeLine(m, 0, 'echo hello dennis >/dev/tty1');
    m.sim.runFor(sec(5));
    expect(paper(m, 1)).toContain('HELLO DENNIS');
  });
});

describe('unix: mail and write', () => {
  it('v7: mail leaves a letter in /usr/spool/mail; the reader is told at login and reads it', () => {
    const m = machine('v7');
    login(m, 0, 'ken', 'bt');
    typeLine(m, 0, 'mail dmr');
    typeRaw(m, 0, 'lunch at noon?\r.\r');
    m.sim.runUntilTrue(() => m.unix.tty(0).wantsLine, { maxTime: m.sim.now + minutes(1) });
    const box = m.unix.fs.readFile('/usr/spool/mail/dmr') ?? '';
    expect(box).toMatch(/^From ken Tue Jan 16 10:\d\d:\d\d 1979\nlunch at noon\?\n$/);
    login(m, 1, 'dmr');
    expect(paper(m, 1)).toContain('YOU HAVE MAIL.');
    typeLine(m, 1, 'mail');
    expect(paper(m, 1)).toContain('LUNCH AT NOON?');
    typeLine(m, 1, 'd');
    m.sim.runFor(sec(3));
    expect(m.unix.fs.readFile('/usr/spool/mail/dmr')).toBe('');
  });

  it('v6: write prints at once on the other terminal', () => {
    const m = machine('v6');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    typeLine(m, 0, 'write dmr');
    typeRaw(m, 0, 'come here\r\u0004');
    m.sim.runFor(sec(20));
    const p = paper(m, 1);
    expect(p).toContain('MESSAGE FROM KEN...');
    expect(p).toContain('COME HERE');
    expect(p).toContain('EOT');
  });
});

describe('unix: cc and the C machine', () => {
  const hello = 'main()\n{\n\tprintf("hello, world\\n");\n}\n';
  it('v6: cc hello.c; a.out prints; ps would have seen c0 c1 as ld', () => {
    const m = machine('v6', { files: { '/usr/dmr/hello.c': hello } });
    m.unix.fs.find('/usr/dmr/hello.c')!.uid = 7;
    login(m, 0, 'dmr');
    const seen = new Set<string>();
    const off = m.unix.kernel.execed.on(({ path }) => seen.add(path));
    typeLine(m, 0, 'cc hello.c');
    typeLine(m, 0, 'a.out');
    m.sim.runFor(sec(5));
    off();
    expect(paper(m, 0)).toContain('HELLO, WORLD');
    for (const pass of ['/bin/cc', '/lib/c0', '/lib/c1', '/bin/as', '/bin/ld']) expect(seen.has(pass)).toBe(true);
  });

  it('an error in the program: c0 says the line', () => {
    const m = machine('v6', { files: { '/usr/dmr/bad.c': 'main()\n{\n\tx = 1;\n}\n' } });
    login(m, 0, 'dmr');
    typeLine(m, 0, 'cc bad.c');
    m.sim.runFor(sec(5));
    expect(paper(m, 0)).toContain('3: X UNDEFINED');
  });

  it('fork, pipe and wait in C: the child writes, the parent reads', () => {
    const src = `main()
{
	int fd[2];
	char buf[20];
	int n;
	pipe(fd);
	if (fork() == 0) {
		write(fd[1], "from the child", 14);
		exit(0);
	}
	n = read(fd[0], buf, 20);
	buf[n] = 0;
	wait(0);
	printf("parent got: %s\\n", buf);
}
`;
    const m = machine('v7', { files: { '/usr/dmr/p.c': src } });
    login(m, 0, 'dmr');
    typeLine(m, 0, 'cc p.c');
    typeLine(m, 0, 'a.out');
    m.sim.runFor(sec(5));
    expect(paper(m, 0)).toContain('PARENT GOT: FROM THE CHILD');
  });

  it('ints are 16 bits on the PDP-11', () => {
    const src = 'main()\n{\n\tint i;\n\ti = 32767;\n\ti = i + 1;\n\tprintf("%d\\n", i);\n}\n';
    const m = machine('v6', { files: { '/usr/dmr/w.c': src } });
    login(m, 0, 'dmr');
    typeLine(m, 0, 'cc w.c');
    typeLine(m, 0, 'a.out');
    m.sim.runFor(sec(5));
    expect(paper(m, 0)).toContain('-32768');
  });
});

describe('unix: ed', () => {
  it('appends, prints the count on w, and says only ? when wrong', () => {
    const m = machine('v6');
    login(m, 0, 'dmr');
    typeLine(m, 0, 'ed note');
    typeRaw(m, 0, 'a\rdear ken\rmeet me at five\r.\r');
    typeLine(m, 0, '2s/five/six/p');
    typeLine(m, 0, 'w');
    typeLine(m, 0, 'x');
    typeLine(m, 0, 'q');
    m.sim.runFor(sec(5));
    const p = paper(m, 0);
    // V6's ed answers a file it can't read with a bare ? (V7's says ?name)
    expect(p).toContain('% ED NOTE\n?\n');
    expect(p).toContain('MEET ME AT SIX');
    expect(p).toMatch(/\n24\n/);
    expect(p).toMatch(/\nX\n\?\n/);
    expect(m.unix.fs.readFile('/usr/dmr/note')).toBe('dear ken\nmeet me at six\n');
  });
});

describe('unix: cron, the clock daemon', () => {
  it('v7: a crontab line runs every minute as daemon, and can answer mail', () => {
    const m = machine('v7', {
      crontab: '* * * * * test -s /usr/spool/mail/ken && test ! -f /tmp/ans && echo Asleep. Back at nine. | mail dmr && >/tmp/ans\n',
    });
    login(m, 1, 'dmr');
    typeLine(m, 1, 'mail ken');
    typeRaw(m, 1, 'are you there?\r.\r');
    m.sim.runFor(minutes(2));
    const box = m.unix.fs.readFile('/usr/spool/mail/dmr') ?? '';
    expect(box).toMatch(/^From daemon .*\nAsleep. Back at nine.\n/);
    // it answered once
    m.sim.runFor(minutes(3));
    expect((m.unix.fs.readFile('/usr/spool/mail/dmr') ?? '').match(/From daemon/g)?.length).toBe(1);
  });
});

describe('unix: sharing the processor', () => {
  // about two seconds of an 11/70 each: longer than V7's one-second forced switch, as a compile is
  const loop = 'main()\n{\n\tint i, j;\n\tfor (i = 0; i < 3500; i++)\n\t\tfor (j = 0; j < 100; j++)\n\t\t\t;\n}\n';
  /** Start n copies at once; how long each takes from the moment the line is typed. */
  function timed(n: number): number[] {
    const m = machine('v7', { lines: 2, files: { '/usr/dmr/l.c': loop } });
    login(m, 0, 'dmr');
    typeLine(m, 0, 'cc l.c');
    const times: number[] = [];
    let t0 = 0;
    const off = m.unix.kernel.exited.on((p) => {
      if (p.name === 'a.out') times.push(m.sim.now - t0);
    });
    m.sim.runUntilTrue(() => m.unix.tty(0).wantsLine, { maxTime: m.sim.now + minutes(1) });
    typeRaw(m, 0, Array.from({ length: n }, () => 'a.out &').join(' ') + ' wait');
    t0 = m.sim.now;
    m.ttys[0].typist.strokes([{ key: 'cr', ch: '\r' }]);
    m.sim.runUntilTrue(() => times.length >= n, { maxTime: m.sim.now + minutes(10) });
    off();
    return times;
  }
  it('five at once: each is slower than one alone, the last about five times', () => {
    const one = timed(1)[0];
    const five = timed(5);
    expect(five.length).toBe(5);
    for (const t of five) expect(t).toBeGreaterThan(2 * one);
    expect(Math.max(...five)).toBeGreaterThan(4 * one);
  });
});

describe('unix: the First Edition swaps the one program in core on every switch', () => {
  it('two users computing: the processor waits while programs go to and from the drum', () => {
    const m = machine('v1');
    login(m, 0, 'ken', 'bt');
    login(m, 1, 'dmr');
    const k = m.unix.kernel;
    const before = k.swaps.length;
    typeLine(m, 0, 'ls -l /bin');
    typeLine(m, 1, 'ls -l /bin');
    m.sim.runFor(sec(30));
    expect(k.swaps.length).toBeGreaterThan(before + 4);
    expect(k.timeline.some((g) => g.kind === 'swap')).toBe(true);
    expect(m.unix.swapDisk.spec.name).toContain('RF11');
  });
});

describe('unix: the interrupt key', () => {
  it('RUB OUT (DEL) stops the command; the shell carries on', () => {
    const m = machine('v6');
    login(m, 0, 'dmr');
    m.sim.runUntilTrue(() => m.unix.tty(0).wantsLine, { maxTime: m.sim.now + minutes(1) });
    typeRaw(m, 0, 'sleep 100\r');
    m.sim.runFor(sec(3));
    expect(m.unix.kernel.live.some((p) => p.name === 'sleep')).toBe(true);
    m.ttys[0].typist.strokes([{ key: 'rubout', ch: '\u007f' }]);
    m.sim.runFor(sec(3));
    expect(m.unix.kernel.live.some((p) => p.name === 'sleep')).toBe(false);
    typeLine(m, 0, 'echo still here');
    expect(paper(m, 0)).toContain('STILL HERE');
  });
});

describe('unix: a VT100 on the same kernel (Z puts five on a VAX)', () => {
  it('logs in in lower case, and the pipe bar is typed as itself', async () => {
    const { GlassTerminal, GlassTypist } = await import('../terminal/glass');
    const sim = new Sim({ seed: 2 });
    sim.calendar = { year: 1979, month: 1, day: 16 };
    sim.clockStart = 10;
    const unix = new UnixSystem(sim, { hostname: 'research', edition: 'v7', users: [{ name: 'dmr', uid: 7 }], lines: 1 });
    const vt = new GlassTerminal(sim, { kind: 'vt100' });
    unix.attach(0, vt.port);
    const op = new GlassTypist(sim, vt, { cps: 8 });
    const wait = () => sim.runUntilTrue(() => unix.tty(0).wantsLine, { maxTime: sim.now + minutes(1) });
    wait();
    op.type('dmr\n');
    sim.runFor(sec(2));
    wait();
    op.type('who | wc -l\n');
    sim.runFor(sec(2));
    wait();
    const screen = vt.screen.text();
    expect(screen).toContain('login: dmr');
    expect(screen).toMatch(/\$ who \| wc -l\s+1\s+\$/);
  });
});
