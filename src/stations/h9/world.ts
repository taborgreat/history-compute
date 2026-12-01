/**
 * H9's internet: your friend's site (a workstation and the site's name
 * server on one Ethernet), CERN (the black cube that serves the Web, and
 * CERN's name server, on CERN's Ethernet), and between them one gateway
 * standing for the Internet's backbones, with lines out to a root name
 * server and to the server for CH.
 *
 * The root server is a real one of the day: C.NYSER.NET, 192.33.4.12, in
 * the root lists of July 1991 and of 1994 (the namedroppers root.cache of
 * 28 June 1991; NetBSD's root.cache of July 1994). Everything else named
 * here (the servers for CH. and CERN.CH., the site, and every other
 * address, from today's ranges for examples: RFC 5737) is the bench's own,
 * so that no real machine's number is borrowed; info.cern.ch is the name
 * the Web made famous.
 */
import type { CalendarDate } from '../../core/calendar';
import { ms, type Time } from '../../core/time';
import { ETHERNET_1980, Network, type EthernetPort, type EthernetSegment, type Link } from '../../systems/net';
import { ip, IpGateway, IpNode, type IpInterface } from '../../systems/net/tcpip';
import { RP06, type UnixMachineSpec } from '../../systems/unix';

export type H9Version = 'v1' | 'v2';

export interface Era {
  version: H9Version;
  label: string;
  calendar: CalendarDate;
  clockStart: number;
  /** HTTP as the server and browser spoke it. */
  http: '0.9' | '1.0';
  /** The pages carry pictures. */
  images: boolean;
}

export const ERAS: Record<H9Version, Era> = {
  // 6 August 1991: the Web announced to the world, on alt.hypertext
  v1: { version: 'v1', label: 'CERN’s first web, 1991: HTTP/0.9, text and links, a line-mode browser', calendar: { year: 1991, month: 8, day: 6 }, clockStart: 15, http: '0.9', images: false },
  // 30 April 1993: CERN puts the Web in the public domain, a week after NCSA Mosaic for X 1.0 (22 April)
  v2: { version: 'v2', label: 'Mosaic, 1993: HTTP/1.0, pictures in the page, a graphical browser', calendar: { year: 1993, month: 4, day: 30 }, clockStart: 15, http: '1.0', images: true },
};

/** The names and numbers. */
export const NAMES = {
  root: { name: 'C.NYSER.NET', addr: '192.33.4.12' },
  ch: { name: 'NS1.CH', addr: '198.51.100.53' },
  cernNs: { name: 'NS1.CERN.CH', addr: '203.0.113.53' },
  cernGw: { name: 'GW.CERN.CH', addr: '203.0.113.1' },
  server: { name: 'INFO.CERN.CH', host: 'info.cern.ch', addr: '203.0.113.80' },
  siteNs: { name: 'NS.SITE.EXAMPLE', addr: '192.0.2.53' },
  siteGw: { name: 'GW.SITE.EXAMPLE', addr: '192.0.2.1' },
  ws: { name: 'WS.SITE.EXAMPLE', host: 'ws', addr: '192.0.2.10' },
};

/** The black cube: a 25 MHz 68030 workstation (an estimate of its speed in PDP-11-sized instructions). */
export const CUBE: UnixMachineSpec = {
  name: 'a 68030 cube workstation',
  wordBits: 32,
  instrUs: 0.25,
  coreBytes: 8 * 1024 * 1024,
  kernelBytes: 1536 * 1024,
  memoryManagement: true,
  hz: 64,
  rootDisk: RP06,
  swapDisk: RP06,
  describe: 'a 25 MHz Motorola 68030, 8 Mbytes of memory, a hard disk; about 0.25 µs for a PDP-11-sized instruction (an estimate)',
};

/** Your friend's workstation: a RISC Unix workstation of the early 1990s (an estimate of its speed). */
export const WORKSTATION: UnixMachineSpec = {
  name: 'a Unix workstation',
  wordBits: 32,
  instrUs: 0.1,
  coreBytes: 16 * 1024 * 1024,
  kernelBytes: 2 * 1024 * 1024,
  memoryManagement: true,
  hz: 100,
  rootDisk: RP06,
  swapDisk: RP06,
  describe: 'a 20-odd-MIPS RISC workstation, 16 Mbytes of memory, a hard disk; about 0.1 µs for a PDP-11-sized instruction (an estimate)',
};

