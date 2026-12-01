/**
 * The socket system calls (4.2BSD, 1983), as kernel code on the Unix kernel:
 *
 *   socket(domain, type, protocol)   a descriptor for a new socket (AF_INET, SOCK_STREAM: TCP)
 *   bind(fd, addr, port)             give it an address and port (port < 1024: the super-user only)
 *   listen(fd, backlog)              take connections on it (TCP answers SYNs from now on)
 *   accept(fd)                       the next connection TCP has opened: a new descriptor
 *   connect(fd, addr, port)          open a connection (TCP's handshake), sleeping until it is made
 *   shutdown(fd, how)                no more reading (0), writing (1: a FIN), or both (2)
 *   getsockname(fd), getpeername(fd) the two ends' addresses and ports
 *   select(read, write, timeout)     which descriptors can be read (written) without waiting
 *   gethostname()                    the machine's name
 *   resolve(name)                    (4.3BSD with a resolv.conf) a name server's answer: see inet.ts
 *
 * A struct sockaddr_in is passed as its two fields (addr, port): the bench's
 * C has no structs (see cnet.ts). read, write and close need nothing new:
 * the socket is an open file of kind 'socket' (socket.ts).
 */
import { ip, type IpAddr } from '../../net/tcpip';
import { EACCES, EBADF, EINVAL } from '../errno';
import { OpenFile, type FileOps } from '../file';
import type { Kernel } from '../kernel';
import type { Proc } from '../proc';
import { kcpu, kio, ksleep, type KGen, type Sys } from '../program';
import type { Tty } from '../tty';
import { EADDRINUSE, EADDRNOTAVAIL, EAFNOSUPPORT, EISCONN, ENETUNREACH, ENOTCONN, ENOTSOCK, EOPNOTSUPP, ESOCKTNOSUPPORT } from './errno';
import { UnixInet } from './inet';
import type { Pty } from './pty';
import { AF_INET, IPPORT_RESERVED, SOCK_INSTR, SOCK_STREAM, Socket, socketOps, type SockState } from './socket';

const num = (v: unknown) => Number(v) | 0;
/** An address given as a number, or as dotted text. */
const addrOf = (v: unknown): IpAddr => (typeof v === 'string' ? ip(v) : Number(v) >>> 0);

/** The socket behind a descriptor, or an error. */
function socketOf(k: Kernel, p: Proc, fd: number): Socket | number {
  const f = k.getFile(p, fd);
  if (!f) return -EBADF;
  if (f.ops.kind !== 'socket') return -ENOTSOCK;
  return f.ops.target as Socket;
}

function inetOf(k: Kernel): UnixInet {
  const inet = UnixInet.of(k);
  if (!inet) throw new Error(`${k.hostname} is not on a network`);
  return inet;
}

/** Can a descriptor be read (written) without waiting? Files always; terminals, pipes, sockets and pty masters by what they hold. */
function ready(inet: UnixInet, ops: FileOps, want: 'r' | 'w'): boolean {
  const t = ops.target as object;
  switch (ops.kind) {
    case 'socket':
      return want === 'r' ? (t as Socket).readable : (t as Socket).writable;
    case 'pty':
      return want === 'r' ? (t as Pty).readable : true;
    case 'tty': {
      if (want === 'w') return true;
      const tty = t as Tty;
      inet.watchTty(tty);
      return tty.canq.length > 0 || tty.raw.length > 0 || !tty.port;
    }
    case 'pipe': {
      const pipe = t as { buf: string; writers: number; readers: number; size: number };
      return want === 'r' ? pipe.buf.length > 0 || pipe.writers === 0 : pipe.buf.length < pipe.size || pipe.readers === 0;
    }
    default:
      return true;
  }
}

