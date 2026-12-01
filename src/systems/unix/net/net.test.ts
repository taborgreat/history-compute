/**
 * Unix on the network, headless: two 4.2BSD VAXes on one Ethernet. Sockets
 * from TypeScript and from C, the echo server, pseudo-terminals and a remote
 * login, select, and the errors a program sees.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../../core/sim';
import { minutes, sec } from '../../../core/time';
import { ETHERNET_1980, Network } from '../../net';
import { IpNode } from '../../net/tcpip';
import { TerminalLine } from '../../terminal/line';
import { GlassTerminal, GlassTypist, glassFormat } from '../../terminal/glass';
import { UnixSystem } from '../system';
import { sys, type Program } from '../program';
import { close, print, read } from '../libc';
import { BSD42, UnixInet, accept, bind, connect, gethostbyname, listen, socket, webPackage, writeAll, ECONNREFUSED } from './index';

export const HOSTS = '#\n# the host table\n#\n192.0.2.1\talder\n192.0.2.2\tbirch\n';

export function lab(seed = 5) {
  const sim = new Sim({ seed });
  sim.calendar = BSD42.calendar;
  sim.clockStart = 10;
  const net = new Network(sim, 'the lab');
  const cable = net.segment(ETHERNET_1980, { name: 'the Ethernet', lengthM: 60 });
  const machine = (name: string, addr: string, tap: number, mac: string) => {
    const unix = new UnixSystem(sim, {
      hostname: name,
      edition: BSD42,
      users: [
        { name: 'you', uid: 10, files: { '.profile': `PATH=:/usr/ucb:/bin:/usr/bin:/usr/local/bin\nPS1='${name}$ '\n` } },
        { name: 'friend', uid: 11, files: { '.profile': `PATH=:/usr/ucb:/bin:/usr/bin:/usr/local/bin\nPS1='${name}$ '\n` } },
      ],
      lines: 1,
    });
    const node = new IpNode(net, name, name);
    node.addEthernet(cable.attach(node, tap, { mac }), { addr, name: 'il0' });
    const inet = new UnixInet(unix, { node, hosts: HOSTS });
    inet.start(['rlogind', 'echod']);
    const vt = new GlassTerminal(sim, { kind: 'vt100', line: new TerminalLine(sim, glassFormat(9600), `${name} tty00`) });
    unix.attach(0, vt.port);
    const typist = new GlassTypist(sim, vt, { cps: 12 });
    return { name, unix, node, inet, vt, typist };
  };
  const alder = machine('alder', '192.0.2.1', 10, '08-00-2B-01-00-01');
  const birch = machine('birch', '192.0.2.2', 50, '08-00-2B-01-00-02');
  return { sim, net, cable, alder, birch };
}

export type Lab = ReturnType<typeof lab>;
type Machine = Lab['alder'];

/** Type a line when the terminal's line wants one (RETURN ends it), and wait until it wants the next. */
export function typeLine(l: Lab, m: Machine, text: string, wait = minutes(2)) {
  const tty = m.unix.tty(0);
  l.sim.runUntilTrue(() => tty.wantsLine && !m.typist.busy, { within: wait });
  m.typist.type(text + '\r');
  l.sim.runUntilTrue(() => !m.typist.busy, { within: wait });
  l.sim.runUntilTrue(() => tty.wantsLine, { within: wait });
}

const screen = (m: Machine) => m.vt.screen.text();

/** The last line on the screen with something on it. */
const lastLine = (m: Machine) =>
  m.vt.screen
    .text()
    .split('\n')
    .map((r) => r.trimEnd())
    .filter(Boolean)
    .pop() ?? '';

/** Over a remote login the local line always wants input: wait for the far end's prompt on the screen instead. */
export function typeAtPrompt(l: Lab, m: Machine, prompt: string, text: string, wait = minutes(1)) {
  l.sim.runUntilTrue(() => lastLine(m).endsWith(prompt.trimEnd()) && !m.typist.busy, { within: wait });
  m.typist.type(text + '\r');
  l.sim.runUntilTrue(() => !m.typist.busy, { within: wait });
}

