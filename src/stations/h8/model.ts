/**
 * H8 · DNS: names instead of numbers (1983–1987), headless.
 *
 *   your workstation ─┐                      ┌─ SRI-NIC.ARPA, A.ISI.EDU, C.ISI.EDU, BRL-AOS.ARPA (the root)
 *   the lab's VAX ────┼─ the lab's gateway ══ the ARPANET ══ NS.NIC.EXAMPLE (EXAMPLE.)
 *   (named: a cache)  ┘                      └─ your friend's organization: NS.HOST.EXAMPLE, HOST.EXAMPLE
 *
 * You mail your message to friend@HOST.EXAMPLE. Your workstation's sendmail
 * asks its C library for HOST.EXAMPLE's address (gethostbyname): one
 * question, RD set, to the lab's named on the VAX. named has nothing cached,
 * so it walks the tree: the root (SRI-NIC.ARPA) refers it to EXAMPLE.'s
 * server, that one to HOST.EXAMPLE's, which answers with the address; named
 * keeps every record for its TTL and answers your workstation. sendmail
 * opens a TCP connection to that address, port 25, and hands the letter
 * over (SMTP). The next lookup comes straight from named's cache.
 *
 * Then HOST.EXAMPLE moves to the new building and a new address; your
 * friend's system manager changes one line in one zone file, on
 * NS.HOST.EXAMPLE. Until the lab's cached answer runs out (an hour) your
 * mail goes to the old address, finds nobody, and waits in sendmail's queue
 * (it tries again every half hour); after, named asks again and the mail
 * follows the name. Restarting the lab's named empties its cache: it
 * follows at once.
 *
 * Everything runs on the network system's DNS (src/systems/net/dns.ts) and
 * TCP/IP; this file wires it up, runs the mail, and records the lenses.
 */
import { decodeAscii, encodeAscii } from '../../codes/ascii';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { addDays } from '../../core/calendar';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { formatDuration, sec, type Time } from '../../core/time';
import { Network } from '../../systems/net';
import {
  describeDns,
  dnsLabel,
  fqdn,
  NameServer,
  parseHints,
  parseHostsTxt,
  parseMasterFile,
  rrAddress,
  rrShort,
  StubResolver,
  traceDns,
  ttlText,
  TYPE,
  typeName,
  type CacheEntry,
  type DnsRR,
  type HostError,
  type HostTable,
  type ResolveResult,
  type ResolveStep,
  type Zone,
} from '../../systems/net/dns';
import { ipText, Tcp, toIp, Udp, type IpAddr } from '../../systems/net/tcpip';
import { arpaDate, byteChar, smtpSend, SmtpServer, type Received, type SmtpAttempt } from '../../systems/net/smtp';
import {
  BENCH_DATE,
  buildWorld,
  CLOCK_START,
  EXAMPLE_ZONE,
  FRIEND,
  HOST_ZONE_SERIAL,
  hostZone,
  HOSTS_TXT,
  LAB,
  LAB_ZONE,
  NAMED_BOOT,
  NAMED_CA,
  ORG,
  QUEUE_INTERVAL,
  rehome,
  RESOLV_CONF,
  ROOT_ZONE,
  TLD,
  YOU,
  type World,
} from './world';

export const HOST_NAME = ORG.host.name;
/** The follow-up the Send button writes once your message has all gone. */
export const NEXT_TEXT = 'Writing again, to the same name. Wherever your machine is now, this should find it.';

/** One gethostbyname from your workstation, and what the lab's named did for it. */
export interface Lookup {
  n: number;
  name: string;
  who: 'sendmail' | 'you';
  t0: Time;
  t1: Time | null;
  /** The lab's named: a walk down the tree, or its cache. */
  walk: ResolveResult | null;
  fromCache: boolean | null;
  addr: IpAddr | null;
  /** Seconds the answer had left in the cache when it was given. */
  ttl: number | null;
  err: HostError | null;
}

export interface Attempt {
  n: number;
  t0: Time;
  t1: Time | null;
  lookup: Lookup | null;
  addr: IpAddr | null;
  smtp: SmtpAttempt | null;
  outcome: 'looking up' | 'connecting' | 'delivered' | 'deferred' | 'no such host';
  why: string | null;
}

