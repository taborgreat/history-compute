/**
 * TCP: a reliable, ordered stream of bytes between two programs, over IP's
 * datagrams that promise nothing. Built at H4; H7 (sockets), H9 (HTTP), I5
 * and Z build on it. See README.md for the API.
 *
 * Three styles, one engine:
 *
 *  '1981'  RFC 793 (September 1981), the TCP of the switch on 1 January 1983.
 *          The three-way handshake (SYN, SYN-ACK, ACK) agrees on each side's
 *          initial sequence number, taken from a clock that ticks every 4 µs
 *          (§3.3). Every byte has a number; SYN and FIN take one each. The
 *          receiver acknowledges the next byte it expects and says how much
 *          more it will take (the window). Anything not acknowledged in time
 *          is sent again; the time is RFC 793's example procedure (§3.7):
 *          SRTT = α·SRTT + (1 − α)·RTT, RTO = min(UBOUND, max(LBOUND, β·SRTT)).
 *          Out-of-order segments inside the window are held until the gap is
 *          filled. Closing is FIN each way, then TIME-WAIT for two maximum
 *          segment lifetimes. "SEGMENT ARRIVES" (§3.9) is followed step by
 *          step: the acceptability test, RST, SYN, ACK, the text, FIN.
 *  '1978'  The same engine (TCP version 4, split from IP in 1978; the bench
 *          does not model the small differences from RFC 793).
 *  '1974'  Cerf and Kahn, "A Protocol for Packet Network Intercommunication"
 *          (IEEE Trans. Comm., May 1974): one protocol doing both jobs, no IP
 *          of its own. No handshake: the first packet carries a SYN bit that
 *          asks the receiver "to synchronize his left window edge" with its
 *          sequence number; the initial sequence number is zero, as the paper
 *          suggests. Bytes are numbered, acknowledgments are positive and
 *          carried in the process header with the window; "on timeout
 *          (duration unspecified), the sender retransmits unacknowledged
 *          bytes". ES and EM mark the end of a segment and of a message; an
 *          association ends with REL each way.
 *
 * What is simplified (each station that uses it names these): one
 * retransmission timer per connection, and a timeout resends only the oldest
 * unacknowledged segment; no backoff of the timer on repeated timeouts (RFC
 * 793 gives none); every segment that carries data is acknowledged at once (no
 * delayed acknowledgments); a retransmitted segment is never timed (Karn and
 * Partridge, 1987, made this a rule); a closed window is probed every RTO; no
 * urgent data or security and precedence; the connection gives up after 12
 * timeouts in a row. The window is the receive buffer's free space, so a slow
 * reader closes it.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, sec, type Time } from '../../core/time';
import { IP_PROTO, ipProtocols, ipText, onesSum, toIp, type IpAddr, type IpDatagram, type IpFormat, type IpNode } from './ip';

export type TcpStyle = '1974' | '1978' | '1981';

export type TcpState =
  | 'CLOSED'
  | 'LISTEN'
  | 'SYN-SENT'
  | 'SYN-RECEIVED'
  | 'ESTABLISHED'
  | 'FIN-WAIT-1'
  | 'FIN-WAIT-2'
  | 'CLOSE-WAIT'
  | 'CLOSING'
  | 'LAST-ACK'
  | 'TIME-WAIT'
  /** 1974: this side has sent REL and waits for the other's. */
  | 'RELEASING';

export interface TcpFlags {
  urg: boolean;
  ack: boolean;
  psh: boolean;
  rst: boolean;
  syn: boolean;
  fin: boolean;
  /** 1974 only: release the association; end of segment; end of message. */
  rel: boolean;
  es: boolean;
  em: boolean;
}

const NO_FLAGS: TcpFlags = { urg: false, ack: false, psh: false, rst: false, syn: false, fin: false, rel: false, es: false, em: false };

export interface TcpSegment {
  style: TcpStyle;
  srcPort: number;
  dstPort: number;
  seq: number;
  ack: number;
  flags: TcpFlags;
  /** The receive window offered: how many more bytes, from `ack` on, the sender of this segment will take. */
  window: number;
  urgent: number;
  /** The Maximum Segment Size option (RFC 793 §3.1, kind 2, length 4), sent only on a SYN. */
  mss: number | null;
  data: Uint8Array;
  /** Header bytes: 20 and the options (1981); 1974: sequence number, byte count, flags, process header, checksum (19). */
  headerBytes: number;
  checksum: number;
  /** Bench bookkeeping, not on the wire: a copy of data sent before. */
  resent?: boolean;
  /** Bench bookkeeping: a probe of a closed window. */
  probe?: boolean;
}

/** Sequence space length used by every style here: 32 bits. */
export const SEQ_SPACE = 2 ** 32;
/** RFC 879 (1983): with no MSS option, send segments of at most 536 bytes of data (576 − 40). */
export const TCP_DEFAULT_MSS = 536;
/** The 1974 header's bytes here: sequence 4, byte count 2, flags 1, process header (ports 2 + 2, window 2, acknowledgment 4), checksum 2. */
export const TCP_1974_HEADER_BYTES = 19;

/** a − b in sequence space, as a signed number (RFC 793 §3.3: arithmetic modulo 2³²). */
export function seqDiff(a: number, b: number): number {
  return ((a - b) | 0) as number;
}
export const seqLt = (a: number, b: number) => seqDiff(a, b) < 0;
export const seqLe = (a: number, b: number) => seqDiff(a, b) <= 0;
export const seqGt = (a: number, b: number) => seqDiff(a, b) > 0;
export const seqGe = (a: number, b: number) => seqDiff(a, b) >= 0;
export const seqAdd = (a: number, n: number) => (a + n) >>> 0;

/** Sequence numbers a segment takes: its data, and one each for SYN and FIN. */
export function segLength(s: TcpSegment): number {
  return s.data.length + (s.flags.syn && s.style !== '1974' ? 1 : 0) + (s.flags.fin ? 1 : 0);
}

/** RFC 793 §3.7, "An Example Retransmission Timeout Procedure" (α "e.g., .8 to .9", β "e.g., 1.3 to 2.0", LBOUND "e.g., 1 second", UBOUND "e.g., 1 minute"). */
export interface RtoParams {
  /** Before any round trip has been measured (not in RFC 793; RFC 1122 later set 3 s). */
  initial: Time;
  lbound: Time;
  ubound: Time;
  alpha: number;
  beta: number;
}
export const RFC793_RTO: RtoParams = { initial: sec(3), lbound: sec(1), ubound: sec(60), alpha: 0.85, beta: 1.5 };

export interface TcpOptions {
  style?: TcpStyle;
  /** The receive buffer: the largest window this host offers. Default 2048 bytes. */
  recvBuffer?: number;
  /** The largest segment this host will take (the MSS option it sends; 1981). Default: its interface's MTU − 40. */
  mss?: number;
  rto?: Partial<RtoParams>;
  /** 1974: the paper leaves the timeout "unspecified"; default 1 s. */
  fixedRto?: Time;
  /** Maximum segment lifetime (RFC 793: 2 minutes); TIME-WAIT lasts two. */
  msl?: Time;
  /** Give up after this many timeouts in a row. Default 12. */
  maxRetries?: number;
}

