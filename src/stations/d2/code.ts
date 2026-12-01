/**
 * D2's Code lens: the circuit as you wire it, read back as Boolean algebra and
 * kept in sync (today's notation, in words, or Shannon's own hindrance
 * notation of 1938); the gate drawer; the telegram on the desk; every wire.
 * The wiring is the program, so the lens is a 'program'.
 */
import type { ViewContext } from '../../contracts/station';
import { postName } from '../../parts/breadboard';
import { formatExpr, literalCount, truthTable, variablesInOrder, type Expr, type Notation } from '../../parts/logic/expr';
import { section, segmented, select } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import type { D2Model } from './model';
import { RULES } from './model';
import { CITIES, CLOSES, OPENS } from './office';
import { PRESET_ORDER, PRESETS } from './presets';
import './d2.css';

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: D2Model): () => void {
  let notation: Notation = 'modern';
  const lampsBox = h('div', { class: 'd2-lamps' });
  const summary = h('div', { class: 'd2-summary' });
  const checkBox = h('div', { class: 'd2-check' });
  const wiresBox = h('div', { class: 'd2-wires' });
  const drawer = h('div', { class: 'd2-drawer' });

  const fmt = (e: Expr) => formatExpr(e, notation);

  for (const id of PRESET_ORDER) {
    const p = PRESETS[id];
    const b = h('button', { class: 'btn small d2-preset', type: 'button', title: p.about }, p.name);
    b.addEventListener('click', () => model.load(id));
    drawer.append(h('div', { class: 'd2-preset-row' }, b, h('span', { class: 'dim' }, p.about)));
  }

  const render = () => {
    const r = model.reading();
    const board = model.board;
    lampsBox.replaceChildren(
      ...r.lamps.map((l, i) => {
        const lamp = board.lamps[i];
        const head = h(
          'div',
          { class: 'd2-lamp-head' },
          h('span', { class: 'd2-dot' + (board.lit(i) ? ' on' : '') }),
          h('b', null, `Lamp ${i + 1}`),
          lamp.caption ? h('span', { class: 'dim' }, ` · ${lamp.caption}`) : null,
        );
        if (!l.wired || !l.expr) return h('div', { class: 'd2-lamp' }, head, h('div', { class: 'dim' }, 'not wired at both ends'));
        const expr = h('div', { class: 'd2-expr mono' }, `${notation === 'shannon' ? 'X' : 'L'}${i + 1} = ${fmt(l.expr)}`);
        const raw = l.unsimplified && formatExpr(l.unsimplified) !== formatExpr(l.expr) ? h('div', { class: 'd2-raw mono dim' }, `read off the wiring: ${fmt(l.unsimplified)}`) : null;
        const vars = variablesInOrder(l.expr);
        const table = vars.length && vars.length <= 4 ? truthMini(l.expr, vars) : null;
        return h(
          'div',
          { class: 'd2-lamp' },
          head,
          expr,
          raw,
          h('div', { class: 'dim d2-small' }, `${literalCount(l.expr)} contact${literalCount(l.expr) === 1 ? '' : 's'} needed at least`),
          l.note ? h('div', { class: 'd2-note' }, l.note) : null,
          table,
        );
      }),
    );
    summary.replaceChildren(
      ...[
        h('span', null, `Relays wired: `, h('b', null, String(r.relaysUsed))),
        h('span', null, ` · contacts in use: `, h('b', null, String(r.contactsUsed))),
        h('span', null, ` · wires: `, h('b', null, String(board.wires.length))),
        r.latched.length ? h('span', { class: 'd2-note' }, ` · ${r.latched.join(', ')} hold${r.latched.length === 1 ? 's' : ''} itself in: memory`) : null,
        r.shortPossible ? h('span', { class: 'd2-bad' }, ' · careful: contacts can join + straight to −, a short circuit') : null,
      ].filter((x): x is HTMLSpanElement => x !== null),
    );
    const checks: [string, boolean][] = [
      ["Lamp 1 = (L + M)·C′ (south line)", model.lampMeans(0, RULES.south)],
      ['Lamp 2 = (L + M)·C (hold till morning)', model.lampMeans(1, RULES.hold)],
      ["Lamp 3 = L′·M′ (other lines)", model.lampMeans(2, RULES.other)],
    ];
    checkBox.replaceChildren(...checks.map(([t, ok]) => h('div', { class: ok ? 'ok' : 'no' }, ok ? '✓ ' : '· ', t)));
    wiresBox.replaceChildren(
      ...(board.wires.length
        ? board.wires.map((w) =>
            h(
              'div',
              { class: 'd2-wire' },
              h('span', { class: 'mono' }, `${w.a} → ${w.b}`),
              h('span', { class: 'dim' }, ` ${postName(board, w.a)} → ${postName(board, w.b)}`),
              h('button', { class: 'btn small', type: 'button', title: 'Take this wire away', onclick: () => board.disconnect(w.id) }, '×'),
            ),
          )
        : [h('div', { class: 'dim' }, 'No wires yet. Drag from one post to another on the board.')]),
    );
  };

  const notationCtl = segmented<Notation>({
    label: 'Notation',
    value: notation,
    options: [
      { value: 'modern', label: 'Today: + OR, · AND, ′ NOT', title: 'Today’s Boolean algebra: 1 means a closed path' },
      { value: 'words', label: 'Words', title: 'AND, OR, NOT spelled out' },
      { value: 'shannon', label: 'Shannon 1938', title: 'Shannon’s hindrance: 0 means closed; + is series, · is parallel' },
    ],
    hint: 'Shannon wrote the hindrance of a circuit: 0 closed, 1 open, so series adds and parallel multiplies. The same laws, the other way round.',
    onChange: (v) => {
      notation = v;
      render();
    },
  });

  const dest = select<string>({
    label: 'Telegram for',
    value: model.office.destination,
    options: CITIES.map((c) => ({ value: c, label: c })),
    hint: `The clerk sets L for Lyon, M for Marseille, and C when it is after ${CLOSES}:00 or before ${String(OPENS).padStart(2, '0')}:00 (the south line’s offices are closed).`,
    onChange: (v) => model.office.setDestination(v),
  });

  el.append(
    h(
      'div',
      { class: 'd2-code' },
      h(
        'div',
        { class: 'd2-cols' },
        h('div', null, section('What the board computes, as you wire it', notationCtl.el, summary, lampsBox), section('The routing rule (from D1)', checkBox)),
        h('div', null, section('The gate drawer', drawer), section('The telegram on the desk', dest.el), section('Wires', wiresBox)),
      ),
    ),
  );
  render();
  const again = rafThrottle(render);
  const offs = [model.changed.on(again), model.board.circuit.solved.on(again)];
  return () => offs.forEach((o) => o());
}

/** A small truth table for a lamp: one row per setting of the switches it depends on. */
function truthMini(e: Expr, vars: string[]): HTMLElement {
  const t = truthTable(e, vars);
  return h(
    'table',
    { class: 'd2-truth mono' },
    h('thead', null, h('tr', null, ...vars.map((v) => h('th', null, v)), h('th', null, 'lamp'))),
    h('tbody', null, ...t.rows.map((r) => h('tr', { class: r.out ? 'on' : '' }, ...r.inputs.map((x) => h('td', null, x ? '1' : '0')), h('td', null, r.out ? '1' : '0')))),
  );
}
