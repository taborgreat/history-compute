/**
 * The network system's rules, headless: links with real bandwidth, delay and
 * loss; cutting a link; store and forward; routing tables; Baran's hot
 * potato; hop-by-hop carbon copies; reassembly; Ethernet's CSMA/CD.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { WireRecorder } from '../../core/wire';
import {
  cutText,
  DistanceVector,
  ETHERNET_1973,
  ETHERNET_1980,
  frameBits,
  frameTime,
  HandoverTable,
  HopAck,
  metcalfeBoggsEfficiency,
  NetNode,
  Network,
  Reassembler,
  Router,
  routesFromTopology,
  shortestPaths,
  traceHops,
  type EthernetPort,
  type Packet,
  type Port,
} from './index';

function chain(names: string[], spec = { bitsPerSecond: 50_000, delay: ms(3.5) }) {
  const sim = new Sim({ seed: 7 });
  const net = new Network(sim);
  const nodes = names.map((n) => new Router(net, n));
  const links = nodes.slice(1).map((n, i) => net.link(nodes[i], n, spec));
  return { sim, net, nodes, links };
}

describe('links: bandwidth, propagation, loss, cuts', () => {
  it('a packet takes bits ÷ rate to send and arrives one propagation delay after its last bit', () => {
    const { sim, net, nodes, links } = chain(['A', 'B']);
    const got: number[] = [];
    nodes[1].delivered.on(({ t }) => got.push(t));
    links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: null }));
    sim.runFor(sec(1));
    expect(got).toHaveLength(1);
    expect(got[0]).toBeCloseTo(ms(20) + ms(3.5), 6); // 1000 bits at 50 kbit/s, then 3.5 ms down the line
  });

  it('is full duplex, and queues packets behind each other on one line', () => {
    const { sim, net, nodes, links } = chain(['A', 'B']);
    const atB: number[] = [];
    const atA: number[] = [];
    nodes[1].delivered.on(({ t }) => atB.push(t));
    nodes[0].delivered.on(({ t }) => atA.push(t));
    for (let i = 0; i < 2; i++) links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: i }));
    links[0].b.send(net.packet({ kind: 'data', src: 'B', dst: 'A', bits: 1000, payload: 9 }));
    sim.runFor(sec(1));
    expect(atB.map((t) => Math.round(t))).toEqual([23500, 43500]);
    expect(Math.round(atA[0])).toBe(23500); // the other direction ran at the same time
  });

  it('cutting a link loses what is on it, both ends see it, and nothing passes until it is mended', () => {
    const { sim, net, nodes, links } = chain(['A', 'B']);
    const lost: string[] = [];
    const ups: boolean[] = [];
    net.hopLost.on((r) => lost.push(r.lost!));
    links[0].a.lineChanged.on(({ up }) => ups.push(up));
    let arrived = 0;
    nodes[1].delivered.on(() => arrived++);
    links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: null }));
    sim.runFor(ms(10)); // halfway through sending it
    links[0].cut();
    expect(links[0].a.up).toBe(false);
    expect(ups).toEqual([false]);
    sim.runFor(sec(1));
    expect(arrived).toBe(0);
    expect(lost).toEqual(['cut']);
    links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: null }));
    sim.runFor(sec(1));
    expect(lost).toEqual(['cut', 'line down']);
    links[0].mend();
    links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1000, payload: null }));
    sim.runFor(sec(1));
    expect(arrived).toBe(1);
  });

  it('loses about the share of packets its loss figure says, deterministically', () => {
    const run = () => {
      const { sim, net, nodes, links } = chain(['A', 'B'], { bitsPerSecond: 1e6, delay: 10 });
      links[0].loss = 0.2;
      let n = 0;
      nodes[1].delivered.on(() => n++);
      for (let i = 0; i < 1000; i++) links[0].a.send(net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 100, payload: i }));
      sim.runFor(sec(10));
      return n;
    };
    const a = run();
    expect(a).toBeGreaterThan(740);
    expect(a).toBeLessThan(860);
    expect(run()).toBe(a);
  });

  it('positions a packet along the link for views', () => {
    const { net, links } = chain(['A', 'B'], { bitsPerSecond: 1000, delay: 1000 });
    const p = net.packet({ kind: 'data', src: 'A', dst: 'B', bits: 1, payload: null });
    const rec = { packet: p, from: 'A', to: 'B', medium: 'x', t0: 0, tSent: 1000, t1: 2000 };
    expect(links[0].position(rec, 500)).toEqual({ head: 0.5, tail: 0 });
    expect(links[0].position(rec, 1500)).toEqual({ head: 1, tail: 0.5 });
  });
});

describe('store and forward, and routing tables', () => {
  it('a router forwards a whole packet hop by hop, by its table', () => {
    const { sim, net, nodes } = chain(['A', 'B', 'C']);
    for (const n of nodes) n.table = routesFromTopology(net, n);
    const at: number[] = [];
    nodes[2].delivered.on(({ t, packet }) => {
      at.push(t);
      expect(packet.hops).toBe(2);
    });
    nodes[0].originate(net.packet({ kind: 'data', src: 'A', dst: 'C', bits: 1000, payload: null }));
    sim.runFor(sec(1));
    expect(at.map(Math.round)).toEqual([2 * 23500]); // each hop: 20 ms to send + 3.5 ms down the line
  });

  it('shortest paths avoid a cut link', () => {
    const sim = new Sim();
    const net = new Network(sim);
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => new NetNode(net, n));
    const ab = net.link(a, b, { bitsPerSecond: 1e6 });
    net.link(b, d, { bitsPerSecond: 1e6 });
    net.link(a, c, { bitsPerSecond: 1e6 });
    net.link(c, d, { bitsPerSecond: 1e6 });
    net.link(b, c, { bitsPerSecond: 1e6 });
    expect(shortestPaths(net, 'A').get('D')!.hops).toBe(2);
    ab.cut();
    const p = shortestPaths(net, 'A');
    expect(p.get('B')!.hops).toBe(2);
    expect(p.get('B')!.first!.peer!.address).toBe('C');
  });

  it('distance vector: routes learned from routing messages, and changed when a line goes quiet', () => {
    const sim = new Sim({ seed: 3 });
    const net = new Network(sim);
    const names = ['UCLA', 'SRI', 'UCSB', 'UTAH'];
    const nodes = names.map((n) => new NetNode(net, n));
    const [ucla, sri, ucsb, utah] = nodes;
    const direct = net.link(ucla, sri, { bitsPerSecond: 50_000, delay: ms(3.5) });
    net.link(ucla, ucsb, { bitsPerSecond: 50_000, delay: ms(1) });
    net.link(sri, ucsb, { bitsPerSecond: 50_000, delay: ms(2.6) });
    net.link(sri, utah, { bitsPerSecond: 50_000, delay: ms(6) });
    const dv = new Map<string, DistanceVector>();
    for (const n of nodes) {
      const d = new DistanceVector(n, { nodes: 4, portCost: () => 1 });
      dv.set(n.address, d);
      n.received.on(({ packet, port }) => d.handle(packet, port));
      d.start();
    }
    sim.runFor(sec(5));
    const fromUcla = dv.get('UCLA')!;
    expect(fromUcla.best('UTAH')!.hops).toBe(2);
    expect(fromUcla.best('UTAH')!.port.peer!.address).toBe('SRI');
    direct.cut();
    sim.runFor(sec(1));
    expect(fromUcla.best('UTAH')!.port.peer!.address).toBe('SRI'); // not yet: the line is silent for less than 2.5 s
    sim.runFor(sec(5));
    const b = fromUcla.best('UTAH')!;
    expect(b.port.peer!.address).toBe('UCSB');
    expect(b.hops).toBe(3);
  });
});

describe("Baran's hot potato and carbon copies", () => {
  function mesh() {
    const sim = new Sim({ seed: 11 });
    const net = new Network(sim);
    const n = ['A', 'B', 'C', 'D', 'E'].map((x) => new NetNode(net, x));
    const L = (i: number, j: number) => net.link(n[i], n[j], { bitsPerSecond: 1.5e6, delay: 800 });
    // A–B–D, A–C–D, A–E–C, B–C
    const links = [L(0, 1), L(1, 3), L(0, 2), L(2, 3), L(0, 4), L(4, 2), L(1, 2)];
    return { sim, net, n, links };
  }

  it('seeds the table from the topology and prefers the lowest handover number', () => {
    const { net, n } = mesh();
    const t = new HandoverTable(n[0]);
    t.seed(net);
    const ranked = t.rank('D');
    expect(ranked[0].est).toBe(1); // via B or C: D is one hop beyond
    expect(ranked[ranked.length - 1].est).toBe(2); // via E
  });

  it('when the preferred link is busy, the block goes on the next best free one', () => {
    const { net, n } = mesh();
    const t = new HandoverTable(n[0]);
    t.seed(net);
    const first = t.choose('D')!;
    first.port.send(net.packet({ kind: 'block', src: 'A', dst: 'D', bits: 1024, payload: null }));
    const second = t.choose('D')!;
    expect(second.port).not.toBe(first.port);
    expect(second.rank).toBe(1);
    second.port.send(net.packet({ kind: 'block', src: 'A', dst: 'D', bits: 1024, payload: null }));
    const third = t.choose('D')!;
    expect(third.est).toBe(2); // only the long way (via E) is free
  });

  it('learns from handover numbers with the learning constant', () => {
    const { n } = mesh();
    const t = new HandoverTable(n[3], { learn: 0.5, forget: 0.5, unknown: 40 });
    const p = n[3].ports[0];
    t.learn('A', p, 2);
    expect(t.get('A', p)).toBe(21);
    t.learn('A', p, 1);
    expect(t.get('A', p)).toBe(11);
  });

  it('a carbon copy is sent again when the confirmation never comes (the link was cut)', () => {
    const { sim, net, n, links } = mesh();
    const resent: Port[] = [];
    const hop = new HopAck(n[0], {
      timeout: ms(3),
      ackBits: 64,
      onTimeout: (c) => {
        const other = n[0].ports.find((p) => p !== c.port && p.up)!;
        resent.push(other);
        hop.send(c.packet, other, c.tries);
      },
    });
    const confirmers = n.slice(1).map((x) => new HopAck(x, { timeout: ms(3), ackBits: 64, onTimeout: () => {} }));
    let delivered = 0;
    for (const [i, x] of n.slice(1).entries()) {
      x.received.on(({ packet, port }) => {
        if (confirmers[i].handle(packet)) return;
        if (confirmers[i].confirm(packet, port)) delivered++;
      });
    }
    n[0].received.on(({ packet }) => hop.handle(packet));
    hop.send(net.packet({ kind: 'block', src: 'A', dst: 'B', bits: 1024, payload: null }), links[0].a);
    sim.runFor(300); // on the wire
    links[0].cut();
    sim.runFor(ms(20));
    expect(resent).toHaveLength(1);
    expect(delivered).toBe(1); // it went round another way
    expect(hop.held).toBe(0); // and that hop confirmed it
  });
});

describe('reassembly', () => {
  it('puts numbered pieces back in order and throws repeats away', () => {
    const parts = cutText('ARRIVED SAFELY', 4);
    expect(parts).toEqual(['ARRI', 'VED ', 'SAFE', 'LY']);
    const r = new Reassembler<string>(parts.length);
    const out: string[] = [];
    for (const seq of [2, 0, 3, 0, 1]) out.push(...r.accept(seq, parts[seq]).ready);
    expect(out.join('')).toBe('ARRIVED SAFELY');
    expect(r.complete).toBe(true);
    expect(r.duplicates).toBe(1);
    expect(r.outOfOrder).toBe(true);
  });
});

describe('Ethernet: CSMA/CD on a shared cable', () => {
  function lan(spec = ETHERNET_1980, positions = [0, 120, 250, 380, 500]) {
    const sim = new Sim({ seed: 5 });
    const net = new Network(sim);
    const seg = net.segment(spec, { lengthM: Math.max(...positions) });
    const nodes = positions.map((x, i) => new NetNode(net, `S${i}`));
    const ports = nodes.map((n, i) => seg.attach(n, positions[i], { mac: `${i + 1}` }));
    return { sim, net, seg, nodes, ports };
  }

  it('uses the 1980 figures: 10 Mbit/s, a 51.2 µs slot, 64-byte minimum frames', () => {
    expect(frameBits(ETHERNET_1980, 10)).toBe(512); // padded to 46 data bytes
    expect(frameBits(ETHERNET_1980, 1500)).toBe(1518 * 8);
    expect(frameTime(ETHERNET_1980, 512)).toBeCloseTo(57.6, 6); // preamble + frame at 0.1 µs a bit
    expect(ETHERNET_1980.slotUs).toBe(51.2);
    expect(frameBits(ETHERNET_1973, 0)).toBe(48);
  });

  it('a frame reaches the station it is addressed to; the others see it and ignore it', () => {
    const { sim, seg, nodes, ports } = lan();
    const got: number[] = [];
    nodes[4].received.on(({ t }) => got.push(t));
    ports[0].send(ports[0].frame('5', 'HELLO', { dataBytes: 5 }));
    sim.runFor(ms(1));
    // the last bit leaves at 57.6 µs and takes 500 m ÷ 0.77 c ≈ 2.17 µs to get there
    expect(got).toHaveLength(1);
    expect(got[0]).toBeCloseTo(57.6 + 500 * seg.usPerMetre, 6);
    expect(ports[2].stats.ignored).toBe(1);
  });

  it('a station holds off while another frame passes, then waits the gap', () => {
    const { sim, ports } = lan();
    const starts: { who: number; t: number }[] = [];
    ports.forEach((p, i) => p.stateChanged.on(({ state, t }) => state === 'transmit' && starts.push({ who: i, t })));
    ports[0].send(ports[0].frame('5', 'A', { dataBytes: 46 }));
    sim.runFor(20); // station 2's tap is 250 m away: it hears the carrier by 1.1 µs
    ports[2].send(ports[2].frame('1', 'B', { dataBytes: 46 }));
    sim.runFor(ms(1));
    expect(starts.map((s) => s.who)).toEqual([0, 2]);
    const quietAt2 = 57.6 + 250 * ports[0].segment.usPerMetre;
    expect(starts[1].t).toBeCloseTo(quietAt2 + 9.6, 6);
    expect(ports[2].stats.collisions).toBe(0);
  });

  it('two stations sending at once collide, jam, back off, and both get through', () => {
    const { sim, net, ports, nodes } = lan();
    const lost: string[] = [];
    net.hopLost.on((r) => lost.push(r.lost!));
    const collisions: { who: number; slots: number; range: number }[] = [];
    ports.forEach((p, i) => p.collided.on((c) => collisions.push({ who: i, slots: c.slots, range: c.range })));
    const got: string[] = [];
    nodes[2].received.on(({ packet }) => got.push(String((packet as Packet<{ data: string }>).payload.data)));
    ports[0].send(ports[0].frame('3', 'from 1', { dataBytes: 46 }));
    ports[4].send(ports[4].frame('3', 'from 5', { dataBytes: 46 }));
    sim.runFor(ms(5));
    expect(lost.filter((x) => x === 'collision').length).toBeGreaterThanOrEqual(2);
    expect(collisions.filter((c) => c.who === 0).length).toBeGreaterThanOrEqual(1);
    expect(collisions.filter((c) => c.who === 4).length).toBeGreaterThanOrEqual(1);
    for (const c of collisions) expect(c.range).toBeGreaterThanOrEqual(2);
    expect(got.sort()).toEqual(['from 1', 'from 5']);
  });

  it('the backoff range doubles with each collision, up to the limit, and a frame is given up after 16', () => {
    // with a zero slot every backoff is zero waits, so two stations side by side collide on every attempt
    const spec = { ...ETHERNET_1980, slotUs: 0 };
    const { sim, net, ports } = lan(spec, [0, 0]);
    const ranges: number[] = [];
    ports[0].collided.on((c) => ranges.push(c.range));
    const drops: string[] = [];
    net.dropped.on((d) => drops.push(`${d.at}: ${d.why}`));
    ports[0].send(ports[0].frame('2', 'me', { dataBytes: 46 }));
    ports[1].send(ports[1].frame('1', 'me too', { dataBytes: 46 }));
    sim.runFor(ms(10));
    expect(ranges).toEqual([2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 1024, 1024, 1024, 1024, 1024]);
    expect(ports[0].stats.collisions).toBe(16);
    expect(ports[0].stats.gaveUp).toBe(1);
    expect(drops.sort()).toEqual(['S0: 16 collisions: given up', 'S1: 16 collisions: given up']);
  });

  it('throughput follows the load up to what the cable can carry, then falls as more stations send', () => {
    // ten stations; each busy one offers a fifth of the cable in short frames (its next frame ready after a turnaround)
    const offered = 0.2;
    const ft = frameTime(ETHERNET_1980, frameBits(ETHERNET_1980, 46));
    const turnaround = ft / offered - ft - ETHERNET_1980.gapUs;
    const share = (q: number) => {
      const positions = Array.from({ length: 10 }, (_, i) => (i * 500) / 9);
      const { sim, seg, ports } = lan(ETHERNET_1980, positions);
      for (let i = 0; i < q; i++) {
        const p = ports[i];
        p.turnaroundUs = turnaround;
        const next = () => p.send(p.frame(String(((i + 1) % 10) + 1), 'x', { dataBytes: 46 }));
        p.drained.on(next);
        next();
      }
      sim.runFor(ms(60));
      return seg.utilization(ms(10), ms(60)).good;
    };
    const s = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(share);
    // below capacity it carries what is offered
    expect(s[0]).toBeCloseTo(offered * (1 + ETHERNET_1980.preambleBits / 512), 1);
    expect(s[2]).toBeGreaterThan(s[1]);
    const peak = Math.max(...s);
    expect(peak).toBeGreaterThan(0.8);
    // past it, more load means less gets through
    expect(s[9]).toBeLessThan(peak - 0.03);
  });

  it("matches Metcalfe and Boggs's Table I", () => {
    expect(metcalfeBoggsEfficiency(2, 1024, 3e6, 16)).toBeCloseTo(0.9552, 4);
    expect(metcalfeBoggsEfficiency(10, 48, 3e6, 16)).toBeCloseTo(0.3874, 4);
    expect(metcalfeBoggsEfficiency(256, 4096, 3e6, 16)).toBeCloseTo(0.9803, 4);
  });
});

describe('the Wire lens hook', () => {
  it('draws every hop as an arrow between lanes, lost ones marked', () => {
    const { sim, net, nodes, links } = chain(['A', 'B', 'C']);
    for (const n of nodes) n.table = routesFromTopology(net, n);
    const wire = new WireRecorder(sim);
    const seq = wire.sequence({ id: 'hops', label: 'Hops', lanes: ['A', 'B', 'C'] });
    traceHops(net, seq);
    nodes[0].originate(net.packet({ kind: 'data', src: 'A', dst: 'C', bits: 1000, payload: null, label: 'one' }));
    sim.runFor(sec(1));
    nodes[0].originate(net.packet({ kind: 'data', src: 'A', dst: 'C', bits: 1000, payload: null, label: 'two' }));
    sim.runFor(ms(5));
    links[0].cut();
    sim.runFor(sec(1));
    expect(seq.msgs.map((m) => `${m.label} ${m.from}→${m.to}${m.lost ? ' lost' : ''}`)).toEqual(['one A→B', 'one B→C', 'two A→B lost']);
  });
});

// keep the type import used
export type _P = EthernetPort;
