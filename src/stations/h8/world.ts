/**
 * H8's internet on 1 September 1987: the four root servers of the day (real
 * names and addresses), the bench's own top-level domain EXAMPLE. and its
 * server, your friend's organization HOST.EXAMPLE (two buildings, one name
 * server, and the machine that will move), and your lab (a workstation and
 * the VAX whose named looks names up for the lab), all joined by lines to
 * one gateway standing for the ARPANET and the gateways beyond it.
 *
 * The roots (RSSAC023, "History of the Root Server System", ICANN 2016; the
 * 4.3BSD named.ca of 1986 and Berkeley's root.cache of 19 November 1987; the
 * NIC's host table of March 1985 for the machines): SRI-NIC.ARPA (SRI
 * International, a DEC-2060 running TOPS-20 and JEEVES), A.ISI.EDU and
 * C.ISI.EDU (USC's Information Sciences Institute, TOPS-20 and JEEVES) and
 * BRL-AOS.ARPA (the Army's Ballistic Research Laboratory, a VAX-11/780
 * running BIND). C.ISI.EDU was retired in October or November 1987 and four
 * more roots were added on 18 November.
 *
 * Everything named EXAMPLE is the bench's own, with addresses from the
 * blocks set aside for examples today (192.0.2, 198.51.100, 203.0.113: RFC
 * 5737), so that no real site's name or number is borrowed.
 */
import type { CalendarDate } from '../../core/calendar';
import { ms, type Time } from '../../core/time';
import { ETHERNET_1980, Network, type EthernetPort, type EthernetSegment, type Link } from '../../systems/net';
import { ip, IpGateway, IpNode, type IpInterface } from '../../systems/net/tcpip';

export const BENCH_DATE: CalendarDate = { year: 1987, month: 9, day: 1 };
/** The bench starts at 2 p.m. */
export const CLOCK_START = 14;

/** sendmail's queue run (4.3BSD's /etc/rc: `sendmail -bd -q30m`, "run the queue every half hour"). */
export const QUEUE_INTERVAL: Time = 30 * 60e6;

export interface Machine {
  id: string;
  /** Its name in the DNS. */
  name: string;
  /** Its address(es); the first is the one the bench uses. */
  addrs: string[];
  /** Where it stood, what it was, what it ran. */
  place: string;
  cpu: string;
  os: string;
  software: string;
  /** One-way delay of the line to the core: the crossing of the ARPANET (assumed). */
  delay: Time;
}

/** The root servers on 1 September 1987. */
export const ROOTS: Machine[] = [
  { id: 'sri-nic', name: 'SRI-NIC.ARPA', addrs: ['10.0.0.51', '26.0.0.73'], place: 'SRI International, Menlo Park, California', cpu: 'DEC-2060', os: 'TOPS-20', software: 'JEEVES', delay: ms(70) },
  { id: 'a-isi', name: 'A.ISI.EDU', addrs: ['26.3.0.103'], place: 'USC Information Sciences Institute, Marina del Rey, California', cpu: 'DEC-1090T', os: 'TOPS-20', software: 'JEEVES', delay: ms(80) },
  { id: 'c-isi', name: 'C.ISI.EDU', addrs: ['10.0.0.52'], place: 'USC Information Sciences Institute, Marina del Rey, California', cpu: 'DEC-2060', os: 'TOPS-20', software: 'JEEVES', delay: ms(80) },
  { id: 'brl-aos', name: 'BRL-AOS.ARPA', addrs: ['128.20.1.2', '192.5.25.82'], place: 'Ballistic Research Laboratory, Aberdeen Proving Ground, Maryland', cpu: 'VAX-11/780', os: 'UNIX', software: 'BIND', delay: ms(90) },
];

export const TLD: Machine = { id: 'nic-example', name: 'NS.NIC.EXAMPLE', addrs: ['198.51.100.53'], place: 'the EXAMPLE. registry (the bench’s own)', cpu: 'VAX-11/750', os: 'UNIX (4.3BSD)', software: 'BIND', delay: ms(60) };

