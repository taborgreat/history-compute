/**
 * Zones: the part of the name tree one name server answers for, written as a
 * master file (RFC 1035 §5, the format BIND's named.hosts files used), and
 * the authoritative half of a name server's answer (RFC 1034 §4.3.2). Built
 * at H8.
 *
 *   ; HOST.EXAMPLE: your friend's organization
 *   @       IN  SOA  NS.HOST.EXAMPLE. HOSTMASTER.HOST.EXAMPLE. ( 870815 3600 300 3600000 3600 )
 *           IN  NS   NS.HOST.EXAMPLE.
 *           IN  A    203.0.113.10
 *   NS      IN  A    203.0.113.53
 *
 * A zone holds every record from its top (the "apex": the SOA and the zone's
 * own NS records) down to its cuts, where a subdomain is handed to other
 * servers: there it keeps only the NS records of the cut and the addresses
 * of those servers when they are named inside it ("glue"). Asked about a
 * name below a cut, it answers with a referral: those NS records, and the
 * glue, in the additional section.
 *
 * Master-file rules kept (RFC 1035 §5.1): one record per line, an empty
 * owner meaning the last one, `@` for the origin, names without a final dot
 * taken relative to the origin, `;` comments, parentheses joining lines,
 * quoted strings, `$ORIGIN`, TTL and class in either order and, if left out,
 * the last ones stated; with no TTL ever stated, the SOA's MINIMUM. RFC 1034
 * §6.1: "When a name server loads a zone, it forces the TTL of all
 * authoritative RRs to be at least the MINIMUM field of the SOA". Not built:
 * `$INCLUDE`, wildcards (`*` owners), and the `\` escapes.
 */
import { ip, type IpAddr } from './ip';
import {
  bareName,
  CLASS,
  classOf,
  dnsResponse,
  fqdn,
  isWithin,
  labelsOf,
  nameKey,
  RCODE,
  rrTarget,
  sameName,
  sameRecord,
  TYPE,
  typeOf,
  type DnsMessage,
  type DnsQuestion,
  type DnsRR,
  type RData,
  type SoaData,
} from './dnsmsg';

export class Zone {
  /** The zone's top: '' for the root, 'EXAMPLE', 'HOST.EXAMPLE'. */
  readonly origin: string;
  private records: DnsRR[] = [];
  /** Comments and layout for `text()`: the master file as it was written (kept until an edit). */
  private source: string | null;

  constructor(origin: string, records: DnsRR[] = [], source: string | null = null) {
    this.origin = bareName(origin);
    for (const r of records) this.insert(r);
    this.source = source;
  }

  /** Every record, apex first, in the order added. */
  all(): DnsRR[] {
    return [...this.records];
  }

  get soa(): DnsRR | null {
    return this.records.find((r) => r.type === TYPE.SOA && sameName(r.name, this.origin)) ?? null;
  }

  get soaData(): SoaData | null {
    const s = this.soa;
    return s && s.data.kind === 'SOA' ? s.data : null;
  }

  get serial(): number {
    return this.soaData?.serial ?? 0;
  }

  /** Records at `name` of `type` (TYPE.ANY: all of them). */
  find(name: string, type: number = TYPE.ANY): DnsRR[] {
    const k = nameKey(name);
    return this.records.filter((r) => nameKey(r.name) === k && (type === TYPE.ANY || r.type === type));
  }

  /** Is there a node called `name` (with records of its own, or names below it)? */
  hasName(name: string): boolean {
    const k = nameKey(name);
    return this.records.some((r) => {
      const n = nameKey(r.name);
      return n === k || n.endsWith('.' + k) || k === '';
    });
  }

  /**
   * The cut at or above `name` (below the apex) where the zone hands a
   * subdomain on: its NS records. Null if `name` is answered here.
   */
  cutAbove(name: string): { zone: string; ns: DnsRR[] } | null {
    const labels = labelsOf(name);
    const top = labelsOf(this.origin).length;
    // walk down from just below the apex toward the name: the first node with NS records is the cut
    for (let i = labels.length - top - 1; i >= 0; i--) {
      const node = labels.slice(i).join('.');
      const ns = this.find(node, TYPE.NS);
      if (ns.length) return { zone: node, ns };
    }
    return null;
  }

