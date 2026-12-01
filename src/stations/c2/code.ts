/**
 * C2's Code lens.
 *  v1, v2: the Difference Engine is not programmable: you set its columns to a
 *          table's first differences. Pick a table or type a polynomial; see the
 *          numbers set on each column (with No. 2's offset) and the table made so far.
 *  v3:     Lovelace's Note G as the Analytical Engine's program, in the shared
 *          code editor, the line the engine is on highlighted; how the printed
 *          table's errors are run; the store, column by column.
 */
import type { ViewContext } from '../../contracts/station';
import { codeEditor, section, segmented, select, slider } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { bName, MILL_TIME } from './analytical';
import { fromWheels, polyLaw, polyText, setupValues } from './diff';
import type { C2Model } from './model';
import { tableText, type NoteGOptions } from './noteg';
import { STORE_COLUMNS } from './view-ae';

export function mountC2Code(el: HTMLElement, _ctx: ViewContext, model: C2Model): () => void {
  const root = h('div', { class: 'c2-code' });
  el.append(root);
  const offs: (() => void)[] = [];
  let raf = 0;
  const later = (fn: () => void) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      fn();
    });
  };

  if (!model.ae) {
    const de = model.de;
    const cols = de.design.columns;
    // ---- the table to make ----
    const presetSel = select({
      label: 'Table',
      value: model.presets.find((p) => p.label === de.table?.label)?.id ?? 'euler',
      options: model.presets.map((p) => ({ value: p.id, label: p.label })),
      hint: 'Tables whose differences become constant within this engine’s columns.',
      onChange: (id) => {
        const p = model.presets.find((q) => q.id === id)!;
        noteP.textContent = p.note;
        x0In.value = String(p.x0);
      },
    });
    const noteP = h('p', { class: 'c2-note' }, model.presets[0].note);
    const x0In = h('input', { type: 'number', value: String(de.table?.x0 ?? 0), class: 'ctl-number mono', title: 'The first x of the table' }) as HTMLInputElement;
    const coefIn = h('input', { type: 'text', value: '41, 1, 1', class: 'ctl-number mono', style: 'width: 180px', title: `Coefficients a0, a1, … (degree up to ${cols - 1})` }) as HTMLInputElement;
    const setPreset = () => {
      const id = (presetSel.el.querySelector('select') as HTMLSelectElement).value;
      model.setupPreset(id, Number(x0In.value) || 0);
    };
    const setPoly = () => {
      const cs = coefIn.value.split(/[,\s]+/).filter(Boolean).map((s) => BigInt(Math.round(Number(s))));
      if (!cs.length || cs.length > cols) return;
      model.setupLaw(polyLaw(cs), Number(x0In.value) || 0, polyText(cs));
    };
    const tableSec = section(
      'Setting the engine (it is not programmable)',
      h('p', null, `A polynomial of degree k has a constant k-th difference, so the engine needs only its first values on the columns: then every turn of the cycle adds each difference into its neighbour, and the table column gives the next value. This engine has ${cols} columns of ${de.design.digits} figures: tables up to degree ${cols - 1}.`),
      presetSel.el,
      noteP,
      h('div', { class: 'c2-tools' }, h('span', { class: 'c2-note' }, 'starting at x ='), x0In, h('button', { class: 'btn small primary', onclick: setPreset }, 'Set the columns')),
      h('div', { class: 'c2-tools' }, h('span', { class: 'c2-note' }, 'or a polynomial a0, a1, a2 …'), coefIn, h('button', { class: 'btn small', onclick: setPoly }, 'Set')),
    );
    // ---- the numbers on the columns ----
    const colsBox = h('div');
    const colsSec = section('On the columns', h('p', { class: 'c2-note' }, cols > 3 ? 'No. 2 adds in two half-cycles (odd differences into the even columns, then even into odd), so its setup is offset: D2 and D3 one step behind, D4 and D5 two, D6 and D7 three (Swade 2005). The first result it prints is f(x0).' : 'The columns are set one step before the first value, so the first result is f(x0). A negative number is set as its tens complement.'), colsBox);
    // ---- the table made so far ----
    const linesBox = h('div');
    const speed = slider({
      label: 'One turn of the crank',
      min: 0.5,
      max: 4,
      step: 0.05,
      value: de.design.turnUs / 1e6,
      unit: 's',
      hint: de.design.id === 'de2' ? 'Four turns a result: one result every 6 s at best (Swade 2005), every 10 s when new.' : 'Four turns a result: 5 s a result is Babbage’s 1822 figure for his small engine (assumed for the 1832 piece).',
      onInput: (s) => de.setTurn(s * 1e6),
    });
    const tableOut = section(de.design.printer ? 'The printed table' : 'The table, as copied', speed.el, linesBox);
    root.append(h('div', { class: 'c2-cols' }, h('div', null, tableSec, colsSec), tableOut));
    const render = () => {
      clear(colsBox);
      const t = de.table;
      const setup = t ? setupValues(t.f, cols, t.x0) : [];
      const tbl = h('table', { class: 'c2-table' }, h('tr', null, h('th', null, 'column'), h('th', null, 'set to'), h('th', null, 'now (wheels)'), h('th', null, 'reads')));
      for (let j = 0; j < cols; j++) {
        tbl.append(h('tr', null, h('td', null, j === 0 ? 'table' : `D${j}`), h('td', null, setup[j]?.toString() ?? ''), h('td', null, de.columns[j].valueBig().toString().padStart(Math.min(de.design.digits, 12), '0').slice(-12)), h('td', null, fromWheels(de.columns[j].valueBig(), de.design.digits).toString())));
      }
      colsBox.append(tbl);
      clear(linesBox);
      const lines = model.tableLines();
      const lt = h('table', { class: 'c2-table' }, h('tr', null, h('th', null, 'x'), h('th', null, 'f(x)'), h('th', null, 'check')));
      for (const l of lines.slice(-30)) lt.append(h('tr', null, h('td', null, l.x.toString()), h('td', null, l.value.toString()), h('td', null, t && t.f(l.x) === l.value ? '✓' : '✗')));
      linesBox.append(lines.length ? lt : h('p', { class: 'c2-note' }, 'Nothing yet: turn the crank.'));
    };
    offs.push(de.changed.on(() => later(render)), de.printed.on(() => later(render)));
    render();
  } else {
    const ae = model.ae;
    // ---- Lovelace's table as the program ----
    let lineOf = (k: number) => k;
    const ed = codeEditor({ value: '', rows: 16, readOnly: true });
    const show = () => {
      const t = tableText(ae.options);
      ed.set(t.text);
      lineOf = t.lineOf;
    };
    show();
    const op4 = segmented<NoteGOptions['op4']>({
      label: 'Operation 4',
      value: ae.options.op4,
      options: [
        { value: 'corrected', label: '2V4 ÷ 2V5 (as she meant)', title: 'Her statement of results: (2n−1)/(2n+1)' },
        { value: 'printed', label: '2V5 ÷ 2V4 (as printed)', title: 'The operands as printed in 1843: (2n+1)/(2n−1)' },
      ],
      hint: 'The 1843 printing has this division the wrong way round; its own statement of results says (2n−1)/(2n+1).',
      onChange: (o) => {
        model.aeOptions({ op4: o });
        show();
      },
    });
    const op24 = segmented<NoteGOptions['sign']>({
      label: 'Operation 24',
      value: ae.options.sign,
      options: [
        { value: 'engine', label: '0V24 − 4V13 (the sign)', title: 'As her Operation 6 turns a quantity negative' },
        { value: 'printed', label: '4V13 + 0V24 (as printed)', title: 'The table leaves the signs of the B’s aside' },
      ],
      hint: '"In the above table and diagram we are not considering the signs of any of the B’s, merely their numerical magnitude. The engine would bring out the sign for each of them correctly of course."',
      onChange: (o) => {
        model.aeOptions({ sign: o });
        show();
      },
    });
    const nSel = select({
      label: 'Compute',
      value: String(ae.n),
      options: [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `${bName(n)} (n = ${n})` })),
      hint: 'Sets V1 = 1, V2 = 2, V3 = n and the earlier Bernoulli numbers on V21, V22 …',
      onChange: (n) => model.aeLoad(Number(n)),
    });
    const status = h('div', { class: 'c2-result' });
    const prog = section(
      'Note G (A. A. Lovelace, 1843): the program',
      h('p', null, 'Each line is an operation card and its variable cards: the operation, the columns of the store brought to the mill, the columns that receive the result. The upper index counts the values a column has held (0V13: still at zero). After 23, the engine looks at V10: not zero, the operation cards are backed to 13 for another pass ("Here follows a repetition of Operations thirteen to twenty-three"); zero, it goes on to 24.'),
      h('div', { class: 'c2-tools' },
        h('button', { class: 'btn small primary', onclick: () => model.aeStep() }, 'One operation'),
        h('button', { class: 'btn small', onclick: () => model.aeRun() }, 'Run to the end'),
        h('button', { class: 'btn small', onclick: () => model.aeStop() }, 'Stop'),
        h('button', { class: 'btn small', onclick: () => model.aeLoad(ae.n) }, 'Start again'),
      ),
      status,
      ed.el,
    );
    const storeBox = h('div', { class: 'c2-store' });
    const resultsBox = h('div');
    const opts = section(
      'How the Bench runs the printed table',
      op4.el,
      op24.el,
      nSel.el,
      h('p', { class: 'c2-note' }, `The repetition takes B5 from V23 instead of B3 from V22, as her text says. Each operation takes Babbage’s time: ${MILL_TIME['+'] / 1e6} s to add or subtract, ${MILL_TIME['×'] / 1e6} s to multiply or divide (Passages, 1864). Values are kept exact; the engine would have held them as decimals.`),
    );
    const storeSec = section('The store', storeBox, resultsBox);
    root.append(h('div', { class: 'c2-cols' }, prog, h('div', null, opts, storeSec)));
    const render = () => {
      const r = ae.nextOp();
      // the line the engine is on (while an operation runs, the card is still `next`)
      ed.highlight(lineOf(r.n));
      const t = ae.tally();
      status.textContent = `Next: card ${r.n}${ae.pass ? ` (pass ${ae.pass + 1} of 13–23)` : ''} · ${t.ops} operations done, ${Math.round(t.time / 1e6)} s of the mill · computing ${bName(ae.n)}`;
      clear(storeBox);
      for (const v of STORE_COLUMNS) storeBox.append(h('span', null, h('b', null, `V${v}`), ' ', ae.value(v).toString()));
      clear(resultsBox);
      if (ae.results.length) {
        resultsBox.append(h('p', null, 'Found: ', ae.results.map((x) => `${bName(x.n)} = ${x.value} on V${x.column}${x.options.op4 === 'printed' || x.options.sign === 'printed' ? ' (as printed)' : ''}`).join(' · ')));
      }
    };
    offs.push(ae.changed.on(() => later(render)));
    render();
  }
  return () => {
    cancelAnimationFrame(raf);
    for (const o of offs) o();
    root.remove();
  };
}