/** Your friend's organization: one class C network cut into two subnets (RFC 950, 1985), one for each building. */
export const ORG = {
  gw: { name: 'GW.HOST.EXAMPLE', old: '203.0.113.1', new: '203.0.113.129' },
  ns: { name: 'NS.HOST.EXAMPLE', addr: '203.0.113.53' },
  host: { name: 'HOST.EXAMPLE', old: '203.0.113.10', new: '203.0.113.140', cpu: 'VAX-11/750', os: 'UNIX (4.3BSD)' },
  mask: '255.255.255.128',
  delay: ms(60),
};

/** Your lab: one class C network on one Ethernet. */
export const LAB = {
  gw: { name: 'GW.LAB.EXAMPLE', addr: '192.0.2.1' },
  vax: { name: 'VAX.LAB.EXAMPLE', addr: '192.0.2.2', cpu: 'VAX-11/785', os: 'UNIX (4.3BSD)' },
  ws: { name: 'WS.LAB.EXAMPLE', addr: '192.0.2.5', cpu: 'MicroVAX II', os: 'UNIX (4.3BSD)' },
  delay: ms(50),
};

export const YOU = 'you@LAB.EXAMPLE';
export const FRIEND = 'friend@HOST.EXAMPLE';

// ---- the files -------------------------------------------------------------------------------------------------------------------

/** The root zone as the root servers answered it: the bench's excerpt. SOA values as in RFC 1034's example root zone (§6.1). */
export const ROOT_ZONE = `; The root zone, as the four root servers answer it: an excerpt.
; SOA values as in RFC 1034's example root zone (section 6.1).
.		IN	SOA	SRI-NIC.ARPA. HOSTMASTER.SRI-NIC.ARPA. (
				870828	; serial
				1800	; refresh every 30 min
				300	; retry every 5 min
				604800	; expire after a week
				86400 )	; minimum of a day
		IN	NS	SRI-NIC.ARPA.
		IN	NS	A.ISI.EDU.
		IN	NS	C.ISI.EDU.
		IN	NS	BRL-AOS.ARPA.
SRI-NIC.ARPA.	IN	A	10.0.0.51
		IN	A	26.0.0.73
A.ISI.EDU.	IN	A	26.3.0.103
C.ISI.EDU.	IN	A	10.0.0.52
BRL-AOS.ARPA.	IN	A	128.20.1.2
		IN	A	192.5.25.82
; EXAMPLE. is handed to its own server: its NS record, and its
; address ("glue"), since the server's name is inside EXAMPLE. itself
EXAMPLE.	86400	IN	NS	NS.NIC.EXAMPLE.
NS.NIC.EXAMPLE.	86400	IN	A	198.51.100.53
`;

/** EXAMPLE., on NS.NIC.EXAMPLE. SOA values as RFC 1033 (November 1987) recommends. */
export const EXAMPLE_ZONE = `; EXAMPLE.: the bench's top-level domain, kept by NS.NIC.EXAMPLE.
; SOA values as RFC 1033 recommends (refresh an hour, retry ten
; minutes, expire about 42 days, minimum a day).
@		IN	SOA	NS.NIC.EXAMPLE. HOSTMASTER.NIC.EXAMPLE. (
				870820	; serial
				3600	; refresh
				600	; retry
				3600000	; expire
				86400 )	; minimum
		IN	NS	NS.NIC.EXAMPLE.
NS.NIC		IN	A	198.51.100.53
; your lab
LAB		IN	NS	VAX.LAB.EXAMPLE.
VAX.LAB		IN	A	192.0.2.2
; your friend's organization
HOST		IN	NS	NS.HOST.EXAMPLE.
NS.HOST		IN	A	203.0.113.53
`;

