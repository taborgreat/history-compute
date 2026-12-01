/**
 * A name server on a host: UDP port 53, the zones it holds, and (for a
 * site's server) a resolver with a cache that looks up the rest for the
 * site's machines. Built at H8.
 *
 *   const udp = new Udp(host);
 *   const ns = new NameServer(udp, { name: 'NS.HOST.EXAMPLE', zones: [zone] });            // answers for its zone
 *   const named = new NameServer(udp2, { name: 'VAX.LAB.EXAMPLE', zones: [lab], recursive: true, hints });  // and looks up the rest
 *
 * A question comes in (RFC 1034 §4.3.2):
 *  - about a name in one of its zones: the answer, with authority (AA); or a
 *    referral, if the name is below one of the zone's cuts; or "no such name"
 *  - otherwise, if the asker set RD and this server offers recursion (RA):
 *    its resolver finds the answer, walking the tree and caching, and the
 *    answer goes back without AA (4.3BSD's named, for the stub resolvers of
 *    its site)
 *  - otherwise: what its cache has, or a referral to the closest servers it
 *    knows of (at worst the root servers from its hints)
 *
 * The first servers were JEEVES, Paul Mockapetris's program for TOPS-20 at
 * ISI and SRI-NIC (1983–84), and BIND, written at Berkeley in 1984 (Terry,
 * Painter, Riggle and Zhou) and shipped as named in 4.3BSD (1986). This is
 * one program for both: the bench names which machine ran which.
 */
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import {
  CLASS,
  decodeDns,
  DNS_PORT,
  DNS_UDP_MAX,
  dnsResponse,
  encodeDns,
  nameKey,
  OPCODE,
  RCODE,
  rrTarget,
  sameName,
  TYPE,
  type DnsMessage,
  type DnsRR,
} from './dnsmsg';
import type { IpAddr } from './ip';
import { registerNameServer, Resolver, type DnsCache, type ResolveResult } from './resolver';
import type { Udp, UdpMessage } from './udp';
import { authoritativeAnswer, nearestZone, type Zone } from './zone';

export interface NameServerOptions {
  /** The machine's name, for lenses ('SRI-NIC.ARPA'). */
  name?: string;
  zones?: Zone[];
  /** Look up names it doesn't hold for askers who set RD (a site's named). Needs hints. */
  recursive?: boolean;
  /** The root servers (named.ca): to recurse from, and to refer an asker upward to. */
  hints?: DnsRR[];
  /** µs between a question arriving and the answer leaving. Default 0. */
  delay?: Time;
  /** A cache to share (default: the resolver's own). */
  cache?: DnsCache;
}

export type NameServerEvent =
  | { what: 'query'; t: Time; query: DnsMessage; from: { addr: IpAddr; port: number } }
  | { what: 'reply'; t: Time; query: DnsMessage; reply: DnsMessage; from: { addr: IpAddr; port: number }; how: AnswerHow; result?: ResolveResult };

/** How a reply was made: from a zone it holds, a referral from a zone, its cache, by recursion, upward to the roots, or refused. */
export type AnswerHow = 'authority' | 'referral' | 'no such name' | 'cache' | 'recursion' | 'upward' | 'refused' | 'error';

export class NameServer {
  readonly name: string;
  readonly zones: Zone[];
  readonly resolver: Resolver | null;
  readonly hints: DnsRR[];
  readonly events = new Emitter<NameServerEvent>();
  readonly counts = { queries: 0, authoritative: 0, referrals: 0, recursions: 0, fromCache: 0, refused: 0 };
  delay: Time;
  private readonly unbind: () => void;

  constructor(
    readonly udp: Udp,
    opts: NameServerOptions = {},
  ) {
    this.name = opts.name ?? udp.node.name;
    this.zones = [...(opts.zones ?? [])];
    this.hints = opts.hints ?? [];
    this.delay = opts.delay ?? 0;
    this.resolver = opts.recursive ? new Resolver(udp, { hints: this.hints, port: DNS_PORT, name: this.name, cache: opts.cache }) : null;
    this.unbind = udp.bind(DNS_PORT, (m) => this.input(m));
    registerNameServer(udp.node, this, true);
  }

  private get sim() {
    return this.udp.node.net.sim;
  }

  /** Is recursion available here (RA)? */
  get recursive(): boolean {
    return this.resolver !== null;
  }

  /** The zone it holds with this origin. */
  zone(origin: string): Zone | undefined {
    return this.zones.find((z) => nameKey(z.origin) === nameKey(origin));
  }

  /** Load a zone, in place of one with the same origin (named reloading a file someone has edited). */
  load(zone: Zone): void {
    const i = this.zones.findIndex((z) => nameKey(z.origin) === nameKey(zone.origin));
    if (i >= 0) this.zones[i] = zone;
    else this.zones.push(zone);
  }

