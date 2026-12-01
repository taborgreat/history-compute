/**
 * DNS on the network system (built at H8): names instead of numbers. Import
 * from here:
 *
 *   import { NameServer, Resolver, StubResolver, parseMasterFile, parseHints, parseHostsTxt } from '../../systems/net/dns';
 *
 *   dnsmsg.ts     the message format, byte for byte (RFC 1035 §4), names, record types
 *   zone.ts       zones and master files (RFC 1035 §5); the authoritative answer (RFC 1034 §4.3.2)
 *   nameserver.ts NameServer: UDP port 53, zones, referrals, recursion for a site
 *   resolver.ts   DnsCache (TTLs counting down on the sim clock), Resolver (walks the tree),
 *                 StubResolver (4.3BSD's res_send and gethostbyname), resolv.conf
 *   hosts.ts      HOSTS.TXT (RFC 952): the table DNS replaced
 *
 * and, here, lens helpers: labels and colours for DNS datagrams on the wire,
 * and every question and answer drawn end to end on a Wire-lens sequence.
 * See README.md, "DNS".
 */
import type { SequenceTrack } from '../../core/wire';
import type { Time } from '../../core/time';
import { dnsColor, dnsFields, dnsLabel, rrShort, tryDecodeDns, type DnsMessage } from './dnsmsg';
import { datagramIn, IP_PROTO, isFragmentData, type IpAddr, type IpDatagram } from './ip';
import type { Packet } from './packet';
import type { Udp, UdpDatagram, UdpMessage } from './udp';

export * from './dnsmsg';
export * from './zone';
export * from './resolver';
export * from './nameserver';
export * from './hosts';

/** The DNS message a datagram carries (UDP to or from port 53), or null. */
export function dnsInDatagram(dg: IpDatagram | null): DnsMessage | null {
  if (!dg || dg.protocol !== IP_PROTO.UDP || isFragmentData(dg.payload)) return null;
  const u = dg.payload as UdpDatagram;
  if (!u || !(u.data instanceof Uint8Array) || (u.srcPort !== 53 && u.dstPort !== 53)) return null;
  return tryDecodeDns(u.data);
}

/** The DNS message a medium's packet carries (a frame or a line packet holding the datagram), or null. */
export function dnsIn(p: Packet): DnsMessage | null {
  return dnsInDatagram(datagramIn(p));
}

/**
 * For `IpNode.describe`: a DNS datagram's label and colour on the wire
 * ('DNS HOST.EXAMPLE A? RD', 'DNS go to EXAMPLE.: NS.NIC.EXAMPLE'); other
 * datagrams keep their protocol's own.
 *
 *   for (const n of nodes) n.describe = describeDns;
 */
export function describeDns(dg: IpDatagram): { label?: string; color?: string } {
  const m = dnsInDatagram(dg);
  return m ? { label: `DNS ${dnsLabel(m)}`, color: dnsColor(m) } : {};
}

export interface TraceDnsOptions {
  /** The lane for an address (null leaves the message out). */
  lane(addr: IpAddr): string | null;
  /** Which messages to draw (default: all). */
  filter?(m: DnsMessage, from: UdpMessage['from'], to: UdpMessage['to']): boolean;
  /** A message not heard within this long is drawn lost (default 30 s). */
  lostAfter?: Time;
}

/**
 * Every DNS question and answer between the given hosts, drawn end to end
 * on a sequence track: from the moment it is sent to the moment it reaches
 * the program on port 53 (or the asker's port), whatever gateways it
 * crosses. Returns a function that stops drawing.
 *
 *   traceDns([udpWs, udpNamed, udpRoot, …], ctx.wire.sequence({ id: 'dns', label: 'DNS', lanes }), { lane: (a) => lanes[…] });
 */
export function traceDns(udps: Udp[], track: SequenceTrack, o: TraceDnsOptions): () => void {
  const lostAfter = o.lostAfter ?? 30e6;
  const sent = new Map<string, { t0: Time; m: DnsMessage; from: UdpMessage['from']; to: UdpMessage['to'] }>();
  const key = (from: UdpMessage['from'], to: UdpMessage['to'], m: DnsMessage) => `${from.addr}:${from.port}>${to.addr}:${to.port}#${m.id}${m.qr ? 'r' : 'q'}`;
  const draw = (x: { t0: Time; m: DnsMessage; from: UdpMessage['from']; to: UdpMessage['to'] }, t1: Time, lost: boolean) => {
    const a = o.lane(x.from.addr);
    const b = o.lane(x.to.addr);
    if (a === null || b === null) return;
    const fields = Object.entries(dnsFields(x.m))
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ');
    const rrs = [...x.m.answers, ...x.m.authority, ...x.m.additional].map(rrShort).join('; ');
    track.send({ t0: x.t0, t1, from: a, to: b, label: dnsLabel(x.m), lost: lost || undefined, color: lost ? undefined : dnsColor(x.m), detail: rrs ? `${fields} | ${rrs}` : fields });
  };
  const sweep = (now: Time) => {
    for (const [k, x] of sent) {
      if (now - x.t0 < lostAfter) continue;
      sent.delete(k);
      draw(x, x.t0 + Math.min(lostAfter, 1e6), true);
    }
  };
  const offs = udps.map((u) =>
    u.events.on(({ t, what, msg }) => {
      if (msg.from.port !== 53 && msg.to.port !== 53) return;
      const m = tryDecodeDns(msg.data);
      if (!m) return;
      if (o.filter && !o.filter(m, msg.from, msg.to)) return;
      sweep(t);
      const k = key(msg.from, msg.to, m);
      if (what === 'send') sent.set(k, { t0: t, m, from: msg.from, to: msg.to });
      else {
        const x = sent.get(k);
        if (!x) return;
        sent.delete(k);
        draw(x, t, what === 'no port');
      }
    }),
  );
  return () => offs.forEach((f) => f());
}
