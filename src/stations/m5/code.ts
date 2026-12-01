/**
 * M5's Code lens: not programmable, so how it is set up. Which entries (the
 * merchant's book, or twenty entries of one to five figures), the board or
 * the bead frame, the book itself, and a table of how the time grows with the
 * figures, worked out by the same planner and pace as the bench.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { codeEditor, section, segmented } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { boardTimeFor, paperTimeFor } from './missions';
import type { M5Config, M5Model } from './model';
import { digitCount, entriesOf, total } from './written';

export function mountM5Code(el: HTMLElement, _ctx: ViewContext, model: M5Model): () => void {
  const entries = segmented<string>({
    label: 'The entries',
    value: String(model.config.entries),
    options: [
      { value: 'book', label: 'The book', title: 'the merchant’s own twenty entries' },
      ...[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: String(d), title: `twenty entries of ${d} figure${d > 1 ? 's' : ''} each` })),
    ],
    hint: 'The merchant’s book, or twenty entries of 1 to 5 figures each. Changing them clears the board and the page.',
    onChange: (v) => model.configure({ entries: (v === 'book' ? 'book' : Number(v)) as M5Config['entries'] }),
  });
  const board = segmented({
    label: 'Reckon on',
    value: model.config.board,
    options: [
      { value: 'lines', label: 'Counters on lines', title: 'the medieval counting board: a counter on a line is one, in the space above five' },
      { value: 'beads', label: 'A bead frame', title: 'the Roman hand abacus: one bead of five above the bar, four of one below' },
    ],
    onChange: (v) => model.configure({ board: v }),
  });
  const listing = codeEditor({ value: '', rows: 21, readOnly: true });
  const grow = h('div', { class: 'm5-grow' });
  const render = () => {
    const width = Math.max(...model.entries.map((e) => String(e.amount).length));
    listing.set(
      model.entries.map((e, i) => `${String(i + 1).padStart(2)}  ${e.item.padEnd(16)} ${String(e.amount).padStart(width)}`).join('\n') +
        `\n${' '.repeat(20)}${'─'.repeat(width)}\n${' '.repeat(20)}${String(total(model.entries)).padStart(width)}`,
    );
    clear(grow);
    const t = h('table', { class: 'paper-table' });
    t.append(h('thead', null, h('tr', null, h('th', null, 'figures an entry'), h('th', null, 'figures in all'), h('th', null, 'on the board'), h('th', null, 'on paper'))));
    const body = h('tbody');
    for (const d of [1, 2, 3, 4, 5, 6]) {
      const es = entriesOf(d);
      body.append(h('tr', null, h('td', null, String(d)), h('td', null, String(digitCount(es))), h('td', null, formatDuration(boardTimeFor(es))), h('td', null, formatDuration(paperTimeFor(es)))));
    }
    t.append(body);
    grow.append(t, h('p', { class: 'dim' }, 'Twenty entries each time. Every figure is a hand’s move or a step in the head, so the time grows with the figures.'));
  };
  render();
  const off = model.changed.on(() => {
    entries.set(String(model.config.entries));
    board.set(model.config.board);
  });
  el.append(h('div', { class: 'm5-code' }, section('The reckoning', entries.el, board.el), section('The book', listing.el), section('Time grows with the figures', grow)));
  const off2 = model.changed.on(render);
  return () => {
    off();
    off2();
  };
}