export interface TcpEndpoint {
  addr: IpAddr;
  port: number;
}

export type TcpEventKind = 'send' | 'receive' | 'state' | 'timeout' | 'acked' | 'deliver' | 'drop' | 'held' | 'duplicate' | 'window';

/** Something a connection did, for the Paper and Wire lenses. */
export interface TcpEvent {
  t: Time;
  conn: TcpConnection;
  what: TcpEventKind;
  seg?: TcpSegment;
  note?: string;
}

// ---- the wire form ------------------------------------------------------------------------------------------------------------

function flagByte(f: TcpFlags): number {
  return (f.urg ? 0x20 : 0) | (f.ack ? 0x10 : 0) | (f.psh ? 0x08 : 0) | (f.rst ? 0x04 : 0) | (f.syn ? 0x02 : 0) | (f.fin ? 0x01 : 0);
}

/** The 1974 flag byte on the bench: ES, EM, SYN, REL (the paper gives the flags, not their places). */
function flagByte1974(f: TcpFlags): number {
  return (f.es ? 0x01 : 0) | (f.em ? 0x02 : 0) | (f.syn ? 0x04 : 0) | (f.rel ? 0x08 : 0);
}

/**
 * The segment as bytes. RFC 793 §3.1: source port, destination port, sequence
 * number, acknowledgment number, data offset (4 bits), reserved (6), URG ACK
 * PSH RST SYN FIN, window, checksum, urgent pointer, options (the MSS option on
 * a SYN), data. The checksum covers a pseudo-header (source and destination
 * addresses, zero, protocol 6, TCP length), the header and the data.
 * 1974: sequence number, byte count, flags, then the process header (source
 * port, destination port, window, acknowledgment), the text, and a checksum
 * over the process header and text at the end.
 */
export function tcpBytes(s: TcpSegment, src: IpAddr, dst: IpAddr, withChecksum = true): Uint8Array {
  if (s.style === '1974') {
    const b = new Uint8Array(TCP_1974_HEADER_BYTES + s.data.length);
    const v = new DataView(b.buffer);
    v.setUint32(0, s.seq >>> 0);
    v.setUint16(4, s.data.length);
    b[6] = flagByte1974(s.flags);
    v.setUint16(7, s.srcPort);
    v.setUint16(9, s.dstPort);
    v.setUint16(11, Math.min(0xffff, s.window));
    v.setUint32(13, s.ack >>> 0);
    b.set(s.data, 17);
    const sum = withChecksum ? ~onesSum(b.subarray(7, 17 + s.data.length)) & 0xffff : 0;
    v.setUint16(17 + s.data.length, sum);
    return b;
  }
  const optBytes = s.mss !== null ? 4 : 0;
  const hl = 20 + optBytes;
  const b = new Uint8Array(hl + s.data.length);
  const v = new DataView(b.buffer);
  v.setUint16(0, s.srcPort);
  v.setUint16(2, s.dstPort);
  v.setUint32(4, s.seq >>> 0);
  v.setUint32(8, s.ack >>> 0);
  b[12] = (hl / 4) << 4;
  b[13] = flagByte(s.flags);
  v.setUint16(14, Math.min(0xffff, s.window));
  v.setUint16(16, 0);
  v.setUint16(18, s.urgent);
  if (s.mss !== null) {
    b[20] = 2; // kind: maximum segment size
    b[21] = 4; // length
    v.setUint16(22, s.mss);
  }
  b.set(s.data, hl);
  if (withChecksum) v.setUint16(16, tcpChecksumOf(b, src, dst));
  return b;
}

/** RFC 793's checksum over the pseudo-header and the segment bytes (checksum field zero). */
export function tcpChecksumOf(segBytes: Uint8Array, src: IpAddr, dst: IpAddr): number {
  const pseudo = new Uint8Array(12);
  const v = new DataView(pseudo.buffer);
  v.setUint32(0, src >>> 0);
  v.setUint32(4, dst >>> 0);
  pseudo[8] = 0;
  pseudo[9] = IP_PROTO.TCP;
  v.setUint16(10, segBytes.length);
  return ~onesSum(segBytes, onesSum(pseudo)) & 0xffff;
}

/** Read a segment back from its bytes (for reassembled fragments, tests and lenses). */
export function parseTcp(b: Uint8Array, style: TcpStyle = '1981'): TcpSegment {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (style === '1974') {
    const ct = v.getUint16(4);
    const fl = b[6];
    return {
      style,
      seq: v.getUint32(0),
      srcPort: v.getUint16(7),
      dstPort: v.getUint16(9),
      window: v.getUint16(11),
      ack: v.getUint32(13),
      flags: { ...NO_FLAGS, ack: true, es: (fl & 1) !== 0, em: (fl & 2) !== 0, syn: (fl & 4) !== 0, rel: (fl & 8) !== 0 },
      urgent: 0,
      mss: null,
      data: b.slice(17, 17 + ct),
      headerBytes: TCP_1974_HEADER_BYTES,
      checksum: v.getUint16(17 + ct),
    };
  }
  const hl = (b[12] >>> 4) * 4;
  const fl = b[13];
  let mss: number | null = null;
  for (let i = 20; i < hl; ) {
    const kind = b[i];
    if (kind === 0) break;
    if (kind === 1) {
      i++;
      continue;
    }
    const len = b[i + 1];
    if (kind === 2 && len === 4) mss = v.getUint16(i + 2);
    i += Math.max(2, len);
  }
  return {
    style,
    srcPort: v.getUint16(0),
    dstPort: v.getUint16(2),
    seq: v.getUint32(4),
    ack: v.getUint32(8),
    flags: { ...NO_FLAGS, urg: (fl & 0x20) !== 0, ack: (fl & 0x10) !== 0, psh: (fl & 0x08) !== 0, rst: (fl & 0x04) !== 0, syn: (fl & 0x02) !== 0, fin: (fl & 0x01) !== 0 },
    window: v.getUint16(14),
    checksum: v.getUint16(16),
    urgent: v.getUint16(18),
    mss,
    data: b.slice(hl),
    headerBytes: hl,
  };
}

/** The flags as names: 'SYN ACK', 'ACK PSH', 'ES EM'. */
export function flagNames(s: TcpSegment): string {
  const f = s.flags;
  const out: string[] = [];
  if (s.style === '1974') {
    if (f.syn) out.push('SYN');
    if (f.rel) out.push('REL');
    if (f.es) out.push('ES');
    if (f.em) out.push('EM');
    return out.join(' ');
  }
  if (f.syn) out.push('SYN');
  if (f.fin) out.push('FIN');
  if (f.rst) out.push('RST');
  if (f.psh) out.push('PSH');
  if (f.ack) out.push('ACK');
  if (f.urg) out.push('URG');
  return out.join(' ');
}

