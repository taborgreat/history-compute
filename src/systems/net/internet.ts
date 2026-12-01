/**
 * Lens helpers for an internet: what a packet on a medium carries (a frame
 * holding a datagram holding a segment), named for diagrams, and every hop
 * drawn on a Wire-lens sequence track with TCP's numbers on the arrows.
 *
 *   const seq = ctx.wire.sequence({ id: 'tcp', label: 'Every segment, hop by hop', lanes: ['Host A', 'Gateway', 'Host B'] });
 *   traceInternet(net, seq, { lane: (a) => lanes[a] ?? null });
 */
import type { SequenceTrack } from '../../core/wire';
import { arpIn, datagramFields, datagramIn, datagramLabel, ipProtocols, isFragmentData, type IpDatagram } from './ip';
import { arpLabel } from './arp';
import type { Network } from './network';
import type { Packet } from './packet';
import { segmentIn, tcpFields, type TcpSegment } from './tcp';
import { traceHops, type TraceHopsOptions } from './wire';

/** The TCP segment a medium's packet carries (through its datagram), or null. */
export function packetSegment(p: Packet): TcpSegment | null {
  return segmentIn(datagramIn(p));
}

/** The datagram a medium's packet carries, or null. */
export function packetDatagram(p: Packet): IpDatagram | null {
  return datagramIn(p);
}

/** 'SYN seq=1205', 'ARP who has 192.5.48.1? tell 192.5.48.5', or the packet's own label. */
export function packetLabel(p: Packet): string {
  const arp = arpIn(p);
  if (arp) return arpLabel(arp);
  const dg = datagramIn(p);
  if (dg) return datagramLabel(dg);
  return p.label;
}

export function packetColor(p: Packet): string | undefined {
  if (arpIn(p)) return '#c9a2ff';
  const dg = datagramIn(p);
  if (dg && !isFragmentData(dg.payload)) return ipProtocols.get(dg.protocol)?.color?.(dg.payload, dg) ?? p.color;
  return p.color;
}

/** Every header a packet carries, outermost first: 'IP: … · TCP: …'. */
export function packetDetail(p: Packet): string {
  const dg = datagramIn(p);
  if (!dg) return Object.entries(p.header).map(([k, v]) => `${k} ${v}`).join(' · ');
  const ipf = Object.entries(datagramFields(dg)).map(([k, v]) => `${k} ${v}`).join(' · ');
  const seg = segmentIn(dg);
  const tcpf = seg ? ' | TCP: ' + Object.entries(tcpFields(seg)).map(([k, v]) => `${k} ${v}`).join(' · ') : '';
  return `${dg.format === '1974' ? 'internetwork' : 'IP'}: ${ipf}${tcpf}`;
}

/** traceHops with an internet's labels, colours and headers. */
export function traceInternet(net: Network, track: SequenceTrack, o: TraceHopsOptions = {}): () => void {
  return traceHops(net, track, {
    label: (r) => packetLabel(r.packet),
    color: (r) => packetColor(r.packet),
    detail: (r) => packetDetail(r.packet),
    ...o,
  });
}
