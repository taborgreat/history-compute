/**
 * The network programs of 4.2BSD (1983), written here in TypeScript to run
 * as processes on the bench's Unix (each one's work is system calls the
 * kernel sees and charges for):
 *
 *   /etc/rlogind      the remote login server, port 513 ("login")
 *   /usr/ucb/rlogin   its client, set-user-id root (only root may bind a port below 1024)
 *   /etc/echod        the echo server, port 7 (RFC 862, Postel, May 1983)
 *   /bin/hostname     the machine's name
 *   /usr/ucb/netstat  the sockets, as `netstat -a` listed them
 *
 * The remote login protocol (RFC 1282 wrote down what 4.2BSD did): the
 * client connects from a reserved port and sends a NUL, the user's name
 * here, the name to log in as there, and the terminal type and speed, each
 * ended by a NUL; the server answers with one NUL and from then on the
 * connection carries keystrokes one way and the session's output the other.
 * rlogind takes a pseudo-terminal, starts login on its slave, and copies
 * bytes between the connection and the master, waiting in select for
 * whichever has something. rlogin puts the local terminal in raw mode (the
 * far end does the echoing) and runs as two processes, one reading the
 * keyboard and one reading the connection; "~." at the start of a line
 * ends the session.
 */
import { STARTUP } from '../bin/cmds';
import { parseTtys } from '../bin/init';
import type { Edition } from '../editions';
import { EADDRINUSE } from './errno';
import { close, compute, eprint, fork, getuid, gtty, open, passwd, print, read, seek, wait, write } from '../libc';
import { sys, type Exec, type Gen, type NativeProgram, type Program, type TtyModes } from '../program';
import type { UnixPackage } from '../system';
import { ipText, type IpAddr } from '../../net/tcpip';
import { netErrText } from './errno';
import { accept, bind, connect, getpeername, gethostbyaddr, gethostbyname, gethostname, getservbyname, listen, select, shutdown, socket, writeAll } from './libnet';
import { IPPORT_RESERVED } from './socket';

const SIGKILL = 9;

/** Run `child` in a grandchild that belongs to init, so nobody has to wait for it (the parent waits only for the brief middle process). */
export function* detach(child: () => Program): Gen<number> {
  const pid = yield* fork(function* (): Program {
    yield* fork(child);
    return 0;
  });
  if (pid > 0) {
    for (;;) {
      const r = yield* wait();
      if (typeof r === 'number' || r.pid === pid) break;
    }
  }
  return pid;
}

/** A NUL-ended string from a descriptor, read a byte at a time (rlogind's getstr). */
function* getstr(fd: number, max = 64): Gen<string | null> {
  let s = '';
  for (;;) {
    const c = yield* read(fd, 1);
    if (typeof c !== 'string' || !c) return null;
    if (c === '\0') return s;
    if (s.length < max) s += c;
  }
}

/** Clear a terminal line's entry in utmp (the user has gone). */
function* clearUtmp(e: Edition, line: string): Gen<void> {
  const tt = yield* readText('/etc/ttys');
  const lines = parseTtys(tt, e);
  const slot = lines.findIndex((l) => l.line === line);
  if (slot < 0 || e.who !== 'v7') return;
  const fd = yield* open(e.utmp, 1);
  if (fd < 0) return;
  yield* seek(fd, slot * 20, 0);
  yield* write(fd, '\0'.repeat(20));
  yield* close(fd);
}

function* readText(path: string): Gen<string> {
  const fd = yield* open(path, 0);
  if (fd < 0) return '';
  let out = '';
  for (;;) {
    const s = yield* read(fd, 512);
    if (typeof s !== 'string' || !s) break;
    out += s;
  }
  yield* close(fd);
  return out;
}

// ---- rlogind ----------------------------------------------------------------------------------------------------------------------

export function* rlogind(x: Exec): Program {
  yield sys.signal(1, 'ignore');
  yield sys.signal(2, 'ignore');
  yield* compute(STARTUP);
  const port = (yield* getservbyname('login', 'tcp')) ?? 513;
  const s = yield* socket();
  if (s < 0) return 1;
  if ((yield* bind(s, 0, port)) < 0) {
    yield* eprint('rlogind: bind: Address already in use\n');
    return 1;
  }
  yield* listen(s, 5);
  for (;;) {
    const f = yield* accept(s);
    if (f < 0) continue;
    yield* detach(function* (): Program {
      yield sys.close(s);
      return yield* session(f, x.edition);
    });
    yield sys.close(f);
  }
}

