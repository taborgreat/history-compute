/**
 * E2's Code lens: memories are not programmed, so this is how this one is
 * used and how the four compare. Read or write a word (here, or on all four
 * at once), write the message and read it back, cut the power; the
 * side-by-side of access time and size; the 32 words as this memory holds them.
 */
import type { ViewContext } from '../../contracts/station';
import { bitGrid, numberInput, section, slider } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import type { E2Model } from './model';
import './e2.css';

export function mountE2Code(el: HTMLElement, ctx: ViewContext, model: E2Model): () => void {
  const root = h('div', { class: 'e2-code' });
  el.append(root);
  const mem = model.current;
  let word = model.wanted ?? 17;
  let value = 21;
  const wordSl = slider({ label: 'Word', min: 0, max: 31, value: word, onInput: (v) => (word = v) });
  const valIn = numberInput({ label: 'Value to write', value, min: 0, max: 2 ** Math.min(30, mem.bits) - 1, onChange: (v) => (value = v) });
  const result = h('div', { class: 'e2-note' });
  const fmt = (us: number | null) => (us === null ? '—' : us >= 1000 ? `${(us / 1000).toFixed(3)} ms` : `${us.toFixed(2)} µs`);
  const ops = section(
    `Use the ${mem.name.toLowerCase()}`,
    wordSl.el,
    valIn.el,
    h(
      'div',
      { class: 'e2-row' },
      h('button', { class: 'btn primary', onclick: () => model.read(word, undefined, (a) => (result.textContent = `Read word ${a.addr}: ${a.value}. Waited ${fmt(a.wait)}; took ${fmt(a.doneAt - a.requestedAt)}. ${a.note}.`)) }, 'Read it'),
      h('button', { class: 'btn', onclick: () => model.write(word, value, undefined, (a) => (result.textContent = `Wrote ${a.value} into word ${a.addr}. Waited ${fmt(a.wait)}; took ${fmt(a.doneAt - a.requestedAt)}.`)) }, 'Write it'),
      h('button', { class: 'btn', onclick: () => model.readAll(word) }, 'Read it from all four'),
    ),
    h(
      'div',
      { class: 'e2-row' },
      h('button', { class: 'btn', onclick: () => model.writeText(ctx.courier.message?.text ?? '', () => (result.textContent = 'The message is in, one letter to a word.')) }, 'Write the message in'),
      h('button', { class: 'btn', onclick: () => model.readBack(Math.min(32, (ctx.courier.message?.text ?? '').length), (t) => (result.textContent = `Read back: “${t}”`)) }, 'Read the message back'),
    ),
    result,
  );
  const power = section(
    'Power',
    h(
      'div',
      { class: 'e2-row' },
      h('button', { class: 'btn', onclick: () => model.powerCut(1e5) }, 'Cut it for 0.1 s'),
      h('button', { class: 'btn', onclick: () => model.powerCut(1e6) }, 'Cut it for 1 s'),
      h('button', { class: 'btn', onclick: () => model.powerCut(5e6) }, 'Cut it for 5 s'),
      h('button', { class: 'btn', onclick: () => (model.powered ? model.powerOff() : model.powerOn()) }, 'Power switch'),
    ),
    h('div', { class: 'e2-note' }, 'The delay line loses its pulses in one trip (1.12 ms); the Williams tube’s charge leaks away in about 0.2 s; the drum and the core are magnetic and keep their bits.'),
  );
  const sideTable = h('table', { class: 'e2-side-table wide' });
  const side = section('Side by side: access time and size', sideTable, h('div', { class: 'e2-note' }, 'Average and longest: the real machines’ figures, wait and transfer for one word. “Here”: the last access on this bench. Read the same word from all four to compare.'));
  const grid = bitGrid({
    rows: 32,
    cols: mem.bits,
    look: 'bit',
    cell: 14,
    get: (r, c) => Math.floor((mem.peek(r) ?? 0) / 2 ** c) % 2 === 1,
    rowLabel: (r) => String(r),
    colLabel: (c) => (c % 4 === 0 ? String(c) : ''),
  });
  const words = section(`The 32 words, as the ${mem.name.toLowerCase()} holds them (${mem.bits} digits each, the least significant first)`, grid.el);
  root.append(h('div', { class: 'e2-cols' }, h('div', null, ops, power), side), words);
  const renderSide = () => {
    clear(sideTable);
    sideTable.append(
      h('tr', null, ['memory', 'the real unit', 'size', 'how it is reached', 'average', 'longest', 'here', 'power off', 'cost'].map((t) => h('th', null, t))),
      ...model.comparison().map((r) =>
        h(
          'tr',
          { class: r.kind === model.kind ? 'mine' : '' },
          h('td', null, r.name),
          h('td', null, r.unit),
          h('td', null, r.size),
          h('td', null, r.access),
          h('td', null, fmt(r.avgUs)),
          h('td', null, fmt(r.worstUs)),
          h('td', null, fmt(r.measuredUs)),
          h('td', null, r.keeps ? 'keeps its bits' : 'loses them'),
          h('td', { class: 'dim' }, r.cost),
        ),
      ),
    );
  };
  const refresh = rafThrottle(() => {
    grid.refresh();
    grid.highlightRow(model.wanted);
    renderSide();
  });
  const off = model.changed.on(refresh);
  refresh();
  return off;
}
