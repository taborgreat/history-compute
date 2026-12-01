/**
 * H8's Code lens: the DNS isn't programmed, it is configured, in files:
 * your workstation's /etc/resolv.conf, the lab's named.boot and named.ca,
 * each server's zone (a master file, RFC 1035 §5), and the old HOSTS.TXT.
 * Live: what named's cache holds and how long each record has left, a
 * lookup you can run from your workstation, and the last DNS message on the
 * wire as bytes, header field by field.
 */
import { section, segmented } from '../../ui/controls';
import { h } from '../../ui/dom';
import { dnsFields, dnsIn, encodeDns, rrShort, ttlText, type DnsMessage } from '../../systems/net/dns';
import { hexDump, ipText } from '../../systems/net/tcpip';
import type { H8Model } from './model';
import './h8.css';

/** RFC 1035 §4.1: the header, a question, a resource record: each field and its width in bits. */
const HEADER: [string, string][] = [
  ['ID', '16'],
  ['QR · OPCODE · AA · TC · RD', '1 · 4 · 1 · 1 · 1'],
  ['RA · Z · RCODE', '1 · 3 · 4'],
  ['QDCOUNT · ANCOUNT', '16 · 16'],
  ['NSCOUNT · ARCOUNT', '16 · 16'],
  ['Question: QNAME', 'labels: a length byte, then the bytes; a zero ends it'],
  ['Question: QTYPE · QCLASS', '16 · 16'],
  ['Record: NAME', 'labels, or a 14-bit pointer to a name already in the message'],
  ['Record: TYPE · CLASS', '16 · 16'],
  ['Record: TTL', '32 (seconds; 16 before RFC 973, 1986)'],
  ['Record: RDLENGTH · RDATA', '16 · the data (A: 32-bit address; NS: a name)'],
];

type Which = 'root' | 'example' | 'host' | 'lab';
const ZONES: { value: Which; label: string; title: string }[] = [
  { value: 'root', label: '. (the root)', title: 'as SRI-NIC.ARPA, A.ISI.EDU, C.ISI.EDU and BRL-AOS.ARPA hold it' },
  { value: 'example', label: 'EXAMPLE.', title: 'on NS.NIC.EXAMPLE' },
  { value: 'host', label: 'HOST.EXAMPLE', title: 'on NS.HOST.EXAMPLE: the one that changes when the machine moves' },
  { value: 'lab', label: 'LAB.EXAMPLE', title: 'on the lab’s VAX' },
];

