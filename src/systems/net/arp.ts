/**
 * ARP: the Address Resolution Protocol (David C. Plummer, RFC 826, November
 * 1982). On a 10 Mbit/s Ethernet a host knows the IP address of the next hop
 * but needs its 48-bit Ethernet address. It broadcasts "who has 192.5.48.1?
 * tell 192.5.48.5" in a frame of type 0x0806; the machine with that address
 * answers with its Ethernet address, and both keep the pair in a table.
 *
 * The packet (RFC 826, "Packet format"): hardware type (16 bits: 1, Ethernet),
 * protocol type (16: 0x0800, IP), hardware address length (8: 6), protocol
 * address length (8: 4), opcode (16: 1 request, 2 reply), sender hardware
 * address, sender protocol address, target hardware address, target protocol
 * address: 28 bytes for Ethernet and IP.
 *
 * "Packet reception" is RFC 826's algorithm: if the sender's protocol address
 * is already in the table, its hardware address is updated (the merge flag);
 * if I am the target, the sender is added if it wasn't there, and a request
 * is answered with my own addresses, swapped into the sender's fields.
 *
 * Simplifications (named for the stations that use it): entries never time
 * out; a request with no answer is sent again after one second, five times.
 */
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { EthernetPort } from './ethernet';
import type { IpAddr, IpDatagram, IpInterface, IpNode } from './ip';
import { BROADCAST, type Address } from './packet';

export const ETHERTYPE_ARP = 0x0806;
export const ARP_HRD_ETHERNET = 1;
export const ARP_REQUEST = 1;
export const ARP_REPLY = 2;
/** An ARP packet for Ethernet and IP. */
export const ARP_BYTES = 28;
export const ARP_RETRY: Time = sec(1);
export const ARP_TRIES = 5;

export interface ArpPacket {
  hrd: number;
  pro: number;
  hln: number;
  pln: number;
  op: number;
  /** Sender's Ethernet address and IP address. */
  sha: Address;
  spa: IpAddr;
  /** Target's Ethernet address (unknown in a request) and IP address. */
  tha: Address;
  tpa: IpAddr;
}

