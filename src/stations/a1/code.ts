/**
 * A1's Code lens. The optical telegraph is not programmable: it is set up by
 * its codebook. This shows the book both directors share (the first division's
 * 92 signs, the second division's 92 pages), the message as the director
 * would encode it, the 92 numbered signals with the service signals, and the
 * line's settings: the day (which sets the daylight) and the weather.
 */
import type { ViewContext } from '../../contracts/station';
import { CLOSED_H, CLOSED_V, SERVICE, SERVICE_WORDS, allSignals, drawGlyph, type ServiceSignal } from '../../parts/semaphore/signals';
import type { Display } from '../../parts/semaphore/model';
import { field, numberInput, section, select } from '../../ui/controls';
import { h, clear } from '../../ui/dom';
import { BOOK, DIVISION_1, entryCode, lookUp, page, signalCount, type Entry } from './codebook';
import type { OpticalTelegraphModel } from './model';
import { formatDate, type CalendarDate } from './sun';
import './a1.css';

const DATES: { value: string; label: string; date: CalendarDate }[] = [
  { value: '1794-08-15', label: '15 August 1794: Le Quesnoy retaken', date: { year: 1794, month: 8, day: 15 } },
  { value: '1794-08-30', label: '30 August 1794: Condé retaken', date: { year: 1794, month: 8, day: 30 } },
  { value: '1794-12-01', label: '1 December 1794: the mission’s short day', date: { year: 1794, month: 12, day: 1 } },
  { value: '1795-06-21', label: '21 June 1795: the longest day', date: { year: 1795, month: 6, day: 21 } },
  { value: '1794-12-21', label: '21 December 1794: the shortest day', date: { year: 1794, month: 12, day: 21 } },
];

function glyphCanvas(d: Display, size = 38): HTMLCanvasElement {
  const c = h('canvas', { width: size * 2, height: size * 2, style: `width:${size}px;height:${size}px` }) as HTMLCanvasElement;
  const g = c.getContext('2d');
  if (g) {
    g.scale(2, 2);
    drawGlyph(g, d, size / 2, size / 2, size - 6, { beam: '#e9e1cf', arm: '#e9e1cf' });
  }
  return c;
}

