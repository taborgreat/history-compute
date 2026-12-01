/**
 * Routing: which port a node sends a packet out of, for its destination.
 *
 *  - RoutingTable: a plain table, destination → port (and a default route).
 *    IP routers (H4 onward) use it; fill it by hand or from the topology.
 *  - shortestPaths / routesFromTopology: the best paths over the links that
 *    are up now (Dijkstra). For building tables, and for checking.
 *  - DistanceVector: the ARPANET's first routing (1969, Heart et al. 1970):
 *    every node keeps an estimate of its distance to every destination via
 *    each neighbour, sends its own best estimates to its neighbours about
 *    twice a second, and takes the neighbour with the best estimate. The
 *    routing messages are real packets on the lines, so they take line time,
 *    can be lost, and tell a node a line is dead when they stop coming.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { Link } from './link';
import type { Network } from './network';
import type { NetNode, Port } from './node';
import type { Address, Packet } from './packet';

export interface Route {
  port: Port;
  /** The next node along the way. */
  via: Address;
  cost: number;
}

/** A routing table: destination → the port to send on. */
export class RoutingTable {
  readonly routes = new Map<Address, Route>();
  /** Where anything not in the table goes (a gateway), or null. */
  defaultRoute: Route | null = null;

  set(dst: Address, port: Port, cost = 1, via: Address = port.peer?.address ?? ''): void {
    this.routes.set(dst, { port, via, cost });
  }

  delete(dst: Address): void {
    this.routes.delete(dst);
  }

  /** The route for a destination (or the default route), or null: no route. */
  lookup(dst: Address): Route | null {
    return this.routes.get(dst) ?? this.defaultRoute;
  }

  /** Rows for a lens: destination, next node, cost. */
  rows(): { dst: Address; via: Address; port: string; cost: number }[] {
    return [...this.routes.entries()].map(([dst, r]) => ({ dst, via: r.via, port: r.port.name, cost: r.cost })).sort((a, b) => a.dst.localeCompare(b.dst));
  }
}

export interface PathInfo {
  cost: number;
  hops: number;
  /** The port the path leaves `from` by (null for `from` itself). */
  first: Port | null;
  /** The node before this one on the path. */
  prev: Address | null;
}

/**
 * The cheapest paths from one node over the links that are up now (Dijkstra;
 * ties go to the link made first). Shared cables count as one hop between
 * every two stations on them.
 */
export function shortestPaths(net: Network, from: Address, cost: (link: Link) => number = () => 1): Map<Address, PathInfo> {
  const adj = new Map<Address, { to: Address; port: Port; cost: number }[]>();
  const add = (a: Address, e: { to: Address; port: Port; cost: number }) => {
    let l = adj.get(a);
    if (!l) adj.set(a, (l = []));
    l.push(e);
  };
  for (const l of net.links) {
    if (!l.up) continue;
    const c = cost(l);
    add(l.a.node.address, { to: l.b.node.address, port: l.a, cost: c });
    add(l.b.node.address, { to: l.a.node.address, port: l.b, cost: c });
  }
  for (const s of net.segments) {
    for (const p of s.ports) for (const q of s.ports) if (p !== q) add(p.node.address, { to: q.node.address, port: p, cost: 1 });
  }
  const out = new Map<Address, PathInfo>([[from, { cost: 0, hops: 0, first: null, prev: null }]]);
  const done = new Set<Address>();
  for (;;) {
    let best: Address | null = null;
    let bestCost = Infinity;
    for (const [a, info] of out) if (!done.has(a) && info.cost < bestCost) ((best = a), (bestCost = info.cost));
    if (best === null) break;
    done.add(best);
    const here = out.get(best)!;
    for (const e of adj.get(best) ?? []) {
      const c = here.cost + e.cost;
      const cur = out.get(e.to);
      if (!cur || c < cur.cost) out.set(e.to, { cost: c, hops: here.hops + 1, first: here.first ?? e.port, prev: best });
    }
  }
  return out;
}

/** A routing table for `node` from the links that are up now. */
export function routesFromTopology(net: Network, node: NetNode, cost?: (link: Link) => number): RoutingTable {
  const t = new RoutingTable();
  for (const [dst, info] of shortestPaths(net, node.address, cost)) {
    if (dst === node.address || !info.first) continue;
    t.set(dst, info.first, info.cost, info.first.peer?.address ?? '');
  }
  return t;
}

// ---- distance vector: the ARPANET's routing of 1969 ----------------------------------------------------------