/** A label for a sequence diagram: 'SYN seq=1205', 'seq=1206 len=536', 'ACK ack=1742 win=2048', 'FIN seq=…'; ' again' if resent. */
export function tcpLabel(s: TcpSegment): string {
  const f = s.flags;
  const again = s.resent ? ' again' : '';
  if (s.style === '1974') {
    if (f.rel) return `REL seq=${s.seq} ack=${s.ack}${again}`;
    if (s.data.length) return `${f.syn ? 'SYN ' : ''}seq=${s.seq} CT=${s.data.length}${f.em ? ' EM' : ''}${again}`;
    return `ack=${s.ack} win=${s.window}${again}`;
  }
  if (f.rst) return `RST seq=${s.seq}${f.ack ? ` ack=${s.ack}` : ''}`;
  if (f.syn) return `SYN${f.ack ? ' ACK' : ''} seq=${s.seq}${f.ack ? ` ack=${s.ack}` : ''}${again}`;
  if (f.fin) return `FIN seq=${s.seq} ack=${s.ack}${again}`;
  if (s.data.length) return `seq=${s.seq} len=${s.data.length}${s.probe ? ' probe' : ''}${again}`;
  return `ACK ack=${s.ack} win=${s.window}`;
}

/** Colours the lenses use: SYN violet, data blue, ACK green, FIN pink, RST red, anything sent again amber. */
export function tcpColor(s: TcpSegment): string {
  if (s.resent) return '#ffb347';
  if (s.flags.rst) return '#ff5a5a';
  if (s.flags.syn) return '#c9a2ff';
  if (s.flags.fin || s.flags.rel) return '#ff8fb1';
  if (s.data.length) return '#6fd3ff';
  return '#7ee081';
}

/** The header fields, by name, for Inside cards. */
export function tcpFields(s: TcpSegment): Record<string, string | number> {
  if (s.style === '1974')
    return { 'sequence number': s.seq, 'byte count': s.data.length, flags: flagNames(s) || '—', 'source port': s.srcPort, 'destination port': s.dstPort, window: s.window, acknowledgement: s.ack };
  return {
    'source port': s.srcPort,
    'destination port': s.dstPort,
    'sequence number': s.seq,
    'acknowledgment number': s.ack,
    'data offset': s.headerBytes / 4,
    flags: flagNames(s) || '—',
    window: s.window,
    checksum: '0x' + s.checksum.toString(16).padStart(4, '0'),
    'urgent pointer': s.urgent,
    ...(s.mss !== null ? { 'MSS option': s.mss } : {}),
    data: `${s.data.length} bytes`,
  };
}

/** The TCP segment inside a datagram, or null. */
export function segmentIn(dg: IpDatagram | null): TcpSegment | null {
  if (!dg || dg.protocol !== IP_PROTO.TCP) return null;
  const p = dg.payload as TcpSegment;
  return p && typeof p === 'object' && 'seq' in p && 'srcPort' in p ? p : null;
}

ipProtocols.set(IP_PROTO.TCP, {
  name: 'TCP',
  encode: (p, src, dst) => tcpBytes(p as TcpSegment, src, dst),
  decode: (b, _src, _dst, format: IpFormat) => parseTcp(b, format === '1974' ? '1974' : '1981'),
  label: (p) => tcpLabel(p as TcpSegment),
  color: (p) => tcpColor(p as TcpSegment),
});

// ---- the stack: one per host ------------------------------------------------------------------------------------------------------

export class Tcp {
  readonly style: TcpStyle;
  readonly connections: TcpConnection[] = [];
  /** Every connection's events, for lenses. */
  readonly events = new Emitter<TcpEvent>();
  /** A connection was opened from outside (a listener accepted it). */
  readonly accepted = new Emitter<TcpConnection>();
  readonly config: { recvBuffer: number; mss: number | null; rto: RtoParams; fixedRto: Time; msl: Time; maxRetries: number };
  private readonly listeners = new Map<number, (c: TcpConnection) => void>();
  private nextPort = 1024;
  /** When this host's sequence-number clock started counting, before t = 0 (so its numbers aren't all small). */
  private readonly clockAt: Time;

  constructor(
    readonly node: IpNode,
    opts: TcpOptions = {},
  ) {
    this.style = opts.style ?? (node.format === '1974' ? '1974' : '1981');
    this.config = {
      recvBuffer: opts.recvBuffer ?? 2048,
      mss: opts.mss ?? null,
      rto: { ...RFC793_RTO, ...(opts.rto ?? {}) },
      fixedRto: opts.fixedRto ?? sec(1),
      msl: opts.msl ?? minutes(2),
      maxRetries: opts.maxRetries ?? 12,
    };
    this.clockAt = Math.round(node.net.sim.rng.range(1, 10) * 1e6);
    node.protocols.set(IP_PROTO.TCP, (dg) => this.input(dg));
  }

  get sim() {
    return this.node.net.sim;
  }

  /**
   * RFC 793 §3.3: "the ISN is bound to a (possibly fictitious) 32 bit clock
   * whose low order bit is incremented roughly every 4 microseconds". 1974:
   * zero, as Cerf and Kahn suggest.
   */
  isn(): number {
    if (this.style === '1974') return 0;
    return Math.floor((this.sim.now + this.clockAt) / 4) % SEQ_SPACE;
  }

  /** The largest segment this host takes on the interface toward `addr`. */
  ownMss(addr: IpAddr): number {
    if (this.config.mss !== null) return this.config.mss;
    const mtu = this.node.mtuToward(addr);
    return Math.max(1, mtu - (this.style === '1974' ? 6 + TCP_1974_HEADER_BYTES : 40));
  }

  /** Wait for connections on a port. Returns a function that stops listening. */
  listen(port: number, onAccept: (c: TcpConnection) => void = () => {}): () => void {
    this.listeners.set(port, onAccept);
    return () => this.listeners.delete(port);
  }

  isListening(port: number): boolean {
    return this.listeners.has(port);
  }

  /** Open a connection to a program on another host (RFC 793 OPEN, active). */
  connect(dst: IpAddr | string, port: number, o: { srcPort?: number; recvBuffer?: number } = {}): TcpConnection {
    const remote = { addr: toIp(dst), port };
    const src = this.node.sourceFor(remote.addr);
    const local = { addr: src ?? 0, port: o.srcPort ?? this.ephemeralPort() };
    const c = new TcpConnection(this, local, remote, false, o.recvBuffer ?? this.config.recvBuffer);
    this.prune();
    this.connections.push(c);
    if (src === null) {
      c.fail(`no route to ${ipText(remote.addr)}`);
      return c;
    }
    c.openActive();
    return c;
  }

  /** The connection a segment belongs to. */
  find(localAddr: IpAddr, localPort: number, remoteAddr: IpAddr, remotePort: number): TcpConnection | undefined {
    for (let i = this.connections.length - 1; i >= 0; i--) {
      const c = this.connections[i];
      if (c.state === 'CLOSED') continue;
      if (c.local.port === localPort && c.remote.port === remotePort && c.remote.addr === remoteAddr && c.local.addr === localAddr) return c;
    }
    return undefined;
  }

