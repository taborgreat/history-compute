/**
 * IP: the Internet Protocol (RFC 791, September 1981), the half of Cerf and
 * Kahn's protocol that carries packets from network to network "with no
 * promises". Built at H4; used by H7 (sockets), H8 (DNS over UDP), H9 (HTTP),
 * I5 (NFS) and Z.
 *
 *   host ── Ethernet ── gateway ── leased line ── host
 *
 * An IpNode is a host or a gateway (today: a router) with one IpInterface on
 * each medium it is joined to. Each interface has an address and a mask; the
 * node's routes say, for each destination network, which interface to send
 * on and which gateway (if any) to hand the datagram to. A gateway
 * (`forwarding = true`) takes in a datagram not addressed to itself, counts
 * its time to live down, finds the next hop by the longest matching route,
 * cuts it into fragments if the next network's packets are smaller, and sends
 * it on. The destination puts fragments back together and hands the datagram
 * to its protocol (TCP, UDP).
 *
 * On a medium the datagram rides in that medium's own packet:
 *  - Ethernet: a frame of type 0x0800 (the 10 Mbit/s Ethernet, 1980) or 513
 *    (octal 1001, the experimental 3 Mbit/s Ethernet, RFC 895). The next
 *    hop's Ethernet address comes from ARP (RFC 826, 1982: see arp.ts) or, on
 *    the experimental Ethernet, from the low eight bits of its IP address
 *    (RFC 895's "recommended approach").
 *  - A point-to-point line: the datagram in a small frame (flag, address,
 *    control, a 16-bit check, flag: 6 bytes, HDLC-style; no standard for IP on
 *    a serial line existed until SLIP).
 *
 * Two header formats:
 *  - 'ip': RFC 791's header, byte for byte (ipHeaderBytes), with its checksum.
 *  - '1974': Cerf and Kahn's single protocol (IEEE Trans. Comm., May 1974),
 *    which had no IP layer of its own: the "internetwork header" (source and
 *    destination, each an 8-bit network and a 16-bit TCP identifier, then the
 *    sequence number, byte count and flags) was TCP's. Here the IP layer then
 *    carries only the two addresses (6 bytes); TCP adds the rest (tcp.ts).
 *    There is no time to live, and these datagrams are not fragmented here.
 *
 * Headless, on the sim clock; every datagram is a real object that every node
 * treats as read-only (a gateway makes a new one with the time to live one
 * lower).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { ArpTable, ETHERTYPE_ARP, type ArpPacket } from './arp';
import { EthernetPort, formatEtherAddress, type EtherPayload } from './ethernet';
import { LinkPort } from './link';
import type { Network } from './network';
import { NetNode, type Port } from './node';
import { BROADCAST, type Address, type Packet } from './packet';

// ---- addresses --------------------------------------------------------------------------------------------------------

/** An IP address: 32 bits, as an unsigned number. */
export type IpAddr = number;

/** '10.0.0.5' → the number. */
export function ip(text: string): IpAddr {
  const p = text.trim().split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) throw new Error(`not an IP address: ${text}`);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

