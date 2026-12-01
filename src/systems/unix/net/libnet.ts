/**
 * The socket calls and the network library for programs written here in
 * TypeScript (as libc.ts is for files): each is a generator to `yield*`, and
 * everything goes through system calls, so the kernel sees and charges for
 * every one.
 *
 *   const s = yield* socket();                          // AF_INET, SOCK_STREAM
 *   const h = yield* gethostbyname('birch');            // /etc/hosts (4.2BSD) or a name server (4.3BSD)
 *   if (typeof h === 'string') { yield* eprint('birch: unknown host\n'); return 1; }
 *   if ((yield* connect(s, h.addr, 7)) < 0) …
 *   yield* write(s, 'hello\n');
 *   const back = yield* read(s, 512);
 *
 * gethostbyname in 4.2BSD read /etc/hosts a line at a time ("address
 * official-name aliases…", '#' to the end of a line a comment), comparing
 * names exactly. With /etc/resolv.conf present (4.3BSD and later), it asks
 * the name server it names, and reads /etc/hosts only if none is running.
 */
import { ip, ipText, type IpAddr } from '../../net/tcpip';
import { readFile, stat } from '../libc';
import { type Gen } from '../program';
import { AF_INET, SOCK_STREAM } from './socket';

export const socket = function* (domain = AF_INET, type = SOCK_STREAM, protocol = 0): Gen<number> {
  return (yield { sys: 'socket', domain, type, protocol }) as number;
};

/** bind(s, addr, port): addr 0 (INADDR_ANY) for every address the machine has. */
export const bind = function* (fd: number, addr: IpAddr | string, port: number): Gen<number> {
  return (yield { sys: 'bind', fd, addr, port }) as number;
};

export const listen = function* (fd: number, backlog = 5): Gen<number> {
  return (yield { sys: 'listen', fd, backlog }) as number;
};

/** The next connection on a listening socket: a new descriptor (sleeps until one comes). */
export const accept = function* (fd: number): Gen<number> {
  return (yield { sys: 'accept', fd }) as number;
};

/** Open a connection (TCP's handshake); sleeps until it is made or refused. */
export const connect = function* (fd: number, addr: IpAddr | string, port: number): Gen<number> {
  return (yield { sys: 'connect', fd, addr, port }) as number;
};

export const shutdown = function* (fd: number, how: number): Gen<number> {
  return (yield { sys: 'shutdown', fd, how }) as number;
};

export const getpeername = function* (fd: number): Gen<{ addr: IpAddr; port: number } | number> {
  return (yield { sys: 'getpeername', fd }) as { addr: IpAddr; port: number } | number;
};

export const getsockname = function* (fd: number): Gen<{ addr: IpAddr; port: number } | number> {
  return (yield { sys: 'getsockname', fd }) as { addr: IpAddr; port: number } | number;
};

/** Which of these descriptors can be read (or written) without waiting; sleeps until one can, or `timeout` µs pass. */
export const select = function* (read: number[], write: number[] = [], timeout: number | null = null): Gen<{ read: number[]; write: number[] } | number> {
  return (yield { sys: 'select', read, write, timeout }) as { read: number[]; write: number[] } | number;
};

export const gethostname = function* (): Gen<string> {
  return (yield { sys: 'gethostname' }) as string;
};

/** Write all of it (a socket may take it in pieces). Bytes written, or -errno. */
export function* writeAll(fd: number, data: string): Gen<number> {
  let done = 0;
  while (done < data.length) {
    const r = (yield { sys: 'write', fd, data: data.slice(done) }) as number;
    if (r < 0) return done || r;
    if (r === 0) break;
    done += r;
  }
  return done;
}

// ---- names ------------------------------------------------------------------------------------------------------------------------

/** A host as gethostbyname gives it (struct hostent: h_name, h_aliases, h_addr). */
export interface HostEntry {
  name: string;
  aliases: string[];
  /** The first address (h_addr), and all of them. */
  addr: IpAddr;
  addrs: IpAddr[];
  /** Where the answer came from. */
  via: 'hosts' | 'dns' | 'number';
}

/** /etc/hosts: one host a line, the address, its official name, then any aliases. */
export function parseEtcHosts(text: string): HostEntry[] {
  const out: HostEntry[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [a, name, ...aliases] = line.split(/\s+/);
    let addr: IpAddr;
    try {
      addr = ip(a);
    } catch {
      continue;
    }
    if (!name) continue;
    out.push({ name, aliases, addr, addrs: [addr], via: 'hosts' });
  }
  return out;
}

/** inet_addr: a dotted number, or null. */
export function inetAddr(s: string): IpAddr | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return null;
  try {
    return ip(s);
  } catch {
    return null;
  }
}

function* fromHostsFile(name: string): Gen<HostEntry | 'HOST_NOT_FOUND'> {
  const text = yield* readFile('/etc/hosts');
  if (typeof text !== 'string') return 'HOST_NOT_FOUND';
  // 4.2BSD compared each name exactly (strcmp)
  const e = parseEtcHosts(text).find((h) => h.name === name || h.aliases.includes(name));
  return e ?? 'HOST_NOT_FOUND';
}

/**
 * gethostbyname: a host's addresses by its name, or why not ('HOST_NOT_FOUND',
 * 'TRY_AGAIN', 'NO_RECOVERY', 'NO_ADDRESS': 4.3BSD's h_errno).
 */
export function* gethostbyname(name: string): Gen<HostEntry | string> {
  const n = inetAddr(name);
  if (n !== null) return { name, aliases: [], addr: n, addrs: [n], via: 'number' };
  const conf = yield* stat('/etc/resolv.conf');
  if (typeof conf !== 'number') {
    const r = (yield { sys: 'resolve', name }) as { name: string; aliases: string[]; addresses: IpAddr[] } | string | number;
    if (typeof r === 'object' && r) return { name: r.name, aliases: r.aliases, addr: r.addresses[0], addrs: [...r.addresses], via: 'dns' };
    if (r !== 'NO_RECOVERY') return typeof r === 'string' ? r : 'TRY_AGAIN';
  }
  return yield* fromHostsFile(name);
}

/** gethostbyaddr, from /etc/hosts: the name for an address, or null. */
export function* gethostbyaddr(addr: IpAddr): Gen<HostEntry | null> {
  const text = yield* readFile('/etc/hosts');
  if (typeof text !== 'string') return null;
  return parseEtcHosts(text).find((h) => h.addr === addr) ?? null;
}

/** getservbyname: a service's port from /etc/services ('login', 'tcp' → 513), or null. */
export function* getservbyname(name: string, proto = 'tcp'): Gen<number | null> {
  const text = yield* readFile('/etc/services');
  if (typeof text !== 'string') return null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [svc, pp, ...aliases] = line.split(/\s+/);
    const [port, pr] = (pp ?? '').split('/');
    if (pr === proto && (svc === name || aliases.includes(name))) return Number(port) || null;
  }
  return null;
}

/** '192.0.2.2' (inet_ntoa). */
export const inetNtoa = (a: IpAddr): string => ipText(a >>> 0);