// ---- the name servers' files -----------------------------------------------------------------------------------------------------

/** The site's named.ca: the bench's hints name one root server of the day. */
export const NAMED_CA = `;
; Initial cache data for root domain servers (the bench lists one).
;
.			99999999	IN	NS	${NAMES.root.name}.
${NAMES.root.name}.		99999999	IN	A	${NAMES.root.addr}
`;

export const ROOT_ZONE = `; The root zone, as the root servers answer it: an excerpt.
.		IN	SOA	${NAMES.root.name}. HOSTMASTER.${NAMES.root.name}. (
				910801	; serial
				1800	; refresh
				300	; retry
				604800	; expire
				86400 )	; minimum
		IN	NS	${NAMES.root.name}.
${NAMES.root.name}.	IN	A	${NAMES.root.addr}
; Switzerland: handed to its own server, with its address (glue)
CH.		172800	IN	NS	${NAMES.ch.name}.
${NAMES.ch.name}.	172800	IN	A	${NAMES.ch.addr}
`;

export const CH_ZONE = `; CH.: Switzerland (the bench's own server and numbers)
@		IN	SOA	${NAMES.ch.name}. HOSTMASTER.${NAMES.ch.name}. (
				910715	; serial
				3600	; refresh
				600	; retry
				3600000	; expire
				86400 )	; minimum
		IN	NS	${NAMES.ch.name}.
NS1		IN	A	${NAMES.ch.addr}
; CERN, Geneva
CERN		IN	NS	${NAMES.cernNs.name}.
NS1.CERN	IN	A	${NAMES.cernNs.addr}
`;

export const CERN_ZONE = `; CERN.CH.: CERN's own names (the bench's numbers)
@		IN	SOA	${NAMES.cernNs.name}. HOSTMASTER.CERN.CH. (
				910802	; serial
				3600	; refresh
				600	; retry
				3600000	; expire
				86400 )	; minimum
		IN	NS	${NAMES.cernNs.name}.
NS1		IN	A	${NAMES.cernNs.addr}
GW		IN	A	${NAMES.cernGw.addr}
INFO		IN	A	${NAMES.server.addr}
`;

/** The workstation's /etc/resolv.conf. */
export const RESOLV_CONF = `domain SITE.EXAMPLE
nameserver ${NAMES.siteNs.addr}
`;

/** /etc/hosts on both machines: only themselves and their neighbours (the rest is the name servers' job). */
export const WS_HOSTS = `${NAMES.siteGw.addr}	gw
${NAMES.siteNs.addr}	ns
${NAMES.ws.addr}	ws
`;
export const SERVER_HOSTS = `${NAMES.cernGw.addr}	gw
${NAMES.cernNs.addr}	ns1
${NAMES.server.addr}	info
`;

// ---- the network ------------------------------------------------------------------------------------------------------------------

export interface World {
  net: Network;
  core: IpGateway;
  root: IpNode;
  ch: IpNode;
  site: { cable: EthernetSegment; gw: IpGateway; ns: IpNode; ws: IpNode; wsPort: EthernetPort; line: Link };
  cern: { cable: EthernetSegment; gw: IpGateway; ns: IpNode; server: IpNode; serverPort: EthernetPort; line: Link };
  /** Every node, for labels on the wire. */
  nodes: IpNode[];
}

/** Line speeds and one-way delays: assumed (a site's 56 kbit/s line; T1 backbones; an ocean to cross). */
export const LINES = {
  site: { bps: 56_000, delay: ms(15) },
  cern: { bps: 1_544_000, delay: ms(45) },
  root: { bps: 1_544_000, delay: ms(10) },
  ch: { bps: 56_000, delay: ms(40) },
};

function lineToCore(net: Network, core: IpGateway, node: IpNode, l: { bps: number; delay: Time }, routes: [string, string][], name: string): { line: Link; coreIface: IpInterface } {
  const line = net.link(core, node, { name, bitsPerSecond: l.bps, delay: l.delay });
  // the lines are unnumbered: each end is known by its other addresses
  const coreIface = core.addLine(line.a, { addr: '0.0.0.0', mask: '255.255.255.255', name: `line-${node.address}` });
  for (const [dst, mask] of routes) core.routes.push({ dst: (ip(dst) & ip(mask)) >>> 0, mask: ip(mask), gateway: null, iface: coreIface, source: 'static' });
  return { line, coreIface };
}

