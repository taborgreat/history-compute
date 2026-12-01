/**
 * D4's Code lens: the program. The tape program as its rows (Zuse's mnemonics
 * with the eight holes of each row of film; the Mark I's OUT, IN and MISC
 * fields as the hole numbers the manual writes), the line the machine is on
 * lit; the tape's holes; the day sheet the counts come from and the totals the
 * machine produced; the machine's figures.
 */
import type { ViewContext } from '../../contracts/station';
import { bitGrid, codeEditor, section } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { MARK1 } from './machine-mark1';
import type { D4Model } from './model';
import './d4.css';

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: D4Model): () => void {
  const m = model;
  const lines = m.listing();
  const width = Math.max(13, ...lines.map((l) => l.text.length + 2));
  const text = lines.map((l) => `${l.text.padEnd(width)}${m.zuse ? l.holes + '   ' : ''}; ${l.note}`).join('\n');
  const ed = codeEditor({ value: text, readOnly: true, rows: 22 });
  const head = h('div', { class: 'd4-code-head mono' }, m.zuse ? `${'Instruction'.padEnd(width)}Holes      ; what it does` : 'OUT / IN / MISC  ; what it does');
  // the tape's holes, one row a line
  const holes = m.zuse ? lines.map((l) => [...l.holes].map((c) => c === '1')) : (m.mark?.lines ?? []).map((l) => m.mark!.holes(l));
  const cols = m.zuse ? 8 : 24;
  const grid = bitGrid({
    rows: holes.length,
    cols,
    get: (r, c) => holes[r]?.[c] ?? false,
    rowLabel: (r) => String(r + 1),
    colLabel: (c) => (m.zuse ? String(c + 1) : String((c % 8) + 1)),
    look: 'hole',
    cell: m.zuse ? 14 : 11,
  });
  const tapeTitle = m.zuse ? 'The film: eight holes a row (Rojas’s codes: 11 + address is Pr, 10 + address Ps, 01 + code the rest)' : 'The control tape: 24 holes a line, OUT 1–8, IN 1–8, MISC 1–8 (a counter’s code is its number in binary)';
  const sheet = h('div', { class: 'd4-sheet' });
  const now = h('div', { class: 'd4-readout mono' });
  const figs = h('div', { class: 'd4-figs' });
  if (m.zuse) {
    const t = m.zuse.tech;
    const c = (n: number) => `${n} cycle${n === 1 ? '' : 's'}, ${((n * t.cycle) / 1e6).toFixed(2)} s`;
    figs.append(
      h('p', null, `${t.label}: ${(1e6 / t.cycle).toFixed(2)} cycles a second, ${t.phases} ${t.kind === 'relay' ? 'stages' : 'engagements'} a cycle; a word is ${m.zuse.width} bits (a sign, a 7-bit exponent, ${t.format.fraction} bits of fraction).`),
      h('p', null, `Load ${c(t.cycles.Pr)}; store ${c(t.cycles.Ps)}; add ${c(t.cycles.Ls1)}; subtract ${c(t.cycles.Ls2[0])}${t.cycles.Ls2[1] !== t.cycles.Ls2[0] ? ` or ${t.cycles.Ls2[1]}` : ''}; multiply ${c(t.cycles.Lm)}; divide ${c(t.cycles.Li)}${t.hasSqrt ? `; square root ${c(t.cycles.Lw)}` : ''}; read the keyboard or show the lamps 9 to 41 cycles.`),
      h('p', null, 'There is no jump: the film runs from the first row to the last. A number gets in only from the keyboard.'),
    );
  } else {
    figs.append(
      h('p', null, `The Harvard Mark I: a line of the tape every ${MARK1.cycle / 1000} ms (200 a minute), each cycle 16 points; 72 counters of 23 digits and a sign (8 here), 60 constant registers.`),
      h('p', null, 'Add or subtract: 1 cycle, 0.3 s. Multiply: 8 + n cycles, 2.4 to 6.0 s. Divide: 6 + 2n cycles, up to 15.6 s. A logarithm or a sine: about a minute.'),
      h('p', null, 'A blank MISC means plus: OUT 2, IN 4 adds counter 2 into counter 4. The same counter OUT and IN, with MISC 7, resets it. IN 7432 reads into the print counter; IN 752 with MISC 7 prints it on typewriter I.'),
    );
  }
  el.append(
    h(
      'div',
      { class: 'd4-code' },
      h(
        'div',
        { class: 'd4-cols' },
        h('div', null, section(m.zuse ? 'The program on the film' : 'The program on the control tape', head, ed.el, now)),
        h('div', null, section(tapeTitle, h('div', { class: 'd4-grid' }, grid.el)), section('The day sheet and the tally', sheet), section('The machine', figs)),
      ),
    ),
  );
  const render = () => {
    const row = m.row;
    ed.highlight(row >= 0 && row < lines.length ? row + 1 : null);
    grid.highlightRow(row >= 0 ? row : null);
    const st = m.zuse ? m.zuse.state : (m.mark?.state ?? '');
    const s = m.stats();
    now.textContent = `${m.office.phase} · ${st}${row >= 0 ? ` · row ${row + 1} of ${lines.length}` : ''} · ${s.cycles} cycles · ${s.seconds.toFixed(1)} s`;
    const exp = m.sheet.expected();
    sheet.replaceChildren(
      ...m.sheet.entries.map((e) => h('div', { class: 'd4-entry' }, h('span', null, e.label), h('span', { class: 'mono' }, String(e.value)))),
      h('div', { class: 'd4-entry head' }, h('span', null, 'Totals'), h('span', null, '')),
      ...exp.map((e) => {
        const t = m.sheet.totals.find((x) => x.label === e.label);
        return h('div', { class: 'd4-entry' + (t ? (t.value === e.value ? ' ok' : ' bad') : '') }, h('span', null, `${e.label}${t ? `, typed by ${t.by}` : ''}`), h('span', { class: 'mono' }, t ? String(t.value) : '—'));
      }),
    );
  };
  render();
  const again = rafThrottle(render);
  const off = m.changed.on(again);
  return () => off();
}
