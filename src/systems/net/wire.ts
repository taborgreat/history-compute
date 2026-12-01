/**
 * The Wire lens for a network: every hop as an arrow on a sequence track,
 * from the sending node's lane to the receiving node's, from its first bit
 * going out to its last bit arriving. Lost packets end in a cross.
 *
 *   const seq = ctx.wire.sequence({ id: 'hops', label: 'Every hop', lanes: ['UCLA', 'SRI', 'UCSB', 'Utah'] });
 *   const stop = traceHops(net, seq, { lane: (a) => names[a] });
 */
import type { SequenceTrack } from '../../core/wire';
import type { HopRecord, Network } from './network';
import type { Address } from './packet';

export interface TraceHopsOptions {
  /** Which hops to draw (default: all). */
  filter?(r: HopRecord): boolean;
  /** The lane for a node's address (default: the node's name); null leaves the hop out. */
  lane?(addr: Address): string | null;
  /** The arrow's label (default: the packet's label). */
  label?(r: HopRecord): string;
  /** The arrow's colour (default: the packet's colour; lost ones red). */
  color?(r: HopRecord): string | undefined;
  /** A longer note for the arrow (default: the header fields). */
  detail?(r: HopRecord): string | undefined;
  /** Also draw broadcasts on a shared cable: an arrow to every station that heard one (`net.broadcastHeard`). Default false. */
  broadcasts?: boolean;
}

/** Record every hop of a network on a sequence track. Returns a function that stops recording. */
export function traceHops(net: Network, track: SequenceTrack, o: TraceHopsOptions = {}): () => void {
  const lane = (a: Address) => (o.lane ? o.lane(a) : (net.node(a)?.name ?? a));
  const put = (r: HopRecord, lost: boolean) => {
    if (o.filter && !o.filter(r)) return;
    const from = lane(r.from);
    const to = lane(r.to);
    if (from === null || to === null) return;
    track.send({
      t0: r.t0,
      t1: r.t1,
      from,
      to,
      label: o.label ? o.label(r) : r.packet.label,
      lost: lost || undefined,
      color: lost ? undefined : (o.color ? o.color(r) : r.packet.color),
      detail: o.detail ? o.detail(r) : headerText(r),
    });
  };
  const offs = [net.hopArrived.on((r) => put(r, false)), net.hopLost.on((r) => put(r, true))];
  if (o.broadcasts) offs.push(net.broadcastHeard.on((r) => put(r, !!r.lost)));
  return () => offs.forEach((f) => f());
}

/** Header fields kept for bookkeeping, not part of a protocol's header: left out of `headerText`. */
export const BOOKKEEPING_FIELDS = new Set(['hopSeq', 'path']);

/** 'to H · from A · handover 2 · seq 3' */
export function headerText(r: HopRecord): string {
  const h = r.packet.header;
  return Object.entries(h)
    .filter(([k]) => !BOOKKEEPING_FIELDS.has(k))
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ');
}
