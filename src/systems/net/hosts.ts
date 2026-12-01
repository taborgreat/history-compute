/**
 * HOSTS.TXT: the NIC's table of every host's name and address, the way the
 * ARPANET named its machines before the DNS. Built at H8 (the old table
 * beside the new tree); Z's 1986 lab still uses one.
 *
 * RFC 608 (Kudlick, January 1974) put the table online at the NIC, to be
 * fetched by FTP "weekly, or as the situation warrants"; RFC 810 (March
 * 1982) and RFC 952 (Harrenstien, Stahl and Feinler, October 1985) fixed its
 * format. Each entry (RFC 952, "Grammatical host table specification"):
 *
 *   <entry> ::= <keyword> ":" <addresses> ":" <names> [":" [<cputype>] [":" [<opsys>] [":" [<protocol list>] ]]] ":"
 *
 * with the keywords NET, GATEWAY, HOST and (from 1985) DOMAIN; "," between
 * the items of a field; "::" for an empty field; ";" starting a comment;
 * "Each entry ends with a colon"; "Continuation lines are lines that begin
 * with at least one blank." Names are case-insensitive, the first is the
 * official name and the rest nicknames. RFC 952's own examples:
 *
 *   NET : 10.0.0.0 : ARPANET :
 *   HOST : 26.0.0.73, 10.0.0.51 : SRI-NIC.ARPA,SRI-NIC,NIC : DEC-2060 :
 *          TOPS20 :TCP/TELNET,TCP/SMTP,TCP/TIME,TCP/FTP,TCP/ECHO,ICMP :
 *   HOST : 10.2.0.11 : SU-TAC.ARPA,SU-TAC : C/30 : TAC : TCP :
 *
 * A Unix site turned it into /etc/hosts ("address name nicknames") with
 * htable(8); `etcHostsText` does the same.
 */
import { ip, ipText, type IpAddr } from './ip';

export type HostTableKeyword = 'NET' | 'GATEWAY' | 'HOST' | 'DOMAIN';

export interface HostTableEntry {
  keyword: HostTableKeyword;
  addresses: IpAddr[];
  /** The official name first, then nicknames. */
  names: string[];
  cpu: string | null;
  os: string | null;
  protocols: string[];
  /** The line it began on (1-based), and its text as written (continuations included). */
  line: number;
  text: string;
}

export interface HostTableError {
  line: number;
  text: string;
  why: string;
}

/** What the comment lines at the top say about the table: its version number and date, if it gives them. */
export interface HostTableInfo {
  version: number | null;
  date: string | null;
}

export class HostTable {
  readonly entries: HostTableEntry[];
  readonly info: HostTableInfo;
  /** The text it was read from (the file as fetched). */
  readonly source: string;

  constructor(entries: HostTableEntry[], info: HostTableInfo = { version: null, date: null }, source = '') {
    this.entries = entries;
    this.info = info;
    this.source = source;
  }

  /** The HOST or GATEWAY entry with this name or nickname (any case), or null. */
  lookup(name: string): HostTableEntry | null {
    const k = name.trim().replace(/\.$/, '').toLowerCase();
    return this.entries.find((e) => (e.keyword === 'HOST' || e.keyword === 'GATEWAY') && e.names.some((n) => n.toLowerCase() === k)) ?? null;
  }

  /** The first address the table gives for a name, or null. */
  address(name: string): IpAddr | null {
    return this.lookup(name)?.addresses[0] ?? null;
  }

  /** The entry with this address (a host or gateway), or null. */
  byAddress(a: IpAddr): HostTableEntry | null {
    return this.entries.find((e) => (e.keyword === 'HOST' || e.keyword === 'GATEWAY') && e.addresses.includes(a >>> 0)) ?? null;
  }

  /** How many entries of each kind. */
  counts(): Record<HostTableKeyword, number> {
    const c: Record<HostTableKeyword, number> = { NET: 0, GATEWAY: 0, HOST: 0, DOMAIN: 0 };
    for (const e of this.entries) c[e.keyword]++;
    return c;
  }
}

