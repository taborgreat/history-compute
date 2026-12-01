/**
 * A socket (4.2BSD, 1983): the kernel's end of a network connection, held
 * by a file descriptor like any open file. `read` and `write` on the
 * descriptor move bytes through TCP's buffers (H4's TcpConnection):
 *
 *   write → the send buffer (so_snd: bytes written and not yet acknowledged,
 *           at most `sndbuf`; a writer sleeps while it is full) → TCP numbers
 *           them, sends them as segments, and keeps each until acknowledged
 *   read  ← the receive buffer (so_rcv: bytes that came in order and were
 *           not yet read; what is free of it is the window TCP offers) ←
 *           TCP puts the segments back in order
 *
 * A listening socket holds the connections TCP has opened for it: those
 * still shaking hands (so_q0) and those ready for `accept` (so_q). Its
 * backlog limits both (4.2BSD sonewconn: more than 3/2 of the backlog and
 * the new SYN is dropped; the caller's TCP will try again).
 *
 * The descriptor side is `socketOps(sock)`, a FileOps of kind 'socket':
 * what the Inside board draws a descriptor's wire to is the socket, and from
 * the socket a wire goes on to its TCP connection.
 */
import type { Time } from '../../../core/time';
import { ipText, type IpAddr, type TcpConnection } from '../../net/tcpip';
import { EINVAL, EPIPE, SIGPIPE } from '../errno';
import type { FileOps, OpenFile } from '../file';
import type { Kernel } from '../kernel';
import type { Proc } from '../proc';
import { kcpu, ksleep, type KGen } from '../program';
import { ENOTCONN, errnoOfTcp } from './errno';
import type { UnixInet } from './inet';

/** 4.2BSD <sys/socket.h>. */
export const AF_UNIX = 1;
export const AF_INET = 2;
export const SOCK_STREAM = 1;
export const SOCK_DGRAM = 2;
/** <netinet/in.h>: bind to every address the machine has; ports below this need the super-user. */
export const INADDR_ANY = 0;
export const IPPORT_RESERVED = 1024;
/** 4.2BSD in_pcbbind: ports handed out when a program asks for none run from here (IPPORT_RESERVED) to IPPORT_USERRESERVED. */
export const IPPORT_USERRESERVED = 5000;
/** <sys/socket.h>: the most connections a listen backlog may ask for. */
export const SOMAXCONN = 5;

export type SockState = 'unbound' | 'bound' | 'listening' | 'connecting' | 'connected' | 'closed';

/** Instructions of kernel work per socket call (socket layer and protocol: estimates). */
export const SOCK_INSTR = { create: 400, bind: 300, listen: 250, accept: 500, connect: 900, send: 350, receive: 250, close: 300 };

let nextSockId = 1;

export class Socket {
  readonly id = nextSockId++;
  state: SockState = 'unbound';
  /** The address and port it is bound to (addr 0: any of the machine's). */
  local: { addr: IpAddr; port: number } | null = null;
  remote: { addr: IpAddr; port: number } | null = null;
  /** Its TCP connection, once it has one. */
  conn: TcpConnection | null = null;
  /** A listening socket's connections: shaking hands (so_q0), and ready to be accepted (so_q). */
  readonly q0: Socket[] = [];
  readonly q: Socket[] = [];
  backlog = 0;
  /** The listening socket a connection came in on, until it is accepted. */
  head: Socket | null = null;
  /** so_error: why it failed (a positive error number), reported once. */
  error = 0;
  /** shutdown(): no more reading (SS_CANTRCVMORE), no more writing (SS_CANTSENDMORE). */
  cantRecvMore = false;
  cantSendMore = false;
  /** Buffer limits (4.2BSD tcp_sendspace and tcp_recvspace). */
  readonly sndbuf: number;
  readonly rcvbuf: number;
  /** Wait channels: data or room in the buffers; a connection made (connect) or ready (accept). */
  readonly rchan = {};
  readonly wchan = {};
  readonly cchan = {};
  /** Bytes the programs wrote into it and read out of it; when last. */
  bytesOut = 0;
  bytesIn = 0;
  lastOut = -Infinity;
  lastIn = -Infinity;
  /** The program that made it (or accepted it), for the board. */
  owner = '';
  readonly made: Time;
  private offs: (() => void)[] = [];
  private unlisten: (() => void) | null = null;

  constructor(
    readonly inet: UnixInet,
    readonly type: number = SOCK_STREAM,
  ) {
    this.sndbuf = inet.sendspace;
    this.rcvbuf = inet.recvspace;
    this.made = inet.kernel.sim.now;
  }

  get kernel(): Kernel {
    return this.inet.kernel;
  }