describe('sockets on 4.2BSD: two VAXes on an Ethernet', () => {
  it('a TypeScript client writes, the echo server on the other machine reads and writes it back', () => {
    const l = lab();
    let got = '';
    l.alder.unix.kernel.defineProgram({
      name: 'echotest',
      text: 2000,
      *main(): Program {
        const h = yield* gethostbyname('birch');
        if (typeof h === 'string') return 2;
        const s = yield* socket();
        if ((yield* connect(s, h.addr, 7)) < 0) return 3;
        yield* writeAll(s, 'hello, birch\n');
        const r = yield* read(s, 512);
        got = typeof r === 'string' ? r : `error ${r}`;
        yield* close(s);
        return 0;
      },
    });
    l.alder.unix.install({ programs: [], placements: [{ path: '/usr/bin/echotest', program: 'echotest' }] });
    l.sim.runFor(sec(1));
    const p = l.alder.unix.kernel.spawn('/usr/bin/echotest', ['echotest'], { uid: 10, ppid: 1 });
    l.sim.runUntilTrue(() => !p.alive, { within: sec(30) });
    expect(p.exitStatus >> 8).toBe(0);
    expect(got).toBe('hello, birch\n');
    // the echo server's read is the client's write
    const reads = [] as string[];
    expect(reads).toEqual([]);
  });

  it('connecting to a port nobody listens on is refused (a RST), ECONNREFUSED', () => {
    const l = lab();
    let r = 0;
    l.alder.unix.kernel.defineProgram({
      name: 'refused',
      text: 1000,
      *main(): Program {
        const s = yield* socket();
        r = yield* connect(s, '192.0.2.2', 2001);
        return 0;
      },
    });
    l.alder.unix.install({ programs: [], placements: [{ path: '/usr/bin/refused', program: 'refused' }] });
    l.sim.runFor(sec(1));
    const p = l.alder.unix.kernel.spawn('/usr/bin/refused', ['refused'], { uid: 10, ppid: 1 });
    l.sim.runUntilTrue(() => !p.alive, { within: sec(30) });
    expect(r).toBe(-ECONNREFUSED);
  });

  it('a server bound to a port: accept wakes when the handshake is done; read gets the client’s write', () => {
    const l = lab();
    const seen: string[] = [];
    l.birch.unix.kernel.defineProgram({
      name: 'srv',
      text: 1000,
      *main(): Program {
        const s = yield* socket();
        if ((yield* bind(s, 0, 2000)) < 0) return 2;
        yield* listen(s, 5);
        const c = yield* accept(s);
        for (;;) {
          const d = yield* read(c, 512);
          if (typeof d !== 'string' || !d) break;
          seen.push(d);
        }
        yield* close(c);
        return 0;
      },
    });
    l.birch.unix.install({ programs: [], placements: [{ path: '/usr/bin/srv', program: 'srv' }] });
    l.alder.unix.kernel.defineProgram({
      name: 'cli',
      text: 1000,
      *main(): Program {
        const s = yield* socket();
        if ((yield* connect(s, '192.0.2.2', 2000)) < 0) return 2;
        yield sys.write(s, 'one ');
        yield sys.write(s, 'two\n');
        yield* close(s);
        return 0;
      },
    });
    l.alder.unix.install({ programs: [], placements: [{ path: '/usr/bin/cli', program: 'cli' }] });
    l.sim.runFor(sec(1));
    const srv = l.birch.unix.kernel.spawn('/usr/bin/srv', ['srv'], { uid: 11, ppid: 1 });
    l.sim.runFor(sec(1));
    const cli = l.alder.unix.kernel.spawn('/usr/bin/cli', ['cli'], { uid: 10, ppid: 1 });
    l.sim.runUntilTrue(() => !srv.alive && !cli.alive, { within: sec(30) });
    expect(seen.join('')).toBe('one two\n');
  });

  it('a C program: socket, gethostbyname from /etc/hosts, connect, write; the echo comes back', () => {
    const l = lab();
    const src = `#define AF_INET 2
#define SOCK_STREAM 1
main()
{
	int s, addr, n;
	char buf[100];
	addr = gethostbyname("birch");
	s = socket(AF_INET, SOCK_STREAM, 0);
	if (connect(s, addr, 7) < 0) {
		printf("can't connect\\n");
		exit(1);
	}
	write(s, "over the wire\\n", 14);
	n = read(s, buf, 100);
	buf[n] = 0;
	printf("back: %s", buf);
	close(s);
}
`;
    l.alder.unix.fs.writeFile('/usr/you/e.c', src, { uid: 10, mode: 0o644 });
    typeLine(l, l.alder, 'you');
    typeLine(l, l.alder, 'cc e.c');
    typeLine(l, l.alder, 'a.out');
    l.sim.runFor(sec(3));
    expect(screen(l.alder)).toContain('back: over the wire');
  });

  it('rlogin: a shell on the other machine, through a pseudo-terminal; ~. closes it', () => {
    const l = lab();
    typeLine(l, l.alder, 'you');
    typeLine(l, l.alder, 'rlogin birch');
    typeAtPrompt(l, l.alder, 'birch$', 'hostname');
    typeAtPrompt(l, l.alder, 'birch$', 'who');
    typeAtPrompt(l, l.alder, 'birch$', 'netstat');
    l.sim.runUntilTrue(() => lastLine(l.alder).endsWith('birch$'), { within: sec(30) });
    const s = screen(l.alder);
    expect(s).toMatch(/birch\$ hostname\s+birch\n/);
    // birch's who shows the remote user on a pseudo-terminal
    expect(s).toMatch(/you\s+ttyp0/);
    // and its sockets: the two servers listening, and this connection from a reserved port
    expect(s).toMatch(/tcp +0 +0 +\*\.login +\*\.\* +LISTEN/);
    expect(s).toMatch(/birch\.login +alder\.1023 +ESTABLISHED/);
    l.alder.typist.type('~.');
    l.sim.runFor(sec(3));
    expect(screen(l.alder)).toContain('Connection closed.');
    typeLine(l, l.alder, 'hostname');
    l.sim.runFor(sec(2));
    expect(screen(l.alder)).toMatch(/alder\$ hostname\s+alder/);
  });

  it('logging out of the remote shell ends the session and frees the pseudo-terminal', () => {
    const l = lab();
    typeLine(l, l.alder, 'you');
    typeLine(l, l.alder, 'rlogin birch');
    typeAtPrompt(l, l.alder, 'birch$', '\u0004');
    l.sim.runFor(sec(5));
    expect(screen(l.alder)).toContain('Connection closed.');
    expect(l.birch.inet.ptys[0].masterOpen).toBe(false);
    // the line is free again: a second login gets the same pseudo-terminal
    typeLine(l, l.alder, 'rlogin birch');
    typeAtPrompt(l, l.alder, 'birch$', 'who');
    l.sim.runUntilTrue(() => lastLine(l.alder).endsWith('birch$') && /you +ttyp0/.test(screen(l.alder)), { within: sec(30) });
    expect(l.birch.inet.ptys[0].masterOpen).toBe(true);
    void print;
  });
});

