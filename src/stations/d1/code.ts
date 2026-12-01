/**
 * D1's Code lens: Boole's algebra is not a machine to program; this is what
 * is on the board and how it is read. The expression (today's notation or
 * Boole's), examples, the truth table with a column for every part, the
 * simplification law by law (or Boole's development), and the telegram on the
 * desk the rule will be applied to.
 */
import type { ViewContext } from '../../contracts/station';
import { formatExpr } from '../../parts/logic/expr';
import { section, segmented, select } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { developmentText, type BoardNotation } from './board';
import { CITIES, CLOSES, OPENS, ROUTING_RULE, type D1Model } from './model';
import './d1.css';

const EXAMPLES: { label: string; text: string; notation: BoardNotation; about: string }[] = [
  { label: 'The routing rule', text: ROUTING_RULE, notation: 'modern', about: 'South line if Lyon or Marseille, and not after closing.' },
  { label: 'The rule, Boole’s way', text: 'south = (l + m)(1 − c)', notation: 'boole', about: 'His + is fair here: no telegram is for both cities (lm = 0). The impossible row sums to 2.' },
  { label: 'De Morgan', text: "(A·B)'", notation: 'modern', about: 'NOT (A AND B) is (NOT A) OR (NOT B).' },
  { label: 'Absorption', text: 'A + A·B', notation: 'modern', about: 'A or (A and B) is just A.' },
  { label: 'Exclusive or', text: 'A ⊕ B', notation: 'modern', about: 'One or the other, not both.' },
  { label: 'Four letters', text: "(A + B)·(C + D') + A·C·D", notation: 'modern', about: 'Sixteen rows: the most the board holds.' },
  { label: 'Boole’s + on overlapping classes', text: 'x + y', notation: 'boole', about: 'Where x and y overlap the sum is 2: Boole could not read it.' },
  { label: 'x² = x', text: 'xx − x', notation: 'boole', about: 'Boole’s law of logic: 0 in every row.' },
];

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: D1Model): () => void {
  const input = h('input', { class: 'd1-code-input mono', type: 'text', spellcheck: false, value: model.source }) as HTMLInputElement;
  input.addEventListener('input', () => model.write(input.value));
  const err = h('div', { class: 'd1-err' });
  const notation = segmented<BoardNotation>({
    label: 'Notation',
    value: model.notation,
    options: [
      { value: 'modern', label: 'Today: + OR, · AND, ′ NOT', title: 'Boolean algebra as it is written today' },
      { value: 'boole', label: 'Boole 1854: xy, 1 − x, x + y', title: 'Ordinary algebra on 0 and 1, + only for classes with nothing in common' },
    ],
    hint: "Today: AND as · or side by side, OR as +, NOT as ' (or ¬), ⊕ exclusive or. Boole: products, sums, 1 − x, whole numbers.",
    onChange: (v) => model.setNotation(v),
  });
  const examples = h(
    'div',
    { class: 'd1-examples' },
    EXAMPLES.map((x) => {
      const b = h('button', { class: 'btn small', type: 'button', title: x.about }, x.label);
      b.addEventListener('click', () => {
        model.setNotation(x.notation);
        notation.set(x.notation);
        model.write(x.text);
      });
      return b;
    }),
  );
  const table = h('div', { class: 'd1-table-box' });
  const working = h('div', { class: 'd1-working' });
  const dest = select<string>({
    label: 'Telegram for',
    value: model.office.destination,
    options: CITIES.map((c) => ({ value: c, label: c })),
    hint: `The clerk reads L (for Lyon), M (for Marseille) and C (after ${CLOSES}:00 or before ${String(OPENS).padStart(2, '0')}:00) off the telegram and the clock.`,
    onChange: (v) => model.office.setDestination(v),
  });

  const render = () => {
    const r = model.reading;
    if (document.activeElement !== input && input.value !== model.source) input.value = model.source;
    err.textContent = r.error ? r.error.message : '';
    if (r.error) {
      table.replaceChildren();
      working.replaceChildren();
      return;
    }
    table.replaceChildren(
      h(
        'table',
        { class: 'd1-table mono' },
        h('thead', null, h('tr', null, ...r.columns.map((c, i) => h('th', { class: i < r.vars.length ? 'v' : 'w' }, c.label)))),
        h(
          'tbody',
          null,
          ...r.results.map((_, row) =>
            h(
              'tr',
              { class: (row < model.rowsWorked ? 'done' : '') + (r.uninterpretable.includes(row) ? ' odd' : '') },
              ...r.columns.map((c, i) => h('td', { class: i === r.columns.length - 1 ? 'res' : '' }, String(c.values[row]))),
            ),
          ),
        ),
      ),
      ...(r.uninterpretable.length ? [h('div', { class: 'd1-odd' }, `${r.uninterpretable.length} row${r.uninterpretable.length > 1 ? 's' : ''} where Boole’s sum is not 0 or 1: uninterpretable for him.`)] : []),
    );
    if (r.notation === 'boole') {
      working.replaceChildren(
        h('div', { class: 'd1-law' }, 'Boole’s development: each constituent times its coefficient'),
        h('div', { class: 'd1-step mono' }, developmentText(r) || '0'),
        ...(r.expr ? [h('div', { class: 'd1-law' }, `In today’s notation: ${formatExpr(r.expr)}`)] : []),
      );
    } else if (r.steps.length) {
      working.replaceChildren(
        h('div', { class: 'd1-step mono' }, r.source.replace(/^[^=]*=\s*/, '')),
        ...r.steps.map((s) => h('div', { class: 'd1-stepbox' }, h('div', { class: 'd1-law' }, `${s.law}: `, h('span', { class: 'dim' }, s.rule)), h('div', { class: 'd1-step mono' }, `= ${formatExpr(s.expr)}`))),
        h('div', { class: 'd1-law' }, `In Boole’s notation: ${r.best ? formatExpr(r.best, 'boole') : ''}`),
      );
    } else if (r.expr) {
      working.replaceChildren(h('div', { class: 'd1-law' }, 'Already as simple as it goes.'), h('div', { class: 'd1-law' }, `In Boole’s notation: ${formatExpr(r.expr, 'boole')}`));
    }
  };

  el.append(
    h(
      'div',
      { class: 'd1-code' },
      h(
        'div',
        { class: 'd1-cols' },
        h('div', null, section('On the board', input, err, notation.el, examples), section('The truth table', table)),
        h('div', null, section(model.notation === 'boole' ? 'Boole’s development' : 'Simplified, law by law', working), section('The telegram on the desk', dest.el)),
      ),
    ),
  );
  render();
  const again = rafThrottle(render);
  const off = model.changed.on(again);
  return off;
}