export function installSocketCalls(k: Kernel): void {
  if (k.syscalls.has('socket')) return;
  const def = (name: string, h: (k: Kernel, p: Proc, c: Sys) => KGen<unknown>) => k.defineSyscall(name, h);

  def('socket', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(SOCK_INSTR.create);
    const domain = num(c.domain ?? AF_INET);
    const type = num(c.type ?? SOCK_STREAM);
    let r: number;
    if (domain !== AF_INET) r = -EAFNOSUPPORT;
    else if (type !== SOCK_STREAM) r = -ESOCKTNOSUPPORT;
    else {
      const s = new Socket(inet, type);
      s.owner = p.name;
      inet.sockets.add(s);
      r = k.installFile(p, new OpenFile(socketOps(s), { read: true, write: true }));
      if (r < 0) inet.sockets.delete(s);
      inet.changed.emit();
    }
    inet.note({ p, call: 'socket', fd: r >= 0 ? r : null, sock: r >= 0 ? (k.getFile(p, r)?.ops.target as Socket) : null, args: `${domain === AF_INET ? 'AF_INET' : domain}, ${type === SOCK_STREAM ? 'SOCK_STREAM' : type}, ${num(c.protocol)}`, result: r });
    return r;
  });

  def('bind', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(SOCK_INSTR.bind);
    const fd = num(c.fd);
    const s = socketOf(k, p, fd);
    const addr = addrOf(c.addr ?? 0);
    const port = num(c.port);
    const r = typeof s === 'number' ? s : bindSocket(inet, p, s, addr, port);
    inet.note({ p, call: 'bind', fd, sock: typeof s === 'number' ? null : s, args: `${fd}, ${addr ? ipDot(addr) : 'INADDR_ANY'}, port ${port}`, result: r });
    return r;
  });

  def('listen', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(SOCK_INSTR.listen);
    const fd = num(c.fd);
    const s = socketOf(k, p, fd);
    let r = 0;
    if (typeof s === 'number') r = s;
    else if (s.state === 'connected' || s.state === 'connecting') r = -EISCONN;
    else if (s.state === 'listening') s.backlog = Math.min(5, Math.max(0, num(c.backlog)));
    else {
      // 4.2BSD: a socket not yet bound gets a port of the system's choosing
      if (!s.local) r = bindSocket(inet, p, s, 0, 0);
      if (r === 0) s.startListening(num(c.backlog));
    }
    inet.note({ p, call: 'listen', fd, sock: typeof s === 'number' ? null : s, args: `${fd}, ${num(c.backlog)}`, result: r });
    inet.changed.emit();
    return r;
  });

  def('accept', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(SOCK_INSTR.accept);
    const fd = num(c.fd);
    const s = socketOf(k, p, fd);
    if (typeof s === 'number') {
      inet.note({ p, call: 'accept', fd, args: `${fd}`, result: s });
      return s;
    }
    if (s.state !== 'listening') {
      inet.note({ p, call: 'accept', fd, sock: s, args: `${fd}`, result: -EINVAL });
      return -EINVAL;
    }
    while (!s.q.length) {
      if (s.state !== 'listening') return -EBADF;
      yield ksleep(s.cchan, k.pri.PZERO + 1, `${s.short()}: waiting for a connection`);
    }
    const so = s.q.shift()!;
    so.head = null;
    so.owner = p.name;
    const nfd = k.installFile(p, new OpenFile(socketOps(so), { read: true, write: true }));
    if (nfd < 0) {
      so.conn?.abort();
      so.close();
    }
    inet.note({ p, call: 'accept', fd, sock: nfd >= 0 ? so : s, args: `${fd}`, result: nfd >= 0 ? `${nfd} (from ${ipDot(so.remote!.addr)}.${so.remote!.port})` : nfd });
    inet.changed.emit();
    return nfd;
  });

  def('connect', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(SOCK_INSTR.connect);
    const fd = num(c.fd);
    const s = socketOf(k, p, fd);
    let addr = addrOf(c.addr ?? 0);
    const port = num(c.port);
    const args = `${fd}, ${ipDot(addr)}, port ${port}`;
    const end = (r: number, sock: Socket | null) => {
      inet.note({ p, call: 'connect', fd, sock, args, result: r });
      return r;
    };
    if (typeof s === 'number') return end(s, null);
    if (s.state === 'listening') return end(-EOPNOTSUPP, s);
    if (s.state === 'connected' || s.state === 'connecting') return end(-EISCONN, s);
    if (s.state === 'closed') return end(-EINVAL, s);
    if (!addr) addr = inet.addr; // 4.2BSD: INADDR_ANY means this machine
    if (!port) return end(-EADDRNOTAVAIL, s);
    const srcPort = s.local?.port ?? inet.ephemeral();
    if (!s.local) {
      s.local = { addr: 0, port: srcPort };
      inet.ports.set(srcPort, s);
    }
    const conn = inet.tcp.connect(addr, port, { srcPort, recvBuffer: s.rcvbuf });
    if (conn.state === 'CLOSED') {
      s.state = 'bound';
      return end(-ENETUNREACH, s);
    }
    s.state = 'connecting';
    s.adopt(conn);
    inet.note({ p, call: 'connect', fd, sock: s, args, result: 'SYN sent: sleeping until the handshake is done' });
    inet.changed.emit();
    const now = (): SockState => s.state;
    for (;;) {
      if (now() === 'connected') return end(0, s);
      if (s.error) {
        const e = s.error;
        s.error = 0;
        s.state = 'closed';
        inet.release(s);
        return end(-e, s);
      }
      if (now() !== 'connecting') return end(-ENOTCONN, s);
      yield ksleep(s.cchan, k.pri.PZERO + 1, `${s.short()}: connecting`);
    }
  });

  def('shutdown', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(150);
    const fd = num(c.fd);
    const s = socketOf(k, p, fd);
    const r = typeof s === 'number' ? s : s.shutdown(num(c.how));
    inet.note({ p, call: 'shutdown', fd, sock: typeof s === 'number' ? null : s, args: `${fd}, ${num(c.how)}`, result: r });
    return r;
  });

  // eslint-disable-next-line require-yield
  def('getsockname', function* (k, p, c) {
    const s = socketOf(k, p, num(c.fd));
    if (typeof s === 'number') return s;
    const inet = inetOf(k);
    return { addr: s.local?.addr || inet.addr, port: s.local?.port ?? 0 };
  });

  // eslint-disable-next-line require-yield
  def('getpeername', function* (k, p, c) {
    const s = socketOf(k, p, num(c.fd));
    if (typeof s === 'number') return s;
    if (!s.remote || (s.state !== 'connected' && s.state !== 'connecting')) return -ENOTCONN;
    return { addr: s.remote.addr, port: s.remote.port };
  });

  def('select', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(200);
    const rfds = ((c.read as number[] | undefined) ?? []).map(num);
    const wfds = ((c.write as number[] | undefined) ?? []).map(num);
    const timeout = c.timeout === null || c.timeout === undefined ? null : Math.max(0, Number(c.timeout));
    for (const fd of [...rfds, ...wfds]) if (!k.getFile(p, fd)) return -EBADF;
    const deadline = timeout === null ? Infinity : k.sim.now + timeout;
    let timer: ReturnType<Kernel['after']> | null = null;
    try {
      for (;;) {
        const r = rfds.filter((fd) => ready(inet, k.getFile(p, fd)!.ops, 'r'));
        const w = wfds.filter((fd) => ready(inet, k.getFile(p, fd)!.ops, 'w'));
        if (r.length || w.length || k.sim.now >= deadline) return { read: r, write: w };
        if (deadline < Infinity && !timer) timer = k.after(deadline - k.sim.now, () => inet.selwakeup(), 'select times out');
        yield ksleep(inet.selwait, k.pri.PZERO + 1, 'select');
      }
    } finally {
      if (timer) k.sim.cancel(timer);
    }
  });

  // eslint-disable-next-line require-yield
  def('gethostname', function* (k) {
    return k.hostname;
  });

  // netstat read the protocol control blocks out of /dev/kmem with the kernel's name list; here the kernel hands over a copy
  def('netstat', function* (k) {
    const inet = inetOf(k);
    yield kcpu(2000);
    return [...inet.sockets].map((s) => ({
      recvQ: s.recvQueued,
      sendQ: s.sendQueued,
      local: s.local ? { addr: s.local.addr, port: s.local.port } : null,
      foreign: s.state === 'listening' ? null : s.remote,
      state: s.tcpState,
    }));
  });

  def('resolve', function* (k, p, c) {
    const inet = inetOf(k);
    yield kcpu(600);
    const name = String(c.name ?? '');
    const r = yield kio((done) => inet.resolve(name, (h) => done(h)), k.pri.PZERO + 1, `asking a name server for ${name}`);
    return r;
  });
}

/** bind's work: check the address and port, then take the port. */
function bindSocket(inet: UnixInet, p: Proc, s: Socket, addr: IpAddr, port: number): number {
  if (s.local || s.state !== 'unbound') return -EINVAL;
  if (addr && !inet.node.addresses.includes(addr)) return -EADDRNOTAVAIL;
  if (port && port < IPPORT_RESERVED && p.uid !== 0) return -EACCES;
  if (port && (inet.ports.has(port) || inet.tcp.isListening(port))) return -EADDRINUSE;
  const use = port || inet.ephemeral();
  s.local = { addr, port: use };
  s.state = 'bound';
  inet.ports.set(use, s);
  inet.changed.emit();
  return 0;
}

const ipDot = (a: IpAddr) => [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');

