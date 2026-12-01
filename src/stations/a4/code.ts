/**
 * A4's Code lens. Baudot's multiplex is not programmable; this is how it was
 * set up: the distributors' speed, Bordeaux's regulator (set a little fast, as
 * it must be), the corrector, how many clerks are at work, and the code both
 * ends share, as the clerks learned it.
 */
import { BAUDOT, BAUDOT_ORDER } from '../../codes';
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section, slider, toggle } from '../../ui/controls';
import { h } from '../../ui/dom';
import { grayCombination } from './card';
import { FAR_FAST, NOMINAL_RPM, SECTORS, SEGMENTS } from './common';
import type { BaudotModel } from './model';

/** The keyboard's order, left to right: V IV I II III (unit indices). */
const KEY_ORDER = [4, 3, 0, 1, 2];
const KEY_LABEL = ['V', 'IV', 'I', 'II', 'III'];

export function mountBaudotCode(el: HTMLElement, _ctx: ViewContext, m: BaudotModel): () => void {
  const c = m.config;
  const rate = h('p', { class: 'dim' });
  const showRate = () => {
    rate.textContent = `On the line: ${SEGMENTS} segments × ${(m.paris.rpm / 60).toFixed(2)} turns a second = ${m.paris.baud.toFixed(0)} units a second (baud). Each of the ${SECTORS} clerks gets one letter a turn: ${m.paris.rpm.toFixed(0)} letters a minute, about ${Math.round(m.paris.rpm / 6)} words.`;
  };
  showRate();

  const dist = section(
    'The distributors',
    slider({
      label: 'Paris distributor',
      min: 120,
      max: 210,
      step: 1,
      value: c.rpm,
      unit: 'turns a minute',
      hint: `Baudot's standard speed was ${NOMINAL_RPM} turns a minute; agencies sending from punched tape ran theirs at 210.`,
      onInput: (v) => {
        m.configure({ rpm: v });
        showRate();
      },
    }).el,
    slider({
      label: 'Bordeaux regulator',
      min: -3,
      max: 3,
      step: 0.1,
      value: c.farOffset,
      format: (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} turns a minute`,
      hint: `Against Paris. It must run a little fast (+${FAR_FAST}; Hodge and D'Rozario: 181 to 182 against 180): the corrector can hold it back but never push it on. Set it slow and watch the printers.`,
      onInput: (v) => m.configure({ farOffset: v }),
    }).el,
    toggle({
      label: 'Bordeaux corrector works',
      value: c.correction,
      hint: 'Off: the jockey roller on the star wheel has worked loose, and the correcting current no longer holds the brushes back.',
      onChange: (v) => m.configure({ correction: v }),
    }).el,
    rate,
  );

  const people = section(
    'The clerks',
    slider({
      label: 'Other clerks at work',
      min: 0,
      max: 3,
      step: 1,
      value: c.others,
      format: (v) => `${v} of 3 (and you)`,
      hint: 'Each has two telegrams for Bordeaux. A sector with no clerk sends nothing: all its keys at rest, five negative units a turn.',
      onInput: (v) => {
        m.configure({ others: v });
        m.startOthers();
      },
    }).el,
  );

  // the code as the clerks learned it: in Baudot's order, keys drawn as the hands see them
  const rows = BAUDOT_ORDER.length;
  const grid = bitGrid({
    rows,
    cols: 5,
    look: 'hole',
    cell: 22,
    get: (r, col) => ((grayCombination(r + 1) >> KEY_ORDER[col]) & 1) === 1,
    colLabel: (col) => KEY_LABEL[col],
    rowLabel: (r) => {
      const comb = grayCombination(r + 1);
      if (comb === BAUDOT.ltrs) return 'letter blank';
      if (comb === BAUDOT.figs) return 'figure blank';
      const l = BAUDOT.letters[comb] ?? '';
      const f = BAUDOT.figures[comb] ?? '';
      return `${l.padEnd(2)} ${f}`;
    },
  });
  const table = section(
    "Baudot's code (1876), as the clerks learned it",
    h('p', { class: 'dim' }, 'Letters and figures for each chord, in Baudot’s order: the vowels, then the consonants. Read down, each chord differs from the one before by a single key. The blanks change the printer’s case and print a space.'),
    grid.el,
  );
  el.append(dist, people, table);

  // light the chord you sent last
  const timer = window.setInterval(() => {
    const f = m.forms[0];
    const code = f.codes[f.codes.length - 1];
    if (!code) return grid.highlightRow(null);
    const comb = parseInt([...code].reverse().join(''), 2);
    const n = BAUDOT_ORDER.findIndex((_, i) => grayCombination(i + 1) === comb);
    grid.highlightRow(n >= 0 ? n : null);
  }, 250);
  return () => window.clearInterval(timer);
}
