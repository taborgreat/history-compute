/**
 * Nodes and ports. A node is an address with ports; a port is where it meets
 * a medium (the end of a link, or a transceiver on a shared cable). Packets
 * wait in a port's queue and go out one at a time; whole packets that arrive
 * are handed to its node.
 *
 * A NetNode on its own only receives (it emits `received`). Switching nodes,
 * IMPs, routers and hosts are nodes with behaviour added (see the README).
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import type { Network } from './network';
import type { Address, Packet } from './packet';

export abstract class Port {
  /** Packets waiting to go out, oldest first (not counting the one going out now). */
  readonly queue: Packet[] = [];
  /** The packet going out now. */
  current: Packet | null = null;
  /** Packets the queue may hold before it starts dropping (default: no limit). */
  queueLimit = Infinity;
  /** The last bit of a packet has gone out. */
  readonly sent = new Emitter<{ packet: Packet; t: Time }>();
  /** Nothing going out and nothing waiting. */
  readonly drained = new Emitter<{ t: Time }>();
  /** The line went dead or came back, as this end can tell (its carrier lost or found). */
  readonly lineChanged = new Emitter<{ up: boolean; t: Time }>();

  constructor(
    readonly node: NetNode,
    readonly name: string,
  ) {
    node.ports.push(this);
  }

  /** Is the medium working, as this end can tell? */
  abstract get up(): boolean;
  /** The node at the far end of a point-to-point link; null on a shared cable. */
  abstract get peer(): NetNode | null;
  /** The link's or cable's name. */
  abstract get medium(): string;

  /** Something going out or waiting. */
  get busy(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  /**
   * Queue a packet to go out. False (and the network counts a drop) if the
   * queue is full. `priority` puts it ahead of everything waiting except other
   * priority packets (the IMP put an acknowledgment "near the front of the
   * appropriate modem output queue"); it still waits for the packet going out.
   */
  send(packet: Packet, opts: { priority?: boolean } = {}): boolean {
    if (this.queue.length >= this.queueLimit && !opts.priority) {
      this.node.net.drop(packet, this.node.address, 'queue full');
      return false;
    }
    if (opts.priority) {
      let i = 0;
      while (i < this.queue.length && this.urgent.has(this.queue[i])) i++;
      this.urgent.add(packet);
      this.queue.splice(i, 0, packet);
    } else this.queue.push(packet);
    this.pump();
    return true;
  }

  private readonly urgent = new WeakSet<Packet>();

  /** Take back everything still waiting (not the packet going out now). */
  takeQueue(): Packet[] {
    return this.queue.splice(0, this.queue.length);
  }

  /** Start the next packet if the transmitter is free. */
  protected abstract pump(): void;

  dispose(): void {
    this.sent.clear();
    this.drained.clear();
    this.lineChanged.clear();
  }
}

export class NetNode {
  readonly ports: Port[] = [];
  /** A whole packet arrived on one of this node's ports. */
  readonly received = new Emitter<{ packet: Packet; port: Port; t: Time }>();

  constructor(
    readonly net: Network,
    readonly address: Address,
    readonly name: string = address,
  ) {
    net.addNode(this);
  }

  /** A port hands over a packet that has arrived whole. The default emits `received`; subclasses override. */
  receive(packet: Packet, port: Port): void {
    this.received.emit({ packet, port, t: this.net.sim.now });
  }

  /** The port that leads straight to the node `addr` (over a link), if any. */
  portTo(addr: Address): Port | undefined {
    return this.ports.find((p) => p.peer?.address === addr);
  }

  /** Ports whose line is working. */
  livePorts(): Port[] {
    return this.ports.filter((p) => p.up);
  }

  dispose(): void {
    this.received.clear();
    for (const p of this.ports) p.dispose();
  }
}
