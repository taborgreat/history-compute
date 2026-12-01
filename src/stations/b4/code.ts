/**
 * B4's Code lens: a crossbar office is not programmed either; its deciding is
 * wired into the marker. How it is configured: the marker's translator (which
 * number is on which vertical: rewire it here, as men rewired cross-connections),
 * the order in which it tries the rows, and the steps it takes for every call.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { section } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { MARKER_STEPS, SUBSCRIBERS } from './common';
import type { CrossbarModel } from './model';
import './b4.css';

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: CrossbarModel): () => void {
  const office = model.office;
  const wrap = h('div', { class: 'b4-code' });
  el.append(wrap);

  // ---- the translator ---------------------------------------------------------------------------------------------
  const table = h('table');
  const drawTranslator = () => {
    clear(table);
    table.append(h('tr', null, h('th', null, 'Number'), h('th', null, 'Vertical'), h('th', null, 'Who is wired there')));
    const byNumber = [...office.translator.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [n, v] of byNumber) {
      const sel = h('select') as HTMLSelectElement;
      for (let c = 0; c < office.xb.cols; c++) sel.append(h('option', { value: String(c) }, `vertical ${c}`));
      sel.value = String(v);
      sel.addEventListener('change', () => {
        model.rewire(n, Number(sel.value));
        drawTranslator();
      });
      table.append(h('tr', null, h('td', null, n), h('td', null, sel), h('td', null, SUBSCRIBERS[v]?.who ?? '—')));
    }
  };
  drawTranslator();
  const translator = section(
    'The marker’s translator (wired)',
    h('p', null, 'The number you dial is not where the line is. The marker turns each number into a vertical through cross-connections in its frame. Change one here, as the telephone company did with a soldering iron, and the same number rings someone else. Nothing else in the office knows.'),
    table,
  );

  // ---- the marker's steps ------------------------------------------------------------------------------------------
  const steps = h('div', { class: 'b4-steps' });
  const marker = section(
    'The marker’s steps for every call (wired)',
    h('p', null, 'The same fixed sequence of relay operations every time. It tries the rows in a fixed order, 0 to 9, and takes the first free one. A different rule (a busy route to try second, a new service) meant new relays and new wiring.'),
    steps,
  );
  const stats = h('div', { class: 'b4-steps' });
  const work = section('This run', stats);
  wrap.append(h('div', { class: 'b4-cols' }, translator, h('div', null, marker, work)));

  let lastKey = '';
  const refresh = () => {
    const key = `${office.marker.step}|${office.marker.jobs.length}`;
    if (key === lastKey) return;
    lastKey = key;
    clear(steps);
    MARKER_STEPS.forEach((st, i) => steps.append(h('div', { class: st.id === office.marker.step ? 'now' : '' }, `${i + 1}. ${st.label} (${formatDuration(st.time)}${st.id === 'select' || st.id === 'hold' ? ' + the magnets' : ''})`)));
    clear(stats);
    const s = model.stats();
    stats.append(
      h('div', null, `Calls the marker set up: ${office.marker.jobs.length} (busy ${formatDuration(office.marker.busyFor)} in all)`),
      h('div', null, `Most rows standing at once: ${office.maxRows} of ${office.xb.rows}`),
      h('div', null, `Registers: ${office.registers.length}, in use ${formatDuration(s.registerBusy)} in all; longest wait for dial tone ${formatDuration(s.longestDialToneWait)}`),
    );
  };
  refresh();
  const off = office.changed.on(refresh);
  return () => off();
}