  /** Is this record answered with authority (not below a cut; a cut's own NS records and glue are not)? */
  isAuthoritative(rr: DnsRR): boolean {
    if (!isWithin(rr.name, this.origin)) return false;
    const cut = this.cutAbove(rr.name);
    return cut === null;
  }

  /** Add a record (a second copy of the same data is ignored). */
  add(rr: DnsRR): void {
    this.insert(rr);
    this.source = null;
  }

  private insert(rr: DnsRR): void {
    const r: DnsRR = { ...rr, name: bareName(rr.name) };
    if (!isWithin(r.name, this.origin)) throw new Error(`${fqdn(r.name)} is outside the zone ${fqdn(this.origin)}`);
    if (this.records.some((x) => sameRecord(x, r))) return;
    this.records.push(r);
  }

  /** Put new records in place of all the records at `name` of `type` (an edit to the zone file). */
  replace(name: string, type: number, rrs: DnsRR[]): void {
    const k = nameKey(name);
    const i = this.records.findIndex((r) => nameKey(r.name) === k && r.type === type);
    this.records = this.records.filter((r) => !(nameKey(r.name) === k && r.type === type));
    const at = i < 0 ? this.records.length : Math.min(i, this.records.length);
    this.records.splice(at, 0, ...rrs.map((r) => ({ ...r, name: bareName(r.name) })));
    this.source = null;
  }

  /** Add one to the serial (the zone's version number: a secondary copies the zone again when it grows). */
  bumpSerial(to?: number): number {
    const s = this.soa;
    if (!s || s.data.kind !== 'SOA') return 0;
    const next = to ?? s.data.serial + 1;
    s.data = { ...s.data, serial: next >>> 0 };
    this.source = null;
    return next;
  }

  /** The least TTL its records go out with (RFC 1034 §6.1), or the SOA's MINIMUM. */
  get minimum(): number {
    return this.soaData?.minimum ?? 0;
  }

  /** A record as it leaves this zone: an authoritative one with a TTL no less than the MINIMUM. */
  served(rr: DnsRR): DnsRR {
    const min = this.minimum;
    return this.isAuthoritative(rr) && rr.ttl < min ? { ...rr, ttl: min } : { ...rr };
  }

  /** The zone as a master file: as it was written, or rebuilt after an edit. */
  text(): string {
    return this.source ?? zoneFileText(this);
  }

  /** A copy (a secondary server's, or a test's). */
  clone(): Zone {
    return new Zone(this.origin, this.records.map((r) => ({ ...r, data: { ...r.data } as RData })), this.source);
  }
}

/** Write a zone back out as a master file, names relative to its origin. */
export function zoneFileText(z: Zone): string {
  const rel = (n: string) => {
    const b = bareName(n);
    if (nameKey(b) === nameKey(z.origin)) return '@';
    if (z.origin && nameKey(b).endsWith('.' + nameKey(z.origin))) return b.slice(0, b.length - z.origin.length - 1);
    return fqdn(b);
  };
  const lines: string[] = [`$ORIGIN ${fqdn(z.origin)}`];
  let last = '';
  for (const r of z.all()) {
    const owner = rel(r.name);
    const shownOwner = owner === last ? '' : owner;
    last = owner;
    const type = r.type === TYPE.SOA ? 'SOA' : (Object.entries(TYPE).find(([, v]) => v === r.type)?.[0] ?? String(r.type));
    let data: string;
    if (r.data.kind === 'SOA') {
      const d = r.data;
      data = `${fqdn(d.mname)} ${fqdn(d.rname)} (\n\t\t\t${d.serial}\t; serial\n\t\t\t${d.refresh}\t; refresh\n\t\t\t${d.retry}\t; retry\n\t\t\t${d.expire}\t; expire\n\t\t\t${d.minimum} )\t; minimum`;
    } else if (r.data.kind === 'name') data = fqdn(r.data.name);
    else if (r.data.kind === 'A') data = ipDotted(r.data.address);
    else if (r.data.kind === 'MX') data = `${r.data.preference} ${fqdn(r.data.exchange)}`;
    else if (r.data.kind === 'HINFO') data = `${q(r.data.cpu)} ${q(r.data.os)}`;
    else if (r.data.kind === 'TXT') data = r.data.texts.map((t) => `"${t}"`).join(' ');
    else data = '';
    lines.push(`${shownOwner}\t${r.ttl}\tIN\t${type}\t${data}`);
  }
  return lines.join('\n') + '\n';
}

