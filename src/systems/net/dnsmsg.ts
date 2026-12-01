/**
 * DNS messages (Paul Mockapetris, RFC 882 and 883, November 1983; RFC 973,
 * January 1986; RFC 1034 and 1035, November 1987), byte for byte. Built at H8;
 * used by H9 (the browser looks up info.cern.ch), H7 and I5 (gethostbyname on
 * Unix) and Z.
 *
 * One format for questions and answers (RFC 1035 §4.1):
 *
 *   header      ID (16) · QR, OPCODE (4), AA, TC, RD, RA, Z (3), RCODE (4) · QDCOUNT · ANCOUNT · NSCOUNT · ARCOUNT
 *   question    QNAME (labels) · QTYPE (16) · QCLASS (16)
 *   answer      resource records: NAME · TYPE · CLASS · TTL (32) · RDLENGTH (16) · RDATA
 *   authority   resource records (a referral's NS records go here)
 *   additional  resource records (the referral's glue: the name servers' addresses)
 *
 * A name is a sequence of labels, each a length byte and that many bytes,
 * ending with the zero-length root label. A name (or its tail) already in the
 * message may be replaced by a pointer: two bytes with the top two bits set
 * and a 14-bit offset (RFC 883 already had them). Messages travel in UDP
 * datagrams to port 53 and are at most 512 bytes; a longer one is cut short
 * and marked TC.
 *
 * RFC 883 had the same 12-byte header; its opcodes 2 and 3 were "completion
 * queries", deleted in 1987 (RFC 1035's 2 is STATUS). Its TTL, SERIAL and
 * MINIMUM were 16 bits until RFC 973 widened them to 32 in January 1986.
 *
 * Names are kept as written ('HOST.EXAMPLE', '' for the root) and compared
 * without regard to case, as RFC 1034 says.
 */
import { ipText, type IpAddr } from './ip';

export const DNS_PORT = 53;
/** RFC 883 and 1035: UDP messages are 512 octets or less. */
export const DNS_UDP_MAX = 512;
export const DNS_HEADER_BYTES = 12;

/** RR types (RFC 1035 §3.2.2; MX from RFC 973 and 974, 1986; TXT new in 1987). QTYPEs AXFR…ANY (§3.2.3). */
export const TYPE = {
  A: 1,
  NS: 2,
  MD: 3,
  MF: 4,
  CNAME: 5,
  SOA: 6,
  MB: 7,
  MG: 8,
  MR: 9,
  NULL: 10,
  WKS: 11,
  PTR: 12,
  HINFO: 13,
  MINFO: 14,
  MX: 15,
  TXT: 16,
  AXFR: 252,
  MAILB: 253,
  MAILA: 254,
  ANY: 255,
} as const;

/** Classes (§3.2.4): the Internet, CSNET, CHAOS; QCLASS * (§3.2.5). */
export const CLASS = { IN: 1, CS: 2, CH: 3, ANY: 255 } as const;

/** Opcodes: RFC 1035 (QUERY, IQUERY, STATUS). RFC 883's completion queries (2, 3) were deleted in 1987. */
export const OPCODE = { QUERY: 0, IQUERY: 1, STATUS: 2 } as const;

/** Response codes (RFC 883 and 1035 alike). */
export const RCODE = { NOERROR: 0, FORMERR: 1, SERVFAIL: 2, NXDOMAIN: 3, NOTIMP: 4, REFUSED: 5 } as const;

const TYPE_NAMES = new Map<number, string>(Object.entries(TYPE).map(([k, v]) => [v, k === 'ANY' ? '*' : k]));
const CLASS_NAMES = new Map<number, string>(Object.entries(CLASS).map(([k, v]) => [v, k === 'ANY' ? '*' : k]));
const RCODE_NAMES = ['no error', 'format error', 'server failure', 'no such name', 'not implemented', 'refused'];

