/**
 * A3's Code lens. A printing telegraph is not programmable: it is set up. This
 * shows the two wheels (the only "code" both ends share is the order of the
 * characters round the rim), the pulses the message takes, character by
 * character, and the settings: speed, battery, line, and whether the tickers
 * have Edison's unison stop.
 */
import type { ViewContext } from '../../contracts/station';
import { section, slider, toggle } from '../../ui/controls';
import { h, clear } from '../../ui/dom';
import type { TickerModel } from './model';
import { FIGURES, LETTERS, printables, pulsesFor } from './wheels';
import './a3.css';

function wheelGrid(chars: readonly string[]): HTMLElement {
  const el = h('div', { class: 'a3-wheel' });
  chars.forEach((c, i) => el.append(h('span', null, h('b', null, String(i)), c || '–')));
  return el;
}

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: TickerModel): () => void {
  const root = h('div', { class: 'a3-code' });
  el.append(root);
  const pulses = h('div', { class: 'a3-pulses' });
  const renderPulses = () => {
    clear(pulses);
    const text = model.lastSent || _ctx.courier.remaining() || _ctx.courier.message?.text || '';
    let l = 0;
    let f = 0;
    let total = 0;
    for (const p of printables(text)) {
      const n = pulsesFor(p, l, f);
      l = (l + n.L) % LETTERS.size;
      f = (f + n.F) % FIGURES.size;
      total += n.L + n.F;
      pulses.append(h('span', { class: 'c' }, p.ch === ' ' ? '␣' : p.ch), ' ', h('span', { class: 'n' }, `${n.L ? `${n.L}L` : ''}${n.L && n.F ? '+' : ''}${n.F ? `${n.F}F` : ''}${!n.L && !n.F ? '0' : ''}`), '   ');
    }
    pulses.prepend(h('p', null, `“${text}” from wheels at rest: ${total} pulses to turn the wheels, and one to print each character. The same letter costs a different count each time: it depends on where the wheel stands.`));
  };
  renderPulses();
  const off = model.changed.on(() => {
    if (pulses.isConnected) renderPulses();
  });
  const cfg = model.config;
  root.append(
    h(
      'div',
      { class: 'a3-cols' },
      section(
        'The ticker and the line',
        slider({ label: 'Speed', min: 6, max: 42, step: 1, value: cfg.turnsPerMinute, unit: 'turns a minute', hint: 'Turns a minute of the letter wheel. Prescott: 18 to 42 on the 1870s Universal printer, with more battery for more speed.', onInput: (v) => model.configure({ turnsPerMinute: v }) }).el,
        slider({ label: 'Cells', min: 1, max: 20, step: 1, value: cfg.cells, unit: 'carbon cells a wire', hint: 'Too few, and the magnets far down the line are too weak to pull.', onInput: (v) => model.configure({ cells: v }) }).el,
        slider({ label: 'Line', min: 0.2, max: 20, step: 0.1, value: cfg.miles, unit: 'miles', onInput: (v) => model.configure({ miles: v }) }).el,
        toggle({ label: 'Unison stop', value: cfg.unison, hint: 'Edison’s universal printer (1871): four turns without printing bring every wheel to its blank. Calahan’s printers of 1867 had none.', onChange: (v) => model.configure({ unison: v }) }).el,
      ),
      section('The message, as pulses', pulses),
    ),
    h(
      'div',
      { class: 'a3-cols' },
      section(`The letter wheel (${LETTERS.size} places)`, wheelGrid(LETTERS.chars), h('p', { class: 'dim' }, 'Each pulse on the letter wire moves it one place. – is the blank, turned to the paper while the figure wheel prints.')),
      section(`The figure wheel (${FIGURES.size} places)`, wheelGrid(FIGURES.chars), h('p', { class: 'dim' }, 'The figures and the eighths: stocks were quoted in eighths of a dollar.')),
    ),
  );
  return () => {
    off();
    root.remove();
  };
}
