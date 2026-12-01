/**
 * M7's Code lens. Nothing here is programmable; this is how each version is
 * set up: the table and how its page reads (with Napier's logarithms beside
 * Briggs's), the slide rule's scales and how finely it reads, the workshop's
 * ranks, error rate and method.
 */
import type { ViewContext } from '../../contracts/station';
import { SCALES } from '../../parts/slide-rule/model';
import { section, select, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import { napierLog } from './logtable';
import type { M7Model } from './model';
import { RULE_TIMES, SETTING_SD } from './rule';
import { fmt, TABLE_TIMES } from './tables';
import { CLOSURE_TOLERANCE, ERROR_RATES, fmtUnits, PRINTED, WORK, WORKING } from './workshop';

const sx = (us: number) => `${+(us / 1e6).toFixed(1)} s`;

export function mountM7Code(el: HTMLElement, _ctx: ViewContext, model: M7Model): () => void {
  const box = h('div', { class: 'm7-code' });
  el.append(box);
  const timers: number[] = [];
  const cols = h('div', { class: 'm7-cols' });
  box.append(cols);

  // ---- Napier against Briggs (every version) ---------------------------------------------------
  const rows = [10_000_000, 5_000_000, 3_000_000, 1_000_000, 100_000];
  const napier = section(
    "Napier's logarithms (1614) and Briggs's (base 10)",
    h('p', null, "Napier tabulated the logarithms of sines on a radius of 10,000,000: his logarithm of 10,000,000 is 0, and it grows as the number falls. Briggs's logarithms have log 1 = 0 and log 10 = 1. The Bench's book is Briggs's kind."),
    h(
      'table',
      null,
      h('tr', null, h('th', null, 'number'), h('th', null, "Napier's log"), h('th', null, "Briggs's log")),
      rows.map((x) => h('tr', null, h('td', null, fmt(x)), h('td', null, fmt(Math.round(napierLog(x)))), h('td', null, Math.log10(x).toFixed(7)))),
    ),
    h('p', null, `With Napier's, log(xy) is not log x + log y: NapLog(3,000,000 × 7,000,000 ÷ 10⁷) = ${fmt(Math.round(napierLog(2_100_000)))} = NapLog 3,000,000 + NapLog 7,000,000 (${fmt(Math.round(napierLog(3e6)))} + ${fmt(Math.round(napierLog(7e6)))}). With Briggs's, log 21 = log 3 + log 7 exactly.`),
  );

  const post = section(
    'The letter',
    slider({
      label: 'Distance',
      min: 0.3,
      max: 6,
      step: 0.1,
      value: model.post.places.km,
      unit: 'km',
      hint: 'How far the boy walks with each letter, at 5 km/h (next letter).',
      onInput: (v) => (model.post.places = { ...model.post.places, km: v }),
    }).el,
  );

  if (model.tables) {
    const t = model.tables;
    const page = h('div');
    let shown = '';
    const showPage = () => {
      const j = t.job;
      const o = t.open;
      const N = o ? o.row * 10 + o.col : j ? j.la.N : 47382;
      const p = t.table.place(N);
      const sig = `${p.page}:${p.row}:${p.col}:${t.table.figures}`;
      if (sig === shown) return;
      shown = sig;
      const all = t.table.pageRows(p.page);
      const at = all.findIndex((r) => r.row === p.row);
      const slice = all.slice(Math.max(0, at - 4), at + 5);
      page.replaceChildren(
        h('p', null, `Page ${p.page} of ${t.table.pages}: lines ${all[0].row}–${all[all.length - 1].row}. Each line is the first ${t.table.argDigits - 1} figures of N; the columns give the next one.`),
        h(
          'table',
          null,
          h('tr', null, h('th', null, 'N'), Array.from({ length: 10 }, (_, c) => h('th', null, String(c)))),
          slice.map((r) =>
            h(
              'tr',
              null,
              h('td', null, String(r.row)),
              r.entries.map((e, c) => h('td', { class: r.row === p.row && c === p.col ? 'hl' : '' }, String(e).padStart(t.table.figures, '0'))),
            ),
          ),
        ),
      );
    };
    showPage();
    timers.push(window.setInterval(showPage, 400));
    cols.append(
      section(
        'The table of logarithms',
        h('p', null, `${t.table.figures}-figure common logarithms of the numbers ${fmt(t.table.lowN)} to ${fmt(t.table.highN - 1)}, ${t.table.rowsPerPage} lines a page; two more figures by proportion from the difference D. A product is good to about ${(t.table.productTolerance() * 1e6).toFixed(1)} parts in a million.`),
        page,
        h('p', null, `The computer's pace (assumed): ${sx(TABLE_TIMES.find)} to find an entry, ${sx(TABLE_TIMES.interpolate)} for the proportional part, ${sx(TABLE_TIMES.add)} to add two logarithms, ${sx(TABLE_TIMES.findAnti)} to find a mantissa, ${sx(TABLE_TIMES.interpolateAnti)} for its last figures, ${sx(TABLE_TIMES.point)} to place the point.`),
      ),
      napier,
    );
  } else if (model.rule) {
    const r = model.rule.rule;
    const grads = (['D', 'A'] as const).map((s) => {
      const breaks = SCALES[s].decades === 1 ? [1, 2, 4] : [1, 2, 5];
      return `${s}: ${breaks.map((b, i) => `${b}–${breaks[i + 1] ?? 10} every ${+r.graduation(s, b).toPrecision(2)}`).join(', ')}`;
    });
    cols.append(
      section(
        'The slide rule',
        h('p', null, `Scales ${Math.round(r.length * 1000)} mm long: ${r.scales.map((s) => SCALES[s].label).join('; ')}.`),
        h('p', null, `Graduations: ${grads.join('. ')}. A person reads to a fifth of the smallest division and sets a mark to about ${SETTING_SD * 1e3} mm (assumed), so a reading is good to about three figures.`),
        h('p', null, `To multiply a × b: set the 1 of C over a on D (the right-hand 1 if the product would run off the end), move the hairline to b on C, read D under it, and place the decimal point by estimate.`),
        h('p', null, `The hand (assumed): ${sx(RULE_TIMES.slide)} to set the slide, ${sx(RULE_TIMES.cursor)} the cursor, ${sx(RULE_TIMES.read)} to read, ${sx(RULE_TIMES.point)} to place the point.`),
      ),
      napier,
    );
  } else if (model.workshop) {
    const w = model.workshop;
    const status = h('pre', { class: 'mono' });
    const tableOut = h('pre', { class: 'mono' });
    const showStatus = () => {
      status.textContent = w.sheets
        .map((s) => `sheet ${s.index + 1}  x ${s.x0}–${s.x0 + s.rows}  ${s.status.padEnd(10)} checks ${s.checks}  added again ${s.redos}${s.found ? `  (a 4th difference not zero at row ${s.found.row})` : ''}`)
        .join('\n');
      if (w.phase === 'done' && !tableOut.textContent) {
        const tab = w.table();
        const line = (i: number) => `log ${w.config.first + i} = ${fmtUnits(tab[i] * 10n ** 7n, PRINTED)}`;
        tableOut.textContent = [0, 1, 2, 3, 4].map(line).join('\n') + '\n…\n' + [tab.length - 3, tab.length - 2, tab.length - 1].map(line).join('\n');
      }
    };
    showStatus();
    timers.push(window.setInterval(showStatus, 500));
    const rate = select<string>({
      label: 'Slips',
      value: String(w.config.errorRate),
      options: ERROR_RATES.map((e) => ({ value: String(e.value), label: e.label })),
      hint: 'How often one addition goes wrong. No figure for Prony\'s computers survives; these are general human-reliability figures. Set before the work begins.',
      onChange: (v) => w.assign({ errorRate: Number(v) }),
    });
    const ranks = (['mathematicians', 'planners', 'workers'] as const).map((k) =>
      slider({
        label: k[0].toUpperCase() + k.slice(1),
        min: 1,
        max: k === 'mathematicians' ? 6 : k === 'planners' ? 8 : 16,
        value: w.config[k],
        hint: k === 'workers' ? 'Prony had sixty to ninety. Set before the work begins (the panel on the bench too).' : undefined,
        onInput: (v) => w.assign({ [k]: v }),
      }),
    );
    cols.append(
      section(
        "Prony's workshop",
        ...ranks.map((r) => r.el),
        rate.el,
        h('p', null, `The table: logarithms of ${w.config.first} to ${w.config.first + w.config.rows - 1}, worked to ${WORKING} places and printed to ${PRINTED}, in sheets of ${w.config.sheetRows} rows with ${w.config.order} orders of differences (the last constant on a sheet).`),
        h('p', null, `Each row: the value gains Δ1, Δ1 gains Δ2, Δ2 gains Δ3: ${w.config.order} additions, ${sx(WORK.addition)} each ("around 700 a day"). A planner checks every sheet: its ${w.config.order + 1}th differences must all be zero (a sheet added without a slip is exactly a polynomial), and its last value must agree with the formula's to ${fmtUnits(CLOSURE_TOLERANCE)}.`),
      ),
      section('The sheets', status, h('p', null, 'The table, once copied fair:'), tableOut),
    );
    cols.append(napier);
  }
  cols.append(post);
  return () => {
    for (const t of timers) clearInterval(t);
    box.remove();
  };
}