/** One remote login: check the caller, take a pseudo-terminal, start login on it, and copy bytes both ways. */
function* session(f: number, e: Edition): Program {
  const fatal = function* (msg: string): Gen<number> {
    yield* write(f, `\u0001rlogind: ${msg}.\r\n`);
    return 1;
  };
  const first = yield* read(f, 1);
  if (first !== '\0') return 1;
  const peer = yield* getpeername(f);
  if (typeof peer === 'number') return 1;
  const host = yield* gethostbyaddr(peer.addr);
  if (!host) return yield* fatal(`Host name for your address (${ipText(peer.addr)}) unknown`);
  // only a program the super-user started can have a port below 1024, so the names that follow can be believed
  if (peer.port >= IPPORT_RESERVED) return yield* fatal('Permission denied');
  const ruser = yield* getstr(f);
  const luser = yield* getstr(f);
  const term = yield* getstr(f);
  if (ruser === null || luser === null || term === null) return 1;
  yield* write(f, '\0');
  // the first free pseudo-terminal
  let p = -1;
  let line = '';
  for (const c of '0123456789abcdef') {
    p = yield* open(`/dev/ptyp${c}`, 2);
    if (p >= 0) {
      line = `ttyp${c}`;
      break;
    }
    if (p === -2) break; // no more of them (ENOENT)
  }
  if (p < 0) return yield* fatal('All network ports in use');
  // the session: login on the slave, which becomes its terminal
  yield* fork(function* (): Program {
    yield sys.close(f);
    yield sys.close(p);
    const t = yield* open(`/dev/${line}`, 2);
    if (t < 0) return 1;
    for (const fd of [0, 1, 2]) if (fd !== t) yield sys.dup2(t, fd);
    if (t > 2) yield sys.close(t);
    yield sys.exec('/bin/login', ['login', luser]);
    yield* print('rlogind: /bin/login: no login\r\n');
    return 1;
  });
  // copy keystrokes in and output out, waiting for whichever side has something
  for (;;) {
    const r = yield* select([f, p]);
    if (typeof r === 'number') break;
    if (r.read.includes(f)) {
      const d = yield* read(f, 1024);
      if (typeof d !== 'string' || !d) break;
      yield* writeAll(p, d);
    }
    if (r.read.includes(p)) {
      const d = yield* read(p, 1024);
      if (typeof d !== 'string' || !d) break;
      if ((yield* writeAll(f, d)) < 0) break;
    }
  }
  // the user has gone (or the connection has): clear the line in utmp, hang the line up, close
  yield* clearUtmp(e, line);
  yield sys.close(p);
  yield* shutdown(f, 2);
  yield sys.close(f);
  return 0;
}

// ---- rlogin ---------------------------------------------------------------------------------------------------------------------------

export function* rlogin(x: Exec): Program {
  yield* compute(STARTUP);
  const args = x.argv.slice(1);
  let host = '';
  let ruserArg = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-l') ruserArg = args[++i] ?? '';
    else if (!host) host = args[i];
  }
  // 4.2BSD: a link named for the host ('birch') logs in there
  const called = (x.argv[0] ?? '').split('/').pop() ?? '';
  if (!host && called !== 'rlogin') host = called;
  if (!host) {
    yield* eprint('usage: rlogin host [ -l username ]\n');
    return 1;
  }
  const uid = yield* getuid();
  const me = (yield* passwd(x.edition)).find((u) => u.uid === uid);
  if (!me) {
    yield* eprint('Who are you?\n');
    return 1;
  }
  const luser = me.name;
  const ruser = ruserArg || luser;
  const term = `${x.envp.TERM ?? 'vt100'}/9600`;
  const port = (yield* getservbyname('login', 'tcp')) ?? 513;
  const h = yield* gethostbyname(host);
  if (typeof h === 'string') {
    yield* eprint(`${host}: unknown host\n`);
    return 1;
  }
  // rresvport: a port below 1024, from 1023 down (this program is set-user-id root for it)
  const s = yield* socket();
  if (s < 0) {
    yield* eprint('socket: no sockets\n');
    return 1;
  }
  let lport = IPPORT_RESERVED - 1;
  for (; lport >= IPPORT_RESERVED / 2; lport--) {
    const r = yield* bind(s, 0, lport);
    if (r === 0) break;
    if (r !== -EADDRINUSE) {
      yield* eprint(`rlogin: bind: ${netErrText(r)}\n`);
      return 1;
    }
  }
  // the port is ours: be the user again
  yield sys.setuid(uid);
  const c = yield* connect(s, h.addr, port);
  if (c < 0) {
    yield* eprint(`${h.name}: ${netErrText(c)}\n`);
    return 1;
  }
  yield* writeAll(s, `\0${luser}\0${ruser}\0${term}\0`);
  const ok = yield* read(s, 1);
  if (ok !== '\0') {
    // a refusal: the server's message follows
    for (;;) {
      const m = yield* read(s, 256);
      if (typeof m !== 'string' || !m) break;
      yield* print(m.replace(/^\u0001/, ''));
    }
    return 1;
  }
  // raw, no echo: every key goes to the other machine as it is typed, and it echoes
  const saved = yield* gtty(0);
  yield sys.stty(0, { raw: true, echo: false, crmod: false });
  const restore = function* (): Gen<void> {
    if (typeof saved !== 'number') yield sys.stty(0, saved as Partial<TtyModes>);
    else yield sys.stty(0, { raw: false, echo: true, crmod: true });
  };
  // the child reads the keyboard; this process reads the connection
  const kid = yield* fork(function* (): Program {
    let bol = true;
    let tilde = false;
    for (;;) {
      const k = yield* read(0, 64);
      if (typeof k !== 'string' || !k) break;
      let out = '';
      for (const ch of k) {
        if (tilde) {
          tilde = false;
          if (ch === '.') {
            if (out) yield* writeAll(s, out);
            yield* shutdown(s, 2);
            return 0;
          }
          if (ch !== '~') out += '~';
        } else if (bol && ch === '~') {
          tilde = true;
          continue;
        }
        out += ch;
        bol = ch === '\r' || ch === '\n' || ch === '\u0003' || ch === '\u0004' || ch === '\u0015';
      }
      if (out && (yield* writeAll(s, out)) < 0) break;
    }
    return 0;
  });
  for (;;) {
    const d = yield* read(s, 1024);
    if (typeof d !== 'string' || !d) break;
    yield* write(1, d);
  }
  yield* restore();
  if (kid > 0) {
    yield sys.kill(kid, SIGKILL);
    yield* wait();
  }
  yield sys.close(s);
  yield* print('Connection closed.\n');
  return 0;
}

