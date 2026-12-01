/**
 * Resolvers: how a name becomes an address. Built at H8; H9's browser, H7's
 * and I5's gethostbyname and Z's lab use them.
 *
 * Two kinds, as in 1987:
 *
 *  - `Resolver`: the full resolver of RFC 1034 §5.3.3, the one that "walks
 *    the tree". It keeps a cache; to answer a question it looks there first,
 *    then asks the closest servers it knows of (at worst the root servers,
 *    from its hints file, named.ca), sending each question without RD, and
 *    follows referrals down the tree: each referral names the servers of a
 *    zone closer to the name (NS records) and usually their addresses
 *    (glue). Every record it hears is kept for its TTL. In 1987 this ran
 *    inside a site's name server: Berkeley's named (BIND, in 4.3BSD), which
 *    asked from port 53, waited 8 seconds for an answer, then tried the next
 *    server's address, three tries per address ("3 * 8 * 3 = 72 seconds for
 *    3 root domain servers", named's ns.h).
 *
 *  - `StubResolver`: what a program on a 1987 workstation actually had: the
 *    resolver routines in 4.3BSD's C library (res_init, res_mkquery,
 *    res_send, gethostbyname). No cache and no tree: it reads
 *    /etc/resolv.conf (a `domain` line, up to three `nameserver` lines; with
 *    none, the named on its own machine), appends the default domain to a
 *    name with no dot in it, and sends ONE question with RD set ("find it
 *    for me") to the first server, waiting 4 seconds, then the next; four
 *    rounds, each waiting twice as long (RES_TIMEOUT 4, retry 4). The site's
 *    named did the walk and kept the cache for everyone. Only if no named
 *    was running at all ("connection refused") did gethostbyname read
 *    /etc/hosts instead. RFC 1034 §5.3.1: "All that the remaining stub needs
 *    is a list of name server addresses that will perform the recursive
 *    requests."
 *
 * The cache counts every record's TTL down on the sim clock: an answer
 * given from it carries the seconds left, and a record whose time is up is
 * gone. No negative caching (RFC 1034 made it optional; BIND of 1987 didn't
 * keep "no such name" answers).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import {
  bareName,
  CLASS,
  decodeDns,
  depthOf,
  DNS_PORT,
  dnsQuery,
  encodeDns,
  fqdn,
  isWithin,
  nameKey,
  parentOf,
  RCODE,
  rrAddress,
  rrTarget,
  sameName,
  TYPE,
  tryDecodeDns,
  type DnsMessage,
  type DnsQuestion,
  type DnsRR,
} from './dnsmsg';
import { ipText, toIp, type IpAddr, type IpNode } from './ip';
import type { HostTable } from './hosts';
import type { Udp, UdpMessage } from './udp';
import { parseMasterFile } from './zone';

// ---- the cache ----------------------------------------------------------------------------------------------------------------

/** How a record came to be in the cache: an answer, a referral's NS records, their addresses (glue), or the hints file. */
export type CacheHow = 'answer' | 'referral' | 'glue' | 'hint';

export interface CacheEntry {
  /** The record as heard (its TTL as it came). */
  rr: DnsRR;
  stored: Time;
  /** When it is forgotten. */
  expires: Time;
  how: CacheHow;
  /** Which server said it ('SRI-NIC.ARPA', 'named.ca'). */
  from: string;
}

export class DnsCache {
  private sets = new Map<string, CacheEntry[]>();
  /** The hints file's records: never forgotten, used only when nothing heard from a server is there instead. */
  private readonly hints = new Map<string, CacheEntry[]>();
  /** Something was stored, forgotten or flushed (for views). */
  readonly changed = new Emitter<{ what: 'stored' | 'expired' | 'flushed'; t: Time; entries: CacheEntry[] }>();
  readonly counts = { hits: 0, misses: 0, stored: 0, expired: 0 };

  constructor(readonly sim: Sim) {}

  private key(name: string, type: number): string {
    return `${nameKey(name)}|${type}`;
  }