  /** Empty the cache (named restarted: it starts again from named.ca). */
  restart(): void {
    this.resolver?.cache.flush();
  }

  private input(m: UdpMessage): void {
    let msg: DnsMessage;
    try {
      msg = decodeDns(m.data);
    } catch {
      // too mangled to read even the header's ID: nothing sensible can go back
      return;
    }
    if (msg.qr) {
      // an answer to one of our own questions (the resolver asks from port 53)
      this.resolver?.input(m);
      return;
    }
    this.counts.queries++;
    this.events.emit({ what: 'query', t: this.sim.now, query: msg, from: m.from });
    this.answer(msg, (reply, how, result) => {
      const send = () => {
        this.udp.send(DNS_PORT, m.from.addr, m.from.port, encodeDns(reply, { limit: DNS_UDP_MAX }));
        this.events.emit({ what: 'reply', t: this.sim.now, query: msg, reply, from: m.from, how, result });
      };
      if (this.delay > 0) this.sim.after(this.delay, send, `${this.name} answers`);
      else send();
    });
  }

  /** Make the reply to a query (on the sim: by recursion it comes later). Usable without UDP, for tests and lenses. */
  answer(q: DnsMessage, cb: (reply: DnsMessage, how: AnswerHow, result?: ResolveResult) => void): void {
    const ra = this.recursive;
    if (q.opcode !== OPCODE.QUERY) {
      cb(dnsResponse(q, { rcode: RCODE.NOTIMP, ra }), 'error');
      return;
    }
    const question = q.questions[0];
    if (!question || q.questions.length !== 1 || (question.class !== CLASS.IN && question.class !== CLASS.ANY)) {
      cb(dnsResponse(q, { rcode: question ? RCODE.NOTIMP : RCODE.FORMERR, ra }), 'error');
      return;
    }
    const auth = authoritativeAnswer(this.zones, q);
    const isReferral = !!auth && !auth.answers.length && auth.rcode === RCODE.NOERROR && auth.authority.some((r) => r.type === TYPE.NS);
    if (auth && !(isReferral && q.rd && this.resolver)) {
      auth.ra = ra;
      if (isReferral) this.counts.referrals++;
      else this.counts.authoritative++;
      cb(auth, isReferral ? 'referral' : auth.rcode === RCODE.NXDOMAIN ? 'no such name' : 'authority');
      return;
    }
    if (this.resolver && q.rd) {
      this.counts.recursions++;
      this.resolver.resolve(question.name, question.type, (r) => {
        const reply = dnsResponse(q, { ra: true, rcode: r.rcode });
        reply.answers = r.answers.map((x) => ({ ...x }));
        if (r.fromCache) this.counts.fromCache++;
        cb(reply, r.fromCache ? 'cache' : 'recursion', r);
      });
      return;
    }
    if (this.resolver) {
      const hit = this.resolver.fromCache(question.name, question.type);
      if (hit) {
        this.counts.fromCache++;
        const reply = dnsResponse(q, { ra: true });
        reply.answers = hit.answers;
        cb(reply, 'cache', hit);
        return;
      }
      const best = this.resolver.bestServers(question.name);
      cb(this.referTo(q, best.zone, this.resolver.cache.get(best.zone, TYPE.NS), (h) => this.resolver!.cache.get(h, TYPE.A)), 'upward');
      return;
    }
    if (this.hints.length) {
      const ns = this.hints.filter((r) => r.type === TYPE.NS && sameName(r.name, ''));
      cb(this.referTo(q, '', ns, (h) => this.hints.filter((r) => r.type === TYPE.A && sameName(r.name, h))), 'upward');
      return;
    }
    this.counts.refused++;
    cb(dnsResponse(q, { rcode: RCODE.REFUSED }), 'refused');
  }

  /** A referral to a zone's servers, with what addresses it has for them. */
  private referTo(q: DnsMessage, _zone: string, ns: DnsRR[], addresses: (host: string) => DnsRR[]): DnsMessage {
    const reply = dnsResponse(q, { ra: this.recursive });
    reply.authority = ns.map((r) => ({ ...r }));
    for (const r of ns) reply.additional.push(...addresses(rrTarget(r)!).map((a) => ({ ...a })));
    return reply;
  }

  /** The zone, among this server's, that would answer for a name (or null). */
  zoneFor(name: string): Zone | null {
    return nearestZone(this.zones, name);
  }

  dispose(): void {
    this.unbind();
    this.resolver?.dispose();
    this.events.clear();
    registerNameServer(this.udp.node, this, false);
  }
}
