/**
 * UDP: the User Datagram Protocol (Jon Postel, RFC 768, 28 August 1980), born
 * of the same 1978 split as IP: a program's message in one datagram, with
 * ports and a checksum and no other promises (no numbering, no
 * acknowledgment, no resending). DNS (H8) asks its questions this way.
 *
 * Header (RFC 768): source port (16), destination port (16), length (16:
 * header and data), checksum (16: over a pseudo-header of the two addresses,
 * zero, protocol 17 and the UDP length, then the header and data; 0 means
 * "not computed", and a computed 0 is sent as all ones).
 *
 *   const udp = new Udp(host);
 *   udp.bind(53, ({ data, from }) => udp.send(53, from.addr, from.port, answer));
 *   udp.send(1025, '192.5.48.9', 53, question);
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import { IP_PROTO, ipProtocols, ipText, onesSum, toIp, type IpAddr, type IpDatagram, type IpNode } from './ip';

export const UDP_HEADER_BYTES = 8;

export interface UdpDatagram {
  srcPort: number;
  dstPort: number;
  /** Header and data, bytes. */
  length: number;
  checksum: number;
  data: Uint8Array;
}

export interface UdpMessage {
  data: Uint8Array;
  from: { addr: IpAddr; port: number };
  to: { addr: IpAddr; port: number };
  t: Time;
  datagram: UdpDatagram;
}

/** The datagram as bytes, checksum included. */
export function udpBytes(u: UdpDatagram, src: IpAddr, dst: IpAddr, withChecksum = true): Uint8Array {
  const b = new Uint8Array(UDP_HEADER_BYTES + u.data.length);
  const v = new DataView(b.buffer);
  v.setUint16(0, u.srcPort);
  v.setUint16(2, u.dstPort);
  v.setUint16(4, b.length);
  b.set(u.data, UDP_HEADER_BYTES);
  if (withChecksum) {
    const pseudo = new Uint8Array(12);
    const pv = new DataView(pseudo.buffer);
    pv.setUint32(0, src >>> 0);
    pv.setUint32(4, dst >>> 0);
    pseudo[9] = IP_PROTO.UDP;
    pv.setUint16(10, b.length);
    const sum = ~onesSum(b, onesSum(pseudo)) & 0xffff;
    v.setUint16(6, sum === 0 ? 0xffff : sum);
  }
  return b;
}

export function parseUdp(b: Uint8Array): UdpDatagram {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const length = v.getUint16(4);
  return { srcPort: v.getUint16(0), dstPort: v.getUint16(2), length, checksum: v.getUint16(6), data: b.slice(UDP_HEADER_BYTES, length) };
}

export function udpLabel(u: UdpDatagram): string {
  return `UDP ${u.srcPort} → ${u.dstPort} len=${u.data.length}`;
}

ipProtocols.set(IP_PROTO.UDP, {
  name: 'UDP',
  encode: (p, src, dst) => udpBytes(p as UdpDatagram, src, dst),
  decode: (b) => parseUdp(b),
  label: (p) => udpLabel(p as UdpDatagram),
  color: () => '#ffe066',
});

/** One host's UDP: ports bound to handlers. */
export class Udp {
  /** Every datagram sent or received here, for lenses. */
  readonly events = new Emitter<{ t: Time; what: 'send' | 'receive' | 'no port'; msg: UdpMessage }>();
  private readonly ports = new Map<number, (m: UdpMessage) => void>();
  private nextPort = 1024;

  constructor(readonly node: IpNode) {
    node.protocols.set(IP_PROTO.UDP, (dg) => this.input(dg));
  }

  /** Take datagrams for a port. Returns a function that lets go of it. */
  bind(port: number, handler: (m: UdpMessage) => void): () => void {
    this.ports.set(port, handler);
    return () => this.ports.delete(port);
  }

  /** A free port number for a client. */
  ephemeral(): number {
    for (let i = 0; i < 4000; i++) {
      const p = this.nextPort;
      this.nextPort = this.nextPort >= 5000 ? 1024 : this.nextPort + 1;
      if (!this.ports.has(p)) return p;
    }
    return this.nextPort;
  }

  /** Send one datagram. False if there is no route. */
  send(srcPort: number, dst: IpAddr | string, dstPort: number, data: Uint8Array | string): boolean {
    const d = toIp(dst);
    const bytes = typeof data === 'string' ? Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff) : data;
    const src = this.node.sourceFor(d);
    if (src === null) return false;
    const u: UdpDatagram = { srcPort, dstPort, length: UDP_HEADER_BYTES + bytes.length, checksum: 0, data: bytes };
    u.checksum = new DataView(udpBytes(u, src, d).buffer).getUint16(6);
    const ok = this.node.send(d, IP_PROTO.UDP, u, u.length, { src });
    this.events.emit({ t: this.node.net.sim.now, what: 'send', msg: { data: bytes, from: { addr: src, port: srcPort }, to: { addr: d, port: dstPort }, t: this.node.net.sim.now, datagram: u } });
    return ok;
  }

  private input(dg: IpDatagram): void {
    const u = dg.payload instanceof Uint8Array ? parseUdp(dg.payload) : (dg.payload as UdpDatagram);
    const t = this.node.net.sim.now;
    const msg: UdpMessage = { data: u.data, from: { addr: dg.src, port: u.srcPort }, to: { addr: dg.dst, port: u.dstPort }, t, datagram: u };
    const h = this.ports.get(u.dstPort);
    if (!h) {
      // RFC 768 says nothing more; ICMP's "port unreachable" (RFC 792) is not built here
      this.events.emit({ t, what: 'no port', msg });
      this.node.note('drop', dg, undefined, `no program on UDP port ${u.dstPort} at ${ipText(dg.dst)}`);
      return;
    }
    this.events.emit({ t, what: 'receive', msg });
    h(msg);
  }

  dispose(): void {
    this.ports.clear();
    this.events.clear();
  }
}