function q(s: string): string {
  return /\s/.test(s) ? `"${s}"` : s;
}

function ipDotted(a: IpAddr): string {
  return [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');
}

// ---- the master file -------------------------------------------------------------------------------------------------------------

export interface MasterFileError {
  line: number;
  text: string;
  why: string;
}

/** Tokens of one entry: words and quoted strings, the line it began on, whether it began with a blank. */
interface Entry {
  line: number;
  blankOwner: boolean;
  tokens: { t: string; quoted: boolean }[];
  text: string;
}

function entriesOf(text: string, errors: MasterFileError[]): Entry[] {
  const out: Entry[] = [];
  const lines = text.split(/\r?\n/);
  let cur: Entry | null = null;
  let depth = 0;
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln];
    if (!cur) cur = { line: ln + 1, blankOwner: /^[ \t]/.test(raw), tokens: [], text: raw };
    else cur.text += '\n' + raw;
    let i = 0;
    while (i < raw.length) {
      const c = raw[i];
      if (c === ';') break;
      if (c === ' ' || c === '\t') {
        i++;
        continue;
      }
      if (c === '(') {
        depth++;
        i++;
        continue;
      }
      if (c === ')') {
        depth = Math.max(0, depth - 1);
        i++;
        continue;
      }
      if (c === '"') {
        let j = i + 1;
        let s = '';
        while (j < raw.length && raw[j] !== '"') {
          if (raw[j] === '\\' && j + 1 < raw.length) j++;
          s += raw[j++];
        }
        if (j >= raw.length) errors.push({ line: ln + 1, text: raw, why: 'a quoted string is not closed' });
        cur.tokens.push({ t: s, quoted: true });
        i = j + 1;
        continue;
      }
      let j = i;
      while (j < raw.length && !' \t;()"'.includes(raw[j])) j++;
      cur.tokens.push({ t: raw.slice(i, j), quoted: false });
      i = j;
    }
    if (depth === 0) {
      if (cur.tokens.length) out.push(cur);
      cur = null;
    }
  }
  if (cur && cur.tokens.length) {
    errors.push({ line: cur.line, text: cur.text, why: 'a parenthesis is not closed' });
    out.push(cur);
  }
  return out;
}

/**
 * Read a master file into a zone. `origin` is the zone's top (the file's
 * starting $ORIGIN). Errors are collected, not thrown; a record that can't
 * be read is left out.
 */
