/**
 * The network: the nodes, the links and the shared cables they are joined by,
 * on one sim clock, and the events the lenses and views follow (every hop as
 * it starts, arrives or is lost; every packet a node drops or delivers).
 *
 *   const net = new Network(sim);
 *   const a = new NetNode(net, 'A');  const b = new NetNode(net, 'B');
 *   const ab = net.link(a, b, { bitsPerSecond: 50_000, km: 560 });
 *   b.received.on(({ packet }) => …);
 *   ab.a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: 'LO' }));
 *
 * What a node does with a packet (store and forward it by a table, acknowledge
 * it, put a message back together) is built from the other modules here:
 * routing.ts, hotpotato.ts, reliable.ts, reassembly.ts, ethernet.ts.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { EthernetSegment, type EthernetSpec } from './ethernet';
import { Link, type LinkSpec } from './link';
import type { NetNode } from './node';
import type { Address, Packet, PacketInit } from './packet';

/** One packet crossing one medium: from the first bit going on to the last bit arriving (or being lost). */
export interface HopRecord {
  /** The packet as it went onto the medium. */
  packet: Packet;
  /** Sending node. */
  from: Address;
  /** Receiving node (on a shared cable: the node it is addressed to, or BROADCAST). */
  to: Address;
  /** The link's or cable's name. */
  medium: string;
  /** First bit onto the medium, µs. */
  t0: Time;
  /** Last bit onto the medium. */
  tSent: Time;
  /** Last bit at the far end: the packet is whole there (store and forward can begin). */
  t1: Time;
  /** Why it was lost, if it was: 'cut', 'noise', 'collision', 'line down'. */
  lost?: string;
  /** When it was lost (the cut, the collision). */
  tLost?: Time;
}

export interface DropRecord {
  packet: Packet;
  /** The node that threw it away. */
  at: Address;
  /** 'queue full', 'hop limit', 'no route', 'too many collisions'… */
  why: string;
  t: Time;
}

export class Network {
  readonly nodes = new Map<Address, NetNode>();
  readonly links: Link[] = [];
  readonly segments: EthernetSegment[] = [];
  /** A packet's first bit goes onto a medium. */
  readonly hopStarted = new Emitter<HopRecord>();
  /** A packet arrived whole at the far end of a hop. */
  readonly hopArrived = new Emitter<HopRecord>();
  /** A packet was lost on a medium (the link was cut, noise, a collision). */
  readonly hopLost = new Emitter<HopRecord>();
  /**
   * A broadcast frame on a shared cable reached one station: a record for each station that heard it
   * (`to` is that station, `t1` when its last bit passed that station's tap), `lost` set if it arrived
   * damaged there. (`hopArrived` never fires for a broadcast; `traceHops(…, { broadcasts: true })` draws these.)
   */
  readonly broadcastHeard = new Emitter<HopRecord>();
  /** A node threw a packet away. */
  readonly dropped = new Emitter<DropRecord>();
  /** A packet reached the node it was for (the node says so with `deliver`). */
  readonly delivered = new Emitter<{ packet: Packet; at: Address; t: Time }>();
  /** A link was cut or mended. */
  readonly changed = new Emitter<void>();
  private nextId = 1;

  constructor(
    readonly sim: Sim,
    readonly name = 'network',
  ) {}

  get now(): Time {
    return this.sim.now;
  }

  /** Make a packet: a fresh id, born now, no hops yet. */
  packet<P>(init: PacketInit<P>): Packet<P> {
    return {
      id: this.nextId++,
      kind: init.kind,
      src: init.src,
      dst: init.dst,
      bits: init.bits,
      header: { ...(init.header ?? {}) },
      payload: init.payload,
      label: init.label ?? init.kind,
      hops: 0,
      born: this.sim.now,
      color: init.color,
    };
  }

  /** @internal NetNode's constructor registers itself. */
  addNode(n: NetNode): void {
    if (this.nodes.has(n.address)) throw new Error(`net: two nodes called ${n.address}`);
    this.nodes.set(n.address, n);
  }

  node(addr: Address): NetNode | undefined {
    return this.nodes.get(addr);
  }

  /** Join two nodes with a full-duplex point-to-point link (a leased line, a microwave hop). */
  link(a: NetNode, b: NetNode, spec: LinkSpec): Link {
    const l = new Link(this, a, b, spec);
    this.links.push(l);
    return l;
  }

  /** A shared cable (an Ethernet segment); attach stations to it with `segment.attach(node, metres)`. */
  segment(spec: EthernetSpec, opts: { name?: string; lengthM: number }): EthernetSegment {
    const s = new EthernetSegment(this, spec, opts);
    this.segments.push(s);
    return s;
  }

  /** The link joining two nodes directly, if there is one. */
  linkBetween(a: Address, b: Address): Link | undefined {
    return this.links.find((l) => (l.a.node.address === a && l.b.node.address === b) || (l.a.node.address === b && l.b.node.address === a));
  }

  /** A node says a packet has reached it as its destination. */
  deliver(packet: Packet, at: Address): void {
    this.delivered.emit({ packet, at, t: this.sim.now });
  }

  /** A node says it threw a packet away. */
  drop(packet: Packet, at: Address, why: string): void {
    this.dropped.emit({ packet, at, why, t: this.sim.now });
  }

  dispose(): void {
    for (const l of this.links) l.dispose();
    for (const s of this.segments) s.dispose();
    for (const n of this.nodes.values()) n.dispose();
    this.hopStarted.clear();
    this.hopArrived.clear();
    this.hopLost.clear();
    this.broadcastHeard.clear();
    this.dropped.clear();
    this.delivered.clear();
    this.changed.clear();
  }
}
