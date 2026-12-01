/** Hop records for broadcasts on a shared cable: every station that heard one gets its own record. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { WireRecorder } from '../../core/wire';
import { BROADCAST, ETHERNET_1980, frameBits, frameTime, Network, NetNode, traceHops, type HopRecord } from './index';

function lan(positions = [0, 120, 250, 380, 500]) {
  const sim = new Sim({ seed: 5 });
  const net = new Network(sim);
  const seg = net.segment(ETHERNET_1980, { lengthM: Math.max(...positions) });
  const nodes = positions.map((_, i) => new NetNode(net, `S${i}`));
  const ports = nodes.map((n, i) => seg.attach(n, positions[i], { mac: `${i + 1}` }));
  return { sim, net, seg, nodes, ports };
}

describe('Ethernet: hop records for broadcasts', () => {
  it('a broadcast is heard by every other station: a record each, ending as its last bit passes that tap', () => {
    const { sim, net, seg, ports } = lan();
    const arrived: HopRecord[] = [];
    const heard: HopRecord[] = [];
    net.hopArrived.on((r) => arrived.push(r));
    net.broadcastHeard.on((r) => heard.push(r));
    ports[1].send(ports[1].frame(BROADCAST, 'WHO HAS', { dataBytes: 28, label: 'who has?' }));
    sim.runFor(ms(1));
    // hopArrived stays as it was: it never fires for a broadcast
    expect(arrived).toHaveLength(0);
    expect(heard.map((r) => r.to)).toEqual(['S0', 'S2', 'S3', 'S4']);
    const ft = frameTime(ETHERNET_1980, frameBits(ETHERNET_1980, 28));
    for (const r of heard) {
      expect(r.from).toBe('S1');
      expect(r.lost).toBeUndefined();
      expect(r.packet.dst).toBe(BROADCAST);
      expect(r.t1).toBeCloseTo(r.t0 + ft + seg.delay(ports[1].x, ports.find((p) => p.node.address === r.to)!.x), 9);
    }
    // the farthest station hears it last
    expect(heard[3].t1).toBeGreaterThan(heard[0].t1);
  });

  it('traceHops draws them only when asked: an arrow from the sender to each station that heard it', () => {
    const { sim, net, ports } = lan([0, 100, 200]);
    const wire = new WireRecorder(sim);
    const plain = wire.sequence({ id: 'plain', label: 'Hops', lanes: ['S0', 'S1', 'S2'] });
    const all = wire.sequence({ id: 'all', label: 'Hops and broadcasts', lanes: ['S0', 'S1', 'S2'] });
    traceHops(net, plain);
    traceHops(net, all, { broadcasts: true });
    ports[0].send(ports[0].frame(BROADCAST, null, { dataBytes: 28, label: 'to all' }));
    sim.runFor(ms(1));
    ports[2].send(ports[2].frame('1', null, { dataBytes: 46, label: 'reply' }));
    sim.runFor(ms(1));
    expect(plain.msgs.map((m) => `${m.label} ${m.from}→${m.to}`)).toEqual(['reply S2→S0']);
    expect(all.msgs.map((m) => `${m.label} ${m.from}→${m.to}`)).toEqual(['to all S0→S1', 'to all S0→S2', 'reply S2→S0']);
  });
});