export function parseMasterFile(text: string, origin: string): { zone: Zone; errors: MasterFileError[] } {
  const errors: MasterFileError[] = [];
  const zoneOrigin = bareName(origin);
  let cur = zoneOrigin;
  let owner: string | null = null;
  let lastTtl: number | null = null;
  let lastClass: number = CLASS.IN;
  const rrs: DnsRR[] = [];
  const abs = (n: string): string => {
    if (n === '@') return cur;
    if (n.endsWith('.')) return bareName(n);
    return cur ? `${n}.${cur}` : n;
  };
  for (const e of entriesOf(text, errors)) {
    const toks = e.tokens;
    const fail = (why: string) => errors.push({ line: e.line, text: e.text, why });
    if (!toks[0].quoted && toks[0].t.toUpperCase() === '$ORIGIN') {
      if (!toks[1]) fail('$ORIGIN needs a name');
      else cur = abs(toks[1].t);
      continue;
    }
    if (!toks[0].quoted && toks[0].t.startsWith('$')) {
      fail(`${toks[0].t} is not supported here`);
      continue;
    }
    let i = 0;
    if (!e.blankOwner) {
      owner = abs(toks[0].t);
      i = 1;
    }
    if (owner === null) {
      fail('a record with no owner name before it');
      continue;
    }
    // [TTL] [class] or [class] [TTL], then the type
    let ttl: number | null = null;
    let cls: number | null = null;
    for (let k = 0; k < 2 && i < toks.length; k++) {
      const t = toks[i].t;
      if (ttl === null && /^\d+$/.test(t)) {
        ttl = Number(t);
        i++;
      } else if (cls === null && (t.toUpperCase() === 'IN' || t.toUpperCase() === 'CS' || t.toUpperCase() === 'CH')) {
        cls = classOf(t)!;
        i++;
      }
    }
    const typeTok = toks[i]?.t;
    const type = typeTok ? typeOf(typeTok) : undefined;
    if (type === undefined) {
      fail(`no record type${typeTok ? ` (read "${typeTok}")` : ''}`);
      continue;
    }
    i++;
    const args = toks.slice(i).map((x) => x.t);
    if (ttl !== null) lastTtl = ttl;
    if (cls !== null) lastClass = cls;
    let data: RData;
    try {
      data = rdataFrom(type, args, abs);
    } catch (err) {
      fail((err as Error).message);
      continue;
    }
    const name = owner;
    if (!isWithin(name, zoneOrigin)) {
      fail(`${fqdn(name)} is outside the zone ${fqdn(zoneOrigin)}`);
      continue;
    }
    rrs.push({ name, type, class: cls ?? lastClass, ttl: ttl ?? lastTtl ?? -1, data });
  }
  const soa = rrs.find((r) => r.type === TYPE.SOA && sameName(r.name, zoneOrigin));
  if (!soa) errors.push({ line: 0, text: '', why: `no SOA record at the top of ${fqdn(zoneOrigin)}` });
  const min = soa && soa.data.kind === 'SOA' ? soa.data.minimum : 0;
  for (const r of rrs) if (r.ttl < 0) r.ttl = min;
  const zone = new Zone(zoneOrigin, rrs, text);
  // RFC 1034 §6.1: authoritative records go out with at least the MINIMUM (served() applies it);
  // the stored TTLs stay as written, so the file reads back as it was
  return { zone, errors };
}

function rdataFrom(type: number, a: string[], abs: (n: string) => string): RData {
  const need = (n: number) => {
    if (a.length < n) throw new Error(`${Object.entries(TYPE).find(([, v]) => v === type)?.[0]} needs ${n} field${n === 1 ? '' : 's'}`);
  };
  switch (type) {
    case TYPE.A:
      need(1);
      return { kind: 'A', address: ip(a[0]) };
    case TYPE.NS:
    case TYPE.CNAME:
    case TYPE.PTR:
    case TYPE.MB:
    case TYPE.MD:
    case TYPE.MF:
    case TYPE.MG:
    case TYPE.MR:
      need(1);
      return { kind: 'name', name: abs(a[0]) };
    case TYPE.SOA: {
      need(7);
      const n = a.slice(2, 7).map((x) => {
        if (!/^\d+$/.test(x)) throw new Error(`SOA field "${x}" is not a number`);
        return Number(x) >>> 0;
      });
      return { kind: 'SOA', mname: abs(a[0]), rname: abs(a[1]), serial: n[0], refresh: n[1], retry: n[2], expire: n[3], minimum: n[4] };
    }
    case TYPE.MX:
      need(2);
      return { kind: 'MX', preference: Number(a[0]), exchange: abs(a[1]) };
    case TYPE.HINFO:
      need(2);
      return { kind: 'HINFO', cpu: a[0], os: a[1] };
    case TYPE.TXT:
      need(1);
      return { kind: 'TXT', texts: a };
    default:
      throw new Error(`records of type ${type} can't be written in a zone file here`);
  }
}

// ---- the authoritative answer (RFC 1034 §4.3.2) ------------------------------------------------------------------------------------