function encodingLine(es: Entry[]): HTMLElement {
  const el = h('div', { class: 'a1-enc' });
  for (const e of es) el.append(h('span', { class: 'w' }, e.text === ' ' ? '␣' : e.text), ' ', h('span', { class: 'c' }, entryCode(e)), '  ·  ');
  return el;
}

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: OpticalTelegraphModel): () => void {
  const root = h('div', { class: 'a1-code' });
  el.append(root);

  // ---- the message, as the director would encode it ----------------------------------------------
  const encBox = h('div');
  const renderEnc = () => {
    clear(encBox);
    const book = model.plan(true);
    const spelled = model.plan(false);
    if (!book.length) {
      encBox.append(h('p', { class: 'dim' }, 'All of the message has gone out from Lille.'));
      return;
    }
    encBox.append(
      h('p', null, `From the codebook: ${signalCount(book)} signals (and the start and end signals). Words in the book go as a page and a line; anything else is spelled with the first division.`),
      encodingLine(book),
      h('p', null, `Spelled letter by letter: ${signalCount(spelled)} signals, each closed by folding the indicators.`),
      encodingLine(spelled),
    );
  };
  renderEnc();
  const offChanged = model.changed.on(renderEnc);

  // ---- the book --------------------------------------------------------------------------------------
  const pageBox = h('div', { class: 'a1-page' });
  let current = lookUp('SHIP')?.page ?? 1;
  let hit = '';
  const renderPage = () => {
    clear(pageBox);
    pageBox.append(h('div', { class: 'dim' }, `Page ${current} of 92`));
    const entries = page(current);
    if (!entries.length) pageBox.append(h('div', { class: 'dim' }, '(an empty page)'));
    for (const e of entries) pageBox.append(h('div', { class: e.text === hit ? 'hit' : '' }, h('b', null, String(e.line)), e.text));
  };
  const pageCtl = numberInput({ label: 'Page', value: current, min: 1, max: 92, onChange: (v) => ((current = Math.max(1, Math.min(92, Math.round(v)))), renderPage()) });
  const search = h('input', { type: 'text', class: 'ctl-number mono', placeholder: 'a word', style: 'width: 10em' }) as HTMLInputElement;
  const found = h('span', { class: 'dim' });
  search.addEventListener('input', () => {
    const e = lookUp(search.value.trim());
    hit = e?.text ?? '';
    if (e) {
      current = e.page;
      pageCtl.set(e.page);
      found.textContent = `page ${e.page}, line ${e.line}: signals ${e.page} then ${e.line}`;
    } else found.textContent = search.value.trim() ? 'not in the book: it would be spelled' : '';
    renderPage();
  });
  renderPage();

  const div1 = h('div', { class: 'a1-div1' });
  DIVISION_1.forEach((s, i) => div1.append(h('span', null, h('b', null, String(i + 1)), s === ' ' ? '␣ end of word' : s)));

  // ---- the 92 signals --------------------------------------------------------------------------------------
  const sigs = h('div', { class: 'a1-signals' });
  for (const { n, d } of allSignals()) sigs.append(h('figure', null, glyphCanvas(d), String(n)));
  const svc = h('div', { class: 'a1-signals' });
  for (const k of Object.keys(SERVICE) as ServiceSignal[]) svc.append(h('figure', { title: SERVICE_WORDS[k] }, glyphCanvas(SERVICE[k]), k));
  svc.append(h('figure', { title: 'both indicators folded: closes a first-division sign' }, glyphCanvas(CLOSED_H), 'closed'));
  svc.append(h('figure', { title: 'the position of rest; also closes a sign' }, glyphCanvas(CLOSED_V), 'rest'));

  // ---- the line: the day and the weather -----------------------------------------------------------------
  const line = model.line;
  const dateKey = (d: CalendarDate) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
  const dateSel = select({
    label: 'Day',
    value: dateKey(model.config.date),
    options: DATES.some((x) => x.value === dateKey(model.config.date)) ? DATES.map((x) => ({ value: x.value, label: x.label })) : [{ value: dateKey(model.config.date), label: formatDate(model.config.date) }, ...DATES.map((x) => ({ value: x.value, label: x.label }))],
    hint: 'Sets sunrise and sunset, so when the posts open and close.',
    onChange: (v) => {
      const d = DATES.find((x) => x.value === v);
      if (d) model.setDate(d.date);
      renderHours();
    },
  });
  const hours = h('div', { class: 'dim' });
  const renderHours = () => {
    const a = line.hoursOf(0);
    const b = line.hoursOf(line.length - 1);
    hours.textContent = `Lille works ${model.clock(a.open)}–${model.clock(a.close)} (sunset ${model.clock(a.sunset)}); Paris ${model.clock(b.open)}–${model.clock(b.close)} (sunset ${model.clock(b.sunset)}), Paris solar time.`;
  };
  renderHours();
  const fogRow = h('div', { class: 'a1-fog' });
  const renderFog = () => {
    clear(fogRow);
    for (const t of line.towers) {
      const b = h('button', { class: 'seg' + (t.fog ? ' on' : ''), type: 'button', title: t.fog ? 'Clear the fog here' : 'Bring fog down here' }, t.index === 0 ? 'Lille' : t.index === line.length - 1 ? 'Paris' : String(t.index + 1));
      b.addEventListener('click', () => {
        model.setFog(t.index, !t.fog);
        renderFog();
      });
      fogRow.append(b);
    }
  };
  renderFog();
  const offWeather = line.weather.on(renderFog);

  root.append(
    h(
      'div',
      { class: 'a1-cols' },
      section('This message, encoded', encBox),
      section(
        'The line',
        dateSel.el,
        hours,
        field('Fog', fogRow, 'Fog at a tower blinds it and its neighbours: the line stops there, and everything beyond it waits.'),
        h('p', { class: 'dim' }, `${line.length} towers over ${Math.round(model.config.km)} km, about ${Math.round(model.config.km / (line.length - 1))} km apart. Two stationnaires on each; a director at each end.`),
      ),
    ),
    h(
      'div',
      { class: 'a1-cols' },
      section('Second division: the book (92 pages × 92 lines)', h('div', { class: 'ctl-row' }, pageCtl.el, field('Look up', h('span', { class: 'ctl-row' }, search, found))), pageBox, h('p', { class: 'dim' }, `${BOOK.length} entries on the bench’s pages; the real book had room for 8,464. Each entry goes as two signals: the page, then the line.`)),
      section('First division: 92 single signs', div1, h('p', { class: 'dim' }, 'Each sent as one signal and then closed: the indicators folded at the end. The letter pairs stand for the real book’s “frequent syllables”.')),
    ),
    section('The 92 signals', h('p', { class: 'dim' }, 'Every position with the regulator horizontal or vertical: 2 × 7 × 7 = 98. Ninety-two are numbered signals, whose meaning the stationnaires did not know; the rest are service signals they all understood, and the two “double-closed” positions. (The numbering order is the bench’s own: the original table is lost.)'), sigs, h('h4', { class: 'ctl-title' }, 'Service signals'), svc),
  );
  return () => {
    offChanged();
    offWeather();
    root.remove();
  };
}