/** One line of a routing message: my estimate to a destination. */
export interface DvEntry {
  dst: Address;
  /** Estimated delay (in the units of portCost). */
  cost: number;
  /** Hops on that path; more hops than there are nodes means unreachable. */
  hops: number;
}

export interface DvMessage {
  from: Address;
  entries: DvEntry[];
}

export interface DistanceVectorOptions {
  /** How often a node sends its estimates to its neighbours ("every half-second", Heart et al. 1970). */
  period?: Time;
  /** Bits a routing message takes on the line, for its number of entries. */
  bits?: (entries: number) => number;
  /** The cost of sending on a port: default 1 plus the packets waiting for that line (the IMP's delay estimate). */
  portCost?: (port: Port) => number;
  /** A line is declared dead after this long with no routing message on it. Default 2.5 s. */
  deadAfter?: Time;
  /** A dead line is declared alive again after this many routing messages in a row. Default 30. */
  aliveAfter?: number;
  /** Total nodes in the network: a path with more hops than this is unreachable. */
  nodes: number;
  /** Packet kind and colour of routing messages. */
  kind?: string;
  color?: string;
  /** First send after this long (stagger the nodes so they don't all send at once). Default: a random part of the period. */
  firstAfter?: Time;
  /** Which ports are routing lines (default: all). An IMP's port to its own host is not. */
  isLine?: (port: Port) => boolean;
  /** Which addresses the tables keep (default: all). The IMPs routed to IMPs, not to hosts. */
  wants?: (addr: Address) => boolean;
}

export class DistanceVector {
  readonly kind: string;
  readonly period: Time;
  /** Each line as the protocol believes it: up or dead. */
  readonly lineUp = new Map<Port, boolean>();
  /** What each neighbour told us last. */
  readonly heard = new Map<Port, Map<Address, DvEntry>>();
  /** The estimates changed (a message came in, or a line was declared dead or alive). */
  readonly updated = new Emitter<{ t: Time }>();
  /** A line was declared dead or alive. */
  readonly lineDeclared = new Emitter<{ port: Port; up: boolean; t: Time }>();
  private readonly lastHeard = new Map<Port, Time>();
  private readonly inARow = new Map<Port, number>();
  private timer: EventHandle | null = null;
  private readonly o: Required<Omit<DistanceVectorOptions, 'firstAfter' | 'color' | 'isLine' | 'wants'>> & { firstAfter?: Time; color?: string };
  private readonly isLine: (port: Port) => boolean;
  private readonly wants: (addr: Address) => boolean;

  constructor(
    readonly node: NetNode,
    opts: DistanceVectorOptions,
  ) {
    this.o = {
      period: opts.period ?? sec(0.5),
      bits: opts.bits ?? ((n: number) => 136 + 16 * n),
      portCost: opts.portCost ?? ((p: Port) => 1 + p.queue.length + (p.current ? 1 : 0)),
      deadAfter: opts.deadAfter ?? sec(2.5),
      aliveAfter: opts.aliveAfter ?? 30,
      nodes: opts.nodes,
      kind: opts.kind ?? 'routing',
      color: opts.color,
      firstAfter: opts.firstAfter,
    };
    this.kind = this.o.kind;
    this.period = this.o.period;
    this.isLine = opts.isLine ?? (() => true);
    this.wants = opts.wants ?? (() => true);
    for (const p of this.lines()) {
      this.lineUp.set(p, true);
      this.lastHeard.set(p, node.net.sim.now);
      this.inARow.set(p, 0);
    }
  }

  /** The node's routing lines. */
  lines(): Port[] {
    return this.node.ports.filter((p) => this.isLine(p));
  }

  /** Fill the tables as if the network had been running with every live line (converged). */
  seed(): void {
    const net = this.node.net;
    for (const p of this.lines()) {
      const nb = p.peer;
      if (!nb) continue;
      const m = new Map<Address, DvEntry>();
      for (const [dst, info] of shortestPaths(net, nb.address)) if (this.wants(dst)) m.set(dst, { dst, cost: info.cost, hops: info.hops });
      this.heard.set(p, m);
      this.lineUp.set(p, p.up);
    }
  }

  /** Start sending routing messages every period. */
  start(): void {
    const sim = this.node.net.sim;
    const first = this.o.firstAfter ?? sim.rng.range(0, this.period);
    const tick = () => {
      this.timer = sim.after(this.period, tick, `${this.node.name} sends its routing message`);
      this.check();
      this.broadcast();
    };
    this.timer = sim.after(first, tick, `${this.node.name} sends its routing message`);
  }

  stop(): void {
    this.node.net.sim.cancel(this.timer);
    this.timer = null;
  }