  /** 'tcp 192.0.2.1.1023 → 192.0.2.2.513' (netstat's dotted form). */
  describe(): string {
    const at = (e: { addr: IpAddr; port: number } | null) => (e ? `${e.addr ? ipText(e.addr) : '*'}.${e.port}` : '*.*');
    if (this.state === 'listening') return `socket ${at(this.local)} (listening)`;
    if (this.remote) return `socket ${at(this.local)} → ${at(this.remote)}`;
    return `socket ${this.state}`;
  }

  /** TCP's state, for netstat and the board ('ESTABLISHED'), or the socket's own before it has a connection. */
  get tcpState(): string {
    if (this.state === 'listening') return 'LISTEN';
    return this.conn ? this.conn.state : this.state === 'closed' ? 'CLOSED' : '—';
  }

  /** Bytes waiting in the send buffer (written, not yet acknowledged) and the receive buffer (arrived, not yet read). */
  get sendQueued(): number {
    return this.conn ? this.conn.unacked : 0;
  }
  get recvQueued(): number {
    return this.conn ? this.conn.readable : 0;
  }

  /** Something here can be read without waiting (select). */
  get readable(): boolean {
    if (this.state === 'listening') return this.q.length > 0;
    if (this.error || this.cantRecvMore) return true;
    const c = this.conn;
    if (!c) return this.state === 'closed';
    return c.readable > 0 || c.peerFin || c.state === 'CLOSED';
  }

  get writable(): boolean {
    if (this.error) return true;
    const c = this.conn;
    return this.state === 'connected' && !!c && !this.cantSendMore && this.sndbuf - c.unacked > 0;
  }

  // ---- the connection's events: wake whoever waits ----------------------------------------------------------------------------
  /** @internal Take on a TCP connection (connect, or a connection TCP opened for a listener). */
  adopt(c: TcpConnection): void {
    this.conn = c;
    this.remote = { addr: c.remote.addr, port: c.remote.port };
    this.local = { addr: c.local.addr, port: c.local.port };
    this.inet.byConn.set(c, this);
    const k = this.kernel;
    const wake = () => {
      k.wakeup(this.rchan);
      k.wakeup(this.wchan);
      k.wakeup(this.cchan);
      this.inet.selwakeup();
      this.inet.changed.emit();
    };
    this.offs.push(
      c.opened.on(() => {
        if (this.state === 'connecting') this.state = 'connected';
        const head = this.head;
        if (head) {
          const i = head.q0.indexOf(this);
          if (i >= 0) head.q0.splice(i, 1);
          head.q.push(this);
          k.wakeup(head.cchan);
        }
        wake();
      }),
      c.data.on(wake),
      c.ended.on(wake),
      c.closed.on(({ error }) => {
        const e = errnoOfTcp(error);
        if (e && !this.error && this.state !== 'closed') this.error = e;
        const head = this.head;
        if (head) {
          // gone before anyone accepted it
          for (const list of [head.q0, head.q]) {
            const i = list.indexOf(this);
            if (i >= 0) list.splice(i, 1);
          }
          this.head = null;
        }
        wake();
      }),
    );
  }

  /** @internal Acknowledgments came: room in the send buffer. */
  acked(): void {
    this.kernel.wakeup(this.wchan);
    this.inet.selwakeup();
  }

  /** @internal Listen on the bound port: TCP answers SYNs there and hands each new connection over. */
  startListening(backlog: number): void {
    this.backlog = Math.max(0, Math.min(backlog, SOMAXCONN));
    this.state = 'listening';
    const port = this.local!.port;
    this.unlisten = this.inet.tcp.listen(port, (c) => this.incoming(c));
  }

  private incoming(c: TcpConnection): void {
    // 4.2BSD sonewconn: a full queue drops the SYN (no answer; the caller's TCP sends it again later)
    if (this.state !== 'listening' || this.q0.length + this.q.length > (3 * Math.max(1, this.backlog)) / 2) {
      c.abort();
      this.inet.note({ call: 'listen', sock: this, args: `SYN from ${ipText(c.remote.addr)}.${c.remote.port}`, result: 'queue full: dropped' });
      return;
    }
    const so = new Socket(this.inet, this.type);
    so.state = 'connecting';
    so.head = this;
    so.owner = this.owner;
    this.inet.sockets.add(so);
    so.adopt(c);
    this.q0.push(so);
    this.inet.changed.emit();
  }

