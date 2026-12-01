/**
 * C4's Code lens: the program is the wiring.
 *
 *  - the control panel: the board on the wiring table (or, read-only, the one
 *    in the 402), drawn flat; click hub to hub to wire it; its wires listed
 *    as fields; boards in and out of the machine
 *  - the cards: the day's deck in the IBM card code, column by column
 *  - the sorter's settings, and the printed list with each street's total checked
 */
import type { ViewContext } from '../../contracts/station';
import { ControlPanel, type PatchWire } from '../../parts/plugboard';
import { mountPanel2D } from '../../parts/plugboard/panel2d';
import { bitGrid, section, toggle, type BitGrid } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { lineText } from './accounting';
import { CODE_SET, FIELDS } from './cards';
import type { C4Model } from './model';
import { PANEL_402 } from './panel';

/** The wires as fields: runs of consecutive hubs wired to consecutive hubs, 'THIRD READING 20–25 → COUNTER ENTRY 6A 1–6'. */
export function describeWiring(p: ControlPanel): string[] {
  const L = PANEL_402;
  const ws = [...p.wires].sort((a, b) => (a.a < b.a ? -1 : a.a > b.a ? 1 : 0));
  const split = (id: string) => {
    const i = id.lastIndexOf('.');
    return { g: id.slice(0, i), n: Number(id.slice(i + 1)) };
  };
  const used = new Set<number>();
  const out: string[] = [];
  const byFrom = new Map<string, PatchWire>();
  for (const w of ws) byFrom.set(w.a, w);
  for (const w of ws) {
    if (used.has(w.id)) continue;
    used.add(w.id);
    const a = split(w.a);
    const b = split(w.b);
    let n = 1;
    for (;;) {
      const nx = byFrom.get(`${a.g}.${a.n + n}`);
      if (!nx || used.has(nx.id)) break;
      const nb = split(nx.b);
      if (nb.g !== b.g || nb.n !== b.n + n) break;
      used.add(nx.id);
      n++;
    }
    if (n === 1) out.push(`${L.hubName(w.a)} → ${L.hubName(w.b)}`);
    else out.push(`${L.hubName(w.a)} … ${L.hubName(`${a.g}.${a.n + n - 1}`)} → ${L.hubName(w.b)} … ${L.hubName(`${b.g}.${b.n + n - 1}`)} (${n} wires)`);
  }
  return out;
}

