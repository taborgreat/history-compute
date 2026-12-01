/**
 * G1's Code lens: not programmable here, so how the console is set up. The
 * category switches (what this console shows), the light gun's gain, the
 * flight plan, and the display cycle itself: every message the beam draws in
 * this 2.5 s rewrite, in order, with the one being drawn now lit.
 */
import type { ViewContext } from '../../contracts/station';
import { section, slider, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { G1Model } from './model';

export function mountG1Code(el: HTMLElement, ctx: ViewContext, model: G1Model): { update(): void; dispose(): void } {
  const cats = section(
    'Category switches',
    toggle({ label: 'Coastline', value: model.categories.map, onChange: (v) => (model.categories.map = v) }).el,
    toggle({ label: 'Radar data (the last seven scans)', value: model.categories.radar, onChange: (v) => (model.categories.radar = v) }).el,
    toggle({ label: 'Tracks', value: model.categories.tracks, onChange: (v) => (model.categories.tracks = v) }).el,
    h('p', { class: 'g1-note' }, 'Every console got every message on the display drums; its switches chose which it drew. Changes show from the next 2.5 s cycle.'),
  );
  const gain = slider({
    label: 'Light gun gain',
    min: 0.2,
    max: 1,
    step: 0.05,
    value: 1 - model.gun.threshold + 0.3,
    format: (v) => (v >= 0.95 ? 'high: fires on anything lit' : v <= 0.35 ? 'low' : v.toFixed(2)),
    hint: 'The console’s LIGHT GUN GAIN control. Turned up too far, the photocell fires on the coastline and the numbers too, and the equipment records whatever was being drawn.',
    onInput: (v) => (model.gun.threshold = Math.max(0.1, 1.3 - v)),
  });
  const planBox = h('div', { class: 'g1-note' });
  const sendBtn = h('button', { class: 'btn', type: 'button' }, 'Send the flight plan by teletype');
  sendBtn.addEventListener('click', () => model.sendFlightPlan());
  const table = h('table', { class: 'g1-list' });
  const cycleTitle = h('div', { class: 'g1-note' });
  el.append(
    h(
      'div',
      { class: 'g1-code' },
      h('p', { class: 'g1-note' }, 'SAGE’s programs ran on the AN/FSQ-7 and are not modelled here instruction by instruction. What a person at the console set up is below; the drawing order of one display cycle is on the right.'),
      h(
        'div',
        { class: 'g1-cols' },
        h('div', null, cats, section('Light gun', gain.el), section('Flight plan 7 (AMIS teletype)', h('div', { class: 'g1-row' }, sendBtn), planBox)),
        h('div', null, section('This cycle, message by message', cycleTitle, h('div', { class: 'g1-scroll' }, table))),
      ),
    ),
  );

  let shownCycle = -1;
  let rows: HTMLTableRowElement[] = [];
  let lit: HTMLTableRowElement | null = null;
  return {
    update() {
      const d = model.display;
      if (d.cycle !== shownCycle || rows.length !== d.items.length) {
        shownCycle = d.cycle;
        table.replaceChildren(h('tr', null, h('th', null, '#'), h('th', null, 'ms'), h('th', null, 'message'), h('th', null, 'bright')));
        rows = d.items.map((it) => {
          const tr = h('tr', { class: it.bright ? 'bright' : '' }, h('td', null, String(it.n)), h('td', null, String(Math.round(it.at / 1000))), h('td', null, it.text), h('td', null, it.bright ? 'yes' : ''));
          table.append(tr);
          return tr;
        });
        lit = null;
      }
      const cur = d.current;
      const row = cur && cur.cycle === d.cycle ? rows[cur.n - 1] : null;
      if (row !== lit) {
        lit?.classList.remove('now');
        row?.classList.add('now');
        lit = row ?? null;
        if (row && ctx.clock.speed <= 0.1) row.scrollIntoView({ block: 'nearest' });
      }
      cycleTitle.textContent = `Cycle ${d.cycle}: ${d.items.length} messages for this console in 2.5 s. ${cur ? `The beam is on message ${cur.n}: ${cur.text}.` : ''}`;
      const p = model.plan;
      planBox.textContent =
        p.status === 'none'
          ? 'Not sent yet.'
          : p.status === 'arriving'
            ? `Arriving: “${p.received}”`
            : `Filed: “${p.received.trim()}”${p.track !== null ? `, paired with track ${p.track}` : ', waiting for its track'}.`;
      sendBtn.disabled = p.status === 'arriving';
    },
    dispose() {
      el.replaceChildren();
    },
  };
}