  /** Keep records: each RRset (the records with one name and type) takes the place of what was there. */
  put(rrs: DnsRR[], how: CacheHow, from: string): CacheEntry[] {
    const now = this.sim.now;
    const groups = new Map<string, DnsRR[]>();
    for (const rr of rrs) {
      if (rr.class !== CLASS.IN && rr.class !== CLASS.ANY) continue;
      const k = this.key(rr.name, rr.type);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      if (!g.some((x) => x.type === rr.type && rrTarget(x) === rrTarget(rr) && rrAddress(x) === rrAddress(rr))) g.push(rr);
    }
    const out: CacheEntry[] = [];
    for (const [k, g] of groups) {
      const set = g.map((rr) => ({ rr: { ...rr, name: bareName(rr.name) }, stored: now, expires: now + sec(rr.ttl), how, from }));
      (how === 'hint' ? this.hints : this.sets).set(k, set);
      out.push(...set);
    }
    if (out.length && how !== 'hint') {
      this.counts.stored += out.length;
      this.changed.emit({ what: 'stored', t: now, entries: out });
    }
    return out;
  }

  /** The live entries under a key, dropping any whose time is up; the hints if nothing heard is left. */
  private live(k: string): CacheEntry[] {
    const set = this.sets.get(k);
    if (set) {
      const now = this.sim.now;
      const alive = set.filter((e) => e.expires > now);
      if (alive.length !== set.length) {
        const gone = set.filter((e) => e.expires <= now);
        if (alive.length) this.sets.set(k, alive);
        else this.sets.delete(k);
        this.counts.expired += gone.length;
        this.changed.emit({ what: 'expired', t: now, entries: gone });
      }
      if (alive.length) return alive;
    }
    return this.hints.get(k) ?? [];
  }

  /** The cached records for a name and type, each with the seconds it has left as its TTL; [] if none. */
  get(name: string, type: number): DnsRR[] {
    return this.live(this.key(name, type)).map((e) => ({ ...e.rr, ttl: this.secondsLeft(e) }));
  }

  /** The entries themselves (with when they were stored and expire). */
  entriesFor(name: string, type: number): CacheEntry[] {
    return this.live(this.key(name, type));
  }

  /** Seconds an entry has left, rounded up (a TTL of 3600 heard just now has 3600 left). */
  secondsLeft(e: CacheEntry): number {
    return Math.max(0, Math.ceil((e.expires - this.sim.now) / 1e6));
  }

  /** Every live entry heard from a server (and the hints, if asked), oldest first: for the cache's own display. */
  entries(o: { hints?: boolean } = {}): CacheEntry[] {
    const out: CacheEntry[] = [];
    for (const k of [...this.sets.keys()]) for (const e of this.live(k)) if (e.how !== 'hint') out.push(e);
    if (o.hints) for (const set of this.hints.values()) out.push(...set);
    return out.sort((a, b) => a.stored - b.stored || nameKey(a.rr.name).localeCompare(nameKey(b.rr.name)));
  }

  /** The hints (named.ca), as loaded. */
  hintEntries(): CacheEntry[] {
    return [...this.hints.values()].flat();
  }

  /** When the next entry heard from a server runs out (for a view that wants to redraw then), or null. */
  nextExpiry(): Time | null {
    let t: Time | null = null;
    for (const set of this.sets.values()) for (const e of set) if (t === null || e.expires < t) t = e.expires;
    return t;
  }

  /** Forget everything heard (a name server restarted: it reloads named.ca and starts empty). */
  flush(): void {
    const gone = [...this.sets.values()].flat();
    this.sets = new Map();
    this.changed.emit({ what: 'flushed', t: this.sim.now, entries: gone });
  }
}

/** Read root hints written as a master file (named.ca): NS records for '.', and the root servers' A records. */
export function parseHints(text: string): DnsRR[] {
  const { zone } = parseMasterFile(`. 0 IN SOA . . 0 0 0 0 0\n${text}`, '');
  return zone.all().filter((r) => r.type !== TYPE.SOA);
}

// ---- the full resolver: walking the tree ------------------------------------------------------------------------------------------

export interface ResolverOptions {
  /** The root servers to start from: named.ca's NS records for '.' and their addresses. */
  hints: DnsRR[];
  /**
   * The UDP port its questions leave from. 53 inside a name server (as BIND's
   * named did): the server then hands it the answers. Otherwise it takes a
   * port of its own.
   */
  port?: number;
  /** How long to wait for an answer before trying the next server (named: RETRYTIME, 8 s). */
  retry?: Time;
  /** Tries per server address before giving up on it (named: MAXRETRY, 3). */
  maxRetry?: number;
  /** For lenses: 'the lab’s named'. */
  name?: string;
  cache?: DnsCache;
}

export type StepOutcome = 'answer' | 'referral' | 'alias' | 'no such name' | 'no data' | 'failure' | 'lame' | 'timeout' | 'waiting';