  /** My best estimate to every destination I can reach (myself at 0). */
  vector(): DvEntry[] {
    const out: DvEntry[] = [{ dst: this.node.address, cost: 0, hops: 0 }];
    const dsts = new Set<Address>();
    for (const m of this.heard.values()) for (const d of m.keys()) dsts.add(d);
    for (const d of dsts) {
      if (d === this.node.address) continue;
      const b = this.best(d);
      if (b) out.push({ dst: d, cost: b.cost, hops: b.hops });
    }
    return out.sort((a, b) => a.dst.localeCompare(b.dst));
  }

  /** The estimate to `dst` via one port (Infinity if that line is dead or the neighbour can't reach it). */
  via(dst: Address, port: Port): { cost: number; hops: number } {
    if (!this.lineUp.get(port)) return { cost: Infinity, hops: Infinity };
    const e = this.heard.get(port)?.get(dst);
    if (!e) return { cost: Infinity, hops: Infinity };
    const hops = e.hops + 1;
    if (hops > this.o.nodes) return { cost: Infinity, hops: Infinity };
    return { cost: e.cost + this.o.portCost(port), hops };
  }

  /** The port with the best estimate to `dst`, or null if it can't be reached. */
  best(dst: Address): { port: Port; cost: number; hops: number } | null {
    let best: { port: Port; cost: number; hops: number } | null = null;
    for (const p of this.lines()) {
      const v = this.via(dst, p);
      if (!Number.isFinite(v.cost)) continue;
      if (!best || v.cost < best.cost) best = { port: p, cost: v.cost, hops: v.hops };
    }
    return best;
  }

  /** If `packet` is a routing message, take it in and return true. */
  handle(packet: Packet, port: Port): boolean {
    if (packet.kind !== this.kind || !this.isLine(port)) return false;
    const msg = packet.payload as DvMessage;
    const sim = this.node.net.sim;
    this.lastHeard.set(port, sim.now);
    const n = (this.inARow.get(port) ?? 0) + 1;
    this.inARow.set(port, n);
    if (!this.lineUp.get(port) && n >= this.o.aliveAfter) {
      this.lineUp.set(port, true);
      this.lineDeclared.emit({ port, up: true, t: sim.now });
    }
    const m = new Map<Address, DvEntry>();
    for (const e of msg.entries) if (this.wants(e.dst)) m.set(e.dst, { ...e });
    this.heard.set(port, m);
    this.updated.emit({ t: sim.now });
    return true;
  }

  /** Rows for a lens: for each destination, the estimate via each port and the choice. */
  rows(): { dst: Address; via: Record<string, number>; best: string }[] {
    const dsts = new Set<Address>();
    for (const m of this.heard.values()) for (const d of m.keys()) dsts.add(d);
    dsts.delete(this.node.address);
    return [...dsts].sort().map((dst) => {
      const via: Record<string, number> = {};
      for (const p of this.lines()) via[p.peer?.name ?? p.name] = this.via(dst, p).cost;
      const b = this.best(dst);
      return { dst, via, best: b ? (b.port.peer?.name ?? b.port.name) : '—' };
    });
  }

  dispose(): void {
    this.stop();
    this.updated.clear();
    this.lineDeclared.clear();
  }

  /** Declare dead any line that has been silent too long. */
  private check(): void {
    const sim = this.node.net.sim;
    for (const p of this.lines()) {
      if (!this.lineUp.get(p)) continue;
      if (sim.now - (this.lastHeard.get(p) ?? 0) > this.o.deadAfter) {
        this.lineUp.set(p, false);
        this.inARow.set(p, 0);
        this.lineDeclared.emit({ port: p, up: false, t: sim.now });
        this.updated.emit({ t: sim.now });
      }
    }
    // a message missed breaks the run of messages that would bring a dead line back
    for (const p of this.lines()) if (!this.lineUp.get(p) && sim.now - (this.lastHeard.get(p) ?? 0) > this.period * 1.5) this.inARow.set(p, 0);
  }

  /** Send my estimates to every neighbour (on dead lines too: that is how a line is found alive again). */
  private broadcast(): void {
    const net = this.node.net;
    const entries = this.vector();
    for (const p of this.lines()) {
      const pk = net.packet<DvMessage>({
        kind: this.kind,
        src: this.node.address,
        dst: p.peer?.address ?? '*',
        bits: this.o.bits(entries.length),
        payload: { from: this.node.address, entries },
        label: 'routing',
        color: this.o.color,
        header: { type: 'routing', entries: entries.length },
      });
      p.send(pk);
    }
  }
}