function hostOnLine(net: Network, core: IpGateway, id: string, name: string, addr: string, l: { bps: number; delay: Time }): IpNode {
  const node = new IpNode(net, id, name);
  const { line } = lineToCore(net, core, node, l, [[addr, '255.255.255.255']], `${name}’s line`);
  const iface = node.addLine(line.b, { addr, name: 'line0' });
  node.routes.push({ dst: 0, mask: 0, gateway: null, iface, source: 'default' });
  return node;
}

export function buildWorld(net: Network): World {
  const core = new IpGateway(net, 'CORE', 'the Internet’s backbones');
  const root = hostOnLine(net, core, 'ROOT', NAMES.root.name, NAMES.root.addr, LINES.root);
  const ch = hostOnLine(net, core, 'CH', NAMES.ch.name, NAMES.ch.addr, LINES.ch);

  const site = (() => {
    const cable = net.segment(ETHERNET_1980, { name: 'your friend’s site’s Ethernet', lengthM: 80 });
    const gw = new IpGateway(net, 'SITE-GW', NAMES.siteGw.name);
    const ns = new IpNode(net, 'SITE-NS', NAMES.siteNs.name);
    const ws = new IpNode(net, 'WS', NAMES.ws.name);
    const wsPort = cable.attach(ws, 10, { mac: '08-00-20-0A-11-0A' });
    const nsPort = cable.attach(ns, 40, { mac: '08-00-20-0A-11-35' });
    const gwPort = cable.attach(gw, 75, { mac: '08-00-20-0A-11-01' });
    ws.addEthernet(wsPort, { addr: NAMES.ws.addr, name: 'le0' });
    ns.addEthernet(nsPort, { addr: NAMES.siteNs.addr, name: 'le0' });
    gw.addEthernet(gwPort, { addr: NAMES.siteGw.addr, name: 'le0' });
    ws.addRoute('0.0.0.0', '0.0.0.0', NAMES.siteGw.addr);
    ns.addRoute('0.0.0.0', '0.0.0.0', NAMES.siteGw.addr);
    const { line } = lineToCore(net, core, gw, LINES.site, [['192.0.2.0', '255.255.255.0']], 'your friend’s site’s line');
    const gl = gw.addLine(line.b, { addr: '0.0.0.0', mask: '255.255.255.255', name: 'line0' });
    gw.routes.push({ dst: 0, mask: 0, gateway: null, iface: gl, source: 'default' });
    return { cable, gw, ns, ws, wsPort, line };
  })();

  const cern = (() => {
    const cable = net.segment(ETHERNET_1980, { name: 'CERN’s Ethernet', lengthM: 120 });
    const gw = new IpGateway(net, 'CERN-GW', NAMES.cernGw.name);
    const ns = new IpNode(net, 'CERN-NS', NAMES.cernNs.name);
    const server = new IpNode(net, 'INFO', NAMES.server.name);
    const serverPort = cable.attach(server, 20, { mac: '00-00-0F-01-20-50' });
    const nsPort = cable.attach(ns, 60, { mac: '08-00-2B-1C-0D-35' });
    const gwPort = cable.attach(gw, 110, { mac: '08-00-2B-1C-0D-01' });
    server.addEthernet(serverPort, { addr: NAMES.server.addr, name: 'en0' });
    ns.addEthernet(nsPort, { addr: NAMES.cernNs.addr, name: 'ln0' });
    gw.addEthernet(gwPort, { addr: NAMES.cernGw.addr, name: 'ln0' });
    server.addRoute('0.0.0.0', '0.0.0.0', NAMES.cernGw.addr);
    ns.addRoute('0.0.0.0', '0.0.0.0', NAMES.cernGw.addr);
    const { line } = lineToCore(net, core, gw, LINES.cern, [['203.0.113.0', '255.255.255.0']], 'CERN’s line');
    const gl = gw.addLine(line.b, { addr: '0.0.0.0', mask: '255.255.255.255', name: 'line0' });
    gw.routes.push({ dst: 0, mask: 0, gateway: null, iface: gl, source: 'default' });
    return { cable, gw, ns, server, serverPort, line };
  })();

  return { net, core, root, ch, site, cern, nodes: [core, root, ch, site.gw, site.ns, site.ws, cern.gw, cern.ns, cern.server] };
}