/** One question sent down the tree: to whom, about what, and what came back. */
export interface ResolveStep {
  /** 1, 2, 3… within the lookup. */
  n: number;
  t0: Time;
  /** When the answer came (null: none did). */
  t1: Time | null;
  /** The server asked, by name and address, and the zone it was asked as a server of ('' the root). */
  server: string;
  addr: IpAddr;
  zone: string;
  question: DnsQuestion;
  id: number;
  outcome: StepOutcome;
  /** What came back: the answer's records, or a referral's NS records and glue. */
  records: DnsRR[];
  /** A referral: the zone it pointed to. */
  next?: string;
  /** The whole reply. */
  reply?: DnsMessage;
}

export interface ResolveResult {
  /** The name asked about, and the type. */
  name: string;
  type: number;
  /** NOERROR, NXDOMAIN (no such name) or SERVFAIL (no server answered). */
  rcode: number;
  /** The records: any CNAMEs followed, then the answer (TTLs: as heard, or what the cache had left). */
  answers: DnsRR[];
  /** For type A: the addresses. */
  addresses: IpAddr[];
  /** The canonical name the answer is for (after CNAMEs). */
  canonical: string;
  /** Answered from the cache, without asking anyone. */
  fromCache: boolean;
  /** Seconds the answer has left in the cache (the least of its records), or null. */
  ttlLeft: number | null;
  steps: ResolveStep[];
  t0: Time;
  t1: Time;
}

export type ResolverEvent =
  | { what: 'start'; t: Time; name: string; type: number }
  | { what: 'cache'; t: Time; result: ResolveResult }
  | { what: 'ask'; t: Time; step: ResolveStep; name: string }
  | { what: 'heard'; t: Time; step: ResolveStep; name: string }
  | { what: 'timeout'; t: Time; step: ResolveStep; name: string }
  | { what: 'cached'; t: Time; entries: CacheEntry[] }
  | { what: 'done'; t: Time; result: ResolveResult };

interface ServerAddr {
  name: string;
  addr: IpAddr;
}

interface Lookup {
  name: string;
  type: number;
  qname: string;
  chain: DnsRR[];
  zone: string;
  servers: ServerAddr[];
  tries: number[];
  cur: number;
  steps: ResolveStep[];
  t0: Time;
  callbacks: ((r: ResolveResult) => void)[];
  depth: number;
  done: boolean;
  referrals: number;
}

const MAX_REFERRALS = 16;
const MAX_ALIASES = 8;
const MAX_DEPTH = 4;

export class Resolver {
  readonly cache: DnsCache;
  readonly events = new Emitter<ResolverEvent>();
  readonly name: string;
  readonly port: number;
  readonly config: { retry: Time; maxRetry: number };
  readonly counts = { lookups: 0, fromCache: 0, questions: 0, timeouts: 0 };
  /** The hints it started from (named.ca). */
  readonly hints: DnsRR[];
  private readonly pending = new Map<number, { L: Lookup; step: ResolveStep; timer: EventHandle }>();
  private readonly inFlight = new Map<string, Lookup>();
  private nextId: number;
  private readonly unbind: (() => void) | null;

  constructor(
    readonly udp: Udp,
    opts: ResolverOptions,
  ) {
    const sim = udp.node.net.sim;
    this.cache = opts.cache ?? new DnsCache(sim);
    this.cache.put(opts.hints, 'hint', 'named.ca');
    this.hints = opts.hints;
    this.name = opts.name ?? udp.node.name;
    this.config = { retry: opts.retry ?? sec(8), maxRetry: opts.maxRetry ?? 3 };
    this.nextId = 1 + sim.rng.int(60000);
    if (opts.port !== undefined) {
      this.port = opts.port;
      this.unbind = null;
    } else {
      this.port = udp.ephemeral();
      this.unbind = udp.bind(this.port, (m) => this.input(m));
    }
  }

  private get sim(): Sim {
    return this.udp.node.net.sim;
  }

