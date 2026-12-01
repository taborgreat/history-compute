/**
 * H1's Code lens: Baran's network isn't programmable, so this is how it is set
 * up: what is in a message block, how much text each block carries, the
 * handover limit and the learning constant, the links (cut or mend them here
 * too), and any node's handover table, live.
 */
import { section, segmented, slider } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { NODES } from './mesh';
import { BLOCK_BITS, HEADER_BITS, LINK_RATE, TEXT_BITS, type H1Model } from './model';
import './h1.css';

const HEADER_FIELDS: [string, number, string][] = [
  ['Start of message block', 8, 'marks where the block begins'],
  ['"To" address', 10, 'the station it is for'],
  ['"From" address', 10, 'the station that sent it: nodes learn from it'],
  ['Handover number', 8, 'zero at the start, one more at every node: how far it has come'],
  ['Trace tags', 24, 'for tracing a block through the network'],
  ['Reversed header', 1, ''],
  ['Block sequence number', 8, 'puts the blocks back in order at the far end'],
  ['Block error check', 22, 'a cyclic code: 1 + X² + X¹³ + X²²'],
  ['Valid message', 1, ''],
  ['Error spotter', 2, ''],
];

export function mountConfig(el: HTMLElement, model: H1Model): () => void {
  const cfg = model.config;
  const blockNote = h('p', { class: 'h1-note' });
  const setBlockNote = () => {
    const chars = cfg.charsPerBlock;
    blockNote.textContent = `Each block: ${BLOCK_BITS} bits on the wire, ${(BLOCK_BITS / LINK_RATE * 1000).toFixed(3)} ms to send at 1.5 Mbit/s. ${chars} character${chars === 1 ? '' : 's'} of text (${chars * 8} bits) and ${TEXT_BITS - chars * 8} bits of padding after the ${HEADER_BITS}-bit header.`;
  };
  setBlockNote();

  const header = h(
    'table',
    { class: 'h1-table' },
    h('tr', null, h('th', null, 'Field'), h('th', null, 'Bits'), h('th', null, '')),
    HEADER_FIELDS.map(([f, b, note]) => h('tr', null, h('td', null, f), h('td', { class: 'mono' }, String(b)), h('td', { class: 'dim' }, note))),
    h('tr', null, h('td', null, h('b', null, 'Header')), h('td', { class: 'mono' }, h('b', null, String(HEADER_BITS))), h('td', { class: 'dim' }, 'RM-3763, Table II')),
    h('tr', null, h('td', null, 'Text'), h('td', { class: 'mono' }, String(TEXT_BITS)), h('td', { class: 'dim' }, 'up to 116 eight-bit characters')),
  );

  const blocks = section(
    'The message block (Baran, 1964)',
    header,
    slider({
      label: 'Text in each block',
      min: 1,
      max: 116,
      value: cfg.charsPerBlock,
      unit: 'characters',
      hint: 'Baran’s block held up to 116 characters. Fewer cut a short message into more blocks, to follow on the map.',
      onInput: (v) => {
        model.configure({ charsPerBlock: v });
        setBlockNote();
      },
    }).el,
    blockNote,
  );

  const routing = section(
    'Hot-potato routing',
    slider({
      label: 'Handover limit',
      min: 4,
      max: 120,
      value: cfg.maxHandover,
      hint: 'A block that has been passed on more times than this is dropped: it is lost in a loop. Baran’s simulations used 25 to 120; 40 most often.',
      onInput: (v) => model.configure({ maxHandover: v }),
    }).el,
    slider({
      label: 'Learning constant K',
      min: 0.1,
      max: 1,
      step: 0.1,
      value: cfg.learnK,
      format: (v) => v.toFixed(1),
      hint: 'a ← a + K·(b − a): how far a table entry moves toward each new handover number. RM-3103 tried 0.6, 0.8 and 1.0.',
      onInput: (v) => model.configure({ learnK: v }),
    }).el,
  );

  // the links: cut or mend from here too
  const linkList = h('div', { class: 'h1-links' });
  const renderLinks = () => {
    linkList.replaceChildren(
      ...model.links.map((l) =>
        h(
          'button',
          {
            class: 'btn small' + (l.link.up ? '' : ' h1-cut'),
            title: `${Math.round(l.miles)} miles · ${(l.link.delay / 1000).toFixed(2)} ms at the speed of light`,
            onclick: () => model.toggle(l.index),
          },
          `${l.a}–${l.b} ${l.link.up ? '' : '✂'}`,
        ),
      ),
      h('button', { class: 'btn small', onclick: () => model.mendAll() }, 'Mend all'),
    );
  };
  renderLinks();
  const linkSection = section('The links: 1.5 Mbit/s microwave (click to cut or mend)', linkList);

  // any node's table, live
  let which = 'A';
  const tableBox = h('div');
  const renderTable = () => {
    const node = model.nodes.get(which)!;
    const cols = node.ports;
    const rows = NODES.filter((n) => n.id !== which).map((n) => n.id);
    tableBox.replaceChildren(
      h(
        'table',
        { class: 'h1-table' },
        h('tr', null, h('th', null, 'Station'), cols.map((p) => h('th', { class: p.up ? '' : 'h1-dead' }, `→ ${p.peer?.address}${p.up ? '' : ' ✂'}`))),
        rows.map((st) => {
          const vals = cols.map((p) => (p.up ? node.table.get(st, p) : Infinity));
          const best = Math.min(...vals);
          return h(
            'tr',
            null,
            h('td', null, st),
            cols.map((p, i) => {
              const v = node.table.get(st, p);
              return h('td', { class: 'mono' + (p.up && vals[i] === best ? ' h1-best' : '') + (p.up ? '' : ' h1-dead') }, Number.isInteger(v) ? String(v) : v.toFixed(1));
            }),
          );
        }),
      ),
      h(
        'p',
        { class: 'h1-note' },
        `Node ${which}’s table: a row for each station, a column for each link. Each number is the handover number learned from blocks from that station arriving on that link; the lowest (marked) is the way to send a block to that station. Store: ${node.store.length} waiting; ${node.hop.held} carbon cop${node.hop.held === 1 ? 'y' : 'ies'} held.`,
      ),
    );
  };
  const tables = section(
    'Handover tables',
    segmented<string>({
      label: 'Node',
      value: which,
      options: NODES.map((n) => ({ value: n.id, label: n.id })),
      onChange: (v) => {
        which = v;
        renderTable();
      },
    }).el,
    tableBox,
  );
  renderTable();

  const refresh = rafThrottle(() => {
    renderLinks();
    renderTable();
  });
  const off = model.changed.on(refresh);
  el.append(h('div', { class: 'h1-code' }, h('div', { class: 'h1-cols' }, h('div', null, blocks), h('div', null, routing, linkSection)), tables));
  return () => off();
}
