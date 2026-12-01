/**
 * H2's Code lens: the ARPANET of 1969 isn't programmable from here, so this is
 * how it is set up: the evening (the first try, or 22:30), mail (1971), the
 * figures, the lines (cut one to watch the IMPs route round it), and each
 * IMP's routing table, live.
 */
import { formatDuration } from '../../core/time';
import { section, segmented } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { IMP_ACK_BITS, IMP_LINE_OVERHEAD_BITS, IMP_LINE_RATE, IMP_PACKET_TEXT_BITS, IMP_PROCESS_US, IMP_RETRANSMIT_US, IMP_US_PER_MILE } from '../../systems/net';
import type { H2Model } from './model';
import { site, SITES, type SiteId } from './sites';
import './h2.css';

export function mountConfig(el: HTMLElement, model: H2Model): () => void {
  const when = segmented<string>({
    label: 'When',
    value: model.mode === 'mail' ? 'mail' : model.era,
    options: [
      { value: 'first-try', label: '29 Oct 1969, ~9 pm', title: 'The first try: SRI’s 940 crashes after L and O' },
      { value: 'after-fix', label: '22:30', title: 'The same evening, after the fix: the log-in works' },
      { value: 'mail', label: 'Late 1971: mail', title: 'The UCLA terminal talks to the Sigma 7’s mail program' },
    ],
    onChange: (v) => {
      if (v === 'mail') model.startMail();
      else {
        model.stopMail();
        model.setEra(v as 'first-try' | 'after-fix');
      }
    },
  });
  const figures = h(
    'table',
    { class: 'h2-table' },
    row('IMP', 'Honeywell DDP-516: 16-bit words, 12K words of core, 0.96 µs memory cycle'),
    row('Lines', `${IMP_LINE_RATE / 1000} kbit/s leased lines, full duplex: 20 µs a bit; about ${IMP_US_PER_MILE} µs a mile`),
    row('Message', 'up to 8095 bits: a 32-bit leader (destination host, link) and up to 8063 bits of text'),
    row('Packet', `up to ${IMP_PACKET_TEXT_BITS} bits of text; on the line ${IMP_LINE_OVERHEAD_BITS} bits more (17 characters: SYN SYN DLE STX, the 8-character header, DLE ETX, a 24-bit check)`),
    row('Acknowledgment', `every packet, by the next IMP, ahead of anything else waiting (${IMP_ACK_BITS} bits, assumed); no acknowledgment in ${formatDuration(IMP_RETRANSMIT_US)} and it is sent again`),
    row('Routing', 'estimates to every IMP passed to the neighbours every half-second; four units a hop, one more for each packet waiting (1974)'),
    row('IMP’s own time', `${formatDuration(IMP_PROCESS_US)} a packet`),
    row('RFNM', 'Ready For Next Message: the reply to every message; a host sends one message at a time on a link'),
    row('ImpHost interface', 'BBN Report 1822: bit-serial, a "Ready For Next Bit / There’s Your Bit" handshake, about 10 µs a bit'),
  );

  const lineBox = h('div', { class: 'h2-lines' });
  const renderLines = () => {
    lineBox.replaceChildren(
      ...model.lines.map((l) =>
        h(
          'button',
          { class: 'btn small' + (l.link.up ? '' : ' h2-cut'), title: `${Math.round(l.miles)} miles (airline) · ${formatDuration(l.link.delay)} one way`, onclick: () => model.toggle(l.index) },
          `${site(l.a).name}–${site(l.b).name}${l.link.up ? '' : ' ✂'}`,
        ),
      ),
    );
  };
  renderLines();

  const short = (name: string | undefined) => (name ?? '').replace(/^IMP (\d) \((.*)\)$/, '$2');
  const tables = h('div', { class: 'h2-tables' });
  const renderTables = () => {
    tables.replaceChildren(
      ...SITES.map((s) => {
        const imp = model.imps.get(s.id as SiteId)!;
        const lines = imp.dv.lines();
        const rows = imp.dv.rows();
        return h(
          'div',
          null,
          h('b', null, `IMP ${s.imp} (${s.name})`),
          h(
            'table',
            { class: 'h2-table' },
            h('tr', null, h('th', null, 'to'), ...lines.map((p) => h('th', { class: imp.dv.lineUp.get(p) ? '' : 'h2-dead' }, `via ${short(p.peer?.name)}`)), h('th', null, 'best')),
            ...rows.map((r) =>
              h(
                'tr',
                null,
                h('td', null, r.dst.replace('IMP', 'IMP ')),
                ...Object.values(r.via).map((v) => h('td', { class: 'mono' }, Number.isFinite(v) ? String(v) : '—')),
                h('td', null, short(r.best)),
              ),
            ),
          ),
        );
      }),
    );
  };
  renderTables();
  const refresh = rafThrottle(() => {
    renderLines();
    renderTables();
    when.set(model.mode === 'mail' ? 'mail' : model.era);
  });
  const off = model.changed.on(refresh);
  const offDv = [...model.imps.values()].map((imp) => imp.dv.updated.on(refresh));
  el.append(
    h(
      'div',
      { class: 'h2-code' },
      h(
        'div',
        { class: 'h2-cols' },
        h('div', null, section('The evening', when.el), section('The figures (Heart et al. 1970)', figures)),
        h('div', null, section('The leased lines (click to cut or mend)', lineBox), section('Each IMP’s routing table: estimated delay to each IMP, by line', tables)),
      ),
    ),
  );
  return () => {
    off();
    offDv.forEach((f) => f());
  };
}

function row(k: string, v: string): HTMLElement {
  return h('tr', null, h('td', null, k), h('td', null, v));
}