  /** Find the records of `type` for `name`; `cb` is called once, when there is an answer (at once, from the cache). */
  resolve(name: string, type: number, cb: (r: ResolveResult) => void, depth = 0): void {
    const qname = bareName(name);
    this.counts.lookups++;
    this.events.emit({ what: 'start', t: this.sim.now, name: qname, type });
    const hit = this.fromCache(qname, type);
    if (hit) {
      this.counts.fromCache++;
      this.cache.counts.hits++;
      this.events.emit({ what: 'cache', t: this.sim.now, result: hit });
      this.events.emit({ what: 'done', t: this.sim.now, result: hit });
      cb(hit);
      return;
    }
    this.cache.counts.misses++;
    const key = `${nameKey(qname)}|${type}`;
    const same = this.inFlight.get(key);
    if (same && !same.done) {
      // the same question is already on its way: wait for that answer (BIND noticed duplicate questions too)
      same.callbacks.push(cb);
      return;
    }
    const L: Lookup = { name: qname, type, qname, chain: [], zone: '', servers: [], tries: [], cur: 0, steps: [], t0: this.sim.now, callbacks: [cb], depth, done: false, referrals: 0 };
    this.inFlight.set(key, L);
    this.begin(L);
  }

  /** What the cache can answer by itself (following cached CNAMEs), or null. */
  fromCache(name: string, type: number): ResolveResult | null {
    let n = bareName(name);
    const chain: DnsRR[] = [];
    for (let i = 0; i <= MAX_ALIASES; i++) {
      const rrs = this.cache.get(n, type);
      if (rrs.length) {
        const answers = [...chain, ...rrs];
        const now = this.sim.now;
        return {
          name: bareName(name),
          type,
          rcode: RCODE.NOERROR,
          answers,
          addresses: type === TYPE.A ? rrs.map((r) => rrAddress(r)!).filter((a) => a !== null) : [],
          canonical: n,
          fromCache: true,
          ttlLeft: Math.min(...answers.map((r) => r.ttl)),
          steps: [],
          t0: now,
          t1: now,
        };
      }
      if (type === TYPE.CNAME) return null;
      const cn = this.cache.get(n, TYPE.CNAME);
      if (!cn.length) return null;
      chain.push(cn[0]);
      n = rrTarget(cn[0])!;
    }
    return null;
  }

  /** The closest zone above `name` whose servers the cache can reach (at worst the root, from the hints). */
  bestServers(name: string): { zone: string; servers: ServerAddr[] } {
    for (let z: string | null = bareName(name); z !== null; z = parentOf(z)) {
      const ns = this.cache.get(z, TYPE.NS);
      if (!ns.length) continue;
      const servers: ServerAddr[] = [];
      for (const r of ns) {
        const host = rrTarget(r)!;
        for (const a of this.cache.get(host, TYPE.A)) servers.push({ name: host, addr: rrAddress(a)! });
      }
      if (servers.length) return { zone: z, servers };
    }
    return { zone: '', servers: [] };
  }

  private begin(L: Lookup): void {
    const best = this.bestServers(L.qname);
    L.zone = best.zone;
    L.servers = best.servers;
    L.tries = best.servers.map(() => 0);
    L.cur = 0;
    if (!L.servers.length) {
      this.finish(L, RCODE.SERVFAIL, []);
      return;
    }
    this.ask(L);
  }

  /** Send the question to the next server that has tries left (RFC 1034 §5.3.3 step 3; named's retry()). */
  private ask(L: Lookup): void {
    if (L.done) return;
    const n = L.servers.length;
    let i = -1;
    for (let k = 0; k < n; k++) {
      const j = (L.cur + k) % n;
      if (L.tries[j] < this.config.maxRetry) {
        i = j;
        break;
      }
    }
    if (i < 0) {
      this.finish(L, RCODE.SERVFAIL, []);
      return;
    }
    L.cur = i;
    L.tries[i]++;
    const s = L.servers[i];
    const id = this.nextId;
    this.nextId = (this.nextId % 65535) + 1;
    const q = dnsQuery(id, L.qname, L.type, { rd: false });
    const step: ResolveStep = { n: L.steps.length + 1, t0: this.sim.now, t1: null, server: s.name, addr: s.addr, zone: L.zone, question: q.questions[0], id, outcome: 'waiting', records: [] };
    L.steps.push(step);
    const timer = this.sim.after(this.config.retry, () => this.timeout(L, step), `DNS: no answer from ${s.name}`);
    this.pending.set(id, { L, step, timer });
    this.counts.questions++;
    this.events.emit({ what: 'ask', t: this.sim.now, step, name: L.name });
    this.udp.send(this.port, s.addr, DNS_PORT, encodeDns(q));
  }

  private timeout(L: Lookup, step: ResolveStep): void {
    if (!this.pending.has(step.id)) return;
    this.pending.delete(step.id);
    step.outcome = 'timeout';
    this.counts.timeouts++;
    this.events.emit({ what: 'timeout', t: this.sim.now, step, name: L.name });
    L.cur = (L.cur + 1) % Math.max(1, L.servers.length);
    this.ask(L);
  }