const dotted = (a: IpAddr) => [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');

/** 'ARP who has 192.5.48.1? tell 192.5.48.5' / 'ARP 192.5.48.1 is at 08-00-…' */
export function arpLabel(p: ArpPacket): string {
  return p.op === ARP_REQUEST ? `ARP who has ${dotted(p.tpa)}? tell ${dotted(p.spa)}` : `ARP ${dotted(p.spa)} is at ${p.sha}`;
}

/** The bytes of an ARP packet as RFC 826 lays them out (Ethernet addresses written 'aa-bb-cc-dd-ee-ff'). */
export function arpBytes(p: ArpPacket): Uint8Array {
  const b = new Uint8Array(ARP_BYTES);
  const mac = (m: Address, at: number) => {
    const parts = m === BROADCAST ? [] : m.split(/[-:]/).map((x) => parseInt(x, 16));
    for (let i = 0; i < 6; i++) b[at + i] = parts[i] ?? 0;
  };
  const ip4 = (a: IpAddr, at: number) => {
    b[at] = a >>> 24;
    b[at + 1] = (a >>> 16) & 255;
    b[at + 2] = (a >>> 8) & 255;
    b[at + 3] = a & 255;
  };
  b[0] = p.hrd >> 8;
  b[1] = p.hrd & 255;
  b[2] = p.pro >> 8;
  b[3] = p.pro & 255;
  b[4] = p.hln;
  b[5] = p.pln;
  b[6] = p.op >> 8;
  b[7] = p.op & 255;
  mac(p.sha, 8);
  ip4(p.spa, 14);
  mac(p.tha, 18);
  ip4(p.tpa, 24);
  return b;
}

interface Waiting {
  sends: ((mac: Address) => void)[];
  tries: number;
  timer: EventHandle | null;
}

/** One Ethernet interface's ARP: its table, and the datagrams waiting for an answer. */
export class ArpTable {
  readonly entries = new Map<IpAddr, { mac: Address; learned: Time }>();
  private readonly waiting = new Map<IpAddr, Waiting>();
  readonly counts = { requests: 0, replies: 0, learned: 0 };

  constructor(
    readonly node: IpNode,
    readonly iface: IpInterface,
  ) {}

  private get port(): EthernetPort {
    return this.iface.port as EthernetPort;
  }

  lookup(a: IpAddr): Address | undefined {
    return this.entries.get(a)?.mac;
  }

  /** Call `send` with the Ethernet address for `a`, at once if it is known, else when the answer comes. */
  resolve(a: IpAddr, send: (mac: Address) => void, dg?: IpDatagram): void {
    const known = this.entries.get(a);
    if (known) {
      send(known.mac);
      return;
    }
    let w = this.waiting.get(a);
    if (!w) {
      w = { sends: [], tries: 0, timer: null };
      this.waiting.set(a, w);
      this.request(a, w);
    }
    w.sends.push(send);
    this.node.note('arp wait', dg, this.iface.name, `waiting for ${dotted(a)}’s Ethernet address`, a);
  }

  /** Rows for lenses. */
  rows(): { ip: string; mac: string }[] {
    return [...this.entries.entries()].map(([ip, e]) => ({ ip: dotted(ip), mac: e.mac }));
  }

  private request(a: IpAddr, w: Waiting): void {
    w.tries++;
    this.counts.requests++;
    const p: ArpPacket = { hrd: ARP_HRD_ETHERNET, pro: 0x0800, hln: 6, pln: 4, op: ARP_REQUEST, sha: this.port.mac, spa: this.iface.addr, tha: '00-00-00-00-00-00', tpa: a };
    this.sendArp(BROADCAST, p);
    this.node.note('arp request', undefined, this.iface.name, arpLabel(p), a);
    const sim = this.node.net.sim;
    w.timer = sim.after(
      ARP_RETRY,
      () => {
        w.timer = null;
        if (!this.waiting.has(a)) return;
        if (w.tries >= ARP_TRIES) {
          this.waiting.delete(a);
          this.node.note('drop', undefined, this.iface.name, `no answer to ARP for ${dotted(a)}: datagrams for it thrown away`, a);
          return;
        }
        this.request(a, w);
      },
      'ARP: ask again',
    );
  }

  private sendArp(to: Address, p: ArpPacket): void {
    const frame = this.port.frame(to, p, { type: ETHERTYPE_ARP, dataBytes: ARP_BYTES, label: arpLabel(p), color: '#c9a2ff' });
    frame.header['type'] = '0x0806 (ARP)';
    this.port.send(frame);
  }

  /** RFC 826, "Packet Reception". */
  input(p: ArpPacket): void {
    if (p.hrd !== ARP_HRD_ETHERNET || p.pro !== 0x0800) return;
    const sim = this.node.net.sim;
    let merge = false;
    if (this.entries.has(p.spa)) {
      this.entries.set(p.spa, { mac: p.sha, learned: sim.now });
      merge = true;
    }
    if (p.tpa !== this.iface.addr) return;
    if (!merge) {
      this.entries.set(p.spa, { mac: p.sha, learned: sim.now });
      this.counts.learned++;
      this.node.note('arp learn', undefined, this.iface.name, `${dotted(p.spa)} is at ${p.sha}`, p.spa);
    }
    const w = this.waiting.get(p.spa);
    if (w) {
      this.waiting.delete(p.spa);
      sim.cancel(w.timer);
      for (const s of w.sends) s(p.sha);
    }
    if (p.op === ARP_REQUEST) {
      this.counts.replies++;
      const r: ArpPacket = { ...p, op: ARP_REPLY, tha: p.sha, tpa: p.spa, sha: this.port.mac, spa: this.iface.addr };
      this.sendArp(p.sha, r);
      this.node.note('arp reply', undefined, this.iface.name, arpLabel(r), p.spa);
    }
  }

  dispose(): void {
    const sim = this.node.net.sim;
    for (const w of this.waiting.values()) sim.cancel(w.timer);
    this.waiting.clear();
  }
}