/** The zone, among those a server holds, that is the nearest ancestor of `name`. */
export function nearestZone(zones: readonly Zone[], name: string): Zone | null {
  let best: Zone | null = null;
  for (const z of zones) {
    if (!isWithin(name, z.origin)) continue;
    if (!best || labelsOf(z.origin).length > labelsOf(best.origin).length) best = z;
  }
  return best;
}

/** The address records a server can add for a name (its own zones' data, or glue), for the additional section. */
function addressesFor(zones: readonly Zone[], host: string): DnsRR[] {
  for (const z of zones) {
    if (!isWithin(host, z.origin)) continue;
    const a = z.find(host, TYPE.A);
    if (a.length) return a.map((r) => z.served(r));
  }
  return [];
}

/**
 * Answer a question from the zones a server holds, or return null if none
 * of them covers it (the server then looks in its cache, recurses, or refers
 * the asker upward). RFC 1034 §4.3.2, steps 2, 3 and 6:
 *  - the whole name found: its records of the type asked (AA); a CNAME
 *    instead, followed if the canonical name is here too; none: an empty
 *    answer with the SOA in the authority section
 *  - a cut on the way down: a referral, the cut's NS records in the
 *    authority section and their addresses (glue) in the additional
 *  - a label that isn't there: "no such name" (AA), with the SOA
 */
export function authoritativeAnswer(zones: readonly Zone[], query: DnsMessage): DnsMessage | null {
  const q: DnsQuestion | undefined = query.questions[0];
  if (!q) return { ...dnsResponse(query), rcode: RCODE.FORMERR };
  const zone = nearestZone(zones, q.name);
  if (!zone) return null;
  const res = dnsResponse(query, { aa: true });
  let name = bareName(q.name);
  const seen = new Set<string>();
  let z: Zone | null = zone;
  while (z) {
    const cut = z.cutAbove(name);
    if (cut) {
      // a referral: this server doesn't hold that part of the tree (AA stays only for a CNAME already answered)
      if (!res.answers.length) res.aa = false;
      res.authority.push(...cut.ns.map((r) => ({ ...r })));
      for (const ns of cut.ns) res.additional.push(...addressesFor(zones, rrTarget(ns)!).filter((a) => !res.additional.some((x) => sameRecord(x, a))));
      return res;
    }
    const here = z.find(name);
    if (!here.length && !z.hasName(name)) {
      if (!res.answers.length) res.rcode = RCODE.NXDOMAIN;
      if (z.soa) res.authority.push(z.served(z.soa));
      return res;
    }
    const want = here.filter((r) => q.type === TYPE.ANY || r.type === q.type);
    if (want.length) {
      res.answers.push(...want.map((r) => z!.served(r)));
      break;
    }
    const cname = here.find((r) => r.type === TYPE.CNAME);
    if (cname && q.type !== TYPE.CNAME) {
      res.answers.push(z.served(cname));
      const target = rrTarget(cname)!;
      if (seen.has(nameKey(target))) break;
      seen.add(nameKey(target));
      name = target;
      z = nearestZone(zones, name);
      continue;
    }
    // the name is here but has nothing of that type
    if (!res.answers.length && z.soa) res.authority.push(z.served(z.soa));
    break;
  }
  // step 6: addresses for the names NS and MX records give, where this server has them
  for (const r of res.answers) {
    if (r.type !== TYPE.NS && r.type !== TYPE.MX) continue;
    for (const a of addressesFor(zones, rrTarget(r)!)) if (!res.additional.some((x) => sameRecord(x, a))) res.additional.push(a);
  }
  if (res.answers.length) {
    // the zone's own NS records go in the authority section of an answer (as BIND did)
    const top = nearestZone(zones, res.answers[res.answers.length - 1].name);
    if (top && !res.authority.length) {
      const ns = top.find(top.origin, TYPE.NS).map((r) => top.served(r));
      res.authority.push(...ns);
      for (const n of ns) for (const a of addressesFor(zones, rrTarget(n)!)) if (!res.additional.some((x) => sameRecord(x, a))) res.additional.push(a);
    }
  }
  return res;
}
