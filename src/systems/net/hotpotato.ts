/**
 * Paul Baran's routing doctrine for a distributed network (RAND, 1964):
 * "hot-potato" routing with "backward learning" from the handover number.
 *
 * Every message block carries a handover number, "set to zero upon initial
 * transmission… Every time the message block is passed on, the handover
 * number is incremented" (Baran 1964). Each switching node keeps a table with
 * a row per station and a column per link. A block from station S arriving
 * over link L with handover number h says: S is about h hops back that way.
 * The lowest number seen is the best way back to S, and so the best way TO S.
 *
 *   learn:   a ← a − (a − h)·k, with k = k1 (the learning constant) when h is
 *            lower than the entry and k2 (the forgetting constant) when it is
 *            higher (RM-3763, p. 48). k1 = 1, k2 = 0 is "perfect learning".
 *   choose:  "select the link corresponding to the column with the lowest
 *            handover number… If this preferred link is busy, do not wait,
 *            choose the next best link that is free" (Baran 1964); equal
 *            entries are chosen between at random (Boehm and Baran 1964).
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import type { Network } from './network';
import type { NetNode, Port } from './node';
import type { Address } from './packet';
import { shortestPaths } from './routing';

export interface HandoverOptions {
  /** k1, the learning constant: how far an entry drops toward a lower handover number. Default 1. */
  learn?: number;
  /** k2, the forgetting constant: how far it rises toward a higher one. Default 0. */
  forget?: number;
  /** The high value an entry starts at before anything is learned. Default 99. */
  unknown?: number;
}

export interface Ranked {
  port: Port;
  /** The table's entry for the destination on this port's column. */
  est: number;
}

export class HandoverTable {
  /** est.get(station).get(port): the handover number learned for that station over that link. */
  readonly est = new Map<Address, Map<Port, number>>();
  /** An entry changed. */
  readonly learned = new Emitter<{ station: Address; port: Port; was: number; now: number; handover: number; t: Time }>();
  k1: number;
  k2: number;
  readonly unknown: number;

  constructor(
    readonly node: NetNode,
    opts: HandoverOptions = {},
  ) {
    this.k1 = opts.learn ?? 1;
    this.k2 = opts.forget ?? 0;
    this.unknown = opts.unknown ?? 99;
  }

  /** The entry for a station on a port's column. */
  get(station: Address, port: Port): number {
    return this.est.get(station)?.get(port) ?? this.unknown;
  }

  /** Learn from a block from `station` that arrived over `port` carrying handover number `handover`. */
  learn(station: Address, port: Port, handover: number): void {
    if (station === this.node.address) return;
    let row = this.est.get(station);
    if (!row) this.est.set(station, (row = new Map()));
    const a = row.get(port) ?? this.unknown;
    const k = handover <= a ? this.k1 : this.k2;
    const next = a - (a - handover) * k;
    if (next === a) return;
    row.set(port, next);
    this.learned.emit({ station, port, was: a, now: next, handover, t: this.node.net.sim.now });
  }

  /**
   * Fill the table as if the network had been carrying traffic between every
   * pair of stations for a while (perfect learning): over the link to
   * neighbour M, a block from S arrives with handover number dist(S, M).
   */
  seed(net: Network): void {
    for (const p of this.node.ports) {
      const m = p.peer;
      if (!m) continue;
      for (const [s, info] of shortestPaths(net, m.address)) {
        if (s === this.node.address) continue;
        let row = this.est.get(s);
        if (!row) this.est.set(s, (row = new Map()));
        row.set(p, info.hops);
      }
    }
  }

  /**
   * The ports that can take a block for `dst`, best first: lines that are up,
   * leaving out `except` (the link it came in on) unless nothing else is up.
   * Equal entries are put in a random order (sim.rng).
   */
  rank(dst: Address, except?: Port | null): Ranked[] {
    const rng = this.node.net.sim.rng;
    let ports = this.node.ports.filter((p) => p.up);
    if (except && ports.length > 1) ports = ports.filter((p) => p !== except);
    const withKey = ports.map((p) => ({ port: p, est: this.get(dst, p), tie: rng.next() }));
    withKey.sort((a, b) => a.est - b.est || a.tie - b.tie);
    return withKey.map(({ port, est }) => ({ port, est }));
  }

  /** Hot potato: the best port that is free now (rank 0 = the preferred one), or null if every usable port is busy. */
  choose(dst: Address, except?: Port | null): (Ranked & { rank: number; ranked: Ranked[] }) | null {
    const ranked = this.rank(dst, except);
    for (let i = 0; i < ranked.length; i++) if (!ranked[i].port.busy) return { ...ranked[i], rank: i, ranked };
    return null;
  }

  /** Rows for a lens: each station's entries by column. */
  rows(columns: Port[] = this.node.ports): { station: Address; cells: number[] }[] {
    return [...this.est.keys()].sort().map((station) => ({ station, cells: columns.map((p) => this.get(station, p)) }));
  }

  dispose(): void {
    this.learned.clear();
  }
}
