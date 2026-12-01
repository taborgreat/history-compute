/**
 * TCP/IP on the network system (built at H4), headless:
 *  - IP and TCP headers are RFC 791 and 793 byte for byte, checksums included
 *  - a gateway forwards between an Ethernet and a leased line, counting TTL down
 *  - ARP finds the gateway's Ethernet address on the 10 Mbit/s Ethernet
 *  - a file crosses a line that loses one packet in five and arrives byte-identical (1981 and 1974 styles)
 *  - a datagram too big for the next network is cut into fragments and put back together
 *  - UDP carries a datagram with its ports
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { ETHERNET_1973, ETHERNET_1980, type EthernetSpec } from './ethernet';
import { Network } from './network';
import {
  internetChecksum,
  ip,
  ipChecksum,
  ipHeaderBytes,
  ipText,
  IpGateway,
  IpNode,
  NET8_MASK,
  parseIpHeader,
  parseTcp,
  segmentIn,
  Tcp,
  tcpBytes,
  tcpChecksumOf,
  Udp,
  type IpDatagram,
  type TcpConnection,
  type TcpStyle,
} from './tcpip';

function internet(o: { style?: TcpStyle; loss?: number; ether?: EthernetSpec; seed?: number; lineMtu?: number } = {}) {
  const sim = new Sim({ seed: o.seed ?? 1 });
  const net = new Network(sim);
  const spec = o.ether ?? ETHERNET_1980;
  const style = o.style ?? '1981';
  const f74 = style === '1974';
  const cable = net.segment(spec, { lengthM: 200 });
  const a = new IpNode(net, 'A', 'host A', { format: f74 ? '1974' : 'ip' });
  const gw = new IpGateway(net, 'GW', 'gateway', { format: f74 ? '1974' : 'ip' });
  const b = new IpNode(net, 'B', 'host B', { format: f74 ? '1974' : 'ip' });
  const pa = cable.attach(a, 10, { mac: '08-00-2B-00-00-05' });
  const pg = cable.attach(gw, 190, { mac: '08-00-2B-00-00-01' });
  const line = net.link(gw, b, { name: 'the leased line', bitsPerSecond: 56_000, km: 40, velocity: 0.66, loss: o.loss ?? 0 });
  const mask = style === '1981' ? undefined : NET8_MASK;
  const A = style === '1981' ? '192.5.48.5' : '1.0.0.5';
  const G1 = style === '1981' ? '192.5.48.1' : '1.0.0.1';
  const G2 = style === '1981' ? '192.5.49.1' : '2.0.0.1';
  const B = style === '1981' ? '192.5.49.2' : '2.0.0.9';
  a.addEthernet(pa, { addr: A, mask });
  gw.addEthernet(pg, { addr: G1, mask });
  gw.addLine(line.a, { addr: G2, mask, mtu: o.lineMtu ?? 576 });
  b.addLine(line.b, { addr: B, mask, mtu: o.lineMtu ?? 576 });
  a.addRoute('0.0.0.0', '0.0.0.0', G1);
  b.addRoute('0.0.0.0', '0.0.0.0', G2);
  const ta = new Tcp(a, { style });
  const tb = new Tcp(b, { style });
  return { sim, net, a, gw, b, ta, tb, line, addr: { A, G1, G2, B } };
}

function fileOf(n: number): Uint8Array {
  return Uint8Array.from({ length: n }, (_, i) => (i * 7 + (i >> 8) * 13) & 0xff);
}

/** Send a file from A to B on port 20 and collect what B's program reads. */
function transfer(w: ReturnType<typeof internet>, file: Uint8Array) {
  const got: number[] = [];
  let server: TcpConnection | null = null;
  w.tb.listen(20, (c) => {
    server = c;
    c.data.on(() => got.push(...c.read()));
    c.ended.on(() => c.close());
  });
  const c = w.ta.connect(w.addr.B, 20);
  c.opened.on(() => {
    c.write(file);
    c.close();
  });
  return { c, got, server: () => server as TcpConnection | null };
}

describe('IP and TCP headers, byte for byte', () => {
  it('the IP header carries its fields and a checksum that sums to zero', () => {
    const dg: IpDatagram = { format: 'ip', version: 4, ihl: 5, tos: 0, totalLength: 60, id: 0x1c46, df: true, mf: false, fragOffset: 0, ttl: 60, protocol: 6, checksum: 0, src: ip('192.5.48.5'), dst: ip('192.5.49.2'), payload: null, payloadBytes: 40 };
    dg.checksum = ipChecksum(dg);
    const b = ipHeaderBytes(dg);
    expect(b.length).toBe(20);
    expect(b[0]).toBe(0x45);
    expect(internetChecksum(b)).toBe(0); // a header with its checksum in sums to all ones
    const back = parseIpHeader(b);
    expect(back.df).toBe(true);
    expect(ipText(back.src)).toBe('192.5.48.5');
    expect(back.ttl).toBe(60);
  });

  it('a TCP segment goes to bytes and back, with its MSS option and a checksum over the pseudo-header', () => {
    const w = internet();
    const seen: Uint8Array[] = [];
    w.net.hopArrived.on((r) => {
      const dg = r.packet.kind === 'ip' ? (r.packet.payload as IpDatagram) : null;
      const s = segmentIn(dg);
      if (s && dg) seen.push(tcpBytes(s, dg.src, dg.dst));
    });
    transfer(w, fileOf(100));
    w.sim.runFor(sec(2));
    expect(seen.length).toBeGreaterThan(3);
    const syn = parseTcp(seen[0]);
    expect(syn.flags.syn).toBe(true);
    // each side announces the largest segment its own network takes: A's Ethernet 1500 − 40, B's line 576 − 40
    expect(syn.mss).toBe(1460);
    expect(parseTcp(seen[1]).mss).toBe(536);
    expect(syn.headerBytes).toBe(24);
    // the checksum field verifies: recomputing over the bytes with it zeroed gives the same
    const copy = seen[0].slice();
    copy[16] = copy[17] = 0;
    expect(tcpChecksumOf(copy, ip(w.addr.A), ip(w.addr.B))).toBe(syn.checksum);
  });
});