  /** A datagram for TCP has arrived. */
  input(dg: IpDatagram): void {
    const seg = segmentIn(dg) ?? (dg.payload instanceof Uint8Array ? parseTcp(dg.payload, this.style) : null);
    if (!seg) return;
    const c = this.find(dg.dst, seg.dstPort, dg.src, seg.srcPort);
    if (c) {
      c.arrive(seg);
      return;
    }
    // no connection: a program listening on the port?
    const onAccept = this.listeners.get(seg.dstPort);
    if (onAccept) {
      if (this.style === '1974' ? seg.flags.syn && !seg.flags.rel : seg.flags.syn && !seg.flags.ack && !seg.flags.rst) {
        const nc = new TcpConnection(this, { addr: dg.dst, port: seg.dstPort }, { addr: dg.src, port: seg.srcPort }, true, this.config.recvBuffer);
        this.connections.push(nc);
        nc.openPassive();
        onAccept(nc);
        this.accepted.emit(nc);
        nc.arrive(seg);
        return;
      }
    }
    this.closedPortAnswer(seg, dg);
  }

  /** RFC 793, "If the state is CLOSED": answer anything but a RST with a RST. 1974: answer a REL with REL. */
  private closedPortAnswer(seg: TcpSegment, dg: IpDatagram): void {
    if (this.style === '1974') {
      if (seg.flags.rel) {
        const r = blankSegment('1974', seg.dstPort, seg.srcPort);
        r.seq = seg.ack;
        r.ack = seqAdd(seg.seq, seg.data.length);
        r.flags = { ...NO_FLAGS, ack: true, rel: true };
        this.sendRaw(dg.dst, dg.src, r);
      }
      return;
    }
    if (seg.flags.rst) return;
    const r = blankSegment(this.style, seg.dstPort, seg.srcPort);
    if (seg.flags.ack) {
      r.seq = seg.ack;
      r.flags = { ...NO_FLAGS, rst: true };
    } else {
      r.seq = 0;
      r.ack = seqAdd(seg.seq, segLength(seg));
      r.flags = { ...NO_FLAGS, rst: true, ack: true };
    }
    this.sendRaw(dg.dst, dg.src, r);
  }

  /** @internal Send a finished segment from `src` to `dst`. */
  sendRaw(src: IpAddr, dst: IpAddr, s: TcpSegment, conn?: TcpConnection): boolean {
    s.checksum = s.style === '1974' ? 0 : tcpChecksumOf(tcpBytes(s, src, dst, false), src, dst);
    const ok = this.node.send(dst, IP_PROTO.TCP, s, s.headerBytes + s.data.length, { src });
    if (conn) this.events.emit({ t: this.sim.now, conn, what: 'send', seg: s });
    return ok;
  }

  /** Forget connections long closed (a busy server would otherwise keep every one). */
  private prune(): void {
    if (this.connections.length < 200) return;
    const keep = this.connections.filter((c, i) => c.state !== 'CLOSED' || i >= this.connections.length - 50);
    this.connections.splice(0, this.connections.length, ...keep);
  }

  private ephemeralPort(): number {
    const p = this.nextPort;
    this.nextPort = this.nextPort >= 5000 ? 1024 : this.nextPort + 1;
    return p;
  }

  dispose(): void {
    for (const c of this.connections) c.dispose();
    this.events.clear();
    this.accepted.clear();
    this.listeners.clear();
  }
}

function blankSegment(style: TcpStyle, srcPort: number, dstPort: number): TcpSegment {
  return {
    style,
    srcPort,
    dstPort,
    seq: 0,
    ack: 0,
    flags: { ...NO_FLAGS },
    window: 0,
    urgent: 0,
    mss: null,
    data: new Uint8Array(0),
    headerBytes: style === '1974' ? TCP_1974_HEADER_BYTES : 20,
    checksum: 0,
  };
}

// ---- one connection ---------------------------------------------------------------------------------------------------------------------

export interface TcpStats {
  segmentsSent: number;
  segmentsReceived: number;
  /** Segments sent again after a timeout. */
  retransmits: number;
  timeouts: number;
  /** Data bytes put on the wire for the first time, and again. */
  bytesSent: number;
  bytesResent: number;
  /** Data bytes the other side has acknowledged. */
  bytesAcked: number;
  /** Data bytes received in order (handed toward the program). */
  bytesReceived: number;
  /** Segments that came twice (thrown away and acknowledged again). */
  duplicates: number;
  /** Segments that came before their turn (held). */
  outOfOrder: number;
  /** Round-trip times measured, µs. */
  rtts: Time[];
}

export class TcpConnection {
  state: TcpState = 'CLOSED';
  // RFC 793 §3.2: the send sequence variables
  iss = 0;
  sndUna = 0;
  sndNxt = 0;
  sndWnd = 0;
  sndWl1 = 0;
  sndWl2 = 0;
  // and the receive sequence variables
  irs = 0;
  rcvNxt = 0;
  /** The largest segment's data to send (the other side's MSS, or 536, and this host's own interface). */
  mss: number;
  srtt: Time | null = null;
  rto: Time;
  /** Why it ended badly ('connection reset', 'timed out'), or null. */
  error: string | null = null;
  readonly stats: TcpStats = { segmentsSent: 0, segmentsReceived: 0, retransmits: 0, timeouts: 0, bytesSent: 0, bytesResent: 0, bytesAcked: 0, bytesReceived: 0, duplicates: 0, outOfOrder: 0, rtts: [] };
  /** Data has arrived in order for the program (read it with `read`). */
  readonly data = new Emitter<{ bytes: number; t: Time }>();
  /** The state changed. */
  readonly changed = new Emitter<{ from: TcpState; to: TcpState; t: Time }>();
  /** The connection is open (both sides synchronized). */
  readonly opened = new Emitter<{ t: Time }>();
  /** The other side has no more to send (its FIN, or REL, has come in order). */
  readonly ended = new Emitter<{ t: Time }>();
  /** The connection is gone (closed, reset or given up). */
  readonly closed = new Emitter<{ t: Time; error: string | null }>();

  /** Data the program has written: from `sendBase` on, not yet acknowledged. */
  private sendQ: number[] = [];
  /** Sequence number of sendQ[0]. */
  private sendBase = 0;
  /** Data received in order, not yet read by the program. */
  private recvQ: number[] = [];
  /** Segments that came early, by sequence number, waiting for the gap before them. */
  private held = new Map<number, { data: Uint8Array; fin: boolean }>();
  private closingAsked = false;
  /** Sequence number of our FIN (or 1974 REL), once sent. */
  finSeq: number | null = null;
  /** The other side's FIN has come in order. */
  peerFin = false;
  /** 1974: the receiver has synchronized its left window edge (a SYN came). */
  private synced = false;
  private rtx: EventHandle | null = null;
  private timeWait: EventHandle | null = null;
  private timed: { end: number; t: Time } | null = null;
  private retries = 0;
  /** Everything written by the program up to now ends at this sequence number (for 1974's EM). */
  private messageEnd = 0;

  constructor(
    readonly tcp: Tcp,
    readonly local: TcpEndpoint,
    readonly remote: TcpEndpoint,
    readonly passive: boolean,
    /** This side's receive buffer: the largest window it offers. */
    readonly recvBuffer: number,
  ) {
    this.mss = Math.min(TCP_DEFAULT_MSS, tcp.ownMss(remote.addr));
    this.rto = tcp.style === '1974' ? tcp.config.fixedRto : tcp.config.rto.initial;
  }

