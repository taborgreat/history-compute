/**
 * I3's Code lens. NLS was programmed (in its own languages, by its own
 * compilers), but the bench's console is not: this is how it is set up. The
 * mouse's numbers (and which are assumed), the keyset's chord code, and the
 * two NLS files as statements.
 */
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section } from '../../ui/controls';
import { h } from '../../ui/dom';
import { chordKeys, KEYSET_KEYS } from './keyset';
import { SAMPLE_INTERVAL, type NlsModel } from './model';

export function mountNlsCode(el: HTMLElement, _ctx: ViewContext, m: NlsModel): () => void {
  const v = m.mouse.variant;
  const t = v.transducer;
  const rows: [string, string, string][] = [
    ['Wheels', `two at right angles, ${(v.wheels[0].diameter * 100).toFixed(1)} cm across`, 'assumed size'],
    ['Transducers', t.kind === 'potentiometer' ? `multiturn potentiometers, ${t.turns} turns stop to stop, ${t.volts} V across` : `encoders, ${t.countsPerTurn} counts a turn`, 'patent: "multiturn potentiometers are used"; turns and volts assumed'],
    ['A/D converter', t.kind === 'potentiometer' ? `${t.adcBits} bits: 0 to ${2 ** t.adcBits - 1}` : '—', 'bits assumed'],
    ['Read every', `${SAMPLE_INTERVAL / 1000} ms by the input-device controller`, 'NASA CR-1270: "about 30 milliseconds"'],
    ['Resolution', `${((m.mouse.reach * 2 * 1000) / (2 ** (t.kind === 'potentiometer' ? t.adcBits : 10) - 1)).toFixed(2)} mm of travel a step; ${(m.mouse.reach * 200).toFixed(1)} cm across the screen`, 'follows from the above'],
    ['Buttons', `${v.buttons}: left deletes a command, middle (held while chording) capitals, right selects`, 'see the Then lens'],
  ];
  const table = h(
    'table',
    { class: 'mono', style: 'border-collapse:collapse;font-size:12px;width:100%' },
    rows.map(([a, b, c]) => h('tr', null, h('td', { style: 'padding:3px 8px 3px 0;white-space:nowrap;color:var(--panel-dim)' }, a), h('td', { style: 'padding:3px 8px' }, b), h('td', { style: 'padding:3px 0;color:var(--panel-dim)' }, c))),
  );
  const keys = bitGrid({
    rows: 26,
    cols: 5,
    look: 'lamp',
    cell: 15,
    get: (r, c) => chordKeys(r + 1)[c],
    rowLabel: (r) => `${String.fromCharCode(97 + r)} ${String(r + 1).padStart(2, ' ')} `,
    colLabel: (c) => KEYSET_KEYS[c].finger[0].toUpperCase(),
  });
  const files = h('pre', { class: 'mono', style: 'white-space:pre-wrap;font-size:12px;margin:0' });
  const render = () => {
    files.textContent = Object.values(m.files)
      .map((f) => `${f.name}\n` + f.statements.map((s) => `${s.number.padEnd(4)} ${'  '.repeat(Math.max(0, s.number.length - 1))}${s.text}`).join('\n'))
      .join('\n\n');
  };
  render();
  el.append(
    section('The mouse (SRI, 1968)', h('p', { class: 'dim' }, 'Each wheel turns a potentiometer; its wiper voltage goes to an A/D converter; the controller reads the two numbers and puts the bug there.'), table),
    section('The keyset’s code: a letter is its number in binary', h('p', { class: 'dim' }, 'Keys left to right: little finger (16), ring (8), middle (4), index (2), thumb (1). Hold a chord and let go.'), keys.el),
    section('The NLS files', h('p', { class: 'dim' }, 'Statements numbered by place and level; a word in parentheses at the start is the statement’s name; a link is written (FILE, NAME).'), files),
  );
  const timer = window.setInterval(render, 1000);
  return () => window.clearInterval(timer);
}
