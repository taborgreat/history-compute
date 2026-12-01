/**
 * N's Code lens: nothing here is programmed or configured; it is the same
 * diagram as a table, every Bench a real link (the Map's and the Reading's
 * kind: #/bench/<id>).
 */
import { section } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { NowModel } from './model';
import { benchHash } from './rows';
import './n.css';

export function mountNowCode(el: HTMLElement, m: NowModel): () => void {
  const table = h(
    'table',
    { class: 'n-table' },
    h('tr', null, h('th', null, 'Layer'), h('th', null, 'Today'), h('th', null, 'Came from')),
    ...m.layers.map((l) =>
      h(
        'tr',
        null,
        h('td', { class: 'n-layer' }, l.layer),
        h('td', null, l.today),
        h(
          'td',
          null,
          l.ancestors.length
            ? l.ancestors.flatMap((a, i) => [i ? ', ' : '', h('a', { href: benchHash(a.id), title: a.label }, a.code)])
            : h('span', { class: 'n-none' }, '— (came later)'),
        ),
      ),
    ),
  );
  el.append(
    h(
      'div',
      { class: 'n-code' },
      h('p', { class: 'n-note' }, 'Not programmable, and not simulated: this Bench shows today’s machines and links each one to the Bench it came from. The same diagram as a table:'),
      section('The message, today, layer by layer', table),
      h('p', { class: 'n-note' }, 'Every step is done by a machine except one: understanding, by the person reading it.'),
    ),
  );
  return () => {};
}