  get style(): TcpStyle {
    return this.tcp.style;
  }

  get sim() {
    return this.tcp.sim;
  }

  /** The window this side offers now: free space in its receive buffer. */
  get rcvWnd(): number {
    return Math.max(0, Math.min(0xffff, this.recvBuffer - this.recvQ.length));
  }

  /** Data written and not yet acknowledged. */
  get unacked(): number {
    return this.sendQ.length;
  }

  /** Data written but not yet sent even once. */
  get unsent(): number {
    return Math.max(0, seqDiff(seqAdd(this.sendBase, this.sendQ.length), this.sndNxt));
  }

  /** Bytes sent and not yet acknowledged (SYN and FIN included). */
  get inFlight(): number {
    return Math.max(0, seqDiff(this.sndNxt, this.sndUna));
  }

  /** Data waiting for the program to read. */
  get readable(): number {
    return this.recvQ.length;
  }

  /** Segments held out of order: [sequence number, bytes]. */
  heldSegments(): [number, number][] {
    return [...this.held.entries()].map(([s, h]) => [s, h.data.length]);
  }

  get open(): boolean {
    return this.state === 'ESTABLISHED' || this.state === 'CLOSE-WAIT';
  }

  /** For lenses: everything an engineer would track. */
  snapshot(): Record<string, string | number> {
    return {
      state: this.state,
      'SND.UNA': this.sndUna,
      'SND.NXT': this.sndNxt,
      'SND.WND': this.sndWnd,
      'RCV.NXT': this.rcvNxt,
      'RCV.WND': this.rcvWnd,
      ISS: this.iss,
      IRS: this.irs,
      RTO: `${Math.round(this.rto / 1000)} ms`,
      SRTT: this.srtt === null ? '—' : `${Math.round(this.srtt / 1000)} ms`,
    };
  }

  // ---- what a program does ------------------------------------------------------------------------------------------------------

  /** Queue bytes to send (RFC 793 SEND). Returns how many were taken. */
  write(data: Uint8Array | number[] | string): number {
    if (this.state === 'CLOSED' || this.closingAsked || this.state === 'TIME-WAIT' || this.state === 'RELEASING') return 0;
    const bytes = typeof data === 'string' ? Array.from(data, (ch) => ch.charCodeAt(0) & 0xff) : Array.from(data);
    for (const b of bytes) this.sendQ.push(b & 0xff);
    this.messageEnd = seqAdd(this.sendBase, this.sendQ.length);
    this.output();
    return bytes.length;
  }

  /** Take up to `max` bytes the other side sent (RFC 793 RECEIVE). Reading opens the window again. */
  read(max = Infinity): Uint8Array {
    const n = Math.min(max, this.recvQ.length);
    const before = this.rcvWnd;
    const out = Uint8Array.from(this.recvQ.splice(0, n));
    // the window has opened enough to be worth telling (RFC 813: by a segment, or from shut)
    const after = this.rcvWnd;
    if (n > 0 && this.state !== 'CLOSED' && (before === 0 || (before < this.mss && after >= this.mss))) {
      this.emit('window', undefined, `window opens from ${before} to ${after}`);
      this.sendAck();
    }
    return out;
  }

  /** No more data from this side (RFC 793 CLOSE): a FIN goes after what is queued. 1974: REL once everything is acknowledged. */
  close(): void {
    if (this.closingAsked) return;
    this.closingAsked = true;
    // RFC 793: CLOSE before the connection is open deletes it; with data already queued, the bench
    // sends the data first (as if the program had waited for the connection)
    if (this.state === 'LISTEN' || (this.state === 'SYN-SENT' && !this.sendQ.length)) {
      this.toClosed(null);
      return;
    }
    this.output();
  }

  /** Throw the connection away at once (RFC 793 ABORT): a RST to the other side. */
  abort(): void {
    if (this.state === 'CLOSED') return;
    if (this.style !== '1974' && this.state !== 'SYN-SENT' && this.state !== 'LISTEN' && this.state !== 'TIME-WAIT') {
      const r = this.segment({ seq: this.sndNxt, flags: { rst: true, ack: false } });
      this.transmit(r);
    }
    this.toClosed('aborted');
  }

  // ---- opening ----------------------------------------------------------------------------------------------------------------------

  /** @internal */
  openActive(): void {
    this.iss = this.tcp.isn();
    this.sndUna = this.iss;
    if (this.style === '1974') {
      // no handshake: the association is open at once, with an assumed window
      this.sndNxt = this.iss;
      this.sendBase = this.iss;
      this.messageEnd = this.iss;
      this.sndWnd = this.recvBuffer;
      this.setState('ESTABLISHED');
      // told after the clock moves on, so whoever called connect() can listen for it first
      this.sim.after(0, () => this.state === 'ESTABLISHED' && this.opened.emit({ t: this.sim.now }), 'the association is open');
      return;
    }
    this.sendBase = seqAdd(this.iss, 1);
    this.messageEnd = this.sendBase;
    this.sndNxt = seqAdd(this.iss, 1);
    this.setState('SYN-SENT');
    this.transmit(this.segment({ seq: this.iss, flags: { syn: true, ack: false }, mss: true }));
    // the SYN is timed too: its answer gives the first round trip
    this.timed = { end: this.sndNxt, t: this.sim.now };
    this.armRtx();
  }

  /** @internal */
  openPassive(): void {
    this.setState('LISTEN');
  }

  /** @internal Could not even start. */
  fail(why: string): void {
    this.error = why;
    this.toClosed(why);
  }

  // ---- segments out ---------------------------------------------------------------------------------------------------------------

  /** Build a segment from this side, with the acknowledgment and window filled in. */
  private segment(o: { seq: number; data?: Uint8Array; flags?: Partial<TcpFlags>; mss?: boolean; resent?: boolean; probe?: boolean }): TcpSegment {
    const s = blankSegment(this.style, this.local.port, this.remote.port);
    s.seq = o.seq;
    s.data = o.data ?? new Uint8Array(0);
    const ackOn = this.style === '1974' ? true : this.state !== 'SYN-SENT' && this.state !== 'CLOSED';
    s.flags = { ...NO_FLAGS, ack: ackOn, ...(o.flags ?? {}) };
    s.ack = s.flags.ack ? this.rcvNxt : 0;
    s.window = this.rcvWnd;
    if (o.mss && this.style !== '1974') {
      s.mss = this.tcp.ownMss(this.remote.addr);
      s.headerBytes = 24;
    }
    s.resent = o.resent;
    s.probe = o.probe;
    return s;
  }

  private transmit(s: TcpSegment): void {
    this.stats.segmentsSent++;
    if (s.resent) this.stats.retransmits++;
    if (s.data.length) {
      if (s.resent) this.stats.bytesResent += s.data.length;
      else this.stats.bytesSent += s.data.length;
    }
    this.tcp.sendRaw(this.local.addr, this.remote.addr, s, this);
  }

