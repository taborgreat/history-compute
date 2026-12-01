/**
 * The socket functions in a machine's C library, so a C program can talk
 * over the network (cc accepts them on a machine with sockets, and only
 * there):
 *
 *   s = socket(AF_INET, SOCK_STREAM, 0);     a descriptor, or -1
 *   bind(s, INADDR_ANY, 2000);               0, or -1
 *   listen(s, 5);
 *   c = accept(s, 0, 0);                     a new descriptor for the next connection
 *   addr = gethostbyname("birch");           its address (0 if unknown)
 *   connect(s, addr, 2000);                  0 once the handshake is done, or -1
 *   read(c, buf, n); write(s, buf, n);       the file calls, unchanged
 *   shutdown(s, 1); close(s);
 *   send(s, buf, n, 0); recv(s, buf, n, 0);  write and read with flags (none are honoured)
 *   gethostname(buf, len);
 *   select(nfds, &rmask, &wmask, 0, tv);     masks of descriptors (bit fd); tv: int[2], seconds and µs, or 0 to wait
 *
 * The bench's C has no structs, so where 4.2BSD passed a struct sockaddr_in
 * (family, port, address) and its length, these take the address and the
 * port themselves; gethostbyname returns the address (what h_addr held)
 * instead of a struct hostent; accept's two pointers, when not 0, get the
 * caller's address and port. The constants come from <sys/socket.h> and
 * <netinet/in.h>, which the bench's cc doesn't read: a program #defines
 * them (AF_INET 2, SOCK_STREAM 1, INADDR_ANY 0).
 */
import { defineCFunction, flush } from '../c/lib';
import type { Kernel } from '../kernel';
import { gethostbyname } from './libnet';

export function installCSockets(k: Kernel): void {
  const def = defineCFunction.bind(null, k);
  def('socket', function* (_m, [domain, type, proto]) {
    const r = (yield { sys: 'socket', domain: domain ?? 2, type: type ?? 1, protocol: proto ?? 0 }) as number;
    return r < 0 ? -1 : r;
  });
  def('bind', function* (_m, [s, addr, port]) {
    const r = (yield { sys: 'bind', fd: s ?? -1, addr: (addr ?? 0) >>> 0, port: port ?? 0 }) as number;
    return r < 0 ? -1 : 0;
  });
  def('listen', function* (_m, [s, backlog]) {
    const r = (yield { sys: 'listen', fd: s ?? -1, backlog: backlog ?? 5 }) as number;
    return r < 0 ? -1 : 0;
  });
  def('accept', function* (m, [s, from, portp]) {
    yield* flush(m);
    const r = (yield { sys: 'accept', fd: s ?? -1 }) as number;
    if (r < 0) return -1;
    if (from || portp) {
      const peer = (yield { sys: 'getpeername', fd: r }) as { addr: number; port: number } | number;
      if (typeof peer !== 'number') {
        if (from) m.store(from, m.word, peer.addr | 0);
        if (portp) m.store(portp, m.word, peer.port);
      }
    }
    return r;
  });
  def('connect', function* (m, [s, addr, port]) {
    yield* flush(m);
    const r = (yield { sys: 'connect', fd: s ?? -1, addr: (addr ?? 0) >>> 0, port: port ?? 0 }) as number;
    return r < 0 ? -1 : 0;
  });
  def('shutdown', function* (_m, [s, how]) {
    const r = (yield { sys: 'shutdown', fd: s ?? -1, how: how ?? 2 }) as number;
    return r < 0 ? -1 : 0;
  });
  def('gethostbyname', function* (m, [name]) {
    const h = yield* gethostbyname(m.str(name ?? 0));
    // an int holds an address on the VAX; on a 16-bit machine it would not
    return typeof h === 'string' ? 0 : m.wrap(h.addr | 0);
  });
  def('gethostname', function* (m, [buf, len]) {
    const name = (yield { sys: 'gethostname' }) as string;
    const n = Math.max(0, (len ?? 0) - 1);
    m.putBytes(buf ?? 0, name.slice(0, n) + '\0');
    return 0;
  });
  def('send', function* (m, [s, buf, n]) {
    const r = (yield { sys: 'write', fd: s ?? -1, data: m.bytes(buf ?? 0, n ?? 0) }) as number;
    return r < 0 ? -1 : r;
  });
  def('recv', function* (m, [s, buf, n]) {
    const r = (yield { sys: 'read', fd: s ?? -1, count: n ?? 0 }) as string | number;
    if (typeof r !== 'string') return -1;
    m.putBytes(buf ?? 0, r);
    return r.length;
  });
  def('select', function* (m, [nfds, rp, wp, _xp, tv]) {
    yield* flush(m);
    const maskOf = (p: number | undefined) => {
      const fds: number[] = [];
      if (!p) return fds;
      const mask = m.load(p, m.word);
      for (let fd = 0; fd < Math.min(nfds ?? 32, 32); fd++) if (mask & (1 << fd)) fds.push(fd);
      return fds;
    };
    const timeout = tv ? m.load(tv, m.word) * 1e6 + m.load(tv + m.word, m.word) : null;
    const r = (yield { sys: 'select', read: maskOf(rp), write: maskOf(wp), timeout }) as { read: number[]; write: number[] } | number;
    if (typeof r === 'number') return -1;
    const toMask = (fds: number[]) => fds.reduce((a, fd) => a | (1 << fd), 0);
    if (rp) m.store(rp, m.word, toMask(r.read));
    if (wp) m.store(wp, m.word, toMask(r.write));
    return r.read.length + r.write.length;
  });
}
