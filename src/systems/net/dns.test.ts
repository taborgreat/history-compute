/**
 * DNS on the network system (built at H8), headless:
 *  - messages are RFC 1035's bytes: the header, labels, compression pointers, TC past 512 bytes
 *  - master files read as RFC 1035 §5 says (RFC 1034's own example root zone)
 *  - a server answers from its zones: an answer (AA), a referral with glue, no such name
 *  - a resolver walks root → top level → organization, caches with TTLs counting down, and
 *    a second lookup comes from the cache; after the TTL it asks the organization's server again
 *  - the 4.3BSD stub: RD set, one question to the site's server, 4 s doubling, 4 rounds; /etc/hosts only when refused
 *  - HOSTS.TXT read as RFC 952 writes it
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import {
  authoritativeAnswer,
  CLASS,
  decodeDns,
  dnsQuery,
  dnsResponse,
  encodeDns,
  etcHostsText,
  hostsTxtLine,
  NameServer,
  parseHints,
  parseHostsTxt,
  parseMasterFile,
  parseResolvConf,
  RCODE,
  Resolver,
  rrA,
  StubResolver,
  traceDns,
  TYPE,
  type DnsMessage,
  type ResolveResult,
} from './dns';
import { ip, ipText, IpGateway, IpNode } from './ip';
import { Network } from './network';
import { Udp } from './udp';
import { WireRecorder } from '../../core/wire';

// ---- a small internet: a core gateway and a line to each site ----------------------------------------------------------------

function internet(seed = 1) {
  const sim = new Sim({ seed });
  const net = new Network(sim);
  const core = new IpGateway(net, 'CORE', 'the core');
  let n = 0;
  const site = (name: string, addr: string, delay = ms(30)) => {
    n++;
    const host = new IpNode(net, name, name);
    const line = net.link(core, host, { bitsPerSecond: 56_000, delay });
    const iface = core.addLine(line.a, { addr: `10.255.${n}.1`, mask: '255.255.255.255' });
    core.routes.push({ dst: ip(addr), mask: 0xffffffff, gateway: null, iface, source: 'static' });
    host.addLine(line.b, { addr, mask: '255.255.255.255' });
    host.addRoute('0.0.0.0', '0.0.0.0', null);
    return { host, udp: new Udp(host), line };
  };
  return { sim, net, core, site };
}

const ROOT_ZONE = `
.	IN	SOA	ROOT.TEST. HOSTMASTER.ROOT.TEST. ( 870901 1800 300 604800 86400 )
	IN	NS	ROOT.TEST.
ROOT.TEST.	IN	A	10.0.0.1
EXAMPLE.	86400	IN	NS	NS.NIC.EXAMPLE.
NS.NIC.EXAMPLE.	86400	IN	A	198.51.100.53
`;
const EXAMPLE_ZONE = `
@	IN	SOA	NS.NIC.EXAMPLE. HOSTMASTER.NIC.EXAMPLE. ( 870801 3600 600 3600000 86400 )
	IN	NS	NS.NIC.EXAMPLE.
NS.NIC	IN	A	198.51.100.53
HOST	86400	IN	NS	NS.HOST.EXAMPLE.
NS.HOST	86400	IN	A	203.0.113.53
`;
const HOST_ZONE = `
; your friend's organization
@	IN	SOA	NS.HOST.EXAMPLE. HOSTMASTER.HOST.EXAMPLE. (
			870815	; Serial
			3600	; Refresh
			300	; Retry
			3600000	; Expire
			3600 )	; Minimum
	IN	NS	NS.HOST.EXAMPLE.
	IN	A	203.0.113.10
NS	IN	A	203.0.113.53
WWW	IN	CNAME	HOST.EXAMPLE.
`;
const HINTS = `
.	99999999	IN	NS	ROOT.TEST.
ROOT.TEST.	99999999	IN	A	10.0.0.1
`;

function dnsWorld(seed = 1) {
  const w = internet(seed);
  const root = w.site('ROOT', '10.0.0.1');
  const tld = w.site('NIC', '198.51.100.53');
  const org = w.site('ORG', '203.0.113.53');
  const named = w.site('NAMED', '192.0.2.2');
  const ws = w.site('WS', '192.0.2.5');
  const z = (text: string, origin: string) => {
    const { zone, errors } = parseMasterFile(text, origin);
    expect(errors).toEqual([]);
    return zone;
  };
  const hints = parseHints(HINTS);
  const rootNs = new NameServer(root.udp, { name: 'ROOT.TEST', zones: [z(ROOT_ZONE, '')] });
  const tldNs = new NameServer(tld.udp, { name: 'NS.NIC.EXAMPLE', zones: [z(EXAMPLE_ZONE, 'EXAMPLE')] });
  const orgNs = new NameServer(org.udp, { name: 'NS.HOST.EXAMPLE', zones: [z(HOST_ZONE, 'HOST.EXAMPLE')] });
  const site = new NameServer(named.udp, { name: 'VAX.LAB.EXAMPLE', recursive: true, hints });
  const stub = new StubResolver(ws.udp, 'domain LAB.EXAMPLE\nnameserver 192.0.2.2\n');
  return { ...w, root, tld, org, named, ws, rootNs, tldNs, orgNs, site, stub, hints, z };
}

// ---- the message, byte for byte -----------------------------------------------------------------------------------------------

describe('DNS messages, byte for byte (RFC 1035 §4)', () => {
  it('a query is a 12-byte header, the name as labels, QTYPE and QCLASS', () => {
    const q = dnsQuery(0x1234, 'HOST.EXAMPLE', TYPE.A, { rd: true });
    const b = encodeDns(q);
    // prettier-ignore
    expect(Array.from(b)).toEqual([
      0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, // ID, RD, QDCOUNT 1
      4, 72, 79, 83, 84, 7, 69, 88, 65, 77, 80, 76, 69, 0, // 4 HOST 7 EXAMPLE 0
      0x00, 0x01, 0x00, 0x01, // A, IN
    ]);
    const back = decodeDns(b);
    expect(back.rd).toBe(true);
    expect(back.qr).toBe(false);
    expect(back.questions).toEqual([{ name: 'HOST', type: TYPE.A, class: CLASS.IN }].map((x) => ({ ...x, name: 'HOST.EXAMPLE' })));
  });

  it('an answer points back at the question’s name instead of writing it again (compression)', () => {
    const q = dnsQuery(7, 'HOST.EXAMPLE', TYPE.A);
    const r = dnsResponse(q, { aa: true });
    r.answers.push(rrA('HOST.EXAMPLE', ip('203.0.113.10'), 3600));
    const b = encodeDns(r);
    // the answer's NAME is a pointer to offset 12: 0xC0 0x0C
    expect(b[30]).toBe(0xc0);
    expect(b[31]).toBe(0x0c);
    expect(b.length).toBe(30 + 2 + 10 + 4);
    expect(encodeDns(r, { compress: false }).length).toBe(30 + 14 + 10 + 4);
    const back = decodeDns(b);
    expect(back.aa).toBe(true);
    expect(back.answers[0].ttl).toBe(3600);
    expect(ipText(back.answers[0].data.kind === 'A' ? back.answers[0].data.address : 0)).toBe('203.0.113.10');
  });

  it('every record type the bench writes goes to bytes and back', () => {
    const { zone } = parseMasterFile(
      `@ IN SOA NS.HOST.EXAMPLE. HOSTMASTER.HOST.EXAMPLE. ( 1 3600 300 3600000 3600 )
  IN NS NS
  IN MX 10 HOST.EXAMPLE.
  IN HINFO VAX-11/750 UNIX
  IN TXT "a test" "of two"
NS IN A 203.0.113.53
WWW IN CNAME @`,
      'HOST.EXAMPLE',
    );
    const r = dnsResponse(dnsQuery(9, 'HOST.EXAMPLE', TYPE.ANY));
    r.answers = zone.all();
    const back = decodeDns(encodeDns(r));
    expect(back.answers.map((x) => x.data)).toEqual(r.answers.map((x) => x.data));
    expect(back.answers.map((x) => x.name.toUpperCase())).toEqual(r.answers.map((x) => x.name.toUpperCase()));
  });

  it('a pointer that doesn’t point back is refused, and a message past 512 bytes is cut short with TC', () => {
    const bad = Uint8Array.from([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0xc0, 12, 0, 1, 0, 1]);
    expect(() => decodeDns(bad)).toThrow(/point back/);
    const r = dnsResponse(dnsQuery(1, 'HOST.EXAMPLE', TYPE.A));
    for (let i = 0; i < 60; i++) r.answers.push(rrA('HOST.EXAMPLE', i, 60));
    const b = encodeDns(r, { limit: 512 });
    expect(b.length).toBeLessThanOrEqual(512);
    const back = decodeDns(b);
    expect(back.tc).toBe(true);
    expect(back.answers.length).toBeLessThan(60);
  });
});

// ---- zones -------------------------------------------------------------------------------------------------------------------------

describe('zones and master files (RFC 1035 §5)', () => {
  it('reads RFC 1034’s example root zone as printed (§6.1)', () => {
    const text = `
.       IN      SOA     SRI-NIC.ARPA. HOSTMASTER.SRI-NIC.ARPA. (
                        870611          ;serial
                        1800            ;refresh every 30 min
                        300             ;retry every 5 min
                        604800          ;expire after a week
                        86400)          ;minimum of a day
                NS      A.ISI.EDU.
                NS      C.ISI.EDU.
                NS      SRI-NIC.ARPA.

MIL.    86400   NS      SRI-NIC.ARPA.
        86400   NS      A.ISI.EDU.

EDU.    86400   NS      SRI-NIC.ARPA.
        86400   NS      C.ISI.EDU.

SRI-NIC.ARPA.   A       26.0.0.73
                A       10.0.0.51
                MX      0 SRI-NIC.ARPA.
                HINFO   DEC-2060 TOPS20

A.ISI.EDU. 86400 A       26.3.0.103
C.ISI.EDU. 86400 A       10.0.0.52
`;
    const { zone, errors } = parseMasterFile(text, '');
    expect(errors).toEqual([]);
    expect(zone.serial).toBe(870611);
    expect(zone.minimum).toBe(86400);
    expect(zone.find('', TYPE.NS).length).toBe(3);
    expect(zone.find('EDU', TYPE.NS).map((r) => (r.data.kind === 'name' ? r.data.name : ''))).toEqual(['SRI-NIC.ARPA', 'C.ISI.EDU']);
    // no TTL written: the last one stated (the delegations' 86400) carries on, as RFC 1035 §5.1 says
    expect(zone.find('SRI-NIC.ARPA', TYPE.A).map((r) => r.ttl)).toEqual([86400, 86400]);
    // EDU is handed on: a question about an EDU name gets a referral, with the addresses it has (glue)
    const r = authoritativeAnswer([zone], dnsQuery(1, 'XX.LCS.MIT.EDU', TYPE.A))!;
    expect(r.aa).toBe(false);
    expect(r.answers).toEqual([]);
    expect(r.authority.map((x) => `${x.name} NS`)).toEqual(['EDU NS', 'EDU NS']);
    expect(r.additional.map((x) => ipText(x.data.kind === 'A' ? x.data.address : 0)).sort()).toEqual(['10.0.0.51', '10.0.0.52', '26.0.0.73']);
  });

  it('answers with authority, refers below a cut, follows a CNAME, and says "no such name"', () => {
    const { zone: ex } = parseMasterFile(EXAMPLE_ZONE, 'EXAMPLE');
    const { zone: host } = parseMasterFile(HOST_ZONE, 'HOST.EXAMPLE');
    const ref = authoritativeAnswer([ex], dnsQuery(1, 'HOST.EXAMPLE', TYPE.A))!;
    expect(ref.aa).toBe(false);
    expect(ref.authority[0].name).toBe('HOST.EXAMPLE');
    expect(ref.additional.map((x) => x.name)).toEqual(['NS.HOST.EXAMPLE']);
    const ans = authoritativeAnswer([host], dnsQuery(2, 'HOST.EXAMPLE', TYPE.A))!;
    expect(ans.aa).toBe(true);
    expect(ans.answers.map((x) => [x.name, x.ttl])).toEqual([['HOST.EXAMPLE', 3600]]);
    const alias = authoritativeAnswer([host], dnsQuery(3, 'www.host.example', TYPE.A))!;
    expect(alias.answers.map((x) => x.type)).toEqual([TYPE.CNAME, TYPE.A]);
    const none = authoritativeAnswer([host], dnsQuery(4, 'NOPE.HOST.EXAMPLE', TYPE.A))!;
    expect(none.rcode).toBe(RCODE.NXDOMAIN);
    expect(none.aa).toBe(true);
    expect(none.authority[0].type).toBe(TYPE.SOA);
    const empty = authoritativeAnswer([host], dnsQuery(5, 'NS.HOST.EXAMPLE', TYPE.MX))!;
    expect(empty.rcode).toBe(RCODE.NOERROR);
    expect(empty.answers).toEqual([]);
    expect(authoritativeAnswer([host], dnsQuery(6, 'MIT.EDU', TYPE.A))).toBeNull();
  });

  it('collects what it can’t read, line by line', () => {
    const { errors } = parseMasterFile('@ IN SOA A. B. ( 1 2 3 4 5 )\nHOST IN A 999.1.1.1\nX IN BOGUS 1\n$INCLUDE other\n', 'EXAMPLE');
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4]);
  });
});

// ---- the walk, the cache, the stub ------------------------------------------------------------------------------------------------

function lookup(w: ReturnType<typeof dnsWorld>, name: string): { done: () => boolean; result: () => { reply: DnsMessage | null; why?: string } | null } {
  let out: { reply: DnsMessage | null; why?: string } | null = null;
  w.stub.query(name, TYPE.A, (reply, why) => (out = { reply, why }));
  return { done: () => out !== null, result: () => out };
}

describe('a lookup walks the tree (RFC 1034 §5.3.3)', () => {
  it('root → top level → organization, then the answer goes back to the stub that asked with RD', () => {
    const w = dnsWorld();
    const seq = new WireRecorder(w.sim).sequence({ id: 'dns', label: 'DNS', lanes: ['ws', 'named', 'root', 'tld', 'org'] });
    const lanes: Record<string, string> = { '192.0.2.5': 'ws', '192.0.2.2': 'named', '10.0.0.1': 'root', '198.51.100.53': 'tld', '203.0.113.53': 'org' };
    traceDns([w.ws.udp, w.named.udp, w.root.udp, w.tld.udp, w.org.udp], seq, { lane: (a) => lanes[ipText(a)] ?? null });
    let walk: ResolveResult | null = null;
    w.site.resolver!.events.on((e) => {
      if (e.what === 'done') walk = e.result;
    });
    const l = lookup(w, 'host.example');
    w.sim.runUntilTrue(l.done, { maxTime: sec(30) });
    const reply = l.result()!.reply!;
    expect(reply.rd).toBe(true);
    expect(reply.ra).toBe(true);
    expect(reply.aa).toBe(false); // the site's server isn't the authority: it found it
    expect(reply.answers.map((r) => ipText(r.data.kind === 'A' ? r.data.address : 0))).toEqual(['203.0.113.10']);
    const steps = walk!.steps;
    expect(steps.map((s) => [s.server, s.outcome, s.next ?? ''])).toEqual([
      ['ROOT.TEST', 'referral', 'EXAMPLE'],
      ['NS.NIC.EXAMPLE', 'referral', 'HOST.EXAMPLE'],
      ['NS.HOST.EXAMPLE', 'answer', ''],
    ]);
    // the resolver's own questions don't ask for recursion
    expect(steps.every((s) => s.reply && !s.reply.rd)).toBe(true);
    // the wire: the stub's question, three questions down the tree and their answers, the reply
    expect(seq.msgs.map((m) => `${m.from}>${m.to}`)).toEqual(['ws>named', 'named>root', 'root>named', 'named>tld', 'tld>named', 'named>org', 'org>named', 'named>ws']);
    expect(seq.msgs[0].label).toBe('host.example A? RD');
    expect(seq.msgs[2].label).toBe('go to EXAMPLE.: NS.NIC.EXAMPLE (198.51.100.53)');
  });

  it('a second lookup comes from the cache, with the TTL counted down; after it runs out, the walk starts below the root', () => {
    const w = dnsWorld();
    const r = w.site.resolver!;
    let l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: sec(30) });
    const asked = r.counts.questions;
    expect(asked).toBe(3);
    w.sim.runFor(sec(1800));
    let last: ResolveResult | null = null;
    r.events.on((e) => {
      if (e.what === 'done') last = e.result;
    });
    l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: w.sim.now + sec(30) });
    expect(r.counts.questions).toBe(asked); // no one asked
    expect(last!.fromCache).toBe(true);
    const ttl = l.result()!.reply!.answers[0].ttl;
    expect(ttl).toBeGreaterThan(1790);
    expect(ttl).toBeLessThanOrEqual(1800);
    // an hour after it was heard, the address is gone, and so are the organization's own NS records, which came
    // with the answer (its SOA minimum: an hour) in place of the referral's (a day); EXAMPLE.'s (a day) are still there
    w.sim.runFor(sec(1801));
    expect(r.cache.get('HOST.EXAMPLE', TYPE.A)).toEqual([]);
    expect(r.cache.get('HOST.EXAMPLE', TYPE.NS)).toEqual([]);
    expect(r.cache.get('EXAMPLE', TYPE.NS).length).toBe(1);
    l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: w.sim.now + sec(30) });
    expect(last!.fromCache).toBe(false);
    expect(last!.steps.map((s) => s.server)).toEqual(['NS.NIC.EXAMPLE', 'NS.HOST.EXAMPLE']);
  });

  it('a moved host: only its own server changes; a cache with nothing follows it at once, one with the old answer after the TTL', () => {
    const w = dnsWorld();
    let l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: sec(30) });
    const rootBefore = w.rootNs.zones[0].text();
    const tldBefore = w.tldNs.zones[0].text();
    // the organization edits its zone file and reloads it
    const edited = HOST_ZONE.replace('870815', '870816').replace('IN\tA\t203.0.113.10', 'IN\tA\t203.0.113.140');
    w.orgNs.load(w.z(edited, 'HOST.EXAMPLE'));
    expect(w.rootNs.zones[0].text()).toBe(rootBefore);
    expect(w.tldNs.zones[0].text()).toBe(tldBefore);
    // the site's cache still has the old address
    l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: w.sim.now + sec(30) });
    expect(ipText(l.result()!.reply!.answers[0].data.kind === 'A' ? (l.result()!.reply!.answers[0].data as { address: number }).address : 0)).toBe('203.0.113.10');
    // a resolver that has nothing cached walks the tree and finds the new one now
    const fresh = new Resolver(w.ws.udp, { hints: w.hints });
    let got: ResolveResult | null = null;
    fresh.resolve('HOST.EXAMPLE', TYPE.A, (r) => (got = r));
    w.sim.runUntilTrue(() => got !== null, { maxTime: w.sim.now + sec(30) });
    expect(got!.addresses.map(ipText)).toEqual(['203.0.113.140']);
    // and the site's server follows once its hour is up
    w.sim.runFor(sec(3600));
    l = lookup(w, 'HOST.EXAMPLE');
    w.sim.runUntilTrue(l.done, { maxTime: w.sim.now + sec(30) });
    expect(ipText((l.result()!.reply!.answers[0].data as { address: number }).address)).toBe('203.0.113.140');
  });

  it('a server that doesn’t answer: named waits 8 s and asks the next address', () => {
    const w = dnsWorld();
    const hints = parseHints(`.\t99999999\tIN\tNS\tDEAD.TEST.\n\t99999999\tIN\tNS\tROOT.TEST.\nDEAD.TEST.\t99999999\tIN\tA\t10.9.9.9\nROOT.TEST.\t99999999\tIN\tA\t10.0.0.1\n`);
    const r = new Resolver(w.ws.udp, { hints });
    let got: ResolveResult | null = null;
    r.resolve('HOST.EXAMPLE', TYPE.A, (x) => (got = x));
    w.sim.runUntilTrue(() => got !== null, { maxTime: sec(60) });
    expect(got!.steps[0].server).toBe('DEAD.TEST');
    expect(got!.steps[0].outcome).toBe('timeout');
    expect(got!.steps[1].server).toBe('ROOT.TEST');
    expect(got!.steps[1].t0 - got!.steps[0].t0).toBe(sec(8));
    expect(got!.addresses.map(ipText)).toEqual(['203.0.113.10']);
  });
});

describe('the 4.3BSD stub resolver', () => {
  it('appends the default domain to a name with no dot, and sets RD', () => {
    const w = dnsWorld();
    expect(w.stub.qualify('VAX')).toBe('VAX.LAB.EXAMPLE');
    expect(w.stub.qualify('HOST.EXAMPLE')).toBe('HOST.EXAMPLE');
    expect(parseResolvConf('domain LAB.EXAMPLE\nnameserver 192.0.2.2\nnameserver 1.2.3.4\nnameserver 1.2.3.5\nnameserver 1.2.3.6\n').nameservers.length).toBe(3);
  });

  it('waits 4, 8, 16 and 32 s for a server that never answers, then gives up: TRY_AGAIN', () => {
    const w = internet();
    const ws = w.site('WS', '192.0.2.5');
    w.site('SILENT', '192.0.2.99');
    const stub = new StubResolver(ws.udp, 'nameserver 192.0.2.99\n');
    const sends: number[] = [];
    stub.events.on((e) => {
      if (e.what === 'send') sends.push(e.t);
    });
    let err: string | null = null;
    stub.gethostbyname('HOST.EXAMPLE', (_h, e) => (err = e));
    w.sim.runUntilTrue(() => err !== null, { maxTime: sec(120) });
    expect(sends.map((t, i) => (i ? (t - sends[i - 1]) / 1e6 : 0))).toEqual([0, 4, 8, 16]);
    expect(w.sim.now - sends[0]).toBe(sec(60));
    expect(err).toBe('TRY_AGAIN');
  });

  it('with no name server running on its own machine, gethostbyname reads /etc/hosts', () => {
    const w = internet();
    const ws = w.site('WS', '192.0.2.5');
    const { table } = parseHostsTxt('HOST : 203.0.113.10 : HOST.EXAMPLE,HOST : VAX-11/750 : UNIX : TCP/SMTP :\n');
    const stub = new StubResolver(ws.udp, '', { hosts: table });
    let name = '';
    stub.gethostbyname('host', (h) => (name = h ? `${h.name} ${h.addresses.map(ipText).join()} ${h.via}` : 'none'));
    expect(name).toBe('HOST.EXAMPLE 203.0.113.10 hosts');
  });
});

// ---- HOSTS.TXT ---------------------------------------------------------------------------------------------------------------------

describe('HOSTS.TXT (RFC 952)', () => {
  const RFC952 = `; DoD Internet Host Table
;  22-Mar-85
;  Version number 436
;
NET : 10.0.0.0 : ARPANET :
HOST : 26.0.0.73, 10.0.0.51 : SRI-NIC.ARPA,SRI-NIC,NIC : DEC-2060 :
       TOPS20 :TCP/TELNET,TCP/SMTP,TCP/TIME,TCP/FTP,TCP/ECHO,ICMP :
HOST : 10.2.0.11 : SU-TAC.ARPA,SU-TAC : C/30 : TAC : TCP :
HOST : 10.2.0.12 SU-SCORE :
`;
  it('reads RFC 952’s own examples, continuation lines and all', () => {
    const { table, errors } = parseHostsTxt(RFC952);
    expect(table.info).toEqual({ version: 436, date: '22-Mar-85' });
    expect(table.counts()).toEqual({ NET: 1, GATEWAY: 0, HOST: 2, DOMAIN: 0 });
    const nic = table.lookup('nic')!;
    expect(nic.names[0]).toBe('SRI-NIC.ARPA');
    expect(nic.addresses.map(ipText)).toEqual(['26.0.0.73', '10.0.0.51']);
    expect([nic.cpu, nic.os]).toEqual(['DEC-2060', 'TOPS20']);
    expect(nic.protocols).toEqual(['TCP/TELNET', 'TCP/SMTP', 'TCP/TIME', 'TCP/FTP', 'TCP/ECHO', 'ICMP']);
    expect(table.byAddress(ip('10.2.0.11'))!.names[0]).toBe('SU-TAC.ARPA');
    expect(errors.map((e) => e.line)).toEqual([9]);
    expect(hostsTxtLine(table.lookup('SU-TAC')!)).toBe('HOST : 10.2.0.11 : SU-TAC.ARPA,SU-TAC : C/30 : TAC : TCP :');
    expect(etcHostsText(table)).toContain('10.0.0.51\tsri-nic.arpa sri-nic nic');
  });
});

it('a server asked about a name it doesn’t hold, without recursion, refers the asker to the roots', () => {
  const w = dnsWorld();
  const ns = new NameServer(new Udp(new IpNode(w.net, 'LONE', 'lone')), { hints: w.hints });
  let reply: DnsMessage | null = null;
  ns.answer(dnsQuery(1, 'HOST.EXAMPLE', TYPE.A, { rd: true }), (r) => (reply = r));
  expect(reply!.ra).toBe(false);
  expect(reply!.authority.map((r) => r.name)).toEqual(['']);
  expect(reply!.additional.map((r) => ipText(r.data.kind === 'A' ? r.data.address : 0))).toEqual(['10.0.0.1']);
});