  /** A bare acknowledgment with the window. */
  private sendAck(): void {
    if (this.style === '1974' ? !this.synced : this.state === 'CLOSED' || this.state === 'SYN-SENT' || this.state === 'LISTEN') return;
    this.transmit(this.segment({ seq: this.sndNxt }));
  }

  /** Send data (and then a FIN, or 1974's REL) as far as the window allows. */
  private output(): void {
    const sendable = this.state === 'ESTABLISHED' || this.state === 'CLOSE-WAIT';
    if (!sendable) return;
    for (;;) {
      const dataEnd = seqAdd(this.sendBase, this.sendQ.length);
      const unsent = seqDiff(dataEnd, this.sndNxt);
      const usable = seqDiff(seqAdd(this.sndUna, this.sndWnd), this.sndNxt);
      if (unsent > 0 && usable > 0) {
        const len = Math.min(this.mss, usable, unsent);
        const seq = this.sndNxt;
        // SND.NXT moves as the segment is made, so anyone watching the send sees it moved
        this.sndNxt = seqAdd(seq, len);
        this.sendData(seq, len, false);
        continue;
      }
      if (unsent <= 0 && this.closingAsked && this.finSeq === null) {
        if (this.style === '1974') {
          // REL once everything sent has been acknowledged
          if (this.sndUna !== this.sndNxt) break;
          this.finSeq = this.sndNxt;
          this.setState('RELEASING');
          this.transmit(this.segment({ seq: this.sndNxt, flags: { rel: true } }));
          this.armRtx();
          break;
        }
        this.finSeq = this.sndNxt;
        this.sndNxt = seqAdd(this.sndNxt, 1);
        this.setState(this.state === 'CLOSE-WAIT' ? 'LAST-ACK' : 'FIN-WAIT-1');
        this.transmit(this.segment({ seq: this.finSeq, flags: { fin: true } }));
        this.armRtx();
      }
      break;
    }
    // a shut window with data waiting and nothing on its way: keep asking (the persist timer, every RTO here)
    if (this.unsent > 0 && this.sndWnd === 0 && this.inFlight === 0) this.armRtx();
  }

  private sendData(seq: number, len: number, resent: boolean, probe = false): void {
    const off = seqDiff(seq, this.sendBase);
    const data = Uint8Array.from(this.sendQ.slice(off, off + len));
    const end = seqAdd(seq, len);
    const flags: Partial<TcpFlags> =
      this.style === '1974'
        ? { syn: seq === this.iss && !this.peerAcked, es: true, em: end === this.messageEnd }
        : { psh: off + len === this.sendQ.length };
    this.transmit(this.segment({ seq, data, flags, resent, probe }));
    if (!resent && !probe && !this.timed) this.timed = { end, t: this.sim.now };
    this.armRtx();
  }

  /** 1974: the receiver has acknowledged something, so the SYN has been taken. */
  private get peerAcked(): boolean {
    return seqGt(this.sndUna, this.iss);
  }

  // ---- the retransmission timer --------------------------------------------------------------------------------------------

  private armRtx(): void {
    if (this.rtx) return;
    this.rtx = this.sim.after(this.rto, () => this.onTimeout(), 'TCP retransmission timer');
  }

  private restartRtx(): void {
    this.sim.cancel(this.rtx);
    this.rtx = null;
    this.armRtx();
  }

  private stopRtx(): void {
    this.sim.cancel(this.rtx);
    this.rtx = null;
  }

  /** Nothing acknowledged in time: send the oldest unacknowledged segment again. */
  private onTimeout(): void {
    this.rtx = null;
    if (this.state === 'CLOSED' || this.state === 'TIME-WAIT' || this.state === 'LISTEN') return;
    // a shut window with nothing outstanding: probe it with one byte (not a timeout of anything lost)
    if (this.inFlight === 0 && this.unsent > 0 && this.sndWnd === 0) {
      this.emit('window', undefined, 'the window is shut: probe it with one byte');
      const seq = this.sndNxt;
      this.sndNxt = seqAdd(seq, 1);
      this.sendData(seq, 1, false, true);
      return;
    }
    if (this.inFlight === 0 && this.state !== 'RELEASING') return;
    this.stats.timeouts++;
    this.retries++;
    this.timed = null;
    if (this.retries > this.tcp.config.maxRetries) {
      this.emit('timeout', undefined, `${this.retries - 1} timeouts in a row: the connection is given up`);
      this.toClosed('timed out');
      return;
    }
    this.emit('timeout', undefined, `no acknowledgment in ${Math.round(this.rto / 1000)} ms: send again from ${this.sndUna}`);
    switch (this.state) {
      case 'SYN-SENT':
        this.transmit(this.segment({ seq: this.iss, flags: { syn: true, ack: false }, mss: true, resent: true }));
        break;
      case 'SYN-RECEIVED':
        this.transmit(this.segment({ seq: this.iss, flags: { syn: true }, mss: true, resent: true }));
        break;
      case 'RELEASING':
        this.transmit(this.segment({ seq: this.finSeq ?? this.sndNxt, flags: { rel: true }, resent: true }));
        break;
      default: {
        const dataEnd = seqAdd(this.sendBase, this.sendQ.length);
        if (seqLt(this.sndUna, dataEnd) && seqLt(this.sndUna, this.sndNxt)) {
          const len = Math.min(this.mss, seqDiff(dataEnd, this.sndUna), seqDiff(this.sndNxt, this.sndUna));
          this.sendData(this.sndUna, len, true);
        } else if (this.finSeq !== null && this.sndUna === this.finSeq) {
          this.transmit(this.segment({ seq: this.finSeq, flags: { fin: true }, resent: true }));
        }
      }
    }
    this.armRtx();
  }

  /** RFC 793 §3.7: smooth the round trip and set the timeout from it. */
  private measured(rtt: Time): void {
    this.stats.rtts.push(rtt);
    if (this.style === '1974') return;
    const p = this.tcp.config.rto;
    this.srtt = this.srtt === null ? rtt : p.alpha * this.srtt + (1 - p.alpha) * rtt;
    this.rto = Math.min(p.ubound, Math.max(p.lbound, p.beta * this.srtt));
  }

  // ---- segments in ------------------------------------------------------------------------------------------------------------------

