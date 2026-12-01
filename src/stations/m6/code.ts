/**
 * M6's Code lens: not programmable, so how the job is set up. The number of
 * copies and the measure; the forme as it prints and as the type's faces read
 * it (backwards); and the press against the scribe for 1 to 1,000 copies.
 */
import type { ViewContext } from '../../contracts/station';
import { formatDuration, minutes } from '../../core/time';
import { COPY_TIME, settable } from '../../parts/press/model';
import { codeEditor, section, slider } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { LOCK_UP, mirror, SCRIBE_CHARS_PER_MINUTE, SET_TIME, type M6Model } from './model';

export function mountM6Code(el: HTMLElement, ctx: ViewContext, model: M6Model): () => void {
  const copies = slider({ label: 'Copies', min: 1, max: 500, value: model.config.copies, hint: 'How many the press prints in the run.', onInput: (v) => model.configure({ copies: v }) });
  const measure = slider({ label: 'Measure', min: 14, max: 40, value: model.config.measure, unit: 'ems', hint: 'The width of a line, set on the composing stick. For the next job.', onInput: (v) => model.configure({ measure: v }) });
  const prints = codeEditor({ value: '', rows: 10, readOnly: true });
  const faces = codeEditor({ value: '', rows: 10, readOnly: true });
  const table = h('div');
  let lastRev = -1;
  const render = () => {
    const f = model.forme;
    const rev = f.revision * 1000 + model.stick.revision;
    if (rev !== lastRev) {
      lastRev = rev;
      const lines = [...f.text(), model.stick.line.sorts.map((s) => s.ch || ' ').join('')].filter((x, i, a) => x.length || i < a.length - 1);
      prints.set(lines.join('\n') || '(nothing set yet)');
      faces.set(lines.map(mirror).join('\n') || '');
    }
    const text = model.job?.copy ?? ctx.courier.remaining();
    const chars = Array.from(text).length;
    const letters = Array.from(settable(text)).length;
    clear(table);
    const t = h('table', { class: 'paper-table' });
    t.append(h('thead', null, h('tr', null, h('th', null, 'copies'), h('th', null, 'on the press'), h('th', null, 'by one scribe'), h('th', null, ''))));
    const body = h('tbody');
    for (const n of [1, 2, 3, 10, 100, 1000]) {
      const press = chars * SET_TIME + LOCK_UP + n * COPY_TIME;
      const hand = minutes((n * letters) / SCRIBE_CHARS_PER_MINUTE);
      body.append(h('tr', null, h('td', null, String(n)), h('td', null, formatDuration(press)), h('td', null, formatDuration(hand)), h('td', null, press < hand ? 'the press' : 'the scribe')));
    }
    t.append(body);
    table.append(
      t,
      h(
        'p',
        { class: 'dim' },
        `This copy: ${chars} characters. Setting at ${SET_TIME / 1e6} s a sort (1,000 ens an hour), ${LOCK_UP / 6e7} minutes to lock up, then ${COPY_TIME / 1e6} s a copy (250 an hour); a scribe writes ${SCRIBE_CHARS_PER_MINUTE} letters a minute. For two or three copies the press is "neither simple nor easy" (Shen Kuo on Bi Sheng's type); for hundreds it is marvellously quick.`,
      ),
    );
  };
  render();
  const off = model.changed.on(render);
  el.append(
    section('The job', copies.el, measure.el),
    section('The forme, as it prints', prints.el),
    section('The forme, as the type’s faces read', faces.el),
    section('The press against the scribe', table),
  );
  return () => off();
}