/** HOST.EXAMPLE, on NS.HOST.EXAMPLE. SOA values as in the BIND Operations Guide's example (4.3BSD, 1986). */
export function hostZone(addr: string, serial: number): string {
  return `; HOST.EXAMPLE: your friend's organization, kept by NS.HOST.EXAMPLE.
; SOA values as in the example of the BIND Operations Guide (4.3BSD).
@		IN	SOA	NS.HOST.EXAMPLE. HOSTMASTER.HOST.EXAMPLE. (
				${serial}	; Serial
				3600	; Refresh
				300	; Retry
				3600000	; Expire
				3600 )	; Minimum
		IN	NS	NS.HOST.EXAMPLE.
		IN	A	${addr}
		IN	HINFO	VAX-11/750 UNIX
NS		IN	A	203.0.113.53
GW		IN	A	203.0.113.1
		IN	A	203.0.113.129
`;
}
export const HOST_ZONE_SERIAL = 870815;

/** LAB.EXAMPLE, on the lab's VAX. */
export const LAB_ZONE = `; LAB.EXAMPLE: your lab, kept by the lab's VAX.
@		IN	SOA	VAX.LAB.EXAMPLE. HOSTMASTER.VAX.LAB.EXAMPLE. (
				870810	; Serial
				3600	; Refresh
				300	; Retry
				3600000	; Expire
				3600 )	; Minimum
		IN	NS	VAX.LAB.EXAMPLE.
VAX		IN	A	192.0.2.2
		IN	HINFO	VAX-11/785 UNIX
WS		IN	A	192.0.2.5
		IN	HINFO	MICROVAX-II UNIX
GW		IN	A	192.0.2.1
`;

/** The lab's root hints, in the form of 4.3BSD's named.ca: the four roots of 1987, with the addresses Berkeley's file gave. */
export const NAMED_CA = `;
; Initial cache data for root domain servers.
;
.		99999999	IN	NS	SRI-NIC.ARPA.
		99999999	IN	NS	A.ISI.EDU.
		99999999	IN	NS	C.ISI.EDU.
		99999999	IN	NS	BRL-AOS.ARPA.
;
;  Prep the cache (hotwire the addresses).
;
SRI-NIC.ARPA.	99999999	IN	A	10.0.0.51
SRI-NIC.ARPA.	99999999	IN	A	26.0.0.73
A.ISI.EDU.	99999999	IN	A	26.3.0.103
C.ISI.EDU.	99999999	IN	A	10.0.0.52
BRL-AOS.ARPA.	99999999	IN	A	128.20.1.2
BRL-AOS.ARPA.	99999999	IN	A	192.5.25.82
`;

/** The lab's named.boot (4.3BSD's form). */
export const NAMED_BOOT = `; named.boot: the lab's name server
directory	/usr/local/domain
primary		LAB.EXAMPLE		named.hosts
cache		.			named.ca
`;

/** Your workstation's /etc/resolv.conf. */
export const RESOLV_CONF = `domain LAB.EXAMPLE
nameserver 192.0.2.2
`;

/** The bench's copy of HOSTS.TXT: RFC 952's own examples, then the bench's machines (HOST.EXAMPLE as the NIC last listed it). */
export const HOSTS_TXT = `; DoD Internet Host Table: the bench's copy (an excerpt)
;  20-Aug-87
;
; The format of this file is documented in RFC 952, "DoD Internet
; Host Table Specification". Changes to HOSTMASTER@SRI-NIC.ARPA.
; Fetched by FTP from SRI-NIC.ARPA. The first entries are RFC 952's
; own examples; the rest are the bench's machines.
;
NET : 10.0.0.0 : ARPANET :
HOST : 26.0.0.73, 10.0.0.51 : SRI-NIC.ARPA,SRI-NIC,NIC : DEC-2060 :
       TOPS20 :TCP/TELNET,TCP/SMTP,TCP/TIME,TCP/FTP,TCP/ECHO,ICMP :
HOST : 10.2.0.11 : SU-TAC.ARPA,SU-TAC : C/30 : TAC : TCP :
HOST : 192.0.2.2 : VAX.LAB.EXAMPLE : VAX-11/785 : UNIX : TCP/TELNET,TCP/FTP,TCP/SMTP :
HOST : 192.0.2.5 : WS.LAB.EXAMPLE : MICROVAX-II : UNIX : TCP/TELNET,TCP/FTP,TCP/SMTP :
HOST : 203.0.113.10 : HOST.EXAMPLE : VAX-11/750 : UNIX : TCP/TELNET,TCP/FTP,TCP/SMTP :
`;