  /** An answer has come (from the UDP port; a name server hands on the replies to its port 53). Returns false if it isn't ours. */
  input(m: UdpMessage): boolean {
    const msg = tryDecodeDns(m.data);
    if (!msg || !msg.qr) return false;
    const p = this.pending.get(msg.id);
    if (!p || p.step.addr !== m.from.addr) return false;
    const q = msg.questions[0];
    if (!q || !sameName(q.name, p.step.question.name) || q.type !== p.step.question.type) return false;
    this.pending.delete(msg.id);
    this.sim.cancel(p.timer);
    p.step.t1 = this.sim.now;
    p.step.reply = msg;
    this.heard(p.L, p.step, msg);
    return true;
  }

  /** RFC 1034 §5.3.3 step 4: analyze the response. */
  private heard(L: Lookup, step: ResolveStep, m: DnsMessage): void {
    const from = step.server;
    const next = () => {
      L.cur = (L.cur + 1) % Math.max(1, L.servers.length);
      this.ask(L);
    };
    if (m.rcode === RCODE.NXDOMAIN) {
      step.outcome = 'no such name';
      step.records = m.authority;
      this.emitHeard(L, step);
      this.finish(L, RCODE.NXDOMAIN, []);
      return;
    }
    if (m.rcode !== RCODE.NOERROR) {
      step.outcome = 'failure';
      this.emitHeard(L, step);
      next();
      return;
    }
    const wanted = m.answers.filter((r) => sameName(r.name, L.qname) && (r.type === L.type || L.type === TYPE.ANY));
    if (wanted.length) {
      this.store(m.answers, 'answer', from);
      this.store(m.authority.filter((r) => r.type === TYPE.NS), 'referral', from);
      this.store(m.additional.filter((r) => r.type === TYPE.A), 'glue', from);
      step.outcome = 'answer';
      step.records = m.answers;
      this.emitHeard(L, step);
      this.finish(L, RCODE.NOERROR, [...L.chain, ...m.answers]);
      return;
    }
    const cname = m.answers.find((r) => sameName(r.name, L.qname) && r.type === TYPE.CNAME);
    if (cname && L.type !== TYPE.CNAME) {
      this.store(m.answers, 'answer', from);
      step.outcome = 'alias';
      step.records = m.answers;
      this.emitHeard(L, step);
      L.chain.push(cname);
      if (L.chain.length > MAX_ALIASES) {
        this.finish(L, RCODE.SERVFAIL, []);
        return;
      }
      L.qname = rrTarget(cname)!;
      // the answer may already hold the canonical name's records
      const rest = m.answers.filter((r) => sameName(r.name, L.qname) && r.type === L.type);
      if (rest.length) {
        this.finish(L, RCODE.NOERROR, [...L.chain, ...rest]);
        return;
      }
      this.begin(L);
      return;
    }
    const ns = m.authority.filter((r) => r.type === TYPE.NS);
    if (ns.length) {
      const zone = bareName(ns[0].name);
      const closer = isWithin(L.qname, zone) && depthOf(zone) > depthOf(L.zone);
      if (!closer || ++L.referrals > MAX_REFERRALS) {
        // a referral that isn't closer to the name (a "lame" server) gets us nowhere: ask another
        step.outcome = 'lame';
        step.records = ns;
        this.emitHeard(L, step);
        next();
        return;
      }
      const zoneNs = ns.filter((r) => sameName(r.name, zone));
      const glue = m.additional.filter((r) => r.type === TYPE.A && zoneNs.some((n) => sameName(rrTarget(n)!, r.name)));
      this.store(zoneNs, 'referral', from);
      this.store(glue, 'glue', from);
      step.outcome = 'referral';
      step.next = zone;
      step.records = [...zoneNs, ...glue];
      this.emitHeard(L, step);
      const best = this.bestServers(L.qname);
      if (best.servers.length && depthOf(best.zone) >= depthOf(zone)) {
        L.zone = best.zone;
        L.servers = best.servers;
        L.tries = best.servers.map(() => 0);
        L.cur = 0;
        this.ask(L);
        return;
      }
      // no addresses came with the referral: look the servers' names up first (each a lookup of its own)
      if (L.depth >= MAX_DEPTH) {
        this.finish(L, RCODE.SERVFAIL, []);
        return;
      }
      const hosts = zoneNs.map((r) => rrTarget(r)!);
      let left = hosts.length;
      let started = false;
      for (const host of hosts) {
        this.resolve(
          host,
          TYPE.A,
          () => {
            left--;
            if (started || L.done) return;
            const b = this.bestServers(L.qname);
            if (b.servers.length && depthOf(b.zone) >= depthOf(zone)) {
              started = true;
              L.zone = b.zone;
              L.servers = b.servers;
              L.tries = b.servers.map(() => 0);
              L.cur = 0;
              this.ask(L);
            } else if (left === 0) this.finish(L, RCODE.SERVFAIL, []);
          },
          L.depth + 1,
        );
      }
      return;
    }
    if (m.aa) {
      // the name is there, with nothing of this type
      step.outcome = 'no data';
      step.records = m.authority;
      this.emitHeard(L, step);
      this.finish(L, RCODE.NOERROR, [...L.chain]);
      return;
    }
    step.outcome = 'failure';
    this.emitHeard(L, step);
    next();
  }