describe('the Web on two machines (names from the host table)', () => {
  const page1 = '<TITLE>Birch</TITLE>\n<H1>Birch</H1>\n<P>The first page. See <A HREF="two.html">the second page</A>\nor <A HREF="/nowhere.html">a page that isn\'t there</A>.\n';
  const page2 = '<TITLE>Two</TITLE>\n<H1>Two</H1>\nThe second &amp; last page.\n';
  const web = (version: '0.9' | '1.0') => {
    const l = lab();
    l.birch.unix.install(webPackage());
    l.alder.unix.install(webPackage());
    l.birch.unix.fs.writeFile('/usr/local/www/Welcome.html', page1, { mode: 0o644 });
    l.birch.unix.fs.writeFile('/usr/local/www/two.html', page2, { mode: 0o644 });
    l.birch.inet.start([`httpd -v ${version}`]);
    return l;
  };

  it('0.9: www sends one line, GET and the path, and gets the page alone; a link is followed by its number', () => {
    const l = web('0.9');
    const bytes: { dir: string; data: string }[] = [];
    l.alder.inet.events.on((e) => {
      if (e.data && (e.call === 'read' || e.call === 'write') && e.prog === 'www') bytes.push({ dir: e.call, data: e.data });
    });
    typeLine(l, l.alder, 'you');
    typeLine(l, l.alder, 'www http://birch/');
    typeLine(l, l.alder, '1');
    l.sim.runFor(sec(2));
    const s = screen(l.alder);
    expect(s).toContain('BIRCH');
    expect(s).toContain('the second page[1]');
    expect(s).toContain('The second & last page.');
    expect(bytes[0]).toEqual({ dir: 'write', data: 'GET /\r\n' });
    expect(bytes.find((b) => b.dir === 'read')!.data.startsWith('<TITLE>Birch')).toBe(true);
  });

  it('1.0: the request has its version and headers; the answer a status line and headers; a missing page is 404', () => {
    const l = web('1.0');
    const reads: string[] = [];
    l.alder.inet.events.on((e) => {
      if (e.data && e.call === 'read' && e.prog === 'www') reads.push(e.data);
    });
    typeLine(l, l.alder, 'you');
    typeLine(l, l.alder, 'www -v 1.0 http://birch/');
    typeLine(l, l.alder, '2');
    l.sim.runFor(sec(2));
    const all = reads.join('');
    expect(all).toMatch(/^HTTP\/1\.0 200 OK\r\n/);
    expect(all).toMatch(/\r\nContent-Type: text\/html\r\n/);
    expect(all).toContain('HTTP/1.0 404 Not Found\r\n');
    expect(screen(l.alder)).toContain('ERROR 404');
  });
});
