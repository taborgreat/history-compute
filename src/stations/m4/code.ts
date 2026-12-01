/**
 * M4's Code lens: not programmable, so how it is set up. The computus (which
 * year, by the rules or from the table) and the water clock (the pot, its
 * marks, where the alarm is set), with what each choice does to the night.
 */
import type { ViewContext } from '../../contracts/station';
import { formatTimeOfDay } from '../../core/time';
import { numberInput, section, segmented, slider } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { inEighth } from './clock';
import { easter, plainDate, romanDate } from './computus';
import { START, type M4Model } from './model';
import { holeArea, holeFor, markLevels, nightOf, timeToFall, VESSELS } from './waterclock';

export function mountM4Code(el: HTMLElement, _ctx: ViewContext, model: M4Model): () => void {
  const c = model.config;
  const preview = h('div', { class: 'mono', style: 'font-size:12px; line-height:1.5; margin-top:6px' });
  const year = numberInput({ label: 'Year of the Lord', value: c.year, min: 1, max: 3999, onChange: (v) => model.configure({ year: Math.round(v) }) });
  const method = segmented({
    label: 'Method',
    value: c.method,
    options: [
      { value: 'rule', label: 'By the rules', title: 'golden number, epact, concurrent, luna XIIII, the Sunday' },
      { value: 'table', label: 'From the table', title: 'find the year in the Easter table and read it off' },
    ],
    onChange: (v) => model.configure({ method: v }),
  });
  const work = h('button', { class: 'btn primary', type: 'button', onclick: () => model.compute() }, 'Work it out');

  const vessel = segmented({
    label: 'The pot',
    value: c.vessel,
    options: [
      { value: 'straight', label: 'Straight-sided' },
      { value: 'tapered', label: 'Wider at the top (Karnak)' },
    ],
    hint: 'From the next filling, at sunset.',
    onChange: (v) => model.configure({ vessel: v }),
  });
  const marks = segmented({
    label: 'Its marks',
    value: c.marks,
    options: [
      { value: 'even', label: 'Twelve even steps', title: 'as if the water fell steadily' },
      { value: 'sundial', label: 'Set by the sundial', title: 'where the level really stood after each twelfth of the run' },
    ],
    hint: 'From the next filling, at sunset.',
    onChange: (v) => model.configure({ marks: v }),
  });
  const alarm = slider({ label: 'Alarm at mark', min: 1, max: 12, value: c.alarm, format: (v) => `${v}`, hint: 'Where the float’s catch is set. Moves at once.', onInput: (v) => model.configure({ alarm: v }) });
  const table = h('div', { class: 'mono', style: 'font-size:12px; line-height:1.45; margin-top:6px' });

  const render = () => {
    const r = easter(c.year);
    preview.textContent = `${c.year}: golden number ${r.golden}, epact ${r.epact || 'nullae'}, concurrent ${r.concurrent}; luna XIIII ${plainDate(r.term)} (${romanDate(r.term)}); Easter ${plainDate(r.easter)} (${romanDate(r.easter)}).`;
    // the pot as it will be filled next
    const v = VESSELS[model.clock.pending.vessel];
    const hole = holeFor(v, nightOf(START.year, START.month, START.day).length * 3600);
    const a = holeArea(hole);
    const levels = markLevels(v, a, model.clock.pending.marks);
    const n = model.clock.night;
    clear(table);
    table.append(
      h('div', null, `${v.name}: ${Math.round(v.r0 * 200)}–${Math.round(v.r1 * 200)} cm across, filled to ${Math.round(v.fill * 100)} cm; hole ${(hole * 1000).toFixed(2)} mm, bored to run dry at dawn.`),
      h('div', null, `Tonight: sunset ${formatTimeOfDay(n.sunset)}, sunrise ${formatTimeOfDay(n.sunrise - 24)}; ${n.length.toFixed(1)} h, so an hour of the night is ${Math.round(n.hour * 60)} minutes.`),
    );
    const t = h('table', { class: 'paper-table', style: 'margin-top:6px' });
    t.append(h('thead', null, h('tr', null, h('th', null, 'mark'), h('th', null, 'level'), h('th', null, 'reached at'), h('th', null, 'true hour'), h('th', null, ''))));
    const body = h('tbody');
    for (let k = 1; k <= 12; k++) {
      const s = timeToFall(v, a, v.fill, levels[k - 1]);
      const hour = s / 3600 / n.hour;
      const at = formatTimeOfDay((n.sunset + s / 3600) % 24);
      const note = k === model.config.alarm ? (inEighth(hour + 3 / 60 / n.hour) ? 'alarm: rises in the 8th hour' : 'alarm') : '';
      body.append(h('tr', null, h('td', null, String(k)), h('td', null, `${(levels[k - 1] * 100).toFixed(1)} cm`), h('td', null, at), h('td', null, hour.toFixed(2)), h('td', null, note)));
    }
    t.append(body);
    table.append(t);
  };
  render();
  const off = model.changed.on(render);
  el.append(
    section('The computus', year.el, method.el, h('div', { class: 'ctl-row' }, work), preview),
    section('The water clock', vessel.el, marks.el, alarm.el, table),
  );
  return () => off();
}