export function typeName(t: number): string {
  return TYPE_NAMES.get(t) ?? `TYPE${t}`;
}
export function className(c: number): string {
  return CLASS_NAMES.get(c) ?? `CLASS${c}`;
}
export function rcodeName(r: number): string {
  return RCODE_NAMES[r] ?? `rcode ${r}`;
}
/** 'A' → 1, 'MX' → 15 (for master files and lenses). */
export function typeOf(name: string): number | undefined {
  const k = name.toUpperCase();
  return k === '*' ? TYPE.ANY : (TYPE as Record<string, number>)[k];
}
export function classOf(name: string): number | undefined {
  const k = name.toUpperCase();
  return k === '*' ? CLASS.ANY : (CLASS as Record<string, number>)[k];
}

// ---- names ------------------------------------------------------------------------------------------------------------------

/** A name without its final dot: 'HOST.EXAMPLE.' → 'HOST.EXAMPLE'; '.' → '' (the root). */
export function bareName(n: string): string {
  const s = n.trim();
  if (s === '.' || s === '') return '';
  return s.endsWith('.') ? s.slice(0, -1) : s;
}

/** The form names are compared in (RFC 1034: case does not matter). */
export function nameKey(n: string): string {
  return bareName(n).toLowerCase();
}

export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

/** The labels of a name, leftmost first ('' has none). */
export function labelsOf(n: string): string[] {
  const b = bareName(n);
  return b ? b.split('.') : [];
}

/** Is `name` inside the domain `zone` (the zone itself included)? Every name is inside the root. */
export function isWithin(name: string, zone: string): boolean {
  const n = nameKey(name);
  const z = nameKey(zone);
  return z === '' || n === z || n.endsWith('.' + z);
}

/** The domain one label up: 'NS.HOST.EXAMPLE' → 'HOST.EXAMPLE'; 'EXAMPLE' → ''; '' → null. */
export function parentOf(n: string): string | null {
  const b = bareName(n);
  if (!b) return null;
  const i = b.indexOf('.');
  return i < 0 ? '' : b.slice(i + 1);
}

/** How many labels deep: '' 0, 'EXAMPLE' 1, 'HOST.EXAMPLE' 2. */
export function depthOf(n: string): number {
  return labelsOf(n).length;
}

/** A name as written in a zone file or on a diagram: with its final dot ('.' for the root). */
export function fqdn(n: string): string {
  const b = bareName(n);
  return b ? b + '.' : '.';
}

/** RFC 1035 §2.3.4: labels of 63 octets or less, names of 255 or less. */
export function checkName(n: string): string | null {
  const labels = labelsOf(n);
  let len = 1;
  for (const l of labels) {
    if (!l.length) return `empty label in ${n}`;
    if (l.length > 63) return `label longer than 63 octets in ${n}`;
    len += l.length + 1;
  }
  return len > 255 ? `name longer than 255 octets: ${n}` : null;
}

// ---- resource records -----------------------------------------------------------------------------------------------------------

export interface SoaData {
  /** The primary server for the zone. */
  mname: string;
  /** The mailbox of the person responsible, written as a name: HOSTMASTER.SRI-NIC.ARPA. */
  rname: string;
  serial: number;
  /** Seconds: how often a secondary checks the serial, how soon it tries again, when it stops answering, the least TTL. */
  refresh: number;
  retry: number;
  expire: number;
  minimum: number;
}

export type RData =
  | { kind: 'A'; address: IpAddr }
  /** NS, CNAME, PTR, MB, MD, MF, MG, MR: one domain name. */
  | { kind: 'name'; name: string }
  | ({ kind: 'SOA' } & SoaData)
  | { kind: 'MX'; preference: number; exchange: string }
  | { kind: 'HINFO'; cpu: string; os: string }
  | { kind: 'TXT'; texts: string[] }
  | { kind: 'raw'; bytes: Uint8Array };

export interface DnsRR {
  name: string;
  type: number;
  class: number;
  /** Seconds this record may be kept in a cache. */
  ttl: number;
  data: RData;
}

