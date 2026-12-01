/**
 * A point-to-point link: a leased telephone line, a microwave hop. Full
 * duplex: each end has its own transmitter, so both directions run at once.
 *
 * Sending a packet takes bits ÷ rate (the transmitter clocks it out bit by
 * bit), and its last bit reaches the far end one propagation delay after it
 * left. Only then is it whole there: store and forward starts from that
 * moment. A link can lose packets to noise (a chance per packet), and it can
 * be cut: everything on the wire at that moment is lost, and nothing gets
 * through until it is mended. Both ends see a cut at once as the loss of the
 * line's carrier (`port.up`); a node's protocol decides when to believe it.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import type { Time } from '../../core/time';
import type { HopRecord, Network } from './network';
import { NetNode, Port } from './node';
import { copyPacket, propagationTime, txTime, type Packet } from './packet';

export interface LinkSpec {
  name?: string;
  /** Bits a second, each way. */
  bitsPerSecond: number;
  /** One-way propagation delay, µs. Or give `km` (and `velocity`). */
  delay?: Time;
  /** Length of the path, km. */
  km?: number;
  /** Signal speed as a fraction of c: 1 for radio (microwave), about 0.66 for cable. Default 1. */
  velocity?: number;
  /** Chance that a packet is lost to noise on the way, 0–1. Default 0. */
  loss?: number;
  /** Packets that may wait at each end before the line interface drops them. Default: no limit. */
  queueLimit?: number;
}

/** A packet on the wire: its hop record, and which way it is going. */
export interface Flight {
  readonly record: HopRecord;
  readonly from: LinkPort;
  readonly to: LinkPort;
  /** Lost to noise: it arrives garbled and is thrown away. */
  readonly noisy: boolean;
  handle: EventHandle | null;
}

export class Link {
  readonly a: LinkPort;
  readonly b: LinkPort;
  readonly name: string;
  bitsPerSecond: number;
  /** One-way propagation delay, µs. */
  delay: Time;
  /** Chance a packet is lost to noise. */
  loss: number;
  /** Path length, km (if given). */
  readonly km: number | null;
  /** Packets on the wire now, both ways, for views. */
  readonly flights: Flight[] = [];
  /** Cut or mended. */
  readonly changed = new Emitter<{ up: boolean; t: Time }>();
  /** Every packet that went onto this link, and how many were lost (for readouts). */
  readonly counts = { sent: 0, arrived: 0, lost: 0 };
  private _up = true;

  constructor(
    readonly net: Network,
    nodeA: NetNode,
    nodeB: NetNode,
    spec: LinkSpec,
  ) {
    this.name = spec.name ?? `${nodeA.name}–${nodeB.name}`;
    this.bitsPerSecond = spec.bitsPerSecond;
    this.km = spec.km ?? null;
    this.delay = spec.delay ?? (spec.km !== undefined ? propagationTime(spec.km * 1000, spec.velocity ?? 1) : 0);
    this.loss = spec.loss ?? 0;
    this.a = new LinkPort(nodeA, this, `${nodeA.name} → ${nodeB.name}`);
    this.b = new LinkPort(nodeB, this, `${nodeB.name} → ${nodeA.name}`);
    if (spec.queueLimit !== undefined) this.a.queueLimit = this.b.queueLimit = spec.queueLimit;
  }

  get up(): boolean {
    return this._up;
  }

  /** The port at the other end. */
  other(p: LinkPort): LinkPort {
    return p === this.a ? this.b : this.a;
  }

  /** µs to clock `bits` onto this link. */
  txTime(bits: number): Time {
    return txTime(bits, this.bitsPerSecond);
  }

  /** Cut the line: everything on it now is lost, and nothing passes until it is mended. */
  cut(): void {
    if (!this._up) return;
    this._up = false;
    const now = this.net.sim.now;
    for (const f of [...this.flights]) this.lose(f, 'cut', now);
    this.announce(false);
  }

  /** Mend the line. */
  mend(): void {
    if (this._up) return;
    this._up = true;
    this.announce(true);
  }

  /** Where a hop's first and last bits are along the link at time t, as fractions 0–1 from its sender (for views). */
  position(r: HopRecord, t: Time): { head: number; tail: number } {
    const d = Math.max(this.delay, 1e-9);
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    return { head: clamp((t - r.t0) / d), tail: clamp((t - r.tSent) / d) };
  }

  dispose(): void {
    for (const f of this.flights) this.net.sim.cancel(f.handle);
    this.flights.length = 0;
    this.changed.clear();
  }

  /** @internal A port starts a packet onto the line. */
  start(from: LinkPort, packet: Packet): { tSent: Time } {
    const sim = this.net.sim;
    const to = this.other(from);
    const t0 = sim.now;
    const tSent = t0 + this.txTime(packet.bits);
    const t1 = tSent + this.delay;
    const record: HopRecord = { packet, from: from.node.address, to: to.node.address, medium: this.name, t0, tSent, t1 };
    const noisy = this._up && this.loss > 0 && sim.rng.chance(this.loss);
    const f: Flight = { record, from, to, noisy, handle: null };
    this.counts.sent++;
    this.flights.push(f);
    this.net.hopStarted.emit(record);
    if (!this._up) this.lose(f, 'line down', t0);
    else f.handle = sim.at(t1, () => this.arrive(f), `${packet.label} arrives at ${to.node.name}`);
    return { tSent };
  }

  private arrive(f: Flight): void {
    const i = this.flights.indexOf(f);
    if (i >= 0) this.flights.splice(i, 1);
    f.handle = null;
    if (f.noisy) {
      // it arrives garbled: the far end's check fails and it is thrown away
      f.record.lost = 'noise';
      f.record.tLost = this.net.sim.now;
      this.counts.lost++;
      this.net.hopLost.emit(f.record);
      return;
    }
    this.counts.arrived++;
    this.net.hopArrived.emit(f.record);
    // the far end gets its own copy of the bits, one more link crossed
    const got = copyPacket(f.record.packet, { hops: f.record.packet.hops + 1 });
    f.to.node.receive(got, f.to);
  }

  private lose(f: Flight, why: string, t: Time): void {
    const i = this.flights.indexOf(f);
    if (i >= 0) this.flights.splice(i, 1);
    this.net.sim.cancel(f.handle);
    f.handle = null;
    f.record.lost = why;
    f.record.tLost = t;
    this.counts.lost++;
    this.net.hopLost.emit(f.record);
  }

  private announce(up: boolean): void {
    const t = this.net.sim.now;
    this.changed.emit({ up, t });
    this.a.lineChanged.emit({ up, t });
    this.b.lineChanged.emit({ up, t });
    this.net.changed.emit();
  }
}

/** One end of a link: its line interface, with a queue and a transmitter. */
export class LinkPort extends Port {
  constructor(
    node: NetNode,
    readonly link: Link,
    name: string,
  ) {
    super(node, name);
  }

  get up(): boolean {
    return this.link.up;
  }

  get peer(): NetNode {
    return this.link.other(this).node;
  }

  get medium(): string {
    return this.link.name;
  }

  protected pump(): void {
    if (this.current || !this.queue.length) return;
    const packet = this.queue.shift()!;
    this.current = packet;
    const { tSent } = this.link.start(this, packet);
    this.node.net.sim.at(
      tSent,
      () => {
        this.current = null;
        this.sent.emit({ packet, t: this.node.net.sim.now });
        if (!this.current && !this.queue.length) this.drained.emit({ t: this.node.net.sim.now });
        this.pump();
      },
      'the last bit goes out',
    );
  }
}
