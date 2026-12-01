/**
 * Hop-by-hop acknowledgement: the sending node keeps a copy of every packet it
 * sends until the next node confirms it arrived; no confirmation in time, and
 * it sends the copy again (perhaps another way).
 *
 * Baran (RM-3763, 1964) kept "carbon copies": "we can make a tentative
 * assumption that a Message Block has been correctly received and proceed to
 * transmit the next… keep sufficient 'carbon copies'… in case we later fail
 * to receive confirmation… we prefer to use an alternate link." The IMPs
 * (Heart et al. 1970) did the same: "each IMP stores the packet until a
 * positive acknowledgment is returned from the succeeding IMP", retransmitted
 * after "a reasonable time interval (e.g., 100 msec)… perhaps along a
 * different route. Acknowledgments themselves are not acknowledged."
 *
 *   const hop = new HopAck(node, { timeout: ms(100), ackBits: 152, onTimeout: (c) => hop.send(c.packet, otherPort) });
 *   hop.send(packet, port);                       // keeps a copy; the clock starts when its last bit is out
 *   // in the node's receive():
 *   if (hop.handle(packet)) return;               // a confirmation: the copy is released
 *   const fresh = hop.confirm(packet, port);      // confirm it to the sender; false if it is a repeat
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import type { Time } from '../../core/time';
import type { NetNode, Port } from './node';
import { copyPacket, type Packet } from './packet';

export interface HopAckOptions {
  /** How long to wait for the confirmation after the last bit went out. */
  timeout: Time | ((port: Port) => Time);
  /** Bits a confirmation takes on the line. */
  ackBits: number;
  /** Packet kind for confirmations (default 'ack'). */
  ackKind?: string;
  ackColor?: string;
  /** No confirmation came in time: resend (the same way or another), or give up. The copy is no longer held. */
  onTimeout(copy: CarbonCopy): void;
  /** How many packet ids to remember for spotting repeats (default 512). */
  remember?: number;
}

/** A copy kept until the next node confirms it. */
export interface CarbonCopy {
  /** The copy (what to send again). */
  readonly packet: Packet;
  /** The port it went out of. */
  readonly port: Port;
  /** This transmission's number on this node (the confirmation names it). */
  readonly hopSeq: number;
  /** When its last bit went out (null while it waits in the queue). */
  sentAt: Time | null;
  /** How many times it has been sent from this node. */
  tries: number;
  timer: EventHandle | null;
}

export class HopAck {
  readonly ackKind: string;
  /** Copies held, by transmission number. */
  readonly copies = new Map<number, CarbonCopy>();
  /** A copy was released by its confirmation. */
  readonly confirmed = new Emitter<{ copy: CarbonCopy; t: Time }>();
  /** A confirmation didn't come in time. */
  readonly timedOut = new Emitter<{ copy: CarbonCopy; t: Time }>();
  private seq = 1;
  private readonly seen: number[] = [];
  private readonly seenSet = new Set<number>();
  private readonly offs: (() => void)[] = [];
  private readonly watched = new Set<Port>();

  constructor(
    readonly node: NetNode,
    readonly opts: HopAckOptions,
  ) {
    this.ackKind = opts.ackKind ?? 'ack';
    for (const p of node.ports) this.watch(p);
  }

  /** Start the confirmation clock for copies on this port when their last bit goes out. */
  private watch(p: Port): void {
    if (this.watched.has(p)) return;
    this.watched.add(p);
    this.offs.push(
      p.sent.on(({ packet, t }) => {
        const hs = packet.header.hopSeq;
        if (typeof hs !== 'number') return;
        const c = this.copies.get(hs);
        if (!c || c.port !== p || c.packet !== packet) return;
        c.sentAt = t;
        const to = typeof this.opts.timeout === 'function' ? this.opts.timeout(p) : this.opts.timeout;
        c.timer = this.node.net.sim.after(to, () => this.expire(c), `${this.node.name} waits for a confirmation`);
      }),
    );
  }

  /** Copies held now. */
  get held(): number {
    return this.copies.size;
  }

  /** Send a packet on a port, keeping a carbon copy until the next node confirms it. `tries` counts earlier sends. */
  send(packet: Packet, port: Port, tries = 0): CarbonCopy {
    this.watch(port);
    const hopSeq = this.seq++;
    const out = copyPacket(packet, { header: { ...packet.header, hopSeq } });
    const c: CarbonCopy = { packet: out, port, hopSeq, sentAt: null, tries: tries + 1, timer: null };
    this.copies.set(hopSeq, c);
    if (!port.send(out)) {
      // the line's queue was full and dropped it: the copy is still here, so try again after the timeout
      const to = typeof this.opts.timeout === 'function' ? this.opts.timeout(port) : this.opts.timeout;
      c.timer = this.node.net.sim.after(to, () => this.expire(c), `${this.node.name} waits for a confirmation`);
    }
    return c;
  }

  /**
   * A packet arrived on `port`: send the confirmation back the same way.
   * Returns false if this packet (by id) was already taken in here: a repeat
   * after a lost confirmation.
   */
  confirm(packet: Packet, port: Port): boolean {
    const hs = packet.header.hopSeq;
    if (typeof hs === 'number') {
      const ack = this.node.net.packet({
        kind: this.ackKind,
        src: this.node.address,
        dst: port.peer?.address ?? '*',
        bits: this.opts.ackBits,
        header: { ack: hs },
        payload: { hopSeq: hs, of: packet.id },
        label: 'ack',
        color: this.opts.ackColor,
      });
      // confirmations go ahead of the packets waiting on the line
      port.send(ack, { priority: true });
    }
    if (this.seenSet.has(packet.id)) return false;
    this.seenSet.add(packet.id);
    this.seen.push(packet.id);
    const keep = this.opts.remember ?? 512;
    while (this.seen.length > keep) this.seenSet.delete(this.seen.shift()!);
    return true;
  }

  /** If `packet` is a confirmation, release its copy and return true. */
  handle(packet: Packet): boolean {
    if (packet.kind !== this.ackKind) return false;
    const hs = (packet.payload as { hopSeq?: number } | null)?.hopSeq;
    const c = typeof hs === 'number' ? this.copies.get(hs) : undefined;
    if (c) {
      this.node.net.sim.cancel(c.timer);
      this.copies.delete(c.hopSeq);
      this.confirmed.emit({ copy: c, t: this.node.net.sim.now });
    }
    return true;
  }

  /** Take back the copies held for packets sent on `port` (its line died): they are no longer waited for. */
  release(port: Port): CarbonCopy[] {
    const out: CarbonCopy[] = [];
    for (const c of [...this.copies.values()]) {
      if (c.port !== port) continue;
      this.node.net.sim.cancel(c.timer);
      this.copies.delete(c.hopSeq);
      // still in the queue: take it out too, so it isn't sent twice
      const qi = port.queue.indexOf(c.packet);
      if (qi >= 0) port.queue.splice(qi, 1);
      out.push(c);
    }
    return out;
  }

  dispose(): void {
    for (const c of this.copies.values()) this.node.net.sim.cancel(c.timer);
    this.copies.clear();
    for (const off of this.offs) off();
    this.confirmed.clear();
    this.timedOut.clear();
  }

  private expire(c: CarbonCopy): void {
    if (!this.copies.has(c.hopSeq)) return;
    this.copies.delete(c.hopSeq);
    c.timer = null;
    this.timedOut.emit({ copy: c, t: this.node.net.sim.now });
    this.opts.onTimeout(c);
  }
}