export function mountC4Code(el: HTMLElement, _ctx: ViewContext, model: C4Model): () => void {
  const m = model.machine;
  const root = h('div', { class: 'c4-code' });
  el.append(root);
  const offs: (() => void)[] = [];

  // ---- the control panel ------------------------------------------------------------------------------------------
  const shown = () => model.onTable ?? m.board.panel;
  const where = h('p', { class: 'c4-note' });
  const boardBox = h('div');
  const p2d = mountPanel2D(boardBox, PANEL_402, {
    panel: shown,
    editable: () => !!model.onTable,
    why: () => (m.board.panel ? 'This board is in the 402: take it out to rewire it.' : ''),
    describe: (hb) => hb.group.hint ?? null,
    scale: 12,
  });
  const wiresList = h('ol', { class: 'c4-wires mono' });
  const rackSel = h('select', { class: 'ctl-select' }) as HTMLSelectElement;
  const bOut = h('button', { class: 'btn small', type: 'button', onclick: () => model.takeOut() }, 'Take the 402’s board out') as HTMLButtonElement;
  const bIn = h('button', { class: 'btn small primary', type: 'button', onclick: () => model.onTable && model.insert(model.onTable) }, 'Put this board in the 402') as HTMLButtonElement;
  const bRack = h('button', { class: 'btn small', type: 'button', onclick: () => {
    const p = model.rack[Number(rackSel.value)];
    if (p) model.toTable(p);
  } }, 'Lay it on the table') as HTMLButtonElement;
  const bBlank = h('button', { class: 'btn small', type: 'button', onclick: () => model.newBoard() }, 'A new blank board') as HTMLButtonElement;
  const bClear = h('button', { class: 'btn small', type: 'button', onclick: () => model.onTable?.clear() }, 'Pull every wire') as HTMLButtonElement;
  const panelSec = section(
    'The control panel',
    h('p', null, 'What the 402 does is only what this board is wired to do. A hub is the end of a circuit inside the machine: exits (darker) give out impulses, entries take them in. To total by street: the charges into a counter (THIRD READING → COUNTER ENTRY, units to units) with CARD CYCLES on its COUNTER CONTROL PLUS; the street compared card to card (SECOND READING and THIRD READING → the two COMPARING ENTRY rows); COMPARING EXIT → MINOR PROGRAM START; MINOR PROGRAM → the counter’s TOTAL; its COUNTER EXIT → the typebars.'),
    where,
    h('div', { class: 'c4-tools' }, bOut, bIn, h('span', { class: 'c4-note' }, 'Rack:'), rackSel, bRack, bBlank, bClear),
    boardBox,
    h('h5', null, 'Its wires, as fields'),
    wiresList,
  );

  // ---- the sorter ----------------------------------------------------------------------------------------------------
  const colIn = h('input', { type: 'number', min: 1, max: 80, value: String(model.sorter.column), class: 'ctl-number mono' }) as HTMLInputElement;
  const zone = toggle({ label: 'Zone switch', value: model.sorter.zone, hint: 'On: the digit rows 1–9 are ignored, so letters fall by their zone (12, 11, 0): the second pass for an alphabetic column', onChange: () => {} });
  const pockets = h('div', { class: 'c4-pockets mono' });
  const sorterSec = section(
    'The sorter (IBM 082)',
    h('p', null, 'One brush on one column: each card drops into the pocket of the first hole the brush meets, 9-edge first, or into R if the column is blank. To sort on a field of several columns, sort the units column first and gather the pockets after each pass.'),
    h('div', { class: 'c4-tools' }, h('span', { class: 'c4-note' }, 'Column'), colIn,
      h('button', { class: 'btn small', type: 'button', onclick: () => model.sortOn(Number(colIn.value), (zone.el.querySelector('input') as HTMLInputElement).checked) }, 'Sort the deck'),
      h('button', { class: 'btn small', type: 'button', onclick: () => model.gather() }, 'Gather the pockets'),
      h('button', { class: 'btn small', type: 'button', onclick: () => model.unsort() }, 'Back in the order it came')),
    zone.el,
    pockets,
  );

  // ---- the cards ---------------------------------------------------------------------------------------------------------
  const ruler = '1   5    10   15   20   25   30   35   40   45   50   55   60   65   70   75   80';
  const deckPre = h('pre', { class: 'c4-deck mono' });
  const cardBox = h('div', { class: 'c4-scroll' });
  let grid: BitGrid | null = null;
  let picked = 0;
  const pickIn = h('input', { type: 'number', min: 1, value: '1', class: 'ctl-number mono' }) as HTMLInputElement;
  pickIn.addEventListener('change', () => {
    picked = Math.max(0, Number(pickIn.value) - 1);
    grid?.refresh();
  });
  grid = bitGrid({
    rows: 12,
    cols: 80,
    look: 'hole',
    cell: 9,
    get: (r, c) => !!model.deck[picked]?.has(r, c),
    rowLabel: (r) => ['12', '11', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'][r],
    colLabel: (c) => ((c + 1) % 10 === 0 || c === 0 ? String(c + 1) : ''),
  });
  cardBox.append(grid.el);
  const cardsSec = section(
    'The cards',
    h('p', null, `One card for each item to deliver, punched in the IBM card code (the 026 keypunch’s set): a digit is one hole, a letter a zone hole (12, 11 or 0) and a digit hole. Fields: ${FIELDS.map((f) => `${f.label} ${f.from === f.to ? f.from : `${f.from}–${f.to}`}`).join(' · ')}.`),
    h('div', { class: 'c4-tools' }, h('span', { class: 'c4-note' }, 'Card'), pickIn, h('span', { class: 'c4-note' }, 'of the deck in the tray, as holes:')),
    cardBox,
    h('div', { class: 'c4-scroll tall' }, deckPre),
  );

  // ---- the printed list ------------------------------------------------------------------------------------------------
  const checkBox = h('div', { class: 'c4-checks' });
  const report = h('pre', { class: 'c4-report mono' });
  const listSec = section('The printed list', checkBox, h('div', { class: 'c4-scroll tall' }, report));

  root.append(h('div', { class: 'c4-cols' }, h('div', null, panelSec), h('div', null, listSec, sorterSec, cardsSec)));

  // ---- refresh -----------------------------------------------------------------------------------------------------------
  let deckKey = '';
  let reportKey = '';
  const refresh = () => {
    p2d.refresh();
    const s = shown();
    where.textContent = model.onTable
      ? `On the wiring table: “${model.onTable.name}”${model.onTable.job ? ` — ${model.onTable.job}` : ''} You can wire it.`
      : m.board.panel
        ? `In the 402: “${m.board.panel.name}”. Take it out to rewire it.`
        : 'No board in the 402 and none on the table.';
    clear(wiresList);
    for (const line of s ? describeWiring(s) : []) wiresList.append(h('li', null, line));
    clear(rackSel);
    model.rack.forEach((p, i) => rackSel.append(h('option', { value: String(i) }, `${p.name} (${p.wires.length} wires)`)));
    bRack.disabled = !model.rack.length;
    bOut.disabled = m.running || !m.board.panel;
    bIn.disabled = m.running || !model.onTable;
    bClear.disabled = !model.onTable;
    colIn.value = String(model.sorter.column);
    pockets.textContent = `Pockets: ${['12', '11', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'R'].map((p) => `${p}:${model.sorter.count(p as never)}`).join('  ')}`;
    const dk = `${model.deck.length}:${model.deck[0]?.id}:${model.deck[model.deck.length - 1]?.id}:${model.place}`;
    if (dk !== deckKey) {
      deckKey = dk;
      const rows = model.deck.slice(0, 160).map((c, i) => `${String(i + 1).padStart(3)} ${c.ibmText(CODE_SET)}`);
      deckPre.textContent = model.deck.length ? `    ${ruler}\n${rows.join('\n')}${model.deck.length > 160 ? `\n    … ${model.deck.length - 160} more` : ''}` : `The deck is ${model.place === 'pockets' ? 'in the sorter’s pockets' : `at the ${model.place}`}.`;
      grid?.refresh();
    }
    const rk = `${m.report.length}:${model.runs.length}`;
    if (rk !== reportKey) {
      reportKey = rk;
      report.textContent = m.report.length ? m.report.map(lineText).join('\n') : 'Nothing printed yet. Sort the deck, then run it through the 402.';
      clear(checkBox);
      const checks = model.streetTotals();
      if (checks.length) {
        const t = h('table', { class: 'c4-table' }, h('tr', null, h('th', null, 'Street'), h('th', null, 'Cards'), h('th', null, 'Charges, true'), h('th', null, 'Printed total'), h('th', null, '')));
        for (const c of checks)
          t.append(h('tr', null, h('td', null, c.street.name), h('td', null, String(c.cards)), h('td', { class: 'mono' }, (c.want / 100).toFixed(2)), h('td', { class: 'mono' }, Number.isNaN(c.got) ? '—' : (c.got / 100).toFixed(2)), h('td', null, c.got === c.want ? '✓' : '✗')));
        checkBox.append(t);
      }
    }
  };
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      refresh();
    });
  };
  offs.push(model.changed.on(later), m.changed.on(later), m.board.changed.on(later));
  refresh();
  return () => {
    for (const o of offs) o();
    p2d.dispose();
    root.remove();
  };
}
