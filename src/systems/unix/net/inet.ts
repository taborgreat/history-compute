/**
 * One Unix machine on the internet (4.2BSD, 1983): its kernel joined to an
 * IP node of the network system (H4's IpNode on H3's Ethernet), with that
 * node's TCP and UDP, the socket system calls, pseudo-terminals, the C
 * library's socket functions, /etc/hosts, and the network programs (rlogin,
 * rlogind, the echo server).
 *
 *   const node = new IpNode(net, 'alder', 'alder');                     // the station lays out its network
 *   node.addEthernet(cable.attach(node, 20, { mac }), { addr: '192.0.2.1', name: 'il0' });
 *   const inet = new UnixInet(unix, { node, hosts: '192.0.2.1 alder\n192.0.2.2 birch\n' });
 *   inet.start(['rlogind', 'echod']);                                   // the daemons /etc/rc.local started
 *
 * Several machines on one sim each have their own; `UnixInet.of(kernel)`
 * finds a kernel's. The protocol work itself (TCP, IP, ARP, the Ethernet)
 * runs on the network system's events; the kernel's processes sleep on the
 * sockets and are woken as segments come in.
 */
import { Emitter } from '../../../core/emitter';
import type { Time } from '../../../core/time';
import { StubResolver, type HostEnt, type HostError } from '../../net/dns';
import { ipText, Tcp, Udp, type IpAddr, type IpNode, type TcpConnection } from '../../net/tcpip';
import type { Proc } from '../proc';
import type { UnixSystem } from '../system';
import { installSocketCalls } from './calls';
import { installCSockets } from './cnet';
import { netErrName } from './errno';
import { bsdNetPackage } from './programs';
import { installPtys, type Pty } from './pty';
import { IPPORT_RESERVED, IPPORT_USERRESERVED, type Socket } from './socket';
import type { Kernel } from '../kernel';

export interface UnixInetOptions {
  /** The machine's IP node, already on its network (the station lays the network out). */
  node: IpNode;
  /** Its TCP and UDP: made here if not given (one of each per node: a second Udp would take the first one's ports). */
  tcp?: Tcp;
  udp?: Udp;
  /** Socket buffers, bytes: 4.2BSD's tcp_sendspace and tcp_recvspace were 2048 (4.3BSD: 4096). */
  sendspace?: number;
  recvspace?: number;
  /** /etc/hosts ('192.0.2.1 alder' a line). */
  hosts?: string;
  /**
   * /etc/resolv.conf: with it, gethostbyname asks a name server (4.3BSD's
   * resolver, through the network system's StubResolver); without it,
   * gethostbyname reads /etc/hosts line by line (4.2BSD).
   */
  resolvConf?: string;
  /** /etc/hosts.equiv: hosts whose users rlogind lets in by name. */
  hostsEquiv?: string;
  /** Pseudo-terminals (default 4: ttyp0–ttyp3). */
  ptys?: number;
}

/** One socket call, read or write, for the Paper and Wire lenses. */
export interface SockEvent {
  t: Time;
  /** The machine's name. */
  host: string;
  pid: number;
  /** The program ('rlogind', 'a.out'). */
  prog: string;
  call: string;
  fd: number | null;
  sock: Socket | null;
  args: string;
  /** What it returned, in words ('3', '-1 ECONNREFUSED', '6 bytes'). */
  result: string;
  /** The bytes read or written. */
  data?: string;
}

const inets = new WeakMap<Kernel, UnixInet>();