  private emitHeard(L: Lookup, step: ResolveStep): void {
    this.events.emit({ what: 'heard', t: this.sim.now, step, name: L.name });
  }

  private store(rrs: DnsRR[], how: CacheHow, from: string): void {
    if (!rrs.length) return;
    const entries = this.cache.put(rrs, how, from);
    if (entries.length) this.events.emit({ what: 'cached', t: this.sim.now, entries });
  }

  private finish(L: Lookup, rcode: number, answers: DnsRR[]): void {
    if (L.done) return;
    L.done = true;
    this.inFlight.delete(`${nameKey(L.name)}|${L.type}`);
    const final = answers.filter((r) => sameName(r.name, L.qname) && r.type === L.type);
    const result: ResolveResult = {
      name: L.name,
      type: L.type,
      rcode,
      answers,
      addresses: L.type === TYPE.A ? final.map((r) => rrAddress(r)).filter((a): a is IpAddr => a !== null) : [],
      canonical: L.qname,
      fromCache: false,
      ttlLeft: answers.length ? Math.min(...answers.map((r) => r.ttl)) : null,
      steps: L.steps,
      t0: L.t0,
      t1: this.sim.now,
    };
    this.events.emit({ what: 'done', t: this.sim.now, result });
    for (const cb of L.callbacks) cb(result);
  }

  /** Questions still waiting for an answer (for lenses). */
  waiting(): ResolveStep[] {
    return [...this.pending.values()].map((p) => p.step);
  }

  dispose(): void {
    for (const p of this.pending.values()) this.sim.cancel(p.timer);
    this.pending.clear();
    this.inFlight.clear();
    this.unbind?.();
    this.events.clear();
    this.cache.changed.clear();
  }
}

// ---- the stub resolver: 4.3BSD's C library ------------------------------------------------------------------------------------------

/** /etc/resolv.conf: the default domain and the name servers to ask (4.3BSD: up to three, MAXNS). */
export interface ResolvConf {
  domain: string | null;
  nameservers: IpAddr[];
}

export const MAXNS = 3;

/** Read /etc/resolv.conf ('domain LAB.EXAMPLE', 'nameserver 192.0.2.2'). */
export function parseResolvConf(text: string): ResolvConf {
  const conf: ResolvConf = { domain: null, nameservers: [] };
  for (const line of text.split(/\r?\n/)) {
    const [k, v] = line.trim().split(/\s+/);
    if (k === 'domain' && v) conf.domain = bareName(v);
    else if (k === 'nameserver' && v && conf.nameservers.length < MAXNS) conf.nameservers.push(toIp(v));
  }
  return conf;
}

export function resolvConfText(c: ResolvConf): string {
  return [c.domain ? `domain ${c.domain}` : null, ...c.nameservers.map((a) => `nameserver ${ipText(a)}`)].filter(Boolean).join('\n') + '\n';
}

/** struct hostent: the official name, the aliases (names that were CNAMEs), and the addresses. */
export interface HostEnt {
  name: string;
  aliases: string[];
  /** AF_INET, 4 bytes. */
  addrtype: 2;
  length: 4;
  addresses: IpAddr[];
  /** Where it came from: the name server, or /etc/hosts. */
  via: 'dns' | 'hosts';
}

/** h_errno (4.3BSD netdb.h). */
export type HostError = 'HOST_NOT_FOUND' | 'TRY_AGAIN' | 'NO_RECOVERY' | 'NO_ADDRESS';