// ---- echod --------------------------------------------------------------------------------------------------------------------------

/** RFC 862: "any data received is sent back", until the caller closes. One process per caller. */
export function* echod(): Program {
  yield sys.signal(1, 'ignore');
  yield sys.signal(2, 'ignore');
  yield* compute(STARTUP);
  const port = (yield* getservbyname('echo', 'tcp')) ?? 7;
  const s = yield* socket();
  if (s < 0 || (yield* bind(s, 0, port)) < 0) return 1;
  yield* listen(s, 5);
  for (;;) {
    const c = yield* accept(s);
    if (c < 0) continue;
    yield* detach(function* (): Program {
      yield sys.close(s);
      for (;;) {
        const d = yield* read(c, 1024);
        if (typeof d !== 'string' || !d) break;
        if ((yield* writeAll(c, d)) < 0) break;
      }
      yield sys.close(c);
      return 0;
    });
    yield sys.close(c);
  }
}

// ---- hostname, netstat -----------------------------------------------------------------------------------------------------------

export function* hostname(): Program {
  yield* compute(STARTUP / 2);
  yield* print(`${yield* gethostname()}\n`);
  return 0;
}

/** netstat -a: every socket, with names from /etc/hosts and /etc/services where they have them. */
export function* netstat(): Program {
  yield* compute(STARTUP * 4);
  const rows = (yield { sys: 'netstat' }) as { recvQ: number; sendQ: number; local: { addr: IpAddr; port: number } | null; foreign: { addr: IpAddr; port: number } | null; state: string }[] | number;
  if (typeof rows === 'number') {
    yield* eprint('netstat: no network\n');
    return 1;
  }
  const hosts = yield* readText('/etc/hosts');
  const services = yield* readText('/etc/services');
  const hostName = (a: IpAddr) => {
    for (const l of hosts.split('\n')) {
      const [ad, n] = l.replace(/#.*/, '').trim().split(/\s+/);
      if (n && ad === ipText(a)) return n;
    }
    return ipText(a);
  };
  const svc = (p: number) => {
    for (const l of services.split('\n')) {
      const [n, pp] = l.replace(/#.*/, '').trim().split(/\s+/);
      if (n && pp === `${p}/tcp`) return n;
    }
    return String(p);
  };
  const at = (e: { addr: IpAddr; port: number } | null) => (e ? `${e.addr ? hostName(e.addr) : '*'}.${svc(e.port)}` : '*.*');
  let out = 'Active connections (including servers)\nProto Recv-Q Send-Q  Local Address      Foreign Address    (state)\n';
  for (const r of rows) out += `tcp    ${String(r.recvQ).padStart(6)} ${String(r.sendQ).padStart(6)}  ${at(r.local).padEnd(18)} ${at(r.foreign).padEnd(18)} ${r.state}\n`;
  yield* print(out);
  return 0;
}

// ---- the package ----------------------------------------------------------------------------------------------------------------------

export const NET_PROGRAMS: NativeProgram[] = [
  { name: 'rlogind', main: rlogind, text: 9200, data: 1400, bss: 2600 },
  { name: 'rlogin', main: rlogin, text: 7800, data: 1100, bss: 2300 },
  { name: 'echod', main: echod, text: 2600, data: 300, bss: 1100 },
  { name: 'hostname', main: hostname, text: 600 },
  { name: 'netstat', main: netstat, text: 11000, data: 2000, bss: 3000 },
];

/** The network programs, where 4.2BSD kept them (rlogin set-user-id root). */
export function bsdNetPackage(): UnixPackage {
  return {
    programs: NET_PROGRAMS,
    placements: [
      { path: '/etc/rlogind', program: 'rlogind' },
      { path: '/usr/ucb/rlogin', program: 'rlogin', mode: 0o4755 },
      { path: '/etc/echod', program: 'echod' },
      { path: '/bin/hostname', program: 'hostname' },
      { path: '/usr/ucb/netstat', program: 'netstat' },
    ],
  };
}