  // ---- reading and writing (the descriptor's FileOps) -------------------------------------------------------------------------------
  /** soreceive: bytes that came in order, or '' at the end (the other side closed, or shutdown), or -errno. */
  *receive(k: Kernel, p: Proc, count: number): KGen<string | number> {
    yield kcpu(SOCK_INSTR.receive);
    for (;;) {
      if (this.state === 'listening') return -ENOTCONN;
      const c = this.conn;
      if (c && c.readable > 0 && !this.cantRecvMore) {
        const bytes = c.read(Math.max(1, count));
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        this.bytesIn += s.length;
        this.lastIn = k.sim.now;
        this.inet.changed.emit();
        return s;
      }
      if (this.error) {
        const e = this.error;
        this.error = 0;
        return -e;
      }
      if (this.cantRecvMore || this.state === 'closed') return '';
      if (!c) return -ENOTCONN;
      if (c.peerFin || c.state === 'CLOSED' || c.state === 'TIME-WAIT' || c.state === 'CLOSE-WAIT' || c.state === 'LAST-ACK' || c.state === 'CLOSING') return '';
      if (this.state !== 'connected' && this.state !== 'connecting') return -ENOTCONN;
      yield ksleep(this.rchan, k.pri.PZERO + 1, `${this.short()}: waiting for data`);
    }
  }

  /** sosend: into the send buffer as room allows (sleeping while it is full); SIGPIPE and EPIPE once writing is shut. */
  *send(k: Kernel, p: Proc, data: string): KGen<number> {
    yield kcpu(SOCK_INSTR.send);
    let done = 0;
    while (done < data.length) {
      const c = this.conn;
      if (this.cantSendMore || this.state === 'closed' || (c && (c.state === 'CLOSED' || c.state === 'TIME-WAIT')) || (c && c.finSeq !== null)) {
        if (this.error) {
          const e = this.error;
          this.error = 0;
          return done || -e;
        }
        k.psignal(p, SIGPIPE);
        return done || -EPIPE;
      }
      if (this.error) {
        const e = this.error;
        this.error = 0;
        return done || -e;
      }
      if (!c || this.state !== 'connected') return done || -ENOTCONN;
      const room = this.sndbuf - c.unacked;
      if (room <= 0) {
        yield ksleep(this.wchan, k.pri.PZERO + 1, `${this.short()}: send buffer full`);
        continue;
      }
      const part = data.slice(done, done + room);
      const took = c.write(part);
      if (took <= 0) return done || -EPIPE;
      done += took;
      this.bytesOut += took;
      this.lastOut = k.sim.now;
      this.inet.changed.emit();
    }
    return done;
  }

  /** shutdown(how): 0 no more receiving, 1 no more sending (a FIN goes after what is queued), 2 both. */
  shutdown(how: number): number {
    if (how < 0 || how > 2) return -EINVAL;
    if (this.state !== 'connected' && this.state !== 'connecting') return -ENOTCONN;
    if (how !== 1) this.cantRecvMore = true;
    if (how !== 0 && !this.cantSendMore) {
      this.cantSendMore = true;
      this.conn?.close();
    }
    const k = this.kernel;
    k.wakeup(this.rchan);
    k.wakeup(this.wchan);
    this.inet.selwakeup();
    this.inet.changed.emit();
    return 0;
  }

  /**
   * soclose: the last descriptor has gone. A listener stops listening and
   * drops the connections nobody accepted; a connection is closed (TCP sends
   * its FIN after the data still queued, and finishes closing on its own).
   */
  close(): void {
    if (this.state === 'closed') return;
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
      for (const so of [...this.q0, ...this.q]) {
        so.conn?.abort();
        so.close();
      }
      this.q0.length = 0;
      this.q.length = 0;
    }
    if (this.conn && this.conn.state !== 'CLOSED') this.conn.close();
    this.state = 'closed';
    this.inet.release(this);
    for (const off of this.offs) off();
    this.offs = [];
    const k = this.kernel;
    k.wakeup(this.rchan);
    k.wakeup(this.wchan);
    k.wakeup(this.cchan);
    this.inet.selwakeup();
    this.inet.changed.emit();
  }

  /** A few words for a process's wait ('socket 4'). */
  short(): string {
    return `socket ${this.id}`;
  }
}

/** The descriptor's operations: read and write go through the socket's buffers to TCP. */
export function socketOps(sock: Socket): FileOps {
  const fdOf = (p: Proc, f: OpenFile) => p.fds.indexOf(f);
  return {
    kind: 'socket',
    target: sock,
    *read(k, p, f, count) {
      const r = yield* sock.receive(k, p, count);
      sock.inet.note({ p, call: 'read', fd: fdOf(p, f), sock, args: `${count}`, result: typeof r === 'string' ? (r ? `${r.length} bytes` : '0 (end of file)') : r, data: typeof r === 'string' ? r : undefined });
      return r;
    },
    *write(k, p, f, data) {
      const r = yield* sock.send(k, p, data);
      sock.inet.note({ p, call: 'write', fd: fdOf(p, f), sock, args: `${data.length} bytes`, result: r, data: r > 0 ? data.slice(0, r) : undefined });
      return r;
    },
    close() {
      sock.close();
    },
    describe: () => sock.describe(),
  };
}