// ---- the network -----------------------------------------------------------------------------------------------------------------

export interface World {
  net: Network;
  /** The gateway standing for the ARPANET and the gateways beyond it. */
  core: IpGateway;
  roots: { m: Machine; node: IpNode; line: Link }[];
  tld: { m: Machine; node: IpNode; line: Link };
  lab: { cable: EthernetSegment; gw: IpGateway; vax: IpNode; ws: IpNode; line: Link; portWs: EthernetPort; portVax: EthernetPort; portGw: EthernetPort };
  org: {
    oldCable: EthernetSegment;
    newCable: EthernetSegment;
    gw: IpGateway;
    ns: IpNode;
    host: IpNode;
    line: Link;
    /** HOST.EXAMPLE's transceivers: in the old building, and the one it will be plugged into in the new. */
    hostOld: EthernetPort;
    hostNew: EthernetPort;
  };
  /** Every node, for labelling datagrams. */
  nodes: IpNode[];
}

const LINE_BPS = 56_000;

/** A line from the core to a node; the core routes `routes` (address/mask pairs) down it. */
function toCore(net: Network, core: IpGateway, node: IpNode, delay: Time, routes: [string, string][], name: string): { line: Link; iface: IpInterface; coreIface: IpInterface } {
  const line = net.link(core, node, { name, bitsPerSecond: LINE_BPS, delay });
  // point-to-point lines are unnumbered on the bench: each end is known by its own other addresses
  const coreIface = core.addLine(line.a, { addr: '0.0.0.0', mask: '255.255.255.255', name: `line-${node.address}` });
  for (const [dst, mask] of routes) core.routes.push({ dst: (ip(dst) & ip(mask)) >>> 0, mask: ip(mask), gateway: null, iface: coreIface, source: 'static' });
  return { line, iface: coreIface, coreIface };
}