/** One letter in sendmail's hands: written, tried, delivered (or waiting in the queue). */
export interface Letter {
  n: number;
  queueId: string;
  messageId: string;
  /** The thread message it carries part of, and which characters. */
  threadId: string | null;
  chars: string[];
  charsSent: number;
  queuedAt: Time;
  /** Written after HOST.EXAMPLE moved. */
  afterMove: boolean;
  attempts: Attempt[];
  nextTry: Time | null;
  deliveredAt: Time | null;
  /** The address the far sendmail was at when it took the letter. */
  deliveredTo: IpAddr | null;
  /** Read by your friend. */
  readAt: Time | null;
}

export interface CacheRow {
  name: string;
  type: string;
  data: string;
  ttl: number;
  left: number;
  how: CacheEntry['how'];
  from: string;
  stored: Time;
  expires: Time;
}

export interface MailLine {
  t: Time;
  /** 'out': your workstation said it; 'in': it heard it. */
  dir: 'out' | 'in';
  line: string;
  letter: number;
}

export interface H8Model extends StationModel {
  readonly world: World;
  /** The lab's named (recursive, with the cache), the four roots, EXAMPLE.'s server, HOST.EXAMPLE's server. */
  readonly named: NameServer;
  readonly roots: NameServer[];
  readonly tldNs: NameServer;
  readonly orgNs: NameServer;
  readonly stub: StubResolver;
  readonly udps: Udp[];
  readonly hostsTxt: HostTable;
  readonly letters: Letter[];
  readonly lookups: Lookup[];
  readonly mailLines: MailLine[];
  /** What your friend has received, in order. */
  readonly mailbox: Received[];
  readonly moved: boolean;
  readonly movedAt: Time | null;
  /** HOST.EXAMPLE's address now. */
  readonly hostAddr: string;
  /** When sendmail will run its queue next (null: nothing waits). */
  readonly nextQueueRun: Time | null;
  /** Mail your message (what is left of it, or its next `maxChars` characters); once it has all gone, a follow-up. */
  sendMessage(maxChars?: number): Letter | null;
  /** HOST.EXAMPLE moves to the new building and its new address; only its own zone file changes. */
  moveHost(): boolean;
  /** Restart the lab's named: its cache is emptied. */
  restartNamed(): void;
  /** Ask the lab's named for a name's address from your workstation (as gethostbyname does). */
  lookUp(name: string): Lookup;
  /** The master files as each server holds them now. */
  zoneText(which: 'root' | 'example' | 'host' | 'lab'): string;
  zone(which: 'root' | 'example' | 'host' | 'lab'): Zone;
  /** What the lab's named holds, with the seconds left on each record. */
  cacheRows(): CacheRow[];
  /** The address the lab's cache has for HOST.EXAMPLE, and how long it has left. */
  cacheSays(): { addr: string; left: number } | null;
  /** What HOSTS.TXT says HOST.EXAMPLE is. */
  hostsSays(): string | null;
  readonly files: { namedCa: string; namedBoot: string; resolvConf: string; hostsTxt: string };
  readonly changed: Emitter<void>;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // the message is written before it is a letter on your workstation
  encode: 'machine', // the mail program: an RFC 822 letter in ASCII
  send: 'machine', // sendmail on your workstation, speaking SMTP over TCP
  carry: 'machine', // IP datagrams, gateway to gateway
  route: 'machine', // the DNS turns the name into an address; the gateways route by the number
  hold: 'machine', // sendmail's queue while the host can't be reached; the mailbox file
  deliver: 'machine', // sendmail on HOST.EXAMPLE appends the letter to the mailbox
  decode: 'machine', // your friend's mail program shows the ASCII
  understand: 'person', // your friend reads it
  reply: 'none',
};

/** sendmail's Message-Id and queue id ('<8709011405.AA00003@WS.LAB.EXAMPLE>'). */
function ids(n: number, date: { year: number; month: number; day: number }, hours: number): { queueId: string; messageId: string } {
  const p2 = (x: number) => String(x).padStart(2, '0');
  const stamp = `${String(date.year).slice(-2)}${p2(date.month)}${p2(date.day)}${p2(Math.floor(hours) % 24)}${p2(Math.floor((hours * 60) % 60))}`;
  const queueId = `AA${String(n).padStart(5, '0')}`;
  return { queueId, messageId: `<${stamp}.${queueId}@${LAB.ws.name}>` };
}