  /** @internal RFC 793 §3.9, "SEGMENT ARRIVES". */
  arrive(seg: TcpSegment): void {
    this.stats.segmentsReceived++;
    this.emit('receive', seg);
    if (this.style === '1974') {
      this.arrive1974(seg);
      return;
    }
    switch (this.state) {
      case 'CLOSED':
        return;
      case 'LISTEN': {
        if (seg.flags.rst) return;
        if (seg.flags.ack || !seg.flags.syn) return;
        this.irs = seg.seq;
        this.rcvNxt = seqAdd(seg.seq, 1);
        this.takeMss(seg);
        this.iss = this.tcp.isn();
        this.sendBase = seqAdd(this.iss, 1);
        this.messageEnd = this.sendBase;
        this.sndUna = this.iss;
        this.sndNxt = seqAdd(this.iss, 1);
        this.sndWnd = seg.window;
        this.sndWl1 = seg.seq;
        this.sndWl2 = 0;
        this.setState('SYN-RECEIVED');
        this.transmit(this.segment({ seq: this.iss, flags: { syn: true }, mss: true }));
        this.timed = { end: this.sndNxt, t: this.sim.now };
        this.armRtx();
        return;
      }
      case 'SYN-SENT': {
        let ackOk = false;
        if (seg.flags.ack) {
          if (seqLe(seg.ack, this.iss) || seqGt(seg.ack, this.sndNxt)) {
            if (!seg.flags.rst) this.transmit({ ...blankSegment(this.style, this.local.port, this.remote.port), seq: seg.ack, flags: { ...NO_FLAGS, rst: true } });
            return;
          }
          ackOk = true;
        }
        if (seg.flags.rst) {
          if (ackOk) this.toClosed('connection refused');
          return;
        }
        if (!seg.flags.syn) return;
        this.irs = seg.seq;
        this.rcvNxt = seqAdd(seg.seq, 1);
        this.takeMss(seg);
        if (ackOk) this.ackAdvance(seg.ack);
        if (seqGt(this.sndUna, this.iss)) {
          this.sndWnd = seg.window;
          this.sndWl1 = seg.seq;
          this.sndWl2 = seg.ack;
          this.setState('ESTABLISHED');
          // the third leg of the handshake first; then the program hears it is open (and may write)
          this.sendAck();
          this.opened.emit({ t: this.sim.now });
          this.output();
        } else {
          // both sent SYNs at once
          this.setState('SYN-RECEIVED');
          this.transmit(this.segment({ seq: this.iss, flags: { syn: true }, mss: true }));
        }
        return;
      }
    }
    // ---- SYN-RECEIVED, ESTABLISHED, FIN-WAIT-1, FIN-WAIT-2, CLOSE-WAIT, CLOSING, LAST-ACK, TIME-WAIT
    // first: is it in the window?
    const len = segLength(seg);
    const wnd = this.rcvWnd;
    const inWin = (s: number) => seqLe(this.rcvNxt, s) && seqLt(s, seqAdd(this.rcvNxt, wnd));
    let ok: boolean;
    if (len === 0) ok = wnd === 0 ? seg.seq === this.rcvNxt : inWin(seg.seq);
    else ok = wnd > 0 && (inWin(seg.seq) || inWin(seqAdd(seg.seq, len - 1)));
    if (!ok) {
      if (seg.flags.rst) return;
      if (seqLt(seg.seq, this.rcvNxt) && len > 0) {
        this.stats.duplicates++;
        this.emit('duplicate', seg, `bytes ${seg.seq}–${seqAdd(seg.seq, len - 1)} came before: acknowledge ${this.rcvNxt} again`);
      } else this.emit('drop', seg, 'outside the window');
      // a valid acknowledgment still counts, even when the window is shut (RFC 793: "special allowance")
      if (seg.flags.ack && wnd === 0 && seg.seq === this.rcvNxt) this.processAck(seg);
      this.sendAck();
      // TIME-WAIT: the other side's FIN again (our ACK was lost): acknowledged above; the 2 MSL wait starts over
      if (this.state === 'TIME-WAIT' && seg.flags.fin) this.startTimeWait();
      return;
    }
    // second: RST
    if (seg.flags.rst) {
      if (this.state === 'SYN-RECEIVED' && this.passive) {
        this.toClosed('reset');
        return;
      }
      this.toClosed('connection reset');
      return;
    }
    // fourth: a SYN in the window is an error
    if (seg.flags.syn && seqGe(seg.seq, this.rcvNxt)) {
      this.transmit(this.segment({ seq: this.sndNxt, flags: { rst: true, ack: false } }));
      this.toClosed('connection reset');
      return;
    }
    // fifth: ACK
    if (!seg.flags.ack) return;
    if (this.state === 'SYN-RECEIVED') {
      if (seqLt(this.sndUna, seg.ack) && seqLe(seg.ack, this.sndNxt)) {
        this.setState('ESTABLISHED');
        this.sndWnd = seg.window;
        this.sndWl1 = seg.seq;
        this.sndWl2 = seg.ack;
        this.opened.emit({ t: this.sim.now });
      } else {
        this.transmit({ ...blankSegment(this.style, this.local.port, this.remote.port), seq: seg.ack, flags: { ...NO_FLAGS, rst: true } });
        return;
      }
    }
    if (!this.processAck(seg)) return;
    if (this.state === 'TIME-WAIT') return;
    // seventh: the text
    let fin = seg.flags.fin;
    if (seg.data.length && (this.state === 'ESTABLISHED' || this.state === 'FIN-WAIT-1' || this.state === 'FIN-WAIT-2')) {
      // in its turn, the segment's own FIN, or one held behind it, comes due
      fin = this.takeText(seg);
    } else if (fin && seg.seq !== this.rcvNxt) {
      // a FIN alone, early: hold it with its place
      this.held.set(seg.seq, { data: new Uint8Array(0), fin: true });
      fin = false;
      this.sendAck();
    } else if (!seg.data.length && !fin) {
      // nothing more in it
      this.output();
      return;
    }
    // eighth: FIN, in its turn
    if (fin) this.takeFin();
    else this.sendAck();
    this.output();
  }

  /** RFC 793 step five for a synchronized connection. Returns false if the segment should go no further. */
  private processAck(seg: TcpSegment): boolean {
    if (seqLt(this.sndUna, seg.ack) && seqLe(seg.ack, this.sndNxt)) {
      this.ackAdvance(seg.ack);
    } else if (seqGt(seg.ack, this.sndNxt)) {
      this.emit('drop', seg, `acknowledges ${seg.ack}, which hasn't been sent`);
      this.sendAck();
      return false;
    }
    // the window, from the newest segment
    if (seqLt(this.sndWl1, seg.seq) || (this.sndWl1 === seg.seq && seqLe(this.sndWl2, seg.ack))) {
      const was = this.sndWnd;
      this.sndWnd = seg.window;
      this.sndWl1 = seg.seq;
      this.sndWl2 = seg.ack;
      if (was !== this.sndWnd) this.emit('window', seg, `the other side offers ${seg.window} bytes from ${seg.ack}`);
    }
    const finAcked = this.finSeq !== null && seqGt(this.sndUna, this.finSeq);
    if (this.state === 'FIN-WAIT-1' && finAcked) this.setState('FIN-WAIT-2');
    else if (this.state === 'CLOSING' && finAcked) {
      this.setState('TIME-WAIT');
      this.startTimeWait();
    } else if (this.state === 'LAST-ACK' && finAcked) {
      this.toClosed(null);
      return false;
    }
    return true;
  }

  /** New bytes acknowledged: release them, time the round trip, and look after the timer. */
  private ackAdvance(ack: number): void {
    const n = seqDiff(ack, this.sndUna);
    const dataAcked = Math.max(0, Math.min(this.sendQ.length, seqDiff(ack, this.sendBase)));
    if (dataAcked > 0) {
      this.sendQ.splice(0, dataAcked);
      this.sendBase = seqAdd(this.sendBase, dataAcked);
      this.stats.bytesAcked += dataAcked;
    }
    this.sndUna = ack;
    this.retries = 0;
    if (this.timed && seqGe(ack, this.timed.end)) {
      this.measured(this.sim.now - this.timed.t);
      this.timed = null;
    }
    if (this.sndUna === this.sndNxt) this.stopRtx();
    else this.restartRtx();
    this.emit('acked', undefined, `${n} acknowledged: everything before ${ack} has arrived`);
  }

