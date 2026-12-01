/**
 * H4's Code lens: TCP/IP isn't programmed from here, so this is how it is set
 * up: the line's loss (the knob), your friend's window and how fast its
 * program reads, the headers as the version lays them out (with the last
 * segment's real bytes), the addresses, routing tables and ARP, and each
 * side's TCP variables, live.
 */
import { formatDuration } from '../../core/time';
import { section, segmented, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import { datagramIn, hexDump, ipHeaderBytes, ipText, packetSegment, RFC793_RTO, tcpBytes, type IpDatagram, type TcpConnection } from '../../systems/net/tcpip';
import type { Packet } from '../../systems/net';
import { LINE_KM, LINE_MTU, showAddr } from './eras';
import type { H4Model } from './model';
import './h4.css';

/** RFC 791 §3.1 and RFC 793 §3.1: every field and its width in bits. */
const IP_LAYOUT: [string, number][] = [
  ['Version', 4], ['IHL', 4], ['Type of service', 8], ['Total length', 16],
  ['Identification', 16], ['Flags (0, DF, MF)', 3], ['Fragment offset', 13],
  ['Time to live', 8], ['Protocol', 8], ['Header checksum', 16],
  ['Source address', 32], ['Destination address', 32],
];
const TCP_LAYOUT: [string, number][] = [
  ['Source port', 16], ['Destination port', 16], ['Sequence number', 32], ['Acknowledgment number', 32],
  ['Data offset', 4], ['Reserved', 6], ['URG ACK PSH RST SYN FIN', 6], ['Window', 16],
  ['Checksum', 16], ['Urgent pointer', 16], ['Options (MSS on a SYN)', 32],
];
/** Cerf and Kahn (1974), Fig. 3 and Fig. 6: the order is the paper's; the sizes marked * are the bench's. */
const LAYOUT_1974: [string, string][] = [
  ['Local header', 'the network’s own'],
  ['Source: network', '8'],
  ['Source: TCP identifier', '16'],
  ['Destination: network', '8'],
  ['Destination: TCP identifier', '16'],
  ['Sequence number', '32 *'],
  ['Byte count', '16 *'],
  ['Flag field (ES, EM, SYN, REL)', '8 *'],
  ['Process header: source port', '16 *'],
  ['Process header: destination port', '16 *'],
  ['Process header: window', '16 *'],
  ['Process header: acknowledgment', '32 *'],
  ['Text', 'the bytes'],
  ['Checksum', '16 *'],
];

export function mountConfig(el: HTMLElement, model: H4Model): { update(): void; dispose(): void } {
  const era = model.era;
  // ---- the knobs ----------------------------------------------------------------------------------------------------------------------
  const loss = slider({
    label: 'The line loses',
    min: 0,
    max: 50,
    step: 5,
    value: Math.round(model.loss * 100),
    format: (v) => (v === 0 ? 'nothing' : `${v}% of packets${v === 20 ? ' (one in five)' : ''}`),
    onInput: (v) => model.setLoss(v / 100),
  });
  const win = segmented<string>({
    label: 'Your friend’s window',
    value: String(model.window),
    options: [536, 1072, 2048, 4096, 8192].map((n) => ({ value: String(n), label: `${n}`, title: `a receive buffer of ${n} bytes` })),
    hint: 'how many bytes your computer may have sent and not yet had acknowledged',
    onChange: (v) => model.setWindow(Number(v)),
  });
  const reader = segmented<string>({
    label: 'Your friend’s program reads',
    value: model.readRate === Infinity ? 'now' : model.readRate >= 2000 ? 'slow' : 'slower',
    options: [
      { value: 'now', label: 'at once' },
      { value: 'slow', label: '2,000 bytes a second' },
      { value: 'slower', label: '200 bytes a second' },
    ],
    hint: 'a slow reader fills its buffer: the window shuts, and opens again as it reads',
    onChange: (v) => model.setReadRate(v === 'now' ? Infinity : v === 'slow' ? 2000 : 200),
  });
  const send = h(
    'div',
    { class: 'h4-row' },
    h('button', { class: 'btn small primary', onclick: () => model.sendMessage() }, 'Send your message'),
    h('button', { class: 'btn small', onclick: () => model.sendFile() }, 'Send the 4 KB file'),
  );
  const figures = h(
    'table',
    { class: 'h4-table' },
    row('Ethernet', `${era.ether.name}, ${era.ether.addressStyle === 'octal' ? '8-bit station addresses' : '48-bit addresses'}`),
    row('Leased line', `${era.lineBps / 1000} kbit/s each way, ${LINE_KM} km; datagrams of up to ${LINE_MTU} bytes`),
    row('Retransmission', era.style === '1974' ? 'after 1 s with no acknowledgment (the paper: "duration unspecified")' : `RFC 793: SRTT = ${RFC793_RTO.alpha}·SRTT + ${(1 - RFC793_RTO.alpha).toFixed(2)}·RTT; RTO = min(${formatDuration(RFC793_RTO.ubound)}, max(${formatDuration(RFC793_RTO.lbound)}, ${RFC793_RTO.beta}·SRTT)); ${formatDuration(RFC793_RTO.initial)} before the first measurement`),
    row('Starting numbers', era.style === '1974' ? 'zero, as Cerf and Kahn suggest; the first packet carries SYN' : 'from a clock that ticks every 4 µs (RFC 793 §3.3), agreed by SYN, SYN-ACK, ACK'),
    row('Time to live', era.style === '1974' ? '(none in 1974)' : '60: "one minute" (RFC 793); the gateway takes one off'),
  );

  // ---- the headers ---------------------------------------------------------------------------------------------------------------
  const headers =
    era.style === '1974'
      ? h('table', { class: 'h4-table' }, h('tr', null, h('th', null, 'Field (in order)'), h('th', null, 'Bits')), ...LAYOUT_1974.map(([k, v]) => row(k, v)))
      : h(
          'div',
          { class: 'h4-cols' },
          h('table', { class: 'h4-table' }, h('tr', null, h('th', null, 'IP header (RFC 791)'), h('th', null, 'Bits')), ...IP_LAYOUT.map(([k, b]) => row(k, String(b)))),
          h('table', { class: 'h4-table' }, h('tr', null, h('th', null, 'TCP header (RFC 793)'), h('th', null, 'Bits')), ...TCP_LAYOUT.map(([k, b]) => row(k, String(b)))),
        );
  const lastBox = h('pre', { class: 'h4-hex mono' }, 'Send something to see the last segment’s bytes.');
  let lastPacket: Packet | null = null;
  const offHop = model.net.hopArrived.on((r) => {
    if (packetSegment(r.packet)) lastPacket = r.packet;
  });

  // ---- addresses, routes, ARP --------------------------------------------------------------------------------------------------------
  const addrBox = h('div');
  const routeBox = h('div', { class: 'h4-cols' });
  const liveBox = h('div', { class: 'h4-cols' });

  const renderAddrs = () => {
    const rows = [model.hostA, model.gateway, model.hostB].flatMap((n) =>
      n.interfaces.map((i) =>
        h(
          'tr',
          null,
          h('td', null, n.name),
          h('td', null, i.name),
          h('td', { class: 'mono' }, showAddr(era, ipText(i.addr))),
          h('td', { class: 'mono' }, era.style === '1974' ? 'net 8 bits' : ipText(i.mask)),
          h('td', null, String(i.mtu)),
          h('td', { class: 'mono' }, i.medium === 'ethernet' ? ((i.port as { mac?: string }).mac ?? '') : '—'),
        ),
      ),
    );
    addrBox.replaceChildren(h('table', { class: 'h4-table' }, h('tr', null, ...['Machine', 'Interface', 'Address', 'Mask', 'MTU', 'Ethernet address'].map((t) => h('th', null, t))), ...rows));
  };
  const renderRoutes = () => {
    routeBox.replaceChildren(
      ...[model.hostA, model.gateway, model.hostB].map((n) => {
        const arp = n.interfaces.find((i) => i.arp)?.arp;
        return h(
          'div',
          null,
          h('b', null, n.name),
          h(
            'table',
            { class: 'h4-table' },
            h('tr', null, h('th', null, 'Network'), h('th', null, 'Via'), h('th', null, 'Out')),
            ...n.routeRows().map((r) => h('tr', null, h('td', { class: 'mono' }, r.network === 'default' ? 'default' : era.style === '1974' ? `net ${r.network.split('.')[0]}` : r.network), h('td', { class: 'mono' }, r.gateway === 'direct' ? 'direct' : showAddr(era, r.gateway)), h('td', null, r.iface))),
          ),
          arp ? h('div', { class: 'h4-dim' }, `ARP: ${arp.rows().map((x) => `${x.ip} is at ${x.mac}`).join('; ') || 'nothing yet'}`) : null,
        );
      }),
    );
  };
  const connTable = (title: string, c: TcpConnection | null | undefined) => {
    const snap = c ? c.snapshot() : null;
    return h(
      'div',
      null,
      h('b', null, title),
      h(
        'table',
        { class: 'h4-table' },
        ...(snap
          ? Object.entries(snap).map(([k, v]) => row(k, String(v)))
          : [row('state', 'no connection')]),
        c ? row('in flight', `${c.inFlight} bytes`) : null,
        c ? row('held early', c.heldSegments().map(([s, n]) => `${s} (${n})`).join(', ') || 'none') : null,
        c ? row('sent again', String(c.stats.retransmits)) : null,
      ),
    );
  };
  const renderLive = () => {
    const t = model.current;
    liveBox.replaceChildren(connTable(`${era.hostA} (A)`, t?.client), connTable(`${era.hostB} (B)`, t?.server));
    if (lastPacket) {
      const dg = datagramIn(lastPacket) as IpDatagram | null;
      const s = packetSegment(lastPacket);
      if (dg && s) {
        const ipb = ipHeaderBytes(dg);
        const tb = tcpBytes(s, dg.src, dg.dst);
        lastBox.textContent = `${era.style === '1974' ? 'Internetwork addresses' : 'IP header'} (${ipb.length} bytes):\n${hexDump(ipb)}\n\n${era.style === '1974' ? 'Sequence, count, flags, process header, text, checksum' : 'TCP header and data'} (${tb.length} bytes):\n${hexDump(tb, 96)}`;
      }
    }
  };
  renderAddrs();
  renderRoutes();
  renderLive();

  el.append(
    h(
      'div',
      { class: 'h4-code' },
      h(
        'div',
        { class: 'h4-cols' },
        h('div', null, section('The line and the window', loss.el, win.el, reader.el, send), section('The figures', figures)),
        h('div', null, section(era.style === '1974' ? 'The 1974 packet (Cerf and Kahn, Fig. 3 and 6)' : 'The headers', headers), section('The last segment, as bytes', lastBox)),
      ),
      section('Addresses (made up for the bench)', addrBox),
      section('Routing tables and ARP', routeBox),
      section('Each side’s TCP now', liveBox),
    ),
  );

  let at = 0;
  return {
    update() {
      const now = performance.now();
      if (now - at < 250) return;
      at = now;
      renderLive();
      renderRoutes();
      loss.set(Math.round(model.loss * 100));
      win.set(String(model.window));
    },
    dispose() {
      offHop();
    },
  };
}

function row(k: string, v: string): HTMLElement {
  return h('tr', null, h('td', null, k), h('td', null, v));
}