export function createDns(ctx: ModelContext): H8Model {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = BENCH_DATE;
  sim.clockStart = CLOCK_START;
  const changed = new Emitter<void>();
  const timers = new Set<EventHandle>();
  const offs: (() => void)[] = [];
  const later = (dt: Time, fn: () => void, label: string) => {
    const h = sim.after(
      dt,
      () => {
        timers.delete(h);
        fn();
      },
      label,
    );
    timers.add(h);
    return h;
  };
  const dateNow = () => sim.dateAt() ?? BENCH_DATE;
  const hoursNow = () => sim.timeOfDay() ?? CLOCK_START;
  const clockText = (t: Time) => {
    const h = (CLOCK_START + t / 3.6e9) % 24;
    const mm = Math.floor((h % 1) * 60);
    const day = Math.floor((CLOCK_START + t / 3.6e9) / 24);
    const d = addDays(BENCH_DATE, day);
    return `${day ? `${d.day} Sep ` : ''}${String(Math.floor(h)).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };

  // ---- the internet ------------------------------------------------------------------------------------------------------------
  const net = new Network(sim, 'the internet');
  const world = buildWorld(net);
  for (const n of world.nodes) n.describe = describeDns;
  const zone = (text: string, origin: string): Zone => {
    const { zone: z, errors } = parseMasterFile(text, origin);
    if (errors.length) throw new Error(`H8: ${origin || '.'} zone: ${errors.map((e) => `line ${e.line}: ${e.why}`).join('; ')}`);
    return z;
  };
  const hints = parseHints(NAMED_CA);
  const rootZone = zone(ROOT_ZONE, '');
  const roots = world.roots.map((r) => new NameServer(new Udp(r.node), { name: r.m.name, zones: [rootZone.clone()] }));
  const tldNs = new NameServer(new Udp(world.tld.node), { name: TLD.name, zones: [zone(EXAMPLE_ZONE, 'EXAMPLE')] });
  let hostSerial = HOST_ZONE_SERIAL;
  let hostZoneText = hostZone(ORG.host.old, hostSerial);
  const orgNs = new NameServer(new Udp(world.org.ns), { name: ORG.ns.name, zones: [zone(hostZoneText, 'HOST.EXAMPLE')] });
  const udpVax = new Udp(world.lab.vax);
  const named = new NameServer(udpVax, { name: LAB.vax.name, zones: [zone(LAB_ZONE, 'LAB.EXAMPLE')], recursive: true, hints });
  const udpWs = new Udp(world.lab.ws);
  const { table: hostsTxt } = parseHostsTxt(HOSTS_TXT);
  const stub = new StubResolver(udpWs, RESOLV_CONF);
  const tcpWs = new Tcp(world.lab.ws);
  const tcpHost = new Tcp(world.org.host);
  const udps = [udpWs, udpVax, ...roots.map((r) => r.udp), tldNs.udp, orgNs.udp];
  let hostAddr = ORG.host.old;
  let moved = false;
  let movedAt: Time | null = null;

  // ---- the lenses: Wire ------------------------------------------------------------------------------------------------------------
  wire.span = sec(3);
  const LANES = {
    ws: `Your workstation (${LAB.ws.addr})`,
    named: `The lab’s named (${LAB.vax.addr})`,
    root: 'The root servers',
    tld: `EXAMPLE.: ${TLD.name}`,
    org: `HOST.EXAMPLE: ${ORG.ns.name}`,
  };
  const laneOf = new Map<IpAddr, string>([
    [toIp(LAB.ws.addr), LANES.ws],
    [toIp(LAB.vax.addr), LANES.named],
    [toIp(TLD.addrs[0]), LANES.tld],
    [toIp(ORG.ns.addr), LANES.org],
    ...world.roots.flatMap((r) => r.m.addrs.map((a) => [toIp(a), LANES.root] as [IpAddr, string])),
  ]);
  const dnsTrack = wire.sequence({ id: 'dns', label: 'DNS: each question and answer, step by step down the tree', lanes: [LANES.ws, LANES.named, LANES.root, LANES.tld, LANES.org] });
  offs.push(traceDns(udps, dnsTrack, { lane: (a) => laneOf.get(a) ?? null }));
  const smtpLog = wire.bytes({ id: 'smtp', label: 'The mail, as SMTP: what your workstation says (tx) and hears (rx)' });

  // ---- the lenses: Paper ----------------------------------------------------------------------------------------------------------
  paper.define('The lookup, row by row', [
    { key: 'who', label: 'Who asks', predict: false },
    { key: 'whom', label: 'Asked whom', hint: 'the server the question goes to (or the cache, if nobody is asked)' },
    { key: 'what', label: 'Asked what', hint: 'the name and the type of record wanted; RD: “find it for me” (recursion desired)' },
    { key: 'got', label: 'Got what', hint: 'an answer; a referral to a closer zone’s servers, with their addresses (glue); or no such name' },
    { key: 'ttl', label: 'Cached for', hint: 'how long the lab’s named may keep what came back: its TTL (or what is left of it)' },
    { key: 'note', label: 'Why', predict: false },
  ]);
  const roleOf = (zoneName: string) => (zoneName === '' ? 'a root server' : `a server for ${fqdn(zoneName)}`);
  const ttlOf = (rrs: DnsRR[]) => (rrs.length ? ttlText(Math.min(...rrs.map((r) => r.ttl))) : '');
  const stepRow = (s: ResolveStep) => {
    const q = `${s.question.name} ${typeName(s.question.type)}`;
    const whom = `${s.server} ${ipText(s.addr)} (${roleOf(s.zone)})`;
    if (s.outcome === 'timeout') {
      paper.row({ who: 'the lab’s named', whom, what: q, got: 'no answer in 8 s', ttl: '', note: 'named tries the next address (three tries each)' });
      return;
    }
    const reply = s.reply;
    let got = reply ? dnsLabel(reply) : s.outcome;
    let ttl = '';
    let note = '';
    if (s.outcome === 'referral') {
      const ns = s.records.filter((r) => r.type === TYPE.NS);
      const glue = s.records.filter((r) => r.type === TYPE.A);
      got = `go to ${fqdn(s.next ?? '')}: ${ns.map((r) => rrShort(r).split(' ').pop()).join(', ')}${glue.length ? ` = ${glue.map((g) => ipText(rrAddress(g)!)).join(', ')}` : ''}`;
      ttl = ttlOf(ns);
      note = s.zone === '' ? 'a referral: the root doesn’t know the address, but knows who answers for EXAMPLE.' : `a referral: ${fqdn(s.zone)} hands ${fqdn(s.next ?? '')} to its own server`;
    } else if (s.outcome === 'answer') {
      const ans = s.records.filter((r) => r.type === s.question.type);
      got = ans.map((r) => rrShort(r)).join(', ') + (reply?.aa ? ' (AA)' : '');
      ttl = ttlOf(ans);
      note = 'the answer, with authority: this server holds the zone';
    } else if (s.outcome === 'no such name') {
      got = 'no such name (AA)';
      note = 'the zone’s own server says the name doesn’t exist';
    }
    paper.row({ who: 'the lab’s named', whom, what: q, got, ttl, note });
  };
  offs.push(
    named.resolver!.events.on((e) => {
      if (e.what === 'heard' || e.what === 'timeout') stepRow(e.step);
      if (e.what === 'heard' || e.what === 'timeout' || e.what === 'ask') changed.emit();
    }),
  );
  offs.push(
    named.events.on((e) => {
      if (e.what !== 'reply') return;
      const q = e.query.questions[0];
      const what = q ? `${q.name} ${typeName(q.type)}${e.query.rd ? ', RD' : ''}` : '';
      const ans = e.reply.answers;
      if (e.how === 'cache') {
        paper.row({ who: 'the lab’s named', whom: 'its own cache', what, got: ans.map(rrShort).join(', '), ttl: `${ttlOf(ans)} left`, note: 'kept from an earlier answer: nobody is asked' });
      }
      const whom = laneOf.get(e.from.addr) === LANES.ws ? 'your workstation (the reply)' : `${ipText(e.from.addr)} (the reply)`;
      paper.row({
        who: 'the lab’s named',
        whom,
        what,
        got: e.reply.rcode === 0 ? (ans.length ? ans.map(rrShort).join(', ') : 'nothing') : dnsLabel(e.reply),
        ttl: ttlOf(ans),
        note: e.how === 'cache' ? 'RA: it does the finding for the lab' : e.how === 'recursion' ? 'RA set, not AA: it found the answer, it isn’t the authority' : e.how,
      });
    }),
  );
  offs.push(
    stub.events.on((e) => {
      if (e.what === 'send') {
        const q = e.query.questions[0];
        paper.row({
          who: 'your workstation',
          whom: `${LAB.vax.name} ${ipText(e.ns)} (the lab’s named)`,
          what: `${q.name} ${typeName(q.type)}, RD`,
          got: '…',
          ttl: '',
          note: e.attempt > 1 ? `no answer yet: asked again (round ${e.attempt})` : 'gethostbyname: one question, with RD set: “find it for me”',
        });
      }
      changed.emit();
    }),
  );

  // ---- your friend's machine: sendmail listening on port 25 -------------------------------------------------------------------------
  const mailbox: Received[] = [];
  const letters: Letter[] = [];
  const lookups: Lookup[] = [];
  const mailLines: MailLine[] = [];
  const server = new SmtpServer(tcpHost, {
    hostname: () => ORG.host.name,
    users: ['friend'],
    date: () => arpaDate(dateNow(), hoursNow()),
    onMessage: (r) => {
      mailbox.push(r);
      const id = /^Message-Id:\s*(\S+)/im.exec(r.data)?.[1];
      const letter = letters.find((l) => l.messageId === id);
      if (letter) {
        letter.deliveredAt = sim.now;
        letter.deliveredTo = toIp(hostAddr);
        if (letter.threadId && courier.message?.id === letter.threadId) {
          // whatever is left unadvanced (the last bytes may still have been in flight) has arrived: count it gone
          catchUp(letter, letter.chars.length);
          courier.receive(r.body);
          courier.record('hold', 'machine', `the mailbox file on ${ORG.host.name} (/usr/spool/mail/friend)`, `${mailbox.length} letter${mailbox.length === 1 ? '' : 's'}`);
          courier.record('deliver', 'machine', `sendmail on ${ORG.host.name}, at ${hostAddr}`, `${r.from} → ${r.rcpt}: appended to /usr/spool/mail/friend`);
          courier.record('decode', 'machine', 'your friend’s mail program', r.body);
          const read = sec(3) + r.body.length * sec(0.05);
          later(
            read,
            () => {
              letter.readAt = sim.now;
              if (courier.message?.id === letter.threadId) courier.record('understand', 'person', 'your friend', r.body);
              changed.emit();
            },
            'your friend reads the letter',
          );
        }
      }
      changed.emit();
    },
  });

  // ---- your workstation: gethostbyname, then sendmail -------------------------------------------------------------------------------
  const lookUp = (name: string, who: Lookup['who'] = 'you', done?: (l: Lookup) => void): Lookup => {
    const l: Lookup = { n: lookups.length + 1, name, who, t0: sim.now, t1: null, walk: null, fromCache: null, addr: null, ttl: null, err: null };
    lookups.push(l);
    // what named does with this question: catch its reply to the workstation
    const off = named.events.on((e) => {
      if (e.what !== 'reply' || e.from.addr !== toIp(LAB.ws.addr)) return;
      const q = e.query.questions[0];
      if (!q || q.name.toLowerCase() !== stub.qualify(name).toLowerCase()) return;
      l.walk = e.result ?? null;
      l.fromCache = e.how === 'cache' || (e.result?.fromCache ?? false);
    });
    stub.gethostbyname(name, (h, err) => {
      off();
      l.t1 = sim.now;
      l.err = err;
      if (h) {
        l.addr = h.addresses[0];
        const a = l.walk?.answers.find((r) => r.type === TYPE.A);
        l.ttl = a ? a.ttl : null;
      }
      changed.emit();
      done?.(l);
    });
    changed.emit();
    return l;
  };

  let queueTimer: EventHandle | null = null;
  const scheduleQueue = () => {
    if (queueTimer) return;
    const waiting = letters.filter((l) => l.deliveredAt === null && l.nextTry !== null);
    if (!waiting.length) return;
    const next = Math.ceil((sim.now + 1) / QUEUE_INTERVAL) * QUEUE_INTERVAL;
    for (const l of waiting) l.nextTry = next;
    queueTimer = later(
      next - sim.now,
      () => {
        queueTimer = null;
        for (const l of letters) if (l.deliveredAt === null && l.nextTry !== null) attempt(l);
        changed.emit();
      },
      'sendmail runs its queue',
    );
  };

  /** Characters of the letter whose bytes have gone out: the message moves on as they do. */
  const catchUp = (l: Letter, upTo: number) => {
    if (!l.threadId || courier.message?.id !== l.threadId) return;
    const n = Math.min(upTo, l.chars.length) - l.charsSent;
    if (n <= 0) return;
    courier.advance(n);
    l.charsSent += n;
  };

  const lineOut = (l: Letter) => (dir: 'in' | 'out', line: string) => {
    mailLines.push({ t: sim.now, dir, line, letter: l.n });
    if (mailLines.length > 400) mailLines.splice(0, mailLines.length - 300);
    smtpLog.push(line + '\r\n', dir === 'out' ? 'tx' : 'rx');
    changed.emit();
  };

  const attempt = (l: Letter) => {
    const a: Attempt = { n: l.attempts.length + 1, t0: sim.now, t1: null, lookup: null, addr: null, smtp: null, outcome: 'looking up', why: null };
    l.attempts.push(a);
    l.nextTry = null;
    mailLines.push({ t: sim.now, dir: 'out', line: `${FRIEND}... Connecting to ${HOST_NAME} (tcp)...`, letter: l.n });
    a.lookup = lookUp(HOST_NAME, 'sendmail', (lk) => {
      if (lk.addr === null) {
        a.t1 = sim.now;
        if (lk.err === 'HOST_NOT_FOUND') {
          a.outcome = 'no such host';
          a.why = `${FRIEND}... Host unknown`;
        } else {
          a.outcome = 'deferred';
          a.why = `${FRIEND}... Deferred: name server timeout`;
          l.nextTry = sim.now;
          scheduleQueue();
        }
        mailLines.push({ t: sim.now, dir: 'in', line: a.why, letter: l.n });
        changed.emit();
        return;
      }
      a.addr = lk.addr;
      a.outcome = 'connecting';
      if (l.threadId && courier.message?.id === l.threadId) {
        courier.record(
          'route',
          'machine',
          lk.fromCache ? 'the lab’s named, from its cache; then the gateways' : 'the lab’s named, walking the tree; then the gateways',
          `${HOST_NAME} → ${ipText(lk.addr)}${lk.ttl !== null ? ` (TTL ${ttlText(lk.ttl)})` : ''}${lk.walk && !lk.fromCache ? `: asked ${lk.walk.steps.map((s) => s.server).join(' → ')}` : ''}`,
        );
      }
      const d = dateNow();
      const headers = [`Date: ${arpaDate(d, hoursNow())}`, `From: ${YOU}`, `Message-Id: ${l.messageId}`, `To: ${FRIEND}`, `Subject: by name`];
      a.smtp = smtpSend(
        tcpWs,
        lk.addr,
        { helo: LAB.ws.name, from: YOU, to: FRIEND, headers, chars: l.chars },
        (r) => {
          a.t1 = sim.now;
          if (r.ok) {
            a.outcome = 'delivered';
            mailLines.push({ t: sim.now, dir: 'in', line: `${FRIEND}... Sent`, letter: l.n });
            paper.row({ who: 'sendmail', whom: `${HOST_NAME} ${ipText(lk.addr!)}, port 25`, what: `the letter (${l.queueId})`, got: '250 Ok', ttl: '', note: 'delivered by name' });
          } else {
            a.outcome = 'deferred';
            a.why = r.why;
            l.nextTry = sim.now;
            scheduleQueue();
            mailLines.push({ t: sim.now, dir: 'in', line: `${FRIEND}... Deferred: ${r.why}`, letter: l.n });
            paper.row({
              who: 'sendmail',
              whom: `${HOST_NAME} ${ipText(lk.addr!)}, port 25`,
              what: `the letter (${l.queueId})`,
              got: r.why,
              ttl: '',
              note: `nobody answers at ${ipText(lk.addr!)}: the letter waits in the queue; next try ${clockText(l.nextTry ?? sim.now)}`,
            });
            if (l.threadId && courier.message?.id === l.threadId) {
              courier.record('hold', 'machine', `sendmail’s queue on ${LAB.ws.name} (/usr/spool/mqueue)`, `${l.queueId}: deferred (${r.why}); next try ${clockText(l.nextTry ?? sim.now)}`);
            }
          }
          changed.emit();
        },
        lineOut(l),
      );
      // the characters go out as their bytes first go onto the wire
      const conn = a.smtp.conn;
      const off = tcpWs.events.on((e) => {
        if (e.conn !== conn) return;
        if (e.what === 'send' && e.seg && e.seg.data.length && !e.seg.resent && a.smtp?.textStart !== null) {
          const sent = conn.stats.bytesSent;
          let k = 0;
          while (k < a.smtp!.charEnds.length && a.smtp!.charEnds[k] <= sent) k++;
          if (k > l.charsSent && l.threadId && courier.message?.id === l.threadId) {
            catchUp(l, k);
            courier.record('send', 'machine', `sendmail on ${LAB.ws.name}, speaking SMTP to port 25`, `HELO ${LAB.ws.name} · MAIL FROM:<${YOU}> · RCPT TO:<${FRIEND}> · DATA · ${l.charsSent} of ${l.chars.length} characters`);
            courier.record('carry', 'machine', 'IP datagrams, gateway to gateway', `TCP segments to ${ipText(lk.addr!)} port 25, from ${LAB.ws.addr}`);
          }
        }
        if (e.what === 'state' && conn.state === 'CLOSED') off();
      });
      offs.push(off);
      changed.emit();
    });
    changed.emit();
  };

  const reserved = () => letters.filter((l) => l.deliveredAt === null && l.threadId === courier.message?.id).reduce((s, l) => s + (l.chars.length - l.charsSent), 0);

  const sendMessage = (maxChars?: number): Letter | null => {
    let rest = Array.from(courier.remaining()).slice(reserved());
    if (!rest.length) {
      if (letters.some((l) => l.deliveredAt === null)) return null;
      if (!courier.message || courier.allSent) {
        courier.write(NEXT_TEXT, { from: 'you', to: 'friend', who: 'you' });
        rest = Array.from(courier.remaining());
      }
      if (!rest.length) return null;
    }
    const chars = rest.slice(0, Math.min(maxChars ?? Infinity, rest.length));
    const n = letters.length + 1;
    const { queueId, messageId } = ids(n, dateNow(), hoursNow());
    const l: Letter = { n, queueId, messageId, threadId: courier.message?.id ?? null, chars, charsSent: 0, queuedAt: sim.now, afterMove: moved, attempts: [], nextTry: null, deliveredAt: null, deliveredTo: null, readAt: null };
    letters.push(l);
    const ascii = chars.map(byteChar).join('');
    courier.record('encode', 'machine', 'the mail program: an RFC 822 letter in ASCII', `To: ${FRIEND} · Subject: by name · ${ascii.length > 40 ? ascii.slice(0, 40) + '…' : ascii}`);
    mailLines.push({ t: sim.now, dir: 'out', line: `% mail ${FRIEND.toLowerCase()}`, letter: n });
    attempt(l);
    return l;
  };

  // ---- the move, the restart ------------------------------------------------------------------------------------------------
  const moveHost = (): boolean => {
    if (moved) return false;
    moved = true;
    movedAt = sim.now;
    const oldSerial = hostSerial;
    const d = dateNow();
    const dateSerial = (d.year % 100) * 10000 + d.month * 100 + d.day;
    hostSerial = Math.max(dateSerial, hostSerial + 1);
    hostAddr = ORG.host.new;
    // the machine is unplugged in the old building and plugged in, with its new address, in the new one
    rehome(world, ORG.host.new);
    // the zone file on NS.HOST.EXAMPLE gets one new line and a new serial, and named reloads it
    hostZoneText = hostZone(ORG.host.new, hostSerial);
    orgNs.load(zone(hostZoneText, 'HOST.EXAMPLE'));
    paper.row({
      who: 'your friend’s system manager',
      whom: `${ORG.ns.name}’s zone file`,
      what: `${HOST_NAME} A`,
      got: `${ORG.host.old} → ${ORG.host.new} (serial ${oldSerial} → ${hostSerial})`,
      ttl: '1 h',
      note: 'only this server changes: the root and EXAMPLE. still point here',
    });
    changed.emit();
    return true;
  };
  const restartNamed = () => {
    const had = named.resolver!.cache.entries().length;
    named.restart();
    paper.row({ who: 'you', whom: `${LAB.vax.name}: kill -HUP named`, what: '', got: `cache emptied (${had} record${had === 1 ? '' : 's'} forgotten)`, ttl: '', note: 'named reloads its files and starts again from named.ca: the next lookup walks the tree' });
    changed.emit();
  };

  // ---- reading the state -------------------------------------------------------------------------------------------------------
  const cacheRows = (): CacheRow[] =>
    named.resolver!.cache.entries().map((e) => ({
      name: e.rr.name,
      type: typeName(e.rr.type),
      data: rrShort(e.rr).split(' ').slice(2).join(' '),
      ttl: e.rr.ttl,
      left: named.resolver!.cache.secondsLeft(e),
      how: e.how,
      from: e.from,
      stored: e.stored,
      expires: e.expires,
    }));
  const cacheSays = () => {
    const e = named.resolver!.cache.entriesFor(HOST_NAME, TYPE.A).find((x) => x.how !== 'hint');
    return e ? { addr: ipText(rrAddress(e.rr)!), left: named.resolver!.cache.secondsLeft(e) } : null;
  };
  const hostsSays = () => {
    const a = hostsTxt.address(HOST_NAME);
    return a === null ? null : ipText(a);
  };
  const zoneOf = (which: 'root' | 'example' | 'host' | 'lab'): Zone => (which === 'root' ? roots[0].zones[0] : which === 'example' ? tldNs.zones[0] : which === 'host' ? orgNs.zones[0] : named.zones[0]);

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII mail (RFC 822) by SMTP, to an address the DNS finds for the name',
    encode: (text) => encodeAscii(text, { version: 1967, substitute: '?' }),
    decode: (units) => decodeAscii(units, { version: 1967 }),
    carry: (opts) => {
      sendMessage(opts?.maxChars);
    },
  };

  const state = (): Record<string, unknown> => {
    const c = cacheSays();
    const delivered = letters.filter((l) => l.deliveredAt !== null);
    return {
      date: sim.dateLabel(),
      [`${HOST_NAME} is at`]: hostAddr,
      moved: moved ? `yes, at ${clockText(movedAt ?? 0)}` : 'no',
      'the lab’s cache says': c ? `${c.addr} (${ttlText(c.left)} left)` : 'nothing',
      'HOSTS.TXT says': hostsSays() ?? 'not listed',
      'letters delivered': delivered.length,
      'letters waiting': letters.filter((l) => l.deliveredAt === null).length,
      'lookups by the lab’s named': named.resolver!.counts.lookups,
      'questions it sent down the tree': named.resolver!.counts.questions,
      'answers from its cache': named.resolver!.counts.fromCache,
    };
  };

  return {
    adapter,
    world,
    named,
    roots,
    tldNs,
    orgNs,
    stub,
    udps,
    hostsTxt,
    letters,
    lookups,
    mailLines,
    mailbox,
    get moved() {
      return moved;
    },
    get movedAt() {
      return movedAt;
    },
    get hostAddr() {
      return hostAddr;
    },
    get nextQueueRun() {
      const w = letters.filter((l) => l.deliveredAt === null && l.nextTry !== null);
      return w.length ? Math.min(...w.map((l) => l.nextTry!)) : null;
    },
    sendMessage,
    moveHost,
    restartNamed,
    lookUp: (name: string) => lookUp(name, 'you'),
    zoneText: (which) => (which === 'host' ? hostZoneText : zoneOf(which).text()),
    zone: zoneOf,
    cacheRows,
    cacheSays,
    hostsSays,
    files: { namedCa: NAMED_CA, namedBoot: NAMED_BOOT, resolvConf: RESOLV_CONF, hostsTxt: HOSTS_TXT },
    changed,
    state,
    dispose() {
      for (const h of timers) sim.cancel(h);
      for (const off of offs) off();
      server.dispose();
      stub.dispose();
      for (const s of [named, ...roots, tldNs, orgNs]) s.dispose();
      tcpWs.dispose();
      tcpHost.dispose();
      for (const u of udps) u.dispose();
      net.dispose();
      changed.clear();
    },
  };
}

/** For the wall and HUDs: '0.84 s'. */
export function took(t: Time | null): string {
  return t === null ? '—' : formatDuration(t);
}