export function buildWorld(net: Network): World {
  const core = new IpGateway(net, 'CORE', 'the ARPANET and its gateways');
  const nodes: IpNode[] = [core];

  // the root servers and EXAMPLE.'s server: each on a line of its own
  const lineHost = (m: Machine) => {
    const node = new IpNode(net, m.name, m.name);
    const { line } = toCore(net, core, node, m.delay, m.addrs.map((a) => [a, '255.255.255.255']), `${m.name}’s line`);
    for (const a of m.addrs) node.addLine(line.b, { addr: a, name: 'line0' });
    node.routes.push({ dst: 0, mask: 0, gateway: null, iface: node.interfaces[0], source: 'default' });
    nodes.push(node);
    return { m, node, line };
  };
  const roots = ROOTS.map(lineHost);
  const tld = lineHost(TLD);

  // your lab: one Ethernet, a gateway to the core
  const labCable = net.segment(ETHERNET_1980, { name: 'the lab’s Ethernet', lengthM: 120 });
  const labGw = new IpGateway(net, 'GW.LAB', LAB.gw.name);
  const vax = new IpNode(net, 'VAX.LAB', LAB.vax.name);
  const ws = new IpNode(net, 'WS.LAB', LAB.ws.name);
  const portWs = labCable.attach(ws, 12, { mac: '08-00-2B-04-17-05' });
  const portVax = labCable.attach(vax, 60, { mac: '08-00-2B-04-17-02' });
  const portGw = labCable.attach(labGw, 110, { mac: '08-00-2B-04-17-01' });
  ws.addEthernet(portWs, { addr: LAB.ws.addr, name: 'ether0' });
  vax.addEthernet(portVax, { addr: LAB.vax.addr, name: 'ether0' });
  labGw.addEthernet(portGw, { addr: LAB.gw.addr, name: 'ether0' });
  ws.addRoute('0.0.0.0', '0.0.0.0', LAB.gw.addr);
  vax.addRoute('0.0.0.0', '0.0.0.0', LAB.gw.addr);
  const labLine = toCore(net, core, labGw, LAB.delay, [['192.0.2.0', '255.255.255.0']], 'the lab’s line');
  const labGwLine = labGw.addLine(labLine.line.b, { addr: '0.0.0.0', mask: '255.255.255.255', name: 'line0' });
  labGw.routes.push({ dst: 0, mask: 0, gateway: null, iface: labGwLine, source: 'default' });
  nodes.push(labGw, vax, ws);

  // your friend's organization: two buildings, two Ethernets, one gateway
  const oldCable = net.segment(ETHERNET_1980, { name: 'the old building’s Ethernet', lengthM: 150 });
  const newCable = net.segment(ETHERNET_1980, { name: 'the new building’s Ethernet', lengthM: 150 });
  const orgGw = new IpGateway(net, 'GW.HOST', ORG.gw.name);
  const ns = new IpNode(net, 'NS.HOST', ORG.ns.name);
  const host = new IpNode(net, 'HOST', ORG.host.name);
  const gwOld = oldCable.attach(orgGw, 5, { mac: '08-00-2B-07-33-01' });
  const gwNew = newCable.attach(orgGw, 5, { mac: '08-00-2B-07-33-81' });
  const nsPort = oldCable.attach(ns, 60, { mac: '08-00-2B-07-33-35' });
  const hostOld = oldCable.attach(host, 120, { mac: '08-00-2B-07-33-0A' });
  const hostNew = newCable.attach(host, 120, { mac: '08-00-2B-07-33-8C' });
  orgGw.addEthernet(gwOld, { addr: ORG.gw.old, mask: ORG.mask, name: 'ether0' });
  orgGw.addEthernet(gwNew, { addr: ORG.gw.new, mask: ORG.mask, name: 'ether1' });
  ns.addEthernet(nsPort, { addr: ORG.ns.addr, mask: ORG.mask, name: 'ether0' });
  host.addEthernet(hostOld, { addr: ORG.host.old, mask: ORG.mask, name: 'ether0' });
  ns.addRoute('0.0.0.0', '0.0.0.0', ORG.gw.old);
  host.addRoute('0.0.0.0', '0.0.0.0', ORG.gw.old);
  const orgLine = toCore(net, core, orgGw, ORG.delay, [['203.0.113.0', '255.255.255.0']], 'the line to HOST.EXAMPLE’s organization');
  const orgGwLine = orgGw.addLine(orgLine.line.b, { addr: '0.0.0.0', mask: '255.255.255.255', name: 'line0' });
  orgGw.routes.push({ dst: 0, mask: 0, gateway: null, iface: orgGwLine, source: 'default' });
  nodes.push(orgGw, ns, host);

  return {
    net,
    core,
    roots,
    tld,
    lab: { cable: labCable, gw: labGw, vax, ws, line: labLine.line, portWs, portVax, portGw },
    org: { oldCable, newCable, gw: orgGw, ns, host, line: orgLine.line, hostOld, hostNew },
    nodes,
  };
}

/**
 * HOST.EXAMPLE moves to the new building: unplugged from the old Ethernet,
 * plugged into the new one with its new address (the gateway on the new
 * subnet becomes its way out). The same machine, the same name.
 */
export function rehome(w: World, addr: string): void {
  const host = w.org.host;
  for (const i of host.interfaces) i.arp?.dispose();
  host.interfaces.length = 0;
  host.routes.length = 0;
  host.addEthernet(w.org.hostNew, { addr, mask: ORG.mask, name: 'ether0' });
  host.addRoute('0.0.0.0', '0.0.0.0', ORG.gw.new);
}