export type StubEvent =
  | { what: 'send'; t: Time; ns: IpAddr; attempt: number; query: DnsMessage; wait: Time }
  | { what: 'timeout'; t: Time; ns: IpAddr; attempt: number; query: DnsMessage }
  | { what: 'reply'; t: Time; ns: IpAddr; query: DnsMessage; reply: DnsMessage }
  | { what: 'refused'; t: Time; ns: IpAddr; query: DnsMessage }
  | { what: 'gave up'; t: Time; query: DnsMessage }
  | { what: 'hosts'; t: Time; name: string; found: boolean };

/** The name servers running on each node, so a stub can tell "nothing listening here" (ECONNREFUSED) at once. */
const serversOn = new WeakMap<IpNode, Set<object>>();

/** @internal NameServer registers itself on its node (and takes itself off when disposed). */
export function registerNameServer(node: IpNode, server: object, on: boolean): void {
  let s = serversOn.get(node);
  if (!s) serversOn.set(node, (s = new Set()));
  if (on) s.add(server);
  else s.delete(server);
}

export class StubResolver {
  conf: ResolvConf;
  /** /etc/hosts, read only when no name server is running on this machine. */
  hosts: HostTable | null;
  readonly events = new Emitter<StubEvent>();
  /** RES_TIMEOUT (4 s) and _res.retry (4), 4.3BSD res_init.c. */
  readonly config = { retrans: sec(4), retry: 4 };
  readonly counts = { queries: 0, sent: 0, timeouts: 0, answered: 0 };
  private readonly port: number;
  private readonly unbind: () => void;
  private nextId: number;
  private readonly waiting = new Map<number, (m: DnsMessage, from: IpAddr) => void>();
  private readonly timers = new Set<EventHandle>();

  constructor(
    readonly udp: Udp,
    conf: ResolvConf | string,
    opts: { hosts?: HostTable | null } = {},
  ) {
    this.conf = typeof conf === 'string' ? parseResolvConf(conf) : conf;
    this.hosts = opts.hosts ?? null;
    this.port = udp.ephemeral();
    this.unbind = udp.bind(this.port, (m) => {
      const msg = tryDecodeDns(m.data);
      if (!msg || !msg.qr) return;
      this.waiting.get(msg.id)?.(msg, m.from.addr);
    });
    // res_init: the first query id from the process id; here from the seeded random numbers
    this.nextId = 1 + udp.node.net.sim.rng.int(60000);
  }

  private get sim(): Sim {
    return this.udp.node.net.sim;
  }

  /** The name as res_mkquery sends it: with the default domain added if it has no dot (RES_DEFNAMES). */
  qualify(name: string): string {
    const b = bareName(name);
    return !b.includes('.') && this.conf.domain ? `${b}.${this.conf.domain}` : b;
  }

  /**
   * res_send: one question with RD set, to each name server in turn; four
   * rounds, waiting (4 s << round) ÷ the number of servers (at least 1 s).
   * `cb` gets the reply, or null and why: 'timeout' (no server answered) or
   * 'refused' (no name server on this machine to ask).
   */
  query(name: string, type: number, cb: (reply: DnsMessage | null, why?: 'timeout' | 'refused') => void): void {
    this.counts.queries++;
    const id = this.nextId;
    this.nextId = (this.nextId % 65535) + 1;
    const q = dnsQuery(id, this.qualify(name), type, { rd: true });
    const servers = this.conf.nameservers.length ? this.conf.nameservers : [0];
    const ns = servers.length;
    const own = (a: IpAddr) => a === 0 || this.udp.node.addresses.includes(a) || (a >>> 24) === 127;
    let done = false;
    let timer: EventHandle | null = null;
    const finish = (reply: DnsMessage | null, why?: 'timeout' | 'refused') => {
      if (done) return;
      done = true;
      this.waiting.delete(id);
      if (timer) {
        this.sim.cancel(timer);
        this.timers.delete(timer);
      }
      if (reply) this.counts.answered++;
      cb(reply, why);
    };
    this.waiting.set(id, (reply, from) => {
      const at = reply.questions[0];
      if (at && !sameName(at.name, q.questions[0].name)) return;
      this.events.emit({ what: 'reply', t: this.sim.now, ns: from, query: q, reply });
      finish(reply);
    });
    const attempt = (round: number, i: number) => {
      if (done) return;
      if (round >= this.config.retry) {
        this.events.emit({ what: 'gave up', t: this.sim.now, query: q });
        finish(null, 'timeout');
        return;
      }
      const a = servers[i];
      if (own(a) && !(serversOn.get(this.udp.node)?.size ?? 0)) {
        // nothing listening on port 53 here: the kernel says "connection refused" at once
        this.events.emit({ what: 'refused', t: this.sim.now, ns: a, query: q });
        finish(null, 'refused');
        return;
      }
      // the local named (no address, or 127.x): this machine's own address
      const to = a === 0 || (a >>> 24) === 127 ? (this.udp.node.addresses[0] ?? a) : a;
      const wait = Math.max(sec(1), Math.floor((this.config.retrans * 2 ** round) / ns / 1e6) * 1e6);
      this.counts.sent++;
      this.events.emit({ what: 'send', t: this.sim.now, ns: to, attempt: round + 1, query: q, wait });
      this.udp.send(this.port, to, DNS_PORT, encodeDns(q));
      timer = this.sim.after(
        wait,
        () => {
          if (timer) this.timers.delete(timer);
          timer = null;
          if (done) return;
          this.counts.timeouts++;
          this.events.emit({ what: 'timeout', t: this.sim.now, ns: to, attempt: round + 1, query: q });
          if (i + 1 < ns) attempt(round, i + 1);
          else attempt(round + 1, 0);
        },
        'resolver: no answer yet',
      );
      this.timers.add(timer);
    };
    attempt(0, 0);
  }

