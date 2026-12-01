# `systems/net`: the network

Born at H1 (packet switching), H2 (ARPANET) and H3 (Ethernet); built on by H4
(TCP/IP), H5–H9, I5 and Z. Headless (no DOM, no three.js), deterministic, on the
sim clock: every time is in microseconds, every random choice comes from
`sim.rng`.

| File | What |
| --- | --- |
| `packet.ts` | `Packet` (one shape for every block, packet, frame, datagram), `Address`, `BROADCAST`, `copyPacket`, `txTime`, `propagationTime` |
| `node.ts` | `NetNode` (an address and its ports) and `Port` (a queue and a transmitter where a node meets a medium) |
| `network.ts` | `Network`: the nodes, links and cables on one sim; the events lenses and views follow |
| `link.ts` | `Link` / `LinkPort`: full-duplex point-to-point lines with real bandwidth, propagation delay, loss, `cut()` and `mend()` |
| `ethernet.ts` | `EthernetSegment` / `EthernetPort`: a shared coax with real propagation along it, CSMA/CD, jam, truncated binary exponential backoff; `ETHERNET_1973`, `ETHERNET_1980`; `metcalfeBoggsEfficiency` |
| `router.ts` | `Router`: plain store-and-forward by a `RoutingTable` (IP from H4 on) |
| `routing.ts` | `RoutingTable`, `shortestPaths`, `routesFromTopology`, and `DistanceVector` (the ARPANET's 1969 routing, as real packets) |
| `hotpotato.ts` | `HandoverTable`: Baran's hot-potato routing with backward learning from the handover number (1964) |
| `reliable.ts` | `HopAck`: hop-by-hop confirmation with carbon copies and retransmission (Baran; the IMPs) |
| `reassembly.ts` | `cutText`, `Reassembler`: numbered pieces back in order, repeats thrown away |
| `wire.ts` | `traceHops`: every hop as an arrow on a Wire-lens sequence track, lost ones crossed |
| `arpanet.ts` | `Imp` (the DDP-516 IMP: messages cut into ≤1008-bit packets, hop-by-hop acknowledgment and 100 ms retransmission, distance-vector routing every half-second, reassembly, RFNM, "host dead") and `ImpHost` (a host's BBN 1822 interface: one message at a time on each link). Built at H2; ready for H4 v3 (IP over the ARPANET, 1983) and H6 (mail on ARPANET hosts) |

## The rules it keeps

- **Store and forward.** A packet takes `bits ÷ rate` to send and arrives one
  propagation delay after its last bit leaves. Only then is it whole at the far
  end, and only then can that node forward it.
- **Full duplex links.** Each end has its own queue and transmitter. A queue can
  have a limit (`port.queueLimit`); past it, packets are dropped.
- **Losing packets.** `link.loss` loses that share of packets to noise (they
  arrive garbled and are thrown away). `link.cut()` loses everything on the
  wire at that moment, and both ends see the carrier go (`port.up`,
  `port.lineChanged`); a node's protocol decides when to believe it.
- **Hops are counted by the medium.** The receiving node gets its own copy of
  the packet (same `id`), with `hops` one higher.
- **Ethernet.** Every station hears every signal at its own tap, `|x − y| ÷ v`
  after it left the other tap (v = 0.77 c). A station sends only when the cable
  has been quiet for the gap; a signal arriving at its tap while it sends is a
  collision: it finishes the preamble, jams, stops, and waits `r` slots, `r`
  uniform in 0…2^min(n, limit) − 1 after the n-th collision; after the attempt
  limit it gives up (`gaveUp`, and a drop). A frame is received whole at a tap
  only if no other signal overlapped it there.

## Events (for lenses, views, missions)

```ts
net.hopStarted.on((r: HopRecord) => …)   // first bit onto a medium: r.t0, r.tSent, r.t1 (when it will be whole)
net.hopArrived.on((r) => …)              // whole at the far end
net.hopLost.on((r) => …)                 // r.lost: 'cut' | 'noise' | 'line down' | 'collision'
net.broadcastHeard.on((r) => …)          // a broadcast on a shared cable: a record per station that heard it (r.to; r.lost if damaged there)
net.dropped.on(({ packet, at, why }) => …)  // a node threw it away: 'queue full', 'hop limit', 'no route', '16 collisions: given up'
net.delivered.on(({ packet, at }) => …)  // a node said it reached its destination (net.deliver)
link.flights                             // packets on the wire now; link.position(record, t) → { head, tail } 0–1
segment.bursts / segment.extent(b, t)    // signals on the cable now, and where along it (metres)
segment.utilization(from, to)            // share of the cable carrying good frames, and bit/s
```

## A small example

```ts
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { Network, Router, routesFromTopology, traceHops, ETHERNET_1980, NetNode } from '../../systems/net';

const sim = new Sim();
const net = new Network(sim);
// three routers on 50 kbit/s leased lines
const [a, b, c] = ['A', 'B', 'C'].map((n) => new Router(net, n));
net.link(a, b, { bitsPerSecond: 50_000, km: 560, velocity: 0.66 });
net.link(b, c, { bitsPerSecond: 50_000, delay: ms(3) });
for (const r of [a, b, c]) r.table = routesFromTopology(net, r);
c.delivered.on(({ packet, t }) => console.log(packet.payload, 'at', t));
a.originate(net.packet({ kind: 'data', src: 'A', dst: 'C', bits: 1000, payload: 'LO', label: 'LO' }));

// the Wire lens: every hop as an arrow between lanes
traceHops(net, ctx.wire.sequence({ id: 'hops', label: 'Every hop', lanes: ['A', 'B', 'C'] }));

// an Ethernet: stations at real distances along 500 m of coax
const seg = net.segment(ETHERNET_1980, { lengthM: 500 });
const alto = seg.attach(new NetNode(net, 'alto'), 10, { mac: '00-00-00-00-00-01' });
const star = seg.attach(new NetNode(net, 'star'), 480, { mac: '00-00-00-00-00-02' });
star.node.received.on(({ packet }) => console.log('star got', packet.payload));
alto.send(alto.frame('00-00-00-00-00-02', 'HELLO', { dataBytes: 5 }));
sim.runFor(ms(100));
```

## Options worth knowing

- `port.send(packet, { priority: true })` puts a packet ahead of everything
  waiting except other priority packets (it still waits for the packet going
  out). `HopAck` sends its confirmations this way, as the IMP did ("near the
  front of the appropriate modem output queue"); without it, confirmations
  queued behind long packets time out and the copies multiply.
- `HopAck`'s timeout must cover one round trip **plus one packet already going
  out the other way**; H1 and H2 show the sums.
- `DistanceVector({ isLine, wants })`: `isLine(port)` says which ports are
  routing lines (an IMP's cable to its own host is not); `wants(addr)` which
  destinations the tables keep (the IMPs routed to IMPs, not to hosts).
  `seed()` fills the tables as if converged; `start()` sends a routing message
  on every line each period (they double as the "line alive" signal:
  `deadAfter`, `aliveAfter`).
- `EthernetPort.turnaroundUs`: how long a station takes to put its next frame
  into its interface after one has gone (or been given up). With 0 a
  saturated station is ready at once and binary exponential backoff lets one
  station "capture" the cable; a realistic pause gives the classic curve,
  throughput following the offered load up to capacity and falling past it
  (see H3's model, which sets it from each station's offered share).
- `segment.utilization(from, to)` counts only bursts that have ended: measure a
  window a little after it closes (H3 reads 1 ms windows 2 ms late).

## Building on it

- **A node's behaviour** goes in a subclass of `NetNode` (override `receive`)
  or a listener on `received`. Compose the parts: `HopAck` for hop-by-hop
  confirmations, `DistanceVector` or a `RoutingTable` for choosing the port,
  `Reassembler` for putting a message back together. See `src/stations/h1/`
  (Baran's switching node) and `src/stations/h2/` (the IMP).
- **Layers inside layers.** A packet's `payload` can be another packet: an
  Ethernet frame (`EtherPayload`) carrying an IP datagram carrying a TCP
  segment. `bits` is what the medium sees, so a frame's bits include every
  header inside it. Ethernet ports address frames by `mac`; an IP layer maps
  next-hop node addresses to MACs (ARP) itself.
- **Wire lens.** `traceHops(net, sequence, { lane, filter, label, broadcasts })` draws hops (`broadcasts: true`: an arrow to every station a broadcast reached);
  add level tracks for what a protocol does (a station's carrier, a window).
- **Speed.** Every event is real: an Ethernet frame costs about two events per
  station on the cable, a link hop three. Periodic protocols (`DistanceVector`)
  never go idle, so test with `sim.runFor`/`runUntilTrue`, not `runToIdle`.

## Figures and sources

- `ETHERNET_1980`: DEC, Intel, Xerox, *The Ethernet, Version 1.0* (30 September
  1980), §6–7: 10 Mbit/s, slotTime 512 bit times, interFrameSpacing 9.6 µs,
  jamSize 32 bits, backOffLimit 10, attemptLimit 16, 64-bit preamble, 48-bit
  addresses, 16-bit type, 46–1500 data octets, CRC-32, 500 m segments, 0.77 c.
- `ETHERNET_1973`: Metcalfe and Boggs, "Ethernet: Distributed Packet Switching
  for Local Computer Networks", *CACM* 19(7), 1976; the Xerox Alto Hardware
  Manual §7; Crane and Taft and Shoch and Hupp in Xerox CSL-80-2 (1980):
  2.94 Mbit/s, 1 km, 8-bit octal addresses, 16-bit type and CRC, packets up to
  a maximum Pup (554 bytes of data, 4,480 bits: Boggs, Shoch, Taft and Metcalfe,
  "Pup: An Internetwork Architecture", *IEEE Trans. Comm.* 28(4), 1980, §3.2.1;
  "near 4000 bits" in 1976, "not substantially longer than 256 words" in the
  Alto manual), backoff in 38 µs units with n = min(retries, 8), 16 attempts,
  a 3 µs jam. Assumed: the 1973 cable's velocity (0.77 c) and a gap of four bit
  times ("only a few bit times").
- `HandoverTable`: Baran, "On Distributed Communications Networks", *IEEE
  Trans. Comm. Systems* CS-12, 1964; Boehm and Baran, RM-3103 (1964); Baran,
  RM-3763 (1964).
- `DistanceVector`, `HopAck`: Heart, Kahn, Ornstein, Crowther and Walden, "The
  interface message processor for the ARPA computer network", AFIPS SJCC 1970;
  Kleinrock and Opderbeck, *IEEE Trans. Commun.*, January 1977.

---

# TCP/IP (built at H4) and UUCP (built at H6)

New files, all re-exported by **`tcpip.ts`** (`index.ts` is unchanged; import
TCP/IP from `'../../systems/net/tcpip'`):

| File | What |
| --- | --- |
| `ip.ts` | `IpNode` (a host) and `IpGateway` (a router: it forwards), their `IpInterface`s on Ethernets and lines, routes by longest match, TTL, RFC 791 headers byte for byte with their checksum, fragmentation and reassembly (RFC 791 §3.2), `ip('10.0.0.5')` / `ipText(n)`, classful masks and the 1978 8-bit `NET8_MASK`; the `'1974'` format (Cerf and Kahn's internetwork addresses, no IP layer of its own) |
| `arp.ts` | `ArpTable`: RFC 826 requests, replies and its "packet reception" merge, on 10 Mbit/s Ethernets |
| `tcp.ts` | `Tcp` (one per host) and `TcpConnection`: RFC 793's state machine, the 4 µs ISN clock, byte sequence numbers, the MSS option, cumulative ACKs, out-of-order segments held, the window from the receive buffer, retransmission by RFC 793's RTO procedure, FIN/TIME-WAIT, RST; the `'1974'` style (one-way SYN, ISN 0, REL) |
| `udp.ts` | `Udp`: RFC 768 datagrams with ports and checksum (for H8's DNS) |
| `internet.ts` | `traceInternet` (traceHops with TCP's numbers on the arrows), `packetLabel`, `packetSegment`, `packetDatagram`, `packetDetail` |
| `uucp.ts` | UUCP: `GLink` (the g protocol), `UucpSystem` (spool, bang-path mail via rmail, news with a history), `UucpSession` (login chat, Shere, S/SY/CY, H/HY), `UucpCall` (an automatic calling unit dials, two Bell 103s from `src/parts/modem` connect, the sessions talk) |

## An internet in a few lines

```ts
import { Network, ETHERNET_1980 } from '../../systems/net';
import { IpNode, IpGateway, Tcp, Udp, traceInternet } from '../../systems/net/tcpip';

const net = new Network(sim);
const cable = net.segment(ETHERNET_1980, { lengthM: 300 });
const a = new IpNode(net, 'A', 'host A');                  // a host
const gw = new IpGateway(net, 'GW', 'the gateway');        // a router
const b = new IpNode(net, 'B', 'host B');
const line = net.link(gw, b, { bitsPerSecond: 56_000, km: 40, velocity: 0.66, loss: 0.2 });
a.addEthernet(cable.attach(a, 20), { addr: '192.5.48.5' });   // ARP on a 10 Mbit/s cable; mask by class
gw.addEthernet(cable.attach(gw, 280), { addr: '192.5.48.1' });
gw.addLine(line.a, { addr: '192.5.49.1', mtu: 576 });
b.addLine(line.b, { addr: '192.5.49.2', mtu: 576 });
a.addRoute('0.0.0.0', '0.0.0.0', '192.5.48.1');             // the default route: the gateway
b.addRoute('0.0.0.0', '0.0.0.0', '192.5.49.1');

const tcpA = new Tcp(a);                                     // RFC 793 (style '1981')
const tcpB = new Tcp(b, { recvBuffer: 2048 });
tcpB.listen(20, (conn) => {                                  // passive open
  conn.data.on(() => use(conn.read()));                      // reading opens the window again
  conn.ended.on(() => conn.close());                         // the other side's FIN came in order
});
const c = tcpA.connect('192.5.49.2', 20);                    // SYN, SYN-ACK, ACK
c.opened.on(() => { c.write(bytes); c.close(); });           // data, then FIN after it
traceInternet(net, ctx.wire.sequence({ id: 'tcp', label: 'Segments', lanes }), { lane: (addr) => laneOf[addr] ?? null });
```

`TcpConnection`: `state`, the RFC 793 variables (`iss`, `sndUna`, `sndNxt`,
`sndWnd`, `irs`, `rcvNxt`, `rcvWnd`), `mss`, `srtt`, `rto`, `stats` (segments,
retransmits, timeouts, bytes, duplicates, out of order, every RTT), `inFlight`,
`unsent`, `readable`, `heldSegments()`, `snapshot()` (for Paper rows and
Inside cards); `write(data)`, `read(max)`, `close()`, `abort()`; emitters
`opened`, `data`, `ended`, `closed`, `changed`. `Tcp.events` gives every
connection's `send` / `receive` / `timeout` / `acked` / `deliver` / `held` /
`duplicate` / `window` / `state` events with the segment. Segments are
`TcpSegment` objects (`tcpBytes`/`parseTcp` give the real bytes, `tcpLabel`
'SYN seq=1205', 'seq=1206 len=536', 'ACK ack=1742 win=2048', ' again' when
resent). Nobody mutates a datagram or segment once sent: a gateway makes a new
datagram with one less to live.

`Udp`: `bind(port, ({ data, from, to }) => …)`, `send(srcPort, dst, dstPort, data)`, `ephemeral()`.

`IpNode`: `send(dst, protocol, payload, bytes)`, `protocols.set(n, handler)`,
`route(dst)`, `routeRows()`, `events` (send, receive, forward, deliver, drop,
fragment, reassemble, ARP), `counts`, `describe` (your own labels).

What the TCP leaves out (name these in your Then panel): one retransmission
timer a connection, and a timeout resends the oldest unacknowledged segment
only; no backoff of the timeout (RFC 793 has none); every data segment
acknowledged at once; a retransmitted segment never timed (Karn); a shut
window probed once per RTO; no urgent data or precedence; giving up after 12
timeouts. The initial RTO is 3 s (RFC 1122's figure), then RFC 793's
procedure with α = 0.85, β = 1.5, 1 s ≤ RTO ≤ 60 s. ARP entries never expire.
No ICMP.

## UUCP at night

```ts
import { UucpCall, UucpSystem, type UucpMachine } from '../../systems/net/uucp';
// a machine: its UUCP and the serial line to its modem (the computer is the line's host end)
const line = new TerminalLine(sim, FORMATS.bell103, 'alder: its modem');
const alder: UucpMachine = { sys: new UucpSystem(sim, 'alder', ['you']), port: line.port, td: line.toTerminal, rd: line.toHost, phone: '5552010' };
alder.sys.addNeighbor({ name: 'birch', phone: '5553020', callAt: 23.5 });   // L.sys
alder.sys.mail('you', 'birch!cedar!friend', 'Hello.');                    // a job in the spool for birch
alder.sys.post('net.general', 'Title', 'Body', 'you');                     // news, to every neighbour
const call = new UucpCall(sim, alder, birch, { noise: LINE_NOISE.ordinary });  // dial, connect, talk, hang up
call.said.on(({ who, text }) => …);   call.done.on(({ ok, why }) => …);
```

A whole call costs about a second of computer time a minute of line (the
modems are computed as sound); H6's two nights of six calls take a few seconds
headless. Calls a machine places at its L.sys hour are the station's business
(H6's model has a scheduler).

## Figures and sources (TCP/IP and UUCP)

- RFC 791 and RFC 793 (September 1981), RFC 768 (1980), RFC 826 (1982),
  RFC 879 (1983), RFC 895 (1984), RFC 1122 (1989); Cerf and Kahn, *IEEE Trans.
  Comm.* COM-22(5), May 1974; RFC 675 (December 1974).
- UUCP: Nowitz and Lesk, "A Dial-Up Network of UNIX Systems" (1978); Ian Lance
  Taylor's UUCP manual, "UUCP Protocol Internals" (the g protocol's header,
  checksum and initialization; the session's start and commands).

## DNS: names instead of numbers (H8)

Built at H8 (1983–1987); H9's browser, H7's and I5's `gethostbyname`, and Z
use it. Import from `systems/net/dns` (like `tcpip`, it isn't in `index.ts`):

| File | What |
| --- | --- |
| `dnsmsg.ts` | the message, byte for byte (RFC 1035 §4; RFC 883's header): `encodeDns`/`decodeDns` (name compression, TC past 512 bytes), `dnsQuery`, `dnsResponse`, `TYPE`, `CLASS`, `RCODE`, records (`rrA`, `rrNS`, `rrText`), names (`isWithin`, `parentOf`, `fqdn`), and lens labels (`dnsLabel`, `dnsColor`, `dnsKind`, `dnsFields`) |
| `zone.ts` | `Zone`, `parseMasterFile` (RFC 1035 §5: `@`, relative names, `;`, parentheses, `$ORIGIN`, TTL/class either order; MINIMUM as the TTL floor), `authoritativeAnswer` (RFC 1034 §4.3.2: answer with AA, referral with glue, no such name) |
| `nameserver.ts` | `NameServer` on a `Udp`, port 53: its zones; with `recursive: true` and `hints`, a site's named that looks up the rest (RA) from port 53 |
| `resolver.ts` | `DnsCache` (TTLs count down on the sim clock; hints never expire), `Resolver` (walks the tree: referrals, glue, CNAMEs, named's 8 s × 3 tries per address), `StubResolver` (4.3BSD's library: resolv.conf, RD set, 4 s doubling × 4 rounds, `gethostbyname` → `HostEnt` or `h_errno`, /etc/hosts only when refused), `parseHints` (named.ca), `parseResolvConf`, `ttlText` |
| `hosts.ts` | HOSTS.TXT (RFC 952): `parseHostsTxt` → `HostTable` (`lookup`, `address`, `byAddress`, `counts`), `hostsTxtLine`, `etcHostsText` (htable's /etc/hosts) |
| `dns.ts` | the barrel, and lens helpers: `describeDns` (for `IpNode.describe`), `dnsIn(packet)`, `traceDns(udps, sequence, { lane })` (each question and answer end to end) |

```ts
import { NameServer, StubResolver, parseHints, parseMasterFile, TYPE } from '../../systems/net/dns';
import { Udp } from '../../systems/net/tcpip';

// the servers: one Udp per host (a second `new Udp(node)` would take over port handling from the first)
const zone = (text: string, origin: string) => parseMasterFile(text, origin).zone;   // errors: parseMasterFile(…).errors
new NameServer(new Udp(rootHost), { name: 'A.ROOT', zones: [zone(ROOT, '')] });       // delegates CH. with glue
new NameServer(new Udp(chHost), { name: 'NS.CH', zones: [zone(CH, 'CH')] });          // delegates CERN.CH
new NameServer(new Udp(cernHost), { name: 'NS.CERN.CH', zones: [zone(CERN, 'CERN.CH')] });
const site = new NameServer(new Udp(siteHost), { name: 'NS.SITE', recursive: true, hints: parseHints(NAMED_CA) });

// a program's lookup (H9's browser, a Unix gethostbyname): one question, RD set, to the site's server
const stub = new StubResolver(udpOfTheBrowserHost, 'domain SITE\nnameserver 192.0.2.2\n');
stub.gethostbyname('info.cern.ch', (h, err) => {
  if (h) tcp.connect(h.addresses[0], 80);   // h.name, h.aliases (CNAMEs), h.addresses, h.via ('dns' | 'hosts')
  else console.log(err);                     // 'HOST_NOT_FOUND' | 'TRY_AGAIN' | 'NO_RECOVERY' | 'NO_ADDRESS'
});
```

- **Who walks.** The stub never walks the tree: the site's `NameServer`
  (`recursive: true`) does, with its `resolver` (`site.resolver.events`:
  'ask', 'heard', 'timeout', 'cache', 'done' with a `ResolveResult` whose
  `steps` say who was asked what and what came back). A program that wants
  the walk itself can run its own `new Resolver(udp, { hints })` and call
  `resolve(name, TYPE.A, cb)`; give it its own port (the default).
- **A Unix syscall.** `gethostbyname` is asynchronous on the sim: block the
  calling process, call `stub.gethostbyname(name, cb)`, and wake the process
  in `cb`. Pass `{ hosts: parseHostsTxt(text).table }` for /etc/hosts.
- **The cache.** `site.resolver.cache.entries()` with `secondsLeft(e)` for
  countdowns; `site.restart()` empties it (keeps named.ca's hints). A moved
  host: edit the zone text, `server.load(parseMasterFile(text, origin).zone)`.
- **Lenses.** `n.describe = describeDns` on every IpNode (gateways too) labels
  DNS datagrams on the wire; `traceDns([...udps], ctx.wire.sequence({ … }), { lane })`
  draws each question and answer from send to receive.
- **Not built:** zone transfers and secondaries, wildcards, negative caching,
  TCP for long answers (none of the bench's comes near 512 bytes), IQUERY,
  ICMP (a remote server that isn't running looks like one that doesn't answer).

Sources: RFC 882 and 883 (1983), RFC 973 (1986), RFC 1034 and 1035 (1987),
RFC 952 (1985); 4.3BSD's named (ns.h) and resolver library (resolv.h,
res_init.c, res_send.c, gethostnamadr.c). See H8's Then panel for the rest.

## SMTP (built at H8, lifted for Z)

`smtp.ts` (import from `'../../systems/net/smtp'`): `SmtpServer(tcp, { hostname, users, date, onMessage, onLine })`
listens on port 25 and answers in sendmail 5.52's words; `smtpSend(tcp, addr, { helo, from, to, headers, chars }, done, onLine)`
gives one letter to the sendmail at an address (RFC 821); `arpaDate`, `byteChar`. H8 mails by name across its
internet; Z's VAX hands the lab's mail for the Sun to it over the lab's Ethernet.
