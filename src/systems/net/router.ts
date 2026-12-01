/**
 * A store-and-forward node with a routing table: a packet arrives whole on one
 * port, waits its turn in the queue of the port its table names, and goes out.
 * Packets for this node are delivered here (`delivered`); packets with no
 * route, or that have crossed too many links, are dropped.
 *
 * This is the plain forwarder (an IP router from H4 on). Baran's switching
 * node (H1) and the IMP (H2) are built in their stations from the same parts
 * (HandoverTable, DistanceVector, HopAck), because each forwarded differently.
 *
 *   const r = new Router(net, 'R');  r.table = routesFromTopology(net, r);
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import type { Network } from './network';
import { NetNode, type Port } from './node';
import type { Address, Packet } from './packet';
import { RoutingTable } from './routing';

export class Router extends NetNode {
  table = new RoutingTable();
  /** Packets that have crossed this many links are dropped (IP's time to live). */
  hopLimit = 64;
  /** A packet for this node arrived. */
  readonly delivered = new Emitter<{ packet: Packet; port: Port; t: Time }>();
  /** A packet was sent on its way. */
  readonly forwarded = new Emitter<{ packet: Packet; from: Port; to: Port; t: Time }>();

  constructor(net: Network, address: Address, name?: string) {
    super(net, address, name);
  }

  receive(packet: Packet, port: Port): void {
    const t = this.net.sim.now;
    if (packet.dst === this.address) {
      this.net.deliver(packet, this.address);
      this.delivered.emit({ packet, port, t });
      this.received.emit({ packet, port, t });
      return;
    }
    if (packet.hops >= this.hopLimit) {
      this.net.drop(packet, this.address, 'hop limit');
      return;
    }
    const r = this.table.lookup(packet.dst);
    if (!r) {
      this.net.drop(packet, this.address, 'no route');
      return;
    }
    if (r.port.send(packet)) this.forwarded.emit({ packet, from: port, to: r.port, t });
  }

  /** Send a packet of this node's own (it goes out by the table, like any other). */
  originate(packet: Packet): boolean {
    const r = this.table.lookup(packet.dst);
    if (!r) {
      this.net.drop(packet, this.address, 'no route');
      return false;
    }
    return r.port.send(packet);
  }
}