  /**
   * gethostbyname(3), 4.3BSD: ask the name server for the name's addresses;
   * only if there is no name server running here at all, read /etc/hosts.
   */
  gethostbyname(name: string, cb: (h: HostEnt | null, err: HostError | null) => void): void {
    this.query(name, TYPE.A, (reply, why) => {
      if (!reply) {
        if (why === 'refused' && this.hosts) {
          const e = this.hosts.lookup(name);
          this.events.emit({ what: 'hosts', t: this.sim.now, name, found: !!e });
          if (e) cb({ name: e.names[0], aliases: e.names.slice(1), addrtype: 2, length: 4, addresses: [...e.addresses], via: 'hosts' }, null);
          else cb(null, 'HOST_NOT_FOUND');
          return;
        }
        cb(null, 'TRY_AGAIN');
        return;
      }
      const r = hostentFrom(reply);
      cb(r.host, r.err);
    });
  }

  dispose(): void {
    for (const t of this.timers) this.sim.cancel(t);
    this.timers.clear();
    this.waiting.clear();
    this.unbind();
    this.events.clear();
  }
}

/** A reply as gethostbyname reads it (4.3BSD gethostnamadr.c, getanswer()). */
export function hostentFrom(reply: DnsMessage): { host: HostEnt | null; err: HostError | null } {
  if (reply.rcode === RCODE.NXDOMAIN) return { host: null, err: 'HOST_NOT_FOUND' };
  if (reply.rcode === RCODE.SERVFAIL) return { host: null, err: 'TRY_AGAIN' };
  if (reply.rcode !== RCODE.NOERROR) return { host: null, err: 'NO_RECOVERY' };
  const aliases: string[] = [];
  let name = bareName(reply.questions[0]?.name ?? '');
  const addresses: IpAddr[] = [];
  for (const r of reply.answers) {
    if (r.type === TYPE.CNAME && sameName(r.name, name)) {
      aliases.push(name);
      name = rrTarget(r)!;
    } else if (r.type === TYPE.A && sameName(r.name, name)) addresses.push(rrAddress(r)!);
  }
  if (!addresses.length) return { host: null, err: 'NO_ADDRESS' };
  return { host: { name, aliases, addrtype: 2, length: 4, addresses, via: 'dns' }, err: null };
}

/** For lenses: 'HOST.EXAMPLE.' and its TTL as days, hours, minutes and seconds ('1 d', '59 min 12 s'). */
export function ttlText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s >= 86400 * 365) return `${(s / (86400 * 365)).toFixed(1)} years`;
  if (s >= 86400) {
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    return h ? `${d} d ${h} h` : `${d} d`;
  }
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
  }
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} min ${String(r).padStart(2, '0')} s` : `${m} min`;
  }
  return `${s} s`;
}

/** Throws away the decoder's error for a quick check: is this UDP payload a DNS message? */
export function isDnsPayload(bytes: Uint8Array): boolean {
  try {
    decodeDns(bytes);
    return true;
  } catch {
    return false;
  }
}

/** 'HOST.EXAMPLE.' for a lens. */
export const shownName = fqdn;