/** The types whose RDATA is a single name. */
const NAME_TYPES = new Set<number>([TYPE.NS, TYPE.CNAME, TYPE.PTR, TYPE.MB, TYPE.MD, TYPE.MF, TYPE.MG, TYPE.MR]);

export const rrA = (name: string, address: IpAddr, ttl: number): DnsRR => ({ name: bareName(name), type: TYPE.A, class: CLASS.IN, ttl, data: { kind: 'A', address } });
export const rrNS = (name: string, host: string, ttl: number): DnsRR => ({ name: bareName(name), type: TYPE.NS, class: CLASS.IN, ttl, data: { kind: 'name', name: bareName(host) } });
export const rrCNAME = (name: string, target: string, ttl: number): DnsRR => ({ name: bareName(name), type: TYPE.CNAME, class: CLASS.IN, ttl, data: { kind: 'name', name: bareName(target) } });

/** The address an A record holds, or null. */
export function rrAddress(rr: DnsRR): IpAddr | null {
  return rr.data.kind === 'A' ? rr.data.address : null;
}

/** The name an NS, CNAME, PTR (…) or MX record points at, or null. */
export function rrTarget(rr: DnsRR): string | null {
  if (rr.data.kind === 'name') return rr.data.name;
  if (rr.data.kind === 'MX') return rr.data.exchange;
  return null;
}