export class UnixInet {
  readonly unix: UnixSystem;
  readonly kernel: Kernel;
  readonly node: IpNode;
  readonly tcp: Tcp;
  readonly udp: Udp;
  readonly sendspace: number;
  readonly recvspace: number;
  /** Every socket open now (listeners, connections, and those waiting to be accepted). */
  readonly sockets = new Set<Socket>();
  /** The socket on each TCP connection. */
  readonly byConn = new Map<TcpConnection, Socket>();
  readonly ptys: Pty[];
  /** The resolver, if names are looked up by DNS here. */
  readonly stub: StubResolver | null;
  /** select's one wait channel (4.2BSD's selwait): every select sleeps on it, and any change wakes them all to look again. */
  readonly selwait = {};
  /** Anything changed (for views). */
  readonly changed = new Emitter<void>();
  /** Every socket call and every read and write on a socket. */
  readonly events = new Emitter<SockEvent>();
  /** Ports bound here (TCP). */
  readonly ports = new Map<number, Socket>();
  private nextPort = IPPORT_RESERVED;
  private readonly ownTcp: boolean;
  private readonly ownUdp: boolean;
  private readonly offs: (() => void)[] = [];
  private readonly hookedTtys = new WeakSet<object>();

  constructor(unix: UnixSystem, o: UnixInetOptions) {
    this.unix = unix;
    this.kernel = unix.kernel;
    this.node = o.node;
    this.ownTcp = !o.tcp;
    this.ownUdp = !o.udp;
    this.sendspace = o.sendspace ?? 2048;
    this.recvspace = o.recvspace ?? 2048;
    this.tcp = o.tcp ?? new Tcp(o.node, { recvBuffer: this.recvspace });
    this.udp = o.udp ?? new Udp(o.node);
    inets.set(this.kernel, this);
    // acknowledgments make room in a send buffer
    this.offs.push(
      this.tcp.events.on((e) => {
        if (e.what !== 'acked') return;
        this.byConn.get(e.conn)?.acked();
      }),
      // pipes changing wake select too
      this.kernel.piped.on(() => this.selwakeup()),
    );
    const fs = unix.fs;
    fs.writeFile('/etc/hosts', o.hosts ?? '', { mode: 0o644 });
    if (o.hostsEquiv !== undefined) fs.writeFile('/etc/hosts.equiv', o.hostsEquiv, { mode: 0o644 });
    fs.writeFile('/etc/services', SERVICES, { mode: 0o644 });
    if (o.resolvConf !== undefined) fs.writeFile('/etc/resolv.conf', o.resolvConf, { mode: 0o644 });
    this.stub = o.resolvConf !== undefined ? new StubResolver(this.udp, o.resolvConf) : null;
    installSocketCalls(this.kernel);
    installCSockets(this.kernel);
    this.ptys = installPtys(unix, o.ptys ?? 4, this.changed, () => this.selwakeup());
    unix.install(bsdNetPackage());
  }

  /** The machine a kernel belongs to, if it is on the network. */
  static of(k: Kernel): UnixInet | null {
    return inets.get(k) ?? null;
  }

  get hostname(): string {
    return this.kernel.hostname;
  }

  /** The machine's (first) address. */
  get addr(): IpAddr {
    return this.node.addresses[0] ?? 0;
  }

  /**
   * Start daemons as /etc/rc.local did at boot (4.2BSD had no inetd: each
   * server listened for itself): `start(['rlogind', 'echod'])`. Each runs as
   * the super-user, a child of init. Call after the machine has booted.
   */
  start(daemons: string[]): Proc[] {
    const out: Proc[] = [];
    for (const d of daemons) {
      // 'httpd -v 0.9': the daemon and its arguments
      const [name, ...args] = d.trim().split(/\s+/);
      const path = DAEMON_PATHS[name] ?? name;
      out.push(this.kernel.spawn(path, [path, ...args], { uid: 0, ppid: 1 }));
    }
    return out;
  }

  // ---- ports --------------------------------------------------------------------------------------------------------------------------
  /** A free port for a program that asked for none (4.2BSD in_pcbbind: from IPPORT_RESERVED up to IPPORT_USERRESERVED). */
  ephemeral(): number {
    for (let i = 0; i < IPPORT_USERRESERVED; i++) {
      const p = this.nextPort;
      this.nextPort = this.nextPort >= IPPORT_USERRESERVED - 1 ? IPPORT_RESERVED : this.nextPort + 1;
      if (!this.ports.has(p) && !this.tcp.isListening(p)) return p;
    }
    return this.nextPort;
  }