  /** In-order data goes to the program; early data is held. Returns true if the segment's FIN is now in its turn. */
  private takeText(seg: TcpSegment): boolean {
    let seq = seg.seq;
    let data = seg.data;
    // trim what has come before
    const early = seqDiff(this.rcvNxt, seq);
    if (early > 0) {
      data = data.subarray(early);
      seq = this.rcvNxt;
    }
    // and what goes past the window
    const room = this.rcvWnd - Math.max(0, seqDiff(seq, this.rcvNxt));
    let fin = seg.flags.fin;
    if (data.length > room) {
      data = data.subarray(0, Math.max(0, room));
      fin = false;
    }
    if (!data.length && !fin) return false;
    if (seq !== this.rcvNxt) {
      this.held.set(seq, { data: Uint8Array.from(data), fin });
      this.stats.outOfOrder++;
      this.emit('held', seg, `came early: held until ${this.rcvNxt}–${seqAdd(seq, -1 >>> 0)} arrives`);
      return false;
    }
    this.accept(data);
    // anything held that now follows on
    let finNow = fin;
    for (;;) {
      let found = false;
      for (const [s, h] of this.held) {
        const over = seqDiff(this.rcvNxt, s);
        if (over < 0) continue;
        this.held.delete(s);
        if (over < h.data.length) this.accept(h.data.subarray(over));
        if (h.fin && seqAdd(s, h.data.length) === this.rcvNxt) finNow = true;
        found = true;
        break;
      }
      if (!found) break;
    }
    return finNow;
  }

  private accept(data: Uint8Array): void {
    if (!data.length) return;
    for (const b of data) this.recvQ.push(b);
    this.rcvNxt = seqAdd(this.rcvNxt, data.length);
    this.stats.bytesReceived += data.length;
    this.emit('deliver', undefined, `${data.length} bytes in order: next expected ${this.rcvNxt}`);
    this.data.emit({ bytes: data.length, t: this.sim.now });
  }

  /** The other side's FIN, in its turn. */
  private takeFin(): void {
    this.rcvNxt = seqAdd(this.rcvNxt, 1);
    this.peerFin = true;
    switch (this.state) {
      case 'SYN-RECEIVED':
      case 'ESTABLISHED':
        this.setState('CLOSE-WAIT');
        break;
      case 'FIN-WAIT-1':
        if (this.finSeq !== null && seqGt(this.sndUna, this.finSeq)) {
          this.setState('TIME-WAIT');
          this.startTimeWait();
        } else this.setState('CLOSING');
        break;
      case 'FIN-WAIT-2':
        this.setState('TIME-WAIT');
        this.startTimeWait();
        break;
    }
    this.sendAck();
    // the program hears of it last, so a close() it makes now goes from CLOSE-WAIT
    this.ended.emit({ t: this.sim.now });
  }

  private takeMss(seg: TcpSegment): void {
    const theirs = seg.mss ?? TCP_DEFAULT_MSS;
    this.mss = Math.max(1, Math.min(theirs, this.tcp.ownMss(this.remote.addr)));
  }

  /** Cerf and Kahn, 1974: positive acknowledgments in the process header, SYN on the first packet, REL to end. */
  private arrive1974(seg: TcpSegment): void {
    if (this.state === 'CLOSED') return;
    if (seg.flags.rel) {
      // the other side releases: answer with our own REL (unless this is the answer to ours)
      const answer = this.state !== 'RELEASING';
      if (answer) this.transmit(this.segment({ seq: this.sndNxt, flags: { rel: true } }));
      this.peerFin = true;
      this.toClosed(null);
      if (answer) this.ended.emit({ t: this.sim.now });
      return;
    }
    // the acknowledgment
    if (seqLt(this.sndUna, seg.ack) && seqLe(seg.ack, this.sndNxt)) this.ackAdvance(seg.ack);
    if (seqGe(seg.ack, this.sndUna)) {
      const was = this.sndWnd;
      this.sndWnd = seg.window;
      if (was !== this.sndWnd) this.emit('window', seg, `the other side offers ${seg.window} bytes from ${seg.ack}`);
    }
    // the text
    if (seg.data.length) {
      if (!this.synced) {
        if (!seg.flags.syn) {
          this.emit('drop', seg, 'before the SYN: the left window edge is not yet set');
          return;
        }
        // "synchronize his left window edge with the sequence number of the arriving packet"
        this.synced = true;
        this.irs = seg.seq;
        this.rcvNxt = seg.seq;
        if (this.state === 'LISTEN') {
          this.setState('ESTABLISHED');
          this.opened.emit({ t: this.sim.now });
        }
      }
      const end = seqAdd(seg.seq, seg.data.length);
      if (seqLe(end, this.rcvNxt)) {
        this.stats.duplicates++;
        this.emit('duplicate', seg, `came before: acknowledge ${this.rcvNxt} again`);
      } else if (seqGe(seg.seq, seqAdd(this.rcvNxt, this.rcvWnd))) {
        this.emit('drop', seg, 'outside the window');
      } else this.takeText({ ...seg, flags: { ...seg.flags, fin: false } });
      this.sendAck();
    }
    if (this.state === 'RELEASING' && this.finSeq !== null && this.sndUna === this.sndNxt) return;
    this.output();
  }

  private startTimeWait(): void {
    this.stopRtx();
    this.sim.cancel(this.timeWait);
    this.timeWait = this.sim.after(2 * this.tcp.config.msl, () => this.toClosed(null), 'TCP TIME-WAIT: two maximum segment lifetimes');
  }

  private setState(s: TcpState): void {
    if (s === this.state) return;
    const from = this.state;
    this.state = s;
    this.changed.emit({ from, to: s, t: this.sim.now });
    this.emit('state', undefined, `${from} → ${s}`);
  }

  private toClosed(error: string | null): void {
    this.stopRtx();
    this.sim.cancel(this.timeWait);
    this.timeWait = null;
    if (error) this.error = error;
    if (this.state === 'CLOSED' && !error) return;
    this.setState('CLOSED');
    this.closed.emit({ t: this.sim.now, error: this.error });
  }

  private emit(what: TcpEventKind, seg?: TcpSegment, note?: string): void {
    this.tcp.events.emit({ t: this.sim.now, conn: this, what, seg, note });
  }

  dispose(): void {
    this.stopRtx();
    this.sim.cancel(this.timeWait);
    this.data.clear();
    this.changed.clear();
    this.opened.clear();
    this.ended.clear();
    this.closed.clear();
  }
}

/** 'tcp 10.0.0.5:1024 → 10.0.0.9:20' */
export function connName(c: TcpConnection): string {
  return `${ipText(c.local.addr)}:${c.local.port} → ${ipText(c.remote.addr)}:${c.remote.port}`;
}