/** The RDATA as a zone file writes it: '203.0.113.10', 'NS.HOST.EXAMPLE.', 'VAX-11/750 UNIX'. */
export function rdataText(rr: DnsRR): string {
  const d = rr.data;
  switch (d.kind) {
    case 'A':
      return ipText(d.address);
    case 'name':
      return fqdn(d.name);
    case 'SOA':
      return `${fqdn(d.mname)} ${fqdn(d.rname)} ( ${d.serial} ${d.refresh} ${d.retry} ${d.expire} ${d.minimum} )`;
    case 'MX':
      return `${d.preference} ${fqdn(d.exchange)}`;
    case 'HINFO':
      return `${quoteIfNeeded(d.cpu)} ${quoteIfNeeded(d.os)}`;
    case 'TXT':
      return d.texts.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(' ');
    case 'raw':
      return `\\# ${d.bytes.length} ${Array.from(d.bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
}

function quoteIfNeeded(s: string): string {
  return /[\s;()"]/.test(s) || s === '' ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/** A whole record in master-file form: 'HOST.EXAMPLE.  3600  IN  A  203.0.113.10'. */
export function rrText(rr: DnsRR, o: { ttl?: boolean } = {}): string {
  return [fqdn(rr.name), o.ttl === false ? null : String(rr.ttl), className(rr.class), typeName(rr.type), rdataText(rr)].filter((x) => x !== null).join('  ');
}

/** The short form for diagrams: 'HOST.EXAMPLE A 203.0.113.10'. */
export function rrShort(rr: DnsRR): string {
  return `${bareName(rr.name) || '.'} ${typeName(rr.type)} ${rr.data.kind === 'SOA' ? `${fqdn(rr.data.mname)} serial ${rr.data.serial}` : rdataText(rr)}`;
}

/** Two records hold the same data (TTL aside). */
export function sameRecord(a: DnsRR, b: DnsRR): boolean {
  return sameName(a.name, b.name) && a.type === b.type && a.class === b.class && rdataKey(a) === rdataKey(b);
}

function rdataKey(rr: DnsRR): string {
  const d = rr.data;
  if (d.kind === 'name') return nameKey(d.name);
  if (d.kind === 'MX') return `${d.preference} ${nameKey(d.exchange)}`;
  if (d.kind === 'SOA') return `${nameKey(d.mname)} ${nameKey(d.rname)} ${d.serial}`;
  return rdataText(rr).toLowerCase();
}

// ---- the message ------------------------------------------------------------------------------------------------------------------

export interface DnsHeader {
  id: number;
  /** A response (true) or a query. */
  qr: boolean;
  opcode: number;
  /** Authoritative answer: the server answering holds the zone. */
  aa: boolean;
  /** Truncated: the message didn't fit. */
  tc: boolean;
  /** Recursion desired: "find the answer for me" (a stub resolver sets it). */
  rd: boolean;
  /** Recursion available: this server will do that. */
  ra: boolean;
  /** Reserved: zero. */
  z: number;
  rcode: number;
}

export interface DnsQuestion {
  name: string;
  type: number;
  class: number;
}

export interface DnsMessage extends DnsHeader {
  questions: DnsQuestion[];
  answers: DnsRR[];
  authority: DnsRR[];
  additional: DnsRR[];
}

/** A query for one name (RD as given, ID as given). */
export function dnsQuery(id: number, name: string, type: number, o: { rd?: boolean; class?: number } = {}): DnsMessage {
  return {
    id: id & 0xffff,
    qr: false,
    opcode: OPCODE.QUERY,
    aa: false,
    tc: false,
    rd: o.rd ?? false,
    ra: false,
    z: 0,
    rcode: RCODE.NOERROR,
    questions: [{ name: bareName(name), type, class: o.class ?? CLASS.IN }],
    answers: [],
    authority: [],
    additional: [],
  };
}

/** The empty response to a query: same ID, question and RD. */
export function dnsResponse(q: DnsMessage, o: Partial<DnsHeader> = {}): DnsMessage {
  return {
    id: q.id,
    qr: true,
    opcode: q.opcode,
    aa: false,
    tc: false,
    rd: q.rd,
    ra: false,
    z: 0,
    rcode: RCODE.NOERROR,
    questions: q.questions.map((x) => ({ ...x })),
    answers: [],
    authority: [],
    additional: [],
    ...o,
  };
}

// ---- to bytes and back ---------------------------------------------------------------------------------------------------------------

class Writer {
  bytes: number[] = [];
  /** Name tails already written, and where (for compression; matched exactly, so every name keeps the case it was written in). */
  private readonly names = new Map<string, number>();
  constructor(private readonly compress: boolean) {}

  u8(v: number): void {
    this.bytes.push(v & 0xff);
  }
  u16(v: number): void {
    this.bytes.push((v >>> 8) & 0xff, v & 0xff);
  }
  u32(v: number): void {
    this.bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  set16(at: number, v: number): void {
    this.bytes[at] = (v >>> 8) & 0xff;
    this.bytes[at + 1] = v & 0xff;
  }
  /** RFC 1035 §4.1.4: a sequence of labels, or labels ending in a pointer to a tail already written. */
  name(n: string): void {
    const labels = labelsOf(n);
    for (let i = 0; i < labels.length; i++) {
      const tail = labels.slice(i).join('.');
      const at = this.compress ? this.names.get(tail) : undefined;
      if (at !== undefined) {
        this.u16(0xc000 | at);
        return;
      }
      if (this.compress && this.bytes.length < 0x3fff) this.names.set(tail, this.bytes.length);
      const l = labels[i];
      this.u8(l.length);
      for (let k = 0; k < l.length; k++) this.u8(l.charCodeAt(k));
    }
    this.u8(0);
  }
  charString(s: string): void {
    const t = s.slice(0, 255);
    this.u8(t.length);
    for (let k = 0; k < t.length; k++) this.u8(t.charCodeAt(k));
  }
}

function writeRR(w: Writer, rr: DnsRR): void {
  w.name(rr.name);
  w.u16(rr.type);
  w.u16(rr.class);
  w.u32(rr.ttl >>> 0);
  const lenAt = w.bytes.length;
  w.u16(0);
  const start = w.bytes.length;
  const d = rr.data;
  switch (d.kind) {
    case 'A':
      w.u32(d.address >>> 0);
      break;
    case 'name':
      w.name(d.name);
      break;
    case 'SOA':
      w.name(d.mname);
      w.name(d.rname);
      w.u32(d.serial);
      w.u32(d.refresh);
      w.u32(d.retry);
      w.u32(d.expire);
      w.u32(d.minimum);
      break;
    case 'MX':
      w.u16(d.preference);
      w.name(d.exchange);
      break;
    case 'HINFO':
      w.charString(d.cpu);
      w.charString(d.os);
      break;
    case 'TXT':
      for (const t of d.texts) w.charString(t);
      break;
    case 'raw':
      for (const b of d.bytes) w.u8(b);
      break;
  }
  w.set16(lenAt, w.bytes.length - start);
}

/**
 * The message as bytes (RFC 1035 §4.1), names compressed. With `limit`
 * (512 for UDP), records that don't fit are left off the end and TC is set.
 */
export function encodeDns(m: DnsMessage, o: { compress?: boolean; limit?: number } = {}): Uint8Array {
  const compress = o.compress ?? true;
  const build = (an: number, ns: number, ar: number, tc: boolean): number[] => {
    const w = new Writer(compress);
    w.u16(m.id);
    w.u8((m.qr ? 0x80 : 0) | ((m.opcode & 0xf) << 3) | (m.aa ? 0x04 : 0) | (tc || m.tc ? 0x02 : 0) | (m.rd ? 0x01 : 0));
    w.u8((m.ra ? 0x80 : 0) | ((m.z & 0x7) << 4) | (m.rcode & 0xf));
    w.u16(m.questions.length);
    w.u16(an);
    w.u16(ns);
    w.u16(ar);
    for (const q of m.questions) {
      w.name(q.name);
      w.u16(q.type);
      w.u16(q.class);
    }
    for (const rr of m.answers.slice(0, an)) writeRR(w, rr);
    for (const rr of m.authority.slice(0, ns)) writeRR(w, rr);
    for (const rr of m.additional.slice(0, ar)) writeRR(w, rr);
    return w.bytes;
  };
  let an = m.answers.length;
  let ns = m.authority.length;
  let ar = m.additional.length;
  let out = build(an, ns, ar, false);
  if (o.limit !== undefined && out.length > o.limit) {
    // leave records off the end until it fits: the additional section first, then authority, then answers
    while (out.length > o.limit && an + ns + ar > 0) {
      if (ar) ar--;
      else if (ns) ns--;
      else an--;
      out = build(an, ns, ar, true);
    }
  }
  return Uint8Array.from(out);
}

class Reader {
  at = 0;
  constructor(readonly b: Uint8Array) {}
  need(n: number): void {
    if (this.at + n > this.b.length) throw new Error(`DNS message too short: wanted ${n} bytes at ${this.at} of ${this.b.length}`);
  }
  u8(): number {
    this.need(1);
    return this.b[this.at++];
  }
  u16(): number {
    this.need(2);
    const v = (this.b[this.at] << 8) | this.b[this.at + 1];
    this.at += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = ((this.b[this.at] << 24) | (this.b[this.at + 1] << 16) | (this.b[this.at + 2] << 8) | this.b[this.at + 3]) >>> 0;
    this.at += 4;
    return v;
  }
  /** Labels, following pointers (a pointer must point backward, so a loop can't happen). */
  name(): string {
    const labels: string[] = [];
    let at = this.at;
    let jumped = false;
    let hops = 0;
    for (;;) {
      if (at >= this.b.length) throw new Error('DNS name runs off the end of the message');
      const len = this.b[at];
      if ((len & 0xc0) === 0xc0) {
        if (at + 1 >= this.b.length) throw new Error('DNS pointer runs off the end of the message');
        const to = ((len & 0x3f) << 8) | this.b[at + 1];
        if (!jumped) this.at = at + 2;
        jumped = true;
        if (to >= at || ++hops > 64) throw new Error('DNS pointer does not point back');
        at = to;
        continue;
      }
      if (len & 0xc0) throw new Error(`DNS label length ${len}: the top bits are reserved`);
      if (len === 0) {
        if (!jumped) this.at = at + 1;
        break;
      }
      if (at + 1 + len > this.b.length) throw new Error('DNS label runs off the end of the message');
      labels.push(String.fromCharCode(...this.b.subarray(at + 1, at + 1 + len)));
      at += 1 + len;
    }
    return labels.join('.');
  }
  charString(end: number): string {
    const n = this.u8();
    if (this.at + n > end) throw new Error('DNS character string runs past its record');
    const s = String.fromCharCode(...this.b.subarray(this.at, this.at + n));
    this.at += n;
    return s;
  }
}

function readRR(r: Reader): DnsRR {
  const name = r.name();
  const type = r.u16();
  const cls = r.u16();
  const ttl = r.u32();
  const len = r.u16();
  r.need(len);
  const end = r.at + len;
  let data: RData;
  if (type === TYPE.A && cls === CLASS.IN && len === 4) data = { kind: 'A', address: r.u32() };
  else if (NAME_TYPES.has(type)) data = { kind: 'name', name: r.name() };
  else if (type === TYPE.SOA) data = { kind: 'SOA', mname: r.name(), rname: r.name(), serial: r.u32(), refresh: r.u32(), retry: r.u32(), expire: r.u32(), minimum: r.u32() };
  else if (type === TYPE.MX) data = { kind: 'MX', preference: r.u16(), exchange: r.name() };
  else if (type === TYPE.HINFO) data = { kind: 'HINFO', cpu: r.charString(end), os: r.charString(end) };
  else if (type === TYPE.TXT) {
    const texts: string[] = [];
    while (r.at < end) texts.push(r.charString(end));
    data = { kind: 'TXT', texts };
  } else data = { kind: 'raw', bytes: r.b.slice(r.at, end) };
  if (r.at !== end) throw new Error(`DNS record for ${name} ${typeName(type)}: RDLENGTH ${len} but its data took ${r.at - (end - len)} bytes`);
  return { name, type, class: cls, ttl, data };
}

/** Read a message back from its bytes. Throws on a malformed one (a server answers that with FORMERR). */
export function decodeDns(bytes: Uint8Array): DnsMessage {
  const r = new Reader(bytes);
  const id = r.u16();
  const f1 = r.u8();
  const f2 = r.u8();
  const qd = r.u16();
  const an = r.u16();
  const ns = r.u16();
  const ar = r.u16();
  const questions: DnsQuestion[] = [];
  for (let i = 0; i < qd; i++) questions.push({ name: r.name(), type: r.u16(), class: r.u16() });
  const answers: DnsRR[] = [];
  const authority: DnsRR[] = [];
  const additional: DnsRR[] = [];
  for (let i = 0; i < an; i++) answers.push(readRR(r));
  for (let i = 0; i < ns; i++) authority.push(readRR(r));
  for (let i = 0; i < ar; i++) additional.push(readRR(r));
  return {
    id,
    qr: (f1 & 0x80) !== 0,
    opcode: (f1 >>> 3) & 0xf,
    aa: (f1 & 0x04) !== 0,
    tc: (f1 & 0x02) !== 0,
    rd: (f1 & 0x01) !== 0,
    ra: (f2 & 0x80) !== 0,
    z: (f2 >>> 4) & 0x7,
    rcode: f2 & 0xf,
    questions,
    answers,
    authority,
    additional,
  };
}

/** A message, or null if the bytes aren't one. */
export function tryDecodeDns(bytes: Uint8Array): DnsMessage | null {
  try {
    return decodeDns(bytes);
  } catch {
    return null;
  }
}

// ---- for lenses ---------------------------------------------------------------------------------------------------------------------

export type DnsKind = 'query' | 'answer' | 'referral' | 'no such name' | 'no data' | 'failure';

/** What a message is: a question, an answer, a referral (a closer zone's servers), a name error, an empty answer, a failure. */
export function dnsKind(m: DnsMessage): DnsKind {
  if (!m.qr) return 'query';
  if (m.rcode === RCODE.NXDOMAIN) return 'no such name';
  if (m.rcode !== RCODE.NOERROR) return 'failure';
  if (m.answers.length) return 'answer';
  if (m.authority.some((r) => r.type === TYPE.NS)) return 'referral';
  return 'no data';
}

/** Colours the lenses use: a question yellow, an answer green, a referral amber, a name error red. */
export function dnsColor(m: DnsMessage): string {
  switch (dnsKind(m)) {
    case 'query':
      return '#ffe066';
    case 'answer':
      return '#7ee081';
    case 'referral':
      return '#ffb347';
    case 'no such name':
    case 'failure':
      return '#ff8f8f';
    case 'no data':
      return '#c9c2b4';
  }
}

/** The zone a referral hands on to (its NS records' owner), or null. */
export function referralZone(m: DnsMessage): string | null {
  const ns = m.authority.find((r) => r.type === TYPE.NS);
  return ns ? bareName(ns.name) : null;
}

/**
 * A label for a sequence diagram: 'HOST.EXAMPLE A? RD', 'HOST.EXAMPLE A 203.0.113.10 AA',
 * 'go to EXAMPLE.: NS.NIC.EXAMPLE (198.51.100.53)', 'no such name'.
 */
export function dnsLabel(m: DnsMessage): string {
  const q = m.questions[0];
  const qtext = q ? `${bareName(q.name) || '.'} ${typeName(q.type)}` : '(no question)';
  if (!m.qr) return `${qtext}?${m.rd ? ' RD' : ''}`;
  const flags = `${m.aa ? ' AA' : ''}${m.ra ? ' RA' : ''}${m.tc ? ' TC' : ''}`;
  switch (dnsKind(m)) {
    case 'answer': {
      const shown = m.answers.slice(0, 2).map((r) => `${bareName(r.name)} ${typeName(r.type)} ${rdataText(r)}`);
      return `${shown.join(', ')}${m.answers.length > 2 ? ` +${m.answers.length - 2}` : ''}${flags}`;
    }
    case 'referral': {
      const zone = referralZone(m) ?? '';
      const ns = m.authority.filter((r) => r.type === TYPE.NS && sameName(r.name, zone));
      const first = ns[0] ? rrTarget(ns[0]) ?? '' : '';
      const glue = first ? m.additional.find((r) => r.type === TYPE.A && sameName(r.name, first)) : undefined;
      return `go to ${fqdn(zone)}: ${bareName(first)}${glue ? ` (${ipText(rrAddress(glue)!)})` : ''}${ns.length > 1 ? ` +${ns.length - 1}` : ''}${flags}`;
    }
    case 'no such name':
      return `${qtext}: no such name${flags}`;
    case 'no data':
      return `${qtext}: none${flags}`;
    case 'failure':
      return `${qtext}: ${rcodeName(m.rcode)}${flags}`;
    case 'query':
      return qtext;
  }
}

/** The header fields by name, for Inside cards and the Code lens. */
export function dnsFields(m: DnsMessage): Record<string, string | number> {
  return {
    ID: m.id,
    QR: m.qr ? '1 (response)' : '0 (query)',
    OPCODE: m.opcode === 0 ? '0 (standard query)' : m.opcode,
    AA: m.aa ? 1 : 0,
    TC: m.tc ? 1 : 0,
    RD: m.rd ? 1 : 0,
    RA: m.ra ? 1 : 0,
    RCODE: `${m.rcode} (${rcodeName(m.rcode)})`,
    QDCOUNT: m.questions.length,
    ANCOUNT: m.answers.length,
    NSCOUNT: m.authority.length,
    ARCOUNT: m.additional.length,
  };
}