  /** @internal A socket has closed: forget it, and free the port it bound. */
  release(s: Socket): void {
    this.sockets.delete(s);
    if (s.local && this.ports.get(s.local.port) === s) this.ports.delete(s.local.port);
    if (s.conn) this.byConn.delete(s.conn);
  }

  /** Wake every select to look again. */
  selwakeup(): void {
    this.kernel.wakeup(this.selwait);
  }

  /** @internal Wake select when a terminal line gets input (once per line). */
  watchTty(tty: { changed: Emitter<void> }): void {
    if (this.hookedTtys.has(tty)) return;
    this.hookedTtys.add(tty);
    this.offs.push(tty.changed.on(() => this.selwakeup()));
  }

  // ---- names --------------------------------------------------------------------------------------------------------------------------
  /** @internal The resolver's answer for a process asking (DNS through the StubResolver). */
  resolve(name: string, done: (h: HostEnt | HostError) => void): void {
    if (!this.stub) {
      done('NO_RECOVERY');
      return;
    }
    this.stub.gethostbyname(name, (h, err) => done(h ?? err ?? 'HOST_NOT_FOUND'));
  }

  // ---- the lenses -------------------------------------------------------------------------------------------------------------------
  /** @internal Record a call (from a process, or the kernel's own doing for a socket). */
  note(e: { p?: Proc; call: string; fd?: number | null; sock?: Socket | null; args?: string; result: string | number; data?: string }): void {
    const r = e.result;
    const result = typeof r === 'number' ? (r < 0 ? `-1 ${netErrName(r)}` : String(r)) : r;
    this.events.emit({
      t: this.kernel.sim.now,
      host: this.hostname,
      pid: e.p?.pid ?? 0,
      prog: e.p?.name ?? 'the kernel',
      call: e.call,
      fd: e.fd ?? null,
      sock: e.sock ?? null,
      args: e.args ?? '',
      result,
      data: e.data,
    });
  }

  /** Sockets as netstat -a printed them: protocol, queues, local and foreign address, state. */
  netstat(): { proto: string; recvQ: number; sendQ: number; local: string; foreign: string; state: string; sock: Socket }[] {
    const at = (e: { addr: IpAddr; port: number } | null) => (e ? `${e.addr ? ipText(e.addr) : '*'}.${e.port}` : '*.*');
    return [...this.sockets].map((s) => ({ proto: 'tcp', recvQ: s.recvQueued, sendQ: s.sendQueued, local: at(s.local), foreign: s.state === 'listening' ? '*.*' : at(s.remote), state: s.tcpState, sock: s }));
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.stub?.dispose();
    if (this.ownTcp) this.tcp.dispose();
    if (this.ownUdp) this.udp.dispose();
    this.events.clear();
    this.changed.clear();
    inets.delete(this.kernel);
  }
}

/** Where each daemon lives. */
export const DAEMON_PATHS: Record<string, string> = {
  rlogind: '/etc/rlogind',
  echod: '/etc/echod',
  httpd: '/usr/local/etc/httpd',
};

/** /etc/services: the well-known ports of 1983 (RFC 862 echo, RFC 863 discard, RFC 867 daytime, RFC 868 time; Berkeley's own 512–515). */
export const SERVICES = `#
# Network services, Internet style
#
echo		7/tcp
discard		9/tcp		sink null
daytime		13/tcp
ftp		21/tcp
telnet		23/tcp
smtp		25/tcp		mail
time		37/tcp		timserver
whois		43/tcp		nicname
finger		79/tcp
exec		512/tcp
login		513/tcp
shell		514/tcp		cmd
printer		515/tcp		spooler
`;