/** The number → '10.0.0.5'. */
export function ipText(a: IpAddr): string {
  return [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');
}

/** An address given either way. */
export function toIp(a: IpAddr | string): IpAddr {
  return typeof a === 'string' ? ip(a) : a >>> 0;
}

/** RFC 791's address classes: A (0…, 8-bit network), B (10…, 16), C (110…, 24); D and E were reserved. */
export function addrClass(a: IpAddr): 'A' | 'B' | 'C' | 'D' | 'E' {
  const top = a >>> 24;
  if (top < 128) return 'A';
  if (top < 192) return 'B';
  if (top < 224) return 'C';
  if (top < 240) return 'D';
  return 'E';
}

/** The network part's mask by the class (RFC 791): 255.0.0.0, 255.255.0.0 or 255.255.255.0. */
export function classfulMask(a: IpAddr): IpAddr {
  const c = addrClass(a);
  return c === 'A' ? 0xff000000 : c === 'B' ? 0xffff0000 : 0xffffff00;
}

/** 1978–1980 (IEN 54, RFC 760): every address an 8-bit network and 24 bits for the host. */
export const NET8_MASK: IpAddr = 0xff000000;

/** The network an address is on, under a mask. */
export function networkOf(a: IpAddr, mask: IpAddr): IpAddr {
  return (a & mask) >>> 0;
}

/** Bits set in a mask (its prefix length). */
export function maskBits(mask: IpAddr): number {
  let n = 0;
  for (let m = mask >>> 0; m; m = (m << 1) >>> 0) n++;
  return n;
}

/** The limited broadcast address. */
export const IP_BROADCAST: IpAddr = 0xffffffff;

// ---- the datagram ---------------------------------------------------------------------------------------------------------

/** Protocol numbers (RFC 790, Assigned Numbers, 1981). */
export const IP_PROTO = { ICMP: 1, TCP: 6, UDP: 17 } as const;

/** Ethernet types: IP on the 10 Mbit/s Ethernet, and on the experimental 3 Mbit/s one (RFC 895: 513, octal 1001). */
export const ETHERTYPE_IP = 0x0800;
export const ETHERTYPE_IP_3MB = 513;

/** RFC 793: TCP gives IP a time to live of "one minute, or 00111100" (60). */
export const IP_DEFAULT_TTL = 60;
/** RFC 791: "The current recommendation for the initial timer setting is 15 seconds." */
export const IP_REASSEMBLY_TIMEOUT: Time = sec(15);
/** The bench's frame on a point-to-point line: flag, address, control, 16-bit check, flag. */
export const LINE_FRAMING_BYTES = 6;
/** RFC 791: every internet module must forward a datagram of 68 octets whole; every host must take 576. */
export const IP_MIN_MTU = 68;
export const IP_HOST_MINIMUM = 576;
/** Cerf and Kahn (1974): the IP layer's share of the internetwork header here, the two 24-bit addresses. */
export const HEADER_1974_ADDRESS_BYTES = 6;

export type IpFormat = 'ip' | '1974';

export interface IpDatagram<P = unknown> {
  /** 'ip': RFC 791's header. '1974': Cerf and Kahn's internetwork addresses (no IP layer of its own). */
  format: IpFormat;
  version: number;
  /** Header length in 32-bit words (5: no options). */
  ihl: number;
  /** Type of service (RFC 793: routine, normal delay, throughput and reliability: 0). */
  tos: number;
  /** Header and data, bytes. */
  totalLength: number;
  /** The sender's number for it, so fragments of one datagram can be told from another's. */
  id: number;
  /** Don't fragment; more fragments follow. */
  df: boolean;
  mf: boolean;
  /** Where this fragment's data belongs in the original, in 8-byte units. */
  fragOffset: number;
  /** Time to live: each gateway takes one off; at 0 the datagram is thrown away. */
  ttl: number;
  protocol: number;
  /** The header checksum (RFC 791's one's-complement sum). */
  checksum: number;
  src: IpAddr;
  dst: IpAddr;
  /** What it carries: a transport message (a TCP segment, a UDP datagram) or, in a fragment, the bytes of its piece. */
  payload: P;
  /** Bytes of payload in this datagram. */
  payloadBytes: number;
}

/** The header length in bytes. */
export function ipHeaderLength(dg: Pick<IpDatagram, 'format' | 'ihl'>): number {
  return dg.format === '1974' ? HEADER_1974_ADDRESS_BYTES : dg.ihl * 4;
}

/** RFC 791 §3.1: the 16-bit one's complement of the one's complement sum of the 16-bit words (the Internet checksum). */
export function internetChecksum(bytes: ArrayLike<number>, start = 0, end = bytes.length, initial = 0): number {
  let sum = initial;
  for (let i = start; i < end; i += 2) {
    const hi = bytes[i] & 0xff;
    const lo = i + 1 < end ? bytes[i + 1] & 0xff : 0;
    sum += (hi << 8) | lo;
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

/** The one's complement sum (not yet complemented), for checksums over a pseudo-header and a message. */
export function onesSum(bytes: ArrayLike<number>, initial = 0): number {
  let sum = initial;
  for (let i = 0; i < bytes.length; i += 2) {
    sum += ((bytes[i] & 0xff) << 8) | (i + 1 < bytes.length ? bytes[i + 1] & 0xff : 0);
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  return sum;
}

function put16(b: Uint8Array, at: number, v: number): void {
  b[at] = (v >>> 8) & 0xff;
  b[at + 1] = v & 0xff;
}

function put32(b: Uint8Array, at: number, v: number): void {
  b[at] = (v >>> 24) & 0xff;
  b[at + 1] = (v >>> 16) & 0xff;
  b[at + 2] = (v >>> 8) & 0xff;
  b[at + 3] = v & 0xff;
}

/**
 * The header as it goes on the wire. RFC 791 §3.1: version and IHL, type of
 * service, total length, identification, flags (0, DF, MF) and fragment
 * offset, time to live, protocol, header checksum, source, destination.
 * '1974': the two 24-bit addresses (an 8-bit network and a 16-bit TCP
 * identifier each, taken from the top 8 and the low 16 bits).
 */
export function ipHeaderBytes(dg: IpDatagram, withChecksum = true): Uint8Array {
  if (dg.format === '1974') {
    const b = new Uint8Array(HEADER_1974_ADDRESS_BYTES);
    b[0] = dg.src >>> 24;
    put16(b, 1, dg.src & 0xffff);
    b[3] = dg.dst >>> 24;
    put16(b, 4, dg.dst & 0xffff);
    return b;
  }
  const b = new Uint8Array(dg.ihl * 4);
  b[0] = ((dg.version & 0xf) << 4) | (dg.ihl & 0xf);
  b[1] = dg.tos & 0xff;
  put16(b, 2, dg.totalLength);
  put16(b, 4, dg.id & 0xffff);
  put16(b, 6, ((dg.df ? 0x4000 : 0) | (dg.mf ? 0x2000 : 0) | (dg.fragOffset & 0x1fff)) & 0xffff);
  b[8] = dg.ttl & 0xff;
  b[9] = dg.protocol & 0xff;
  if (withChecksum) put16(b, 10, dg.checksum);
  put32(b, 12, dg.src);
  put32(b, 16, dg.dst);
  return b;
}

/** Compute the header checksum for a datagram's fields. */
export function ipChecksum(dg: IpDatagram): number {
  if (dg.format === '1974') return 0;
  return internetChecksum(ipHeaderBytes(dg, false));
}

/** Read an RFC 791 header back (for tests and lenses). */
export function parseIpHeader(b: ArrayLike<number>): Omit<IpDatagram, 'payload' | 'payloadBytes' | 'format'> {
  const ihl = b[0] & 0xf;
  const fl = ((b[6] << 8) | b[7]) >>> 0;
  return {
    version: b[0] >>> 4,
    ihl,
    tos: b[1],
    totalLength: (b[2] << 8) | b[3],
    id: (b[4] << 8) | b[5],
    df: (fl & 0x4000) !== 0,
    mf: (fl & 0x2000) !== 0,
    fragOffset: fl & 0x1fff,
    ttl: b[8],
    protocol: b[9],
    checksum: (b[10] << 8) | b[11],
    src: ((b[12] << 24) | (b[13] << 16) | (b[14] << 8) | b[15]) >>> 0,
    dst: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0,
  };
}

/** Bytes as hex pairs, 16 to a line: for Inside cards and the Wire lens. */
export function hexDump(bytes: ArrayLike<number>, max = 64): string {
  const out: string[] = [];
  const n = Math.min(bytes.length, max);
  for (let i = 0; i < n; i++) out.push((bytes[i] & 0xff).toString(16).padStart(2, '0'));
  const lines: string[] = [];
  for (let i = 0; i < out.length; i += 16) lines.push(out.slice(i, i + 16).join(' '));
  return lines.join('\n') + (bytes.length > max ? ` …(${bytes.length} bytes)` : '');
}

// ---- what IP knows about the protocols it carries -------------------------------------------------------------------------

/** How a protocol's messages become bytes and back (for fragments), and how to name one in a diagram. */
export interface IpProtocolInfo {
  name: string;
  encode?(payload: unknown, src: IpAddr, dst: IpAddr, format: IpFormat): Uint8Array;
  decode?(bytes: Uint8Array, src: IpAddr, dst: IpAddr, format: IpFormat): unknown;
  label?(payload: unknown, dg: IpDatagram): string;
  color?(payload: unknown, dg: IpDatagram): string | undefined;
}

/** Filled in by tcp.ts and udp.ts as they load. */
export const ipProtocols = new Map<number, IpProtocolInfo>();

/** A fragment's piece: its bytes, and (for the bench's own checking) the whole message it was cut from. */
export interface IpFragmentData {
  fragment: true;
  bytes: Uint8Array;
  whole: unknown;
}

export function isFragmentData(p: unknown): p is IpFragmentData {
  return !!p && typeof p === 'object' && (p as IpFragmentData).fragment === true;
}

/** A short label for a datagram: its protocol's own (a TCP segment's flags and numbers) or 'proto src → dst'. */
export function datagramLabel(dg: IpDatagram): string {
  const info = ipProtocols.get(dg.protocol);
  if (isFragmentData(dg.payload) || dg.mf || dg.fragOffset) {
    const whole = isFragmentData(dg.payload) ? dg.payload.whole : dg.payload;
    const inner = info?.label && whole !== undefined ? info.label(whole, dg) : (info?.name ?? `proto ${dg.protocol}`);
    return `${inner} · frag @${dg.fragOffset * 8}${dg.mf ? '+' : ''}`;
  }
  if (info?.label) return info.label(dg.payload, dg);
  return `${info?.name ?? 'proto ' + dg.protocol} ${ipText(dg.src)} → ${ipText(dg.dst)}`;
}

/** The header fields for diagrams and cards. */
export function datagramFields(dg: IpDatagram): Record<string, string | number | boolean> {
  if (dg.format === '1974') return { source: `net ${dg.src >>> 24} · TCP ${dg.src & 0xffff}`, destination: `net ${dg.dst >>> 24} · TCP ${dg.dst & 0xffff}`, bytes: dg.totalLength };
  return {
    version: dg.version,
    IHL: dg.ihl,
    'type of service': dg.tos,
    'total length': dg.totalLength,
    identification: dg.id,
    flags: `${dg.df ? 'DF' : ''}${dg.df && dg.mf ? ' ' : ''}${dg.mf ? 'MF' : ''}` || '0',
    'fragment offset': dg.fragOffset,
    'time to live': dg.ttl,
    protocol: ipProtocols.get(dg.protocol)?.name ?? dg.protocol,
    'header checksum': '0x' + dg.checksum.toString(16).padStart(4, '0'),
    source: ipText(dg.src),
    destination: ipText(dg.dst),
  };
}

/** The IP datagram inside a medium's packet (an Ethernet frame or a line frame), or null. */
export function datagramIn(p: Packet): IpDatagram | null {
  if (p.kind === 'ip') return p.payload as IpDatagram;
  if (p.kind === 'frame') {
    const fp = p.payload as EtherPayload;
    if (fp && (fp.type === ETHERTYPE_IP || fp.type === ETHERTYPE_IP_3MB)) return fp.data as IpDatagram;
  }
  return null;
}

/** The ARP message inside an Ethernet frame, or null. */
export function arpIn(p: Packet): ArpPacket | null {
  if (p.kind !== 'frame') return null;
  const fp = p.payload as EtherPayload;
  return fp && fp.type === ETHERTYPE_ARP ? (fp.data as ArpPacket) : null;
}

// ---- interfaces and routes ------------------------------------------------------------------------------------------------

export interface IpInterface {
  /** 'ether0', 'line0' */
  readonly name: string;
  readonly node: IpNode;
  readonly port: Port;
  readonly medium: 'ethernet' | 'line';
  addr: IpAddr;
  mask: IpAddr;
  /** The largest datagram the medium carries whole, bytes. */
  mtu: number;
  /** Ethernet: how a next hop's IP address becomes its Ethernet address. */
  resolve: 'arp' | 'low-byte' | null;
  /** Ethernet with ARP: the table. */
  arp: ArpTable | null;
  readonly counts: { sent: number; received: number; bytesOut: number; bytesIn: number };
}

export interface IpRoute {
  /** The destination network (already masked). */
  dst: IpAddr;
  mask: IpAddr;
  /** The gateway to hand it to, or null: the destination is on this interface's own network. */
  gateway: IpAddr | null;
  iface: IpInterface;
  source: 'connected' | 'static' | 'default';
}

/** What an IP module did, for lenses. */
export interface IpEvent {
  t: Time;
  node: string;
  what: 'send' | 'receive' | 'forward' | 'deliver' | 'drop' | 'fragment' | 'reassemble' | 'arp request' | 'arp reply' | 'arp learn' | 'arp wait';
  dg?: IpDatagram;
  iface?: string;
  /** The next hop's address (sending), or where it came from. */
  hop?: IpAddr;
  note?: string;
}

interface ReassemblyBuffer {
  pieces: Map<number, Uint8Array>; // by byte offset
  total: number | null; // payload bytes, once the last fragment has come
  first: IpDatagram | null; // the fragment at offset 0
  whole: unknown;
  timer: EventHandle | null;
  iface: IpInterface;
}

export interface IpSendOptions {
  /** Default: the interface's address toward the destination. */
  src?: IpAddr;
  ttl?: number;
  tos?: number;
  df?: boolean;
}

/**
 * A host or a gateway with IP. Join it to media with `addEthernet` and
 * `addLine`; routes to the networks it is on appear by themselves, others
 * are added with `addRoute`. Protocols register a handler by number
 * (`protocols.set(IP_PROTO.TCP, …)`; tcp.ts and udp.ts do it).
 */
export class IpNode extends NetNode {
  readonly interfaces: IpInterface[] = [];
  readonly routes: IpRoute[] = [];
  /** A gateway passes on datagrams that aren't its own. */
  forwarding: boolean;
  /** 'ip' (RFC 791 and IEN 54 before it) or '1974' (Cerf and Kahn's internetwork header, no IP of its own). */
  format: IpFormat = 'ip';
  defaultTtl = IP_DEFAULT_TTL;
  readonly protocols = new Map<number, (dg: IpDatagram, iface: IpInterface) => void>();
  readonly events = new Emitter<IpEvent>();
  readonly counts = { sent: 0, received: 0, forwarded: 0, delivered: 0, dropped: 0, fragmentsMade: 0, reassembled: 0 };
  /** Optional: label and colour for each datagram on the wire (the default asks the protocol). */
  describe: ((dg: IpDatagram) => { label?: string; color?: string }) | null = null;
  private nextId = 1;
  private readonly reassembly = new Map<string, ReassemblyBuffer>();

  constructor(net: Network, address: Address, name?: string, opts: { forwarding?: boolean; format?: IpFormat } = {}) {
    super(net, address, name);
    this.forwarding = opts.forwarding ?? false;
    if (opts.format) this.format = opts.format;
  }

  get sim() {
    return this.net.sim;
  }

  /** This node's addresses, one per interface. */
  get addresses(): IpAddr[] {
    return this.interfaces.map((i) => i.addr);
  }

  /** Is this one of this node's addresses (or a broadcast it hears)? */
  isMine(a: IpAddr): boolean {
    if (a === IP_BROADCAST) return true;
    return this.interfaces.some((i) => i.addr === a || (a === ((i.addr | ~i.mask) >>> 0) && i.mask !== 0xffffffff));
  }

  /**
   * Put this node on an Ethernet through one of its ports. `resolve`: 'arp'
   * (RFC 826; default on the 10 Mbit/s Ethernet) or 'low-byte' (RFC 895, the
   * experimental Ethernet: the port's own Ethernet address is set from the
   * low eight bits of `addr`).
   */
  addEthernet(port: EthernetPort, o: { addr: IpAddr | string; mask?: IpAddr | string; mtu?: number; resolve?: 'arp' | 'low-byte'; name?: string }): IpInterface {
    const addr = toIp(o.addr);
    const spec = port.segment.spec;
    const resolve = o.resolve ?? (spec.addressStyle === 'octal' ? 'low-byte' : 'arp');
    if (resolve === 'low-byte') port.mac = formatEtherAddress(spec, addr & 0xff);
    const iface = this.addInterface({
      name: o.name ?? `ether${this.interfaces.filter((i) => i.medium === 'ethernet').length}`,
      port,
      medium: 'ethernet',
      addr,
      mask: o.mask !== undefined ? toIp(o.mask) : classfulMask(addr),
      mtu: o.mtu ?? spec.maxDataBytes,
      resolve,
    });
    if (resolve === 'arp') iface.arp = new ArpTable(this, iface);
    return iface;
  }

  /** Put this node on a point-to-point line through one of its ports. */
  addLine(port: LinkPort, o: { addr: IpAddr | string; mask?: IpAddr | string; mtu?: number; name?: string }): IpInterface {
    const addr = toIp(o.addr);
    return this.addInterface({
      name: o.name ?? `line${this.interfaces.filter((i) => i.medium === 'line').length}`,
      port,
      medium: 'line',
      addr,
      mask: o.mask !== undefined ? toIp(o.mask) : classfulMask(addr),
      mtu: o.mtu ?? 1006,
      resolve: null,
    });
  }

  private addInterface(o: Omit<IpInterface, 'node' | 'arp' | 'counts'>): IpInterface {
    const iface: IpInterface = { ...o, node: this, arp: null, counts: { sent: 0, received: 0, bytesOut: 0, bytesIn: 0 } };
    this.interfaces.push(iface);
    this.routes.push({ dst: networkOf(iface.addr, iface.mask), mask: iface.mask, gateway: null, iface, source: 'connected' });
    return iface;
  }

  /** A route to a network through a gateway on one of this node's networks (dst '0.0.0.0', mask '0.0.0.0': the default). */
  addRoute(dst: IpAddr | string, mask: IpAddr | string, gateway: IpAddr | string | null): IpRoute {
    const g = gateway === null ? null : toIp(gateway);
    const m = toIp(mask);
    const iface = g === null ? this.interfaces[0] : this.interfaces.find((i) => networkOf(g, i.mask) === networkOf(i.addr, i.mask));
    if (!iface) throw new Error(`${this.name}: gateway ${g === null ? '' : ipText(g)} is on none of my networks`);
    const r: IpRoute = { dst: networkOf(toIp(dst), m), mask: m, gateway: g, iface, source: m === 0 ? 'default' : 'static' };
    this.routes.push(r);
    return r;
  }

  /** The best route to a destination: the longest mask that matches. */
  route(dst: IpAddr): IpRoute | null {
    let best: IpRoute | null = null;
    let bestBits = -1;
    for (const r of this.routes) {
      if (networkOf(dst, r.mask) !== r.dst) continue;
      const bits = maskBits(r.mask);
      if (bits > bestBits) ((best = r), (bestBits = bits));
    }
    return best;
  }

  /** The address this node sends from toward a destination. */
  sourceFor(dst: IpAddr): IpAddr | null {
    const r = this.route(dst);
    return r ? r.iface.addr : null;
  }

  /** The largest datagram the first hop toward `dst` carries. */
  mtuToward(dst: IpAddr): number {
    return this.route(dst)?.iface.mtu ?? IP_HOST_MINIMUM;
  }

  /** Rows for a lens: destination network, mask, gateway, interface. */
  routeRows(): { network: string; mask: string; gateway: string; iface: string; source: string }[] {
    return this.routes.map((r) => ({
      network: r.mask === 0 ? 'default' : ipText(r.dst),
      mask: ipText(r.mask),
      gateway: r.gateway === null ? 'direct' : ipText(r.gateway),
      iface: r.iface.name,
      source: r.source,
    }));
  }

  // ---- sending ------------------------------------------------------------------------------------------------------------------

  /** Make a datagram from this node (it is not sent). */
  makeDatagram<P>(dst: IpAddr, protocol: number, payload: P, payloadBytes: number, o: IpSendOptions = {}): IpDatagram<P> | null {
    const src = o.src ?? this.sourceFor(dst);
    if (src === null) return null;
    const f = this.format;
    const dg: IpDatagram<P> = {
      format: f,
      version: f === '1974' ? 0 : 4,
      ihl: 5,
      tos: o.tos ?? 0,
      totalLength: (f === '1974' ? HEADER_1974_ADDRESS_BYTES : 20) + payloadBytes,
      id: this.nextId++ & 0xffff,
      df: o.df ?? false,
      mf: false,
      fragOffset: 0,
      ttl: f === '1974' ? 0 : (o.ttl ?? this.defaultTtl),
      protocol,
      checksum: 0,
      src,
      dst,
      payload,
      payloadBytes,
    };
    dg.checksum = ipChecksum(dg);
    return dg;
  }

  /** Send a datagram of this node's own. False if there is no route. */
  send<P>(dst: IpAddr | string, protocol: number, payload: P, payloadBytes: number, o: IpSendOptions = {}): boolean {
    const d = toIp(dst);
    const dg = this.makeDatagram(d, protocol, payload, payloadBytes, o);
    if (!dg) {
      this.note('drop', undefined, undefined, `no route to ${ipText(d)}`);
      this.counts.dropped++;
      return false;
    }
    this.counts.sent++;
    this.note('send', dg);
    if (this.isMine(d) && d !== IP_BROADCAST) {
      // to itself: straight up the stack, after the clock moves on
      const iface = this.interfaces.find((i) => i.addr === d) ?? this.interfaces[0];
      this.sim.after(0, () => this.input(dg, iface), 'IP to itself');
      return true;
    }
    return this.dispatch(dg);
  }

  /** Route and send (a datagram of ours, or one being forwarded). */
  private dispatch(dg: IpDatagram, from?: IpInterface): boolean {
    if (dg.dst === IP_BROADCAST) {
      // the limited broadcast stays on the networks this node is on
      if (from) {
        this.drop(dg, 'a broadcast is not passed on');
        return false;
      }
      for (const i of this.interfaces) this.output(dg, i, IP_BROADCAST);
      return true;
    }
    const r = this.route(dg.dst);
    if (!r) {
      this.drop(dg, `no route to ${ipText(dg.dst)}`);
      return false;
    }
    const nextHop = r.gateway ?? dg.dst;
    if (from) this.note('forward', dg, r.iface.name, `to ${r.gateway === null ? 'its destination' : 'gateway ' + ipText(nextHop)} by ${r.iface.name}`, nextHop);
    // too big for the next network: fragments (RFC 791 §3.2), unless "don't fragment"
    if (dg.totalLength > r.iface.mtu && dg.format === 'ip') {
      if (dg.df) {
        this.drop(dg, `too big for ${r.iface.name} (${dg.totalLength} > ${r.iface.mtu}) and marked don’t fragment`);
        return false;
      }
      const frags = fragment(dg, r.iface.mtu);
      this.counts.fragmentsMade += frags.length;
      this.note('fragment', dg, r.iface.name, `${dg.totalLength} bytes cut into ${frags.length} fragments for ${r.iface.name} (MTU ${r.iface.mtu})`);
      for (const f of frags) this.output(f, r.iface, nextHop);
      return true;
    }
    this.output(dg, r.iface, nextHop);
    return true;
  }

  /** Put a datagram on a medium toward the next hop. */
  private output(dg: IpDatagram, iface: IpInterface, nextHop: IpAddr): void {
    const d = this.describe?.(dg) ?? {};
    const label = d.label ?? datagramLabel(dg);
    const info = ipProtocols.get(dg.protocol);
    const color = d.color ?? (isFragmentData(dg.payload) ? undefined : info?.color?.(dg.payload, dg));
    iface.counts.sent++;
    iface.counts.bytesOut += dg.totalLength;
    if (iface.medium === 'line') {
      const port = iface.port as LinkPort;
      const pkt = this.net.packet<IpDatagram>({
        kind: 'ip',
        src: this.address,
        dst: port.peer.address,
        bits: (dg.totalLength + LINE_FRAMING_BYTES) * 8,
        header: datagramFields(dg),
        payload: dg,
        label,
        color,
      });
      port.send(pkt);
      return;
    }
    const port = iface.port as EthernetPort;
    const spec = port.segment.spec;
    const type = spec.addressStyle === 'octal' ? ETHERTYPE_IP_3MB : ETHERTYPE_IP;
    const sendTo = (mac: Address) => {
      const frame = port.frame(mac, dg, { type, dataBytes: dg.totalLength, label, color });
      frame.header['type'] = type === ETHERTYPE_IP ? '0x0800 (IP)' : '513 (IP, RFC 895)';
      port.send(frame);
    };
    const bcast = nextHop === IP_BROADCAST || nextHop === ((iface.addr | ~iface.mask) >>> 0);
    if (bcast) sendTo(BROADCAST);
    else if (iface.resolve === 'low-byte') sendTo(formatEtherAddress(spec, nextHop & 0xff));
    else if (iface.arp) iface.arp.resolve(nextHop, (mac) => sendTo(mac), dg);
    else sendTo(BROADCAST);
  }

  // ---- receiving ----------------------------------------------------------------------------------------------------------------

  receive(packet: Packet, port: Port): void {
    const iface = this.interfaces.find((i) => i.port === port);
    if (!iface) return super.receive(packet, port);
    const arp = arpIn(packet);
    if (arp) {
      iface.arp?.input(arp);
      return;
    }
    const dg = datagramIn(packet);
    if (!dg) return super.receive(packet, port);
    iface.counts.received++;
    iface.counts.bytesIn += dg.totalLength;
    super.receive(packet, port);
    this.input(dg, iface);
  }

  /** A datagram has arrived on an interface. */
  input(dg: IpDatagram, iface: IpInterface): void {
    this.counts.received++;
    if (dg.format === 'ip' && ipChecksum(dg) !== dg.checksum) {
      this.drop(dg, 'header checksum wrong');
      return;
    }
    if (this.isMine(dg.dst)) {
      this.note('receive', dg, iface.name);
      if (dg.mf || dg.fragOffset > 0) this.reassemble(dg, iface);
      else this.deliver(dg, iface);
      return;
    }
    if (!this.forwarding) {
      this.drop(dg, `not for this host (${ipText(dg.dst)})`);
      return;
    }
    // a gateway: one less to live (RFC 791: "every module that processes a datagram must decrease the TTL by at least one")
    let out = dg;
    if (dg.format === 'ip') {
      if (dg.ttl <= 1) {
        this.drop(dg, 'time to live ran out');
        return;
      }
      out = { ...dg, ttl: dg.ttl - 1 };
      out.checksum = ipChecksum(out);
    }
    this.counts.forwarded++;
    this.dispatch(out, iface);
  }

  private deliver(dg: IpDatagram, iface: IpInterface): void {
    const handler = this.protocols.get(dg.protocol);
    if (!handler) {
      this.drop(dg, `no protocol ${dg.protocol} here`);
      return;
    }
    this.counts.delivered++;
    this.note('deliver', dg, iface.name);
    handler(dg, iface);
  }

  /** RFC 791 §3.2: keep the pieces by offset until the last one has come and nothing is missing. */
  private reassemble(dg: IpDatagram, iface: IpInterface): void {
    const key = `${dg.src}/${dg.dst}/${dg.protocol}/${dg.id}`;
    let buf = this.reassembly.get(key);
    if (!buf) {
      buf = { pieces: new Map(), total: null, first: null, whole: undefined, timer: null, iface };
      this.reassembly.set(key, buf);
      buf.timer = this.sim.after(
        IP_REASSEMBLY_TIMEOUT,
        () => {
          this.reassembly.delete(key);
          this.drop(dg, `reassembly timed out after ${IP_REASSEMBLY_TIMEOUT / 1e6} s: a fragment never came`);
        },
        'IP reassembly timer',
      );
    }
    const piece = isFragmentData(dg.payload) ? dg.payload.bytes : encodePayload(dg);
    if (isFragmentData(dg.payload)) buf.whole = dg.payload.whole;
    const at = dg.fragOffset * 8;
    buf.pieces.set(at, piece);
    if (at === 0) buf.first = dg;
    if (!dg.mf) buf.total = at + piece.length;
    if (buf.total === null || !buf.first) return;
    // every byte from 0 to the end present?
    let have = 0;
    const offs = [...buf.pieces.keys()].sort((a, b) => a - b);
    for (const o of offs) {
      if (o > have) return;
      have = Math.max(have, o + buf.pieces.get(o)!.length);
    }
    if (have < buf.total) return;
    const bytes = new Uint8Array(buf.total);
    for (const o of offs) bytes.set(buf.pieces.get(o)!.subarray(0, Math.max(0, Math.min(buf.pieces.get(o)!.length, buf.total - o))), o);
    this.sim.cancel(buf.timer);
    this.reassembly.delete(key);
    const info = ipProtocols.get(dg.protocol);
    const payload = info?.decode ? info.decode(bytes, dg.src, dg.dst, dg.format) : (buf.whole ?? bytes);
    const whole: IpDatagram = { ...buf.first, mf: false, fragOffset: 0, payload, payloadBytes: bytes.length, totalLength: buf.first.ihl * 4 + bytes.length };
    whole.checksum = ipChecksum(whole);
    this.counts.reassembled++;
    this.note('reassemble', whole, iface.name, `${offs.length} fragments put back together: ${bytes.length} bytes`);
    this.deliver(whole, iface);
  }

  private drop(dg: IpDatagram, why: string): void {
    this.counts.dropped++;
    this.note('drop', dg, undefined, why);
  }

  /** @internal For ARP and the protocols: record an event. */
  note(what: IpEvent['what'], dg?: IpDatagram, iface?: string, note?: string, hop?: IpAddr): void {
    this.events.emit({ t: this.sim.now, node: this.name, what, dg, iface, note, hop });
  }

  dispose(): void {
    for (const b of this.reassembly.values()) this.sim.cancel(b.timer);
    this.reassembly.clear();
    for (const i of this.interfaces) i.arp?.dispose();
    this.events.clear();
    super.dispose();
  }
}

/** A gateway (in the 1970s and 80s, the word for a router): an IpNode that forwards. */
export class IpGateway extends IpNode {
  constructor(net: Network, address: Address, name?: string, opts: { format?: IpFormat } = {}) {
    super(net, address, name, { forwarding: true, format: opts.format });
  }
}

/** The bytes of a datagram's payload (its protocol encodes it; raw bytes pass through). */
export function encodePayload(dg: IpDatagram): Uint8Array {
  const p = dg.payload;
  if (p instanceof Uint8Array) return p;
  if (isFragmentData(p)) return p.bytes;
  const info = ipProtocols.get(dg.protocol);
  if (info?.encode) return info.encode(p, dg.src, dg.dst, dg.format);
  return new Uint8Array(dg.payloadBytes);
}

/**
 * RFC 791 §3.2, "An Example Fragmentation Procedure": the data is cut into
 * pieces of NFB × 8 bytes (NFB = (MTU − IHL × 4) ÷ 8, rounded down); every
 * piece but the last has "more fragments" set; each one's offset says where
 * its data belongs, in 8-byte units. Every fragment copies the header.
 */
export function fragment(dg: IpDatagram, mtu: number): IpDatagram[] {
  const hl = dg.ihl * 4;
  const nfb = Math.max(1, Math.floor((mtu - hl) / 8));
  const chunk = nfb * 8;
  const bytes = encodePayload(dg);
  const whole = isFragmentData(dg.payload) ? dg.payload.whole : dg.payload;
  const out: IpDatagram[] = [];
  for (let at = 0; at < bytes.length; at += chunk) {
    const piece = bytes.subarray(at, Math.min(bytes.length, at + chunk));
    const last = at + chunk >= bytes.length;
    const f: IpDatagram = {
      ...dg,
      payload: { fragment: true, bytes: piece, whole } as IpFragmentData,
      payloadBytes: piece.length,
      totalLength: hl + piece.length,
      mf: last ? dg.mf : true,
      fragOffset: dg.fragOffset + at / 8,
    };
    f.checksum = ipChecksum(f);
    out.push(f);
  }
  return out;
}

/** The type of the Ethernet frame IP rides in on a segment of this kind. */
export function ipEtherType(port: EthernetPort): number {
  return port.segment.spec.addressStyle === 'octal' ? ETHERTYPE_IP_3MB : ETHERTYPE_IP;
}

/** Is this port on a point-to-point link (for code that builds interfaces from ports)? */
export function isLinePort(p: Port): p is LinkPort {
  return p instanceof LinkPort;
}