export function mountConfig(el: HTMLElement, model: H8Model): { update(): void; dispose(): void } {
  // ---- your workstation ------------------------------------------------------------------------------------------------------
  const input = h('input', { type: 'text', value: 'HOST.EXAMPLE', 'aria-label': 'A name to look up', spellcheck: false }) as HTMLInputElement;
  const lookupsBox = h('div');
  const doLookup = () => {
    const name = input.value.trim();
    if (name) model.lookUp(name);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doLookup();
  });
  const ws = section(
    'Your workstation (a MicroVAX II, 4.3BSD)',
    h('div', { class: 'h8-dim' }, '/etc/resolv.conf: the default domain, and the name server to ask. The C library has no cache: gethostbyname sends one question, RD set, and waits 4 s, then 8, 16, 32.'),
    h('pre', { class: 'h8-file' }, model.files.resolvConf),
    h('div', { class: 'h8-row' }, input, h('button', { class: 'btn small', onclick: doLookup }, 'Look it up'), h('button', { class: 'btn small primary', onclick: () => model.sendMessage() }, 'Send your message')),
    lookupsBox,
  );

  // ---- the lab's named --------------------------------------------------------------------------------------------------------------
  const cacheBox = h('div');
  const named = section(
    'The lab’s named (BIND, on the VAX)',
    h('div', { class: 'h8-dim' }, 'named.boot: the zone it holds, and the hints it starts from.'),
    h('pre', { class: 'h8-file' }, model.files.namedBoot),
    h('div', { class: 'h8-dim' }, 'named.ca: the root servers of 1987, with the addresses Berkeley’s file gave. 99999999 seconds: kept for good.'),
    h('pre', { class: 'h8-file' }, model.files.namedCa),
    h('div', { class: 'h8-row' }, h('b', null, 'Its cache now'), h('button', { class: 'btn small', onclick: () => model.restartNamed() }, 'kill -HUP named (empties it)')),
    cacheBox,
  );

  // ---- the zones ----------------------------------------------------------------------------------------------------------------------
  let which: Which = 'host';
  const zoneBox = h('pre', { class: 'h8-file' });
  const zoneNote = h('div', { class: 'h8-dim' });
  const pick = segmented<Which>({ label: 'Zone file', value: which, options: ZONES, onChange: (v) => ((which = v), renderZone()) });
  const moveBtn = h('button', { class: 'btn small', onclick: () => model.moveHost() }, 'Move HOST.EXAMPLE to the new building');
  const renderZone = () => {
    const text = model.zoneText(which);
    zoneBox.replaceChildren(
      ...text.split('\n').map((ln) => {
        const hl = which === 'host' && model.moved && (/IN\tA\t203\.0\.113\.140/.test(ln) || /; Serial/.test(ln));
        return h('span', hl ? { class: 'hl' } : null, ln + '\n');
      }),
    );
    const z = model.zone(which);
    zoneNote.textContent = `${ZONES.find((x) => x.value === which)!.title}. Serial ${z.serial}; records go out with a TTL of at least ${ttlText(z.minimum)} (the SOA's MINIMUM).${which === 'host' && model.moved ? ' Changed: the address, and the serial.' : ''}`;
    moveBtn.disabled = model.moved;
  };
  const zones = section('The zones: master files (RFC 1035 §5)', pick.el, zoneNote, zoneBox, h('div', { class: 'h8-row' }, moveBtn));

  // ---- HOSTS.TXT --------------------------------------------------------------------------------------------------------------------
  const hostsSays = h('div', { class: 'h8-dim' });
  const counts = model.hostsTxt.counts();
  const hosts = section(
    'HOSTS.TXT: the old way (RFC 952)',
    h('div', { class: 'h8-dim' }, `NET, GATEWAY and HOST entries: fields between colons, items between commas, a line that begins with a blank continues the one above. This excerpt: ${counts.NET} network, ${counts.HOST} hosts. The NIC’s real table of March 1985 was 135,387 bytes.`),
    h('pre', { class: 'h8-file' }, model.files.hostsTxt),
    hostsSays,
  );

  // ---- the message format and the last message ------------------------------------------------------------------------------------------------
  const lastBox = h('div');
  let last: DnsMessage | null = null;
  const offHop = model.world.net.hopArrived.on((r) => {
    const m = dnsIn(r.packet);
    if (m) last = m;
  });
  const format = section(
    'The message (RFC 1035 §4.1; RFC 883’s already)',
    h('table', { class: 'h8-table' }, h('tr', null, h('th', null, 'Field'), h('th', null, 'Bits')), ...HEADER.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v)))),
    h('div', { class: 'h8-dim' }, 'In a UDP datagram to port 53, at most 512 bytes; a longer answer is cut short and marked TC.'),
    h('b', null, 'The last one on the wire'),
    lastBox,
  );

  el.append(h('div', { class: 'h8-code' }, h('div', { class: 'h8-cols' }, h('div', null, ws, named), h('div', null, zones, format)), hosts));

  const renderLookups = () => {
    const rows = model.lookups.slice(-6).reverse();
    lookupsBox.replaceChildren(
      rows.length
        ? h(
            'table',
            { class: 'h8-table' },
            h('tr', null, h('th', null, 'Name'), h('th', null, 'Address'), h('th', null, 'How')),
            ...rows.map((l) =>
              h(
                'tr',
                null,
                h('td', { class: 'mono' }, l.name),
                h('td', { class: 'mono' }, l.t1 === null ? '…' : l.addr !== null ? ipText(l.addr) : (l.err ?? '—')),
                h('td', null, l.t1 === null ? 'asking' : l.fromCache ? `from the cache, ${ttlText(l.ttl ?? 0)} left` : l.walk ? `${l.walk.steps.map((s) => s.server).join(' → ')}` : (l.err ?? '')),
              ),
            ),
          )
        : h('div', { class: 'h8-dim' }, 'No lookups yet.'),
    );
  };
  const renderCache = () => {
    const rows = model.cacheRows();
    cacheBox.replaceChildren(
      rows.length
        ? h(
            'table',
            { class: 'h8-table' },
            h('tr', null, ...['Name', 'Type', 'Data', 'TTL', 'Left', 'Heard from'].map((x) => h('th', null, x))),
            ...rows.map((r) => h('tr', null, h('td', { class: 'mono' }, r.name), h('td', null, r.type), h('td', { class: 'mono' }, r.data), h('td', null, ttlText(r.ttl)), h('td', null, ttlText(r.left)), h('td', null, `${r.from} (${r.how})`))),
          )
        : h('div', { class: 'h8-dim' }, 'Empty: named knows only the root servers in named.ca.'),
    );
  };
  const renderLast = () => {
    if (!last) {
      lastBox.replaceChildren(h('div', { class: 'h8-dim' }, 'Look something up to see its bytes.'));
      return;
    }
    const f = dnsFields(last);
    const bytes = encodeDns(last);
    lastBox.replaceChildren(
      h('table', { class: 'h8-table' }, ...Object.entries(f).map(([k, v]) => h('tr', null, h('td', null, k), h('td', { class: 'mono' }, String(v))))),
      h('div', { class: 'h8-dim' }, [...last.questions.map((q) => `question: ${q.name}`), ...last.answers.map((r) => `answer: ${rrShort(r)}`), ...last.authority.map((r) => `authority: ${rrShort(r)}`), ...last.additional.map((r) => `additional: ${rrShort(r)}`)].join(' · ')),
      h('pre', { class: 'h8-hex' }, `${bytes.length} bytes:\n${hexDump(bytes, 160)}`),
    );
  };
  const renderHosts = () => {
    hostsSays.textContent = `HOSTS.TXT says HOST.EXAMPLE is ${model.hostsSays() ?? 'not listed'}${model.moved ? `: out of date, it is now at ${model.hostAddr}` : ''}.`;
  };
  renderLookups();
  renderCache();
  renderZone();
  renderLast();
  renderHosts();

  let at = 0;
  return {
    update() {
      const now = performance.now();
      if (now - at < 300) return;
      at = now;
      renderLookups();
      renderCache();
      renderZone();
      renderLast();
      renderHosts();
    },
    dispose() {
      offHop();
    },
  };
}