/** Read a HOSTS.TXT. Lines that don't follow RFC 952 are reported and left out. */
export function parseHostsTxt(text: string): { table: HostTable; errors: HostTableError[] } {
  const errors: HostTableError[] = [];
  const entries: HostTableEntry[] = [];
  const info: HostTableInfo = { version: null, date: null };
  const lines = text.split(/\r?\n/);
  // join continuation lines (a line beginning with a blank belongs to the entry above it)
  const logical: { line: number; text: string; body: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const semi = raw.indexOf(';');
    const comment = semi >= 0 ? raw.slice(semi + 1) : '';
    const body = semi >= 0 ? raw.slice(0, semi) : raw;
    if (comment) {
      const v = /version\s+(?:number\s+)?(\d+)/i.exec(comment);
      if (v && info.version === null) info.version = Number(v[1]);
      const d = /^\s*(\d{1,2}-[A-Za-z]{3}-\d{2,4})\s*$/.exec(comment);
      if (d && info.date === null) info.date = d[1];
    }
    if (!body.trim()) continue;
    if (/^[ \t]/.test(raw) && logical.length) {
      const last = logical[logical.length - 1];
      last.text += '\n' + raw;
      last.body += ' ' + body;
    } else logical.push({ line: i + 1, text: raw, body });
  }
  for (const l of logical) {
    const fields = l.body.split(':').map((f) => f.replace(/[ \t]+/g, ' ').trim());
    const fail = (why: string) => errors.push({ line: l.line, text: l.text, why });
    if (fields.length < 4 || fields[fields.length - 1] !== '') {
      fail('an entry needs a keyword, addresses and names, and ends with a colon');
      continue;
    }
    const kw = fields[0].toUpperCase();
    if (kw !== 'NET' && kw !== 'GATEWAY' && kw !== 'HOST' && kw !== 'DOMAIN') {
      fail(`"${fields[0]}" is not NET, GATEWAY, HOST or DOMAIN`);
      continue;
    }
    const list = (f: string | undefined) => (f ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    let addresses: IpAddr[];
    try {
      addresses = list(fields[1]).map((a) => ip(a));
    } catch (err) {
      fail((err as Error).message);
      continue;
    }
    const names = list(fields[2]);
    if (!names.length) {
      fail('no name');
      continue;
    }
    const opt = (i: number) => (fields.length - 1 > i && fields[i] ? fields[i] : null);
    entries.push({
      keyword: kw,
      addresses,
      names,
      cpu: opt(3),
      os: opt(4),
      protocols: list(fields.length - 1 > 5 ? fields[5] : undefined),
      line: l.line,
      text: l.text,
    });
  }
  return { table: new HostTable(entries, info, text), errors };
}

/** One entry as RFC 952 writes it: 'HOST : 203.0.113.10 : HOST.EXAMPLE : VAX-11/750 : UNIX : TCP/SMTP :'. */
export function hostsTxtLine(e: Pick<HostTableEntry, 'keyword' | 'addresses' | 'names'> & Partial<HostTableEntry>): string {
  const parts = [e.keyword, e.addresses.map(ipText).join(', '), e.names.join(',')];
  if (e.cpu || e.os || e.protocols?.length) parts.push(e.cpu ?? '', e.os ?? '');
  if (e.protocols?.length) parts.push(e.protocols.join(','));
  return parts.join(' : ') + ' :';
}

/** The table as /etc/hosts, the way htable(8) wrote it: 'address<TAB>name nickname…', one line per address. */
export function etcHostsText(t: HostTable): string {
  const out: string[] = [];
  for (const e of t.entries) {
    if (e.keyword !== 'HOST' && e.keyword !== 'GATEWAY') continue;
    for (const a of e.addresses) out.push(`${ipText(a)}\t${e.names.map((n) => n.toLowerCase()).join(' ')}`);
  }
  return out.join('\n') + '\n';
}