describe('IP through a gateway', () => {
  it('ARP finds the gateway, the gateway takes one from the TTL, and the handshake completes', () => {
    const w = internet();
    const ttls: number[] = [];
    w.net.hopArrived.on((r) => {
      if (r.packet.kind === 'ip' && r.from === 'GW') ttls.push((r.packet.payload as IpDatagram).ttl);
    });
    const t = transfer(w, fileOf(10));
    w.sim.runFor(sec(2));
    expect(w.a.interfaces[0].arp!.lookup(ip(w.addr.G1))).toBe('08-00-2B-00-00-01');
    expect(w.gw.interfaces[0].arp!.lookup(ip(w.addr.A))).toBe('08-00-2B-00-00-05');
    expect(ttls[0]).toBe(59);
    expect(t.c.stats.rtts.length).toBeGreaterThan(0);
    expect(t.got.length).toBe(10);
  });

  it('a datagram too big for the line is cut into fragments and put back together', () => {
    const w = internet({ lineMtu: 576 });
    const ua = new Udp(w.a);
    const ub = new Udp(w.b);
    let got: Uint8Array | null = null;
    ub.bind(53, (m) => (got = m.data));
    const big = fileOf(1400);
    ua.send(1025, w.addr.B, 53, big);
    w.sim.runFor(sec(2));
    expect(w.gw.counts.fragmentsMade).toBe(3); // 1428 bytes: 552 + 552 + 324 of data
    expect(w.b.counts.reassembled).toBe(1);
    expect(got).toEqual(big);
  });
});

describe('a file crosses a line that loses one packet in five', () => {
  for (const seed of [1, 2, 3]) {
    it(`RFC 793 TCP, seed ${seed}: byte-identical, with segments sent again`, () => {
      const w = internet({ loss: 0.2, seed });
      const file = fileOf(8000);
      const t = transfer(w, file);
      const ok = w.sim.runUntilTrue(() => t.got.length === file.length && t.c.state === 'TIME-WAIT', { maxTime: sec(600) });
      expect(ok).toBe(true);
      expect(Uint8Array.from(t.got)).toEqual(file);
      expect(w.line.counts.lost).toBeGreaterThan(0);
      expect(t.c.stats.retransmits).toBeGreaterThan(0);
      expect(t.server()!.state === 'CLOSED' || t.server()!.state === 'LAST-ACK').toBe(true);
      // TIME-WAIT ends after two maximum segment lifetimes
      w.sim.runFor(sec(250));
      expect(t.c.state).toBe('CLOSED');
    });
  }

  it('the 1974 protocol (one protocol, no handshake, REL to end) on the experimental Ethernet', () => {
    const w = internet({ style: '1974', ether: ETHERNET_1973, loss: 0.2, seed: 4 });
    const file = fileOf(5000);
    const t = transfer(w, file);
    const ok = w.sim.runUntilTrue(() => t.got.length === file.length && t.c.state === 'CLOSED', { maxTime: sec(600) });
    expect(ok).toBe(true);
    expect(Uint8Array.from(t.got)).toEqual(file);
    expect(t.c.iss).toBe(0);
    expect(t.c.error).toBeNull();
  });

  it('a window holds back what may be in flight', () => {
    const w = internet();
    w.tb.config.recvBuffer = 1072;
    let most = 0;
    const file = fileOf(6000);
    const t = transfer(w, file);
    w.sim.onEvent(() => (most = Math.max(most, t.c.inFlight)));
    w.sim.runUntilTrue(() => t.got.length === file.length, { maxTime: sec(60) });
    expect(t.got.length).toBe(file.length);
    expect(most).toBeLessThanOrEqual(1072 + 1);
  });

  it('a lost SYN is sent again after the initial timeout', () => {
    const w = internet();
    w.line.cut();
    const t = transfer(w, fileOf(10));
    w.sim.runFor(ms(3500));
    expect(t.c.state).toBe('SYN-SENT');
    expect(t.c.stats.retransmits).toBe(1);
    w.line.mend();
    w.sim.runFor(sec(8));
    expect(t.got.length).toBe(10);
  });
});
