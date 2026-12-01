/**
 * C3's Code lens: how the tabulator is set up (it is not programmable).
 *
 *  - the job (the census, or telegram cards) and what the sorting box sorts by
 *  - the switchboard (1890): what each of the 40 counters counts, beside the
 *    true total of the cards counted so far; or (1906, v3) the wiring panel
 *  - a card to punch by hand at the pantograph, and the card in the press
 *  - the clerk's pace and the feed
 */
import type { ViewContext } from '../../contracts/station';
import { mountPanel2D } from '../../parts/plugboard/panel2d';
import { bitGrid, section, segmented, select, slider, type BitGrid } from '../../ui/controls';
import { clear, h } from '../../ui/dom';
import { answerAt, CENSUS_CARD, QUESTIONS, type Pos } from './card';
import { HOLLERITH_PANEL, type CounterRule } from './machine';
import type { C3Model } from './model';

export function mountC3Code(el: HTMLElement, _ctx: ViewContext, model: C3Model): () => void {
  const tab = model.tab;
  const root = h('div', { class: 'c3-code' });
  el.append(root);
  const offs: (() => void)[] = [];

  // ---- the job and the box ------------------------------------------------------------------------------------------
  const jobSel = segmented<'census' | 'telegrams'>({
    label: 'Job',
    value: model.job,
    options: [
      { value: 'census', label: 'the census', title: 'One card per person; the counters count answers and combinations' },
      { value: 'telegrams', label: 'telegram cards', title: 'One card per telegram, its city punched as one hole' },
    ],
    onChange: (v) => model.setJob(v),
  });
  const sortBox = h('div');
  let sortCtl: ReturnType<typeof select<string>> | null = null;
  let sortJob = '';
  const buildSort = () => {
    sortJob = model.job;
    clear(sortBox);
    const opts = [{ value: '', label: '— no lids wired' }, ...QUESTIONS[model.job].filter((q) => q.answers.length <= 24).map((q) => ({ value: q.id, label: q.label }))];
    sortCtl = select<string>({
      label: 'The box sorts by',
      value: model.sortBy ?? '',
      options: opts,
      hint: 'Wires each answer’s cup to a lid: compartment 1 for the first answer, 2 for the second … A card with no answer to the question opens no lid. Only when a clerk feeds the press by hand.',
      onChange: (v) => model.sortOn(v || null),
    });
    sortBox.append(sortCtl.el);
  };
  buildSort();
  const jobSec = section(
    'The job',
    jobSel.el,
    sortBox,
    h('div', { class: 'c3-tools' },
      h('button', { class: 'btn small', type: 'button', title: 'Generate 500 people; their cards come already punched from the punching room', onclick: () => model.loadCensus(500) }, 'A census of 500 people'),
      h('button', { class: 'btn small', type: 'button', title: 'Generate 500 people and have the punch clerk punch every card at the pantograph, hole by hole: about a working day (use the fast speeds)', onclick: () => model.punchCensus(500) }, 'Punch them at the pantograph'),
      h('button', { class: 'btn small', type: 'button', title: '200 telegram cards for random cities', onclick: () => model.loadTelegrams(200) }, '200 telegram cards'),
      h('button', { class: 'btn small', type: 'button', onclick: () => model.emptyBox() }, 'Empty the box'),
      h('button', { class: 'btn small', type: 'button', title: 'The clerk copies the totals down and turns the hands back to zero', onclick: () => model.resetCounters() }, 'Counters to zero'),
    ),
  );

  // ---- the counters ----------------------------------------------------------------------------------------------------
  const answerOptions = () => {
    const out: { value: string; label: string }[] = [{ value: '', label: '— nothing' }];
    for (const q of QUESTIONS[model.job]) for (const a of q.answers) out.push({ value: `${a.pos[0]},${a.pos[1]}`, label: `${q.label}: ${a.label}` });
    return out;
  };
  const table = h('table', { class: 'c3-table' });
  const counterSec = section(
    model.version === 'v3' ? 'The wiring panel (1906)' : 'The switchboard: what each counter counts',
    model.version === 'v3'
      ? h('p', null, 'A wire from a place’s hub (the mercury cup under that place on the card) to a counter’s hub: each card with a hole there moves that counter on one. Wire two places to one counter and it counts either. Change the job by changing the wires, or by putting in another board.')
      : h('p', null, 'At the switchboard each counter’s magnet is wired to a cup. A combination (male and under 5, native with native parents) runs through relays: one relay on each cup, the counter worked through their contacts in series. On the real machine this was done with wires and binding posts; here, pick from the list.'),
  );
  let panelBox: HTMLElement | null = null;
  let p2d: ReturnType<typeof mountPanel2D> | null = null;
  if (model.version === 'v3') {
    panelBox = h('div');
    const boards = h('div', { class: 'c3-tools' });
    for (const p of model.panels) boards.append(h('button', { class: 'btn small', type: 'button', onclick: () => model.insertPanel(p) }, `Put in: ${p.name}`));
    counterSec.append(boards, panelBox);
    p2d = mountPanel2D(panelBox, HOLLERITH_PANEL, {
      panel: () => tab.board.panel,
      editable: () => !model.running && model.phase === 'idle',
      why: () => 'Not while the machine is running.',
      describe: (hb) => {
        const m = /^hole\.(\d+)$/.exec(hb.id);
        if (!m) return hb.group.hint ?? null;
        const i = Number(m[1]) - 1;
        const a = answerAt('census', [Math.floor(i / 24), i % 24]) ?? answerAt('telegrams', [Math.floor(i / 24), i % 24]);
        return a ? `${a.q.label}: ${a.a.label}` : 'not used on these cards';
      },
      scale: 14,
    });
  }
  counterSec.append(table);
  const ruleLabel = (r: CounterRule | null) => r?.label ?? '—';
  let tableKey = '';
  let cells: { dial: HTMLElement; truth: HTMLElement; ok: HTMLElement }[] = [];
  const buildTable = () => {
    clear(table);
    cells = [];
    table.append(h('tr', null, h('th', null, '#'), h('th', null, 'Counts'), h('th', null, 'Dial'), h('th', null, 'True total'), h('th', null, '')));
    tab.counters.forEach((c, i) => {
      const rule = tab.plan.counters[i];
      let what: HTMLElement;
      if (model.version === 'v3') what = h('span', null, c.label || '—');
      else {
        const opts = answerOptions();
        const single = rule && rule.all.length === 1 && !rule.any?.length ? `${rule.all[0][0]},${rule.all[0][1]}` : null;
        if (rule && !single) opts.unshift({ value: '*', label: ruleLabel(rule) });
        const s = h('select', { class: 'ctl-select' }, opts.map((o) => h('option', { value: o.value }, o.label))) as HTMLSelectElement;
        s.value = single ?? (rule ? '*' : '');
        s.addEventListener('change', () => {
          if (s.value === '*') return;
          const counters = [...tab.plan.counters];
          if (!s.value) counters[i] = null;
          else {
            const [r, cc] = s.value.split(',').map(Number);
            const a = answerAt(model.job, [r, cc] as Pos);
            counters[i] = { label: a ? a.a.label : `place ${cc + 1}/${r + 1}`, all: [[r, cc]] };
          }
          tab.setPlan({ ...tab.plan, counters });
        });
        what = s;
      }
      const dial = h('td', { class: 'mono' });
      const truth = h('td', { class: 'mono' });
      const ok = h('td');
      cells.push({ dial, truth, ok });
      table.append(h('tr', null, h('td', { class: 'mono' }, String(i + 1)), h('td', null, what), dial, truth, ok));
    });
    tableKey = layoutKey();
    fillTable();
  };
  /** The table's rows change only with the job and the wiring; the numbers change every card. */
  const layoutKey = () => `${model.job}:${model.version}:${tab.counters.map((c) => c.label).join('|')}`;
  let lastFill = 0;
  const fillTable = () => {
    const truth = model.trueTotals();
    tab.counters.forEach((c, i) => {
      const used = !!(tab.plan.counters[i] || (model.version === 'v3' && c.label));
      cells[i].dial.textContent = String(c.count);
      cells[i].truth.textContent = used ? String(truth[i]) : '';
      cells[i].ok.textContent = used ? (c.count === truth[i] ? '✓' : '✗') : '';
    });
    lastFill = performance.now();
  };
  buildTable();

  // ---- a card ----------------------------------------------------------------------------------------------------------
  const draft = new Set<string>();
  const cardInfo = h('div', { class: 'c3-note' });
  const pressGrid: BitGrid = bitGrid({
    rows: CENSUS_CARD.rows,
    cols: CENSUS_CARD.cols,
    look: 'hole',
    cell: 15,
    get: (r, c) => !!(tab.card ?? model.stack[0])?.has(r, c),
    rowLabel: (r) => String(r + 1),
    colLabel: (c) => String(c + 1),
  });
  const draftGrid: BitGrid = bitGrid({
    rows: CENSUS_CARD.rows,
    cols: CENSUS_CARD.cols,
    look: 'hole',
    cell: 15,
    get: (r, c) => draft.has(`${r},${c}`),
    onToggle: (r, c) => {
      const k = `${r},${c}`;
      if (draft.has(k)) draft.delete(k);
      else draft.add(k);
      describeDraft();
    },
    rowLabel: (r) => String(r + 1),
    colLabel: (c) => String(c + 1),
  });
  const draftText = h('div', { class: 'c3-note' });
  const describeDraft = () => {
    const parts = [...draft].map((k) => {
      const [r, c] = k.split(',').map(Number);
      const a = answerAt(model.job, [r, c]);
      return a ? `${a.q.label}: ${a.a.label}` : `place ${c + 1}/${r + 1}`;
    });
    draftText.textContent = parts.length ? parts.join(' · ') : 'Click places to choose holes.';
  };
  describeDraft();
  const punchBtn = h('button', { class: 'btn small primary', type: 'button', onclick: () => {
    if (!draft.size) return;
    model.punchCard([...draft].map((k) => k.split(',').map(Number) as unknown as Pos), 'a card you punched');
    draft.clear();
    draftGrid.refresh();
    describeDraft();
  } }, 'Punch it at the pantograph') as HTMLButtonElement;
  const cardSec = section(
    'The cards',
    h('p', null, 'The 1890 card: 3 1/4 × 6 5/8 in, 288 places of a quarter inch, each with its own meaning. The punch clerk punches one hole a stroke at the pantograph; the card goes on the stack at the press.'),
    h('h5', null, 'The card in the press (or the next one)'),
    cardInfo,
    h('div', { class: 'c3-scroll' }, pressGrid.el),
    h('h5', null, 'A card to punch by hand'),
    h('div', { class: 'c3-scroll' }, draftGrid.el),
    draftText,
    h('div', { class: 'c3-tools' }, punchBtn, h('button', { class: 'btn small', type: 'button', title: 'The punch clerk punches the next person’s card from the schedules', onclick: () => model.punchNext() }, 'Punch the next person’s card')),
  );

  // ---- the clerk ------------------------------------------------------------------------------------------------------
  const pace = slider({
    label: 'The clerk',
    min: 20,
    max: 100,
    value: model.clerkCpm,
    unit: 'cards a minute',
    hint: '"An experienced tabulator clerk could process 80 punch cards per minute" (Census Bureau). Setting each card in, pulling the handle and dropping the card in its compartment.',
    onInput: (v) => (model.clerkCpm = v),
  });
  const feedSel =
    model.version === 'v1'
      ? null
      : segmented<'hand' | 'auto'>({
          label: 'Feed',
          value: model.feed,
          options: [
            { value: 'auto', label: 'automatic', title: 'The feed pushes each card down through the press: 150 cards a minute; the cards go to the stacker' },
            { value: 'hand', label: 'by hand', title: 'A clerk sets each card in: needed for the sorting box' },
          ],
          onChange: (v) => model.setFeed(v),
        });
  const clerkSec = section('The clerk and the feed', pace.el, feedSel?.el ?? null);

  root.append(h('div', { class: 'c3-cols' }, h('div', null, jobSec, counterSec), h('div', null, clerkSec, cardSec)));

  const refresh = () => {
    if (model.job !== sortJob) buildSort();
    sortCtl?.set(model.sortBy ?? '');
    jobSel.set(model.job);
    feedSel?.set(model.feed);
    if (layoutKey() !== tableKey) buildTable();
    else if (performance.now() - lastFill > 250 || !model.running) fillTable();
    pressGrid.refresh();
    const c = tab.card ?? model.stack[0];
    const r = c ? model.records.get(c.id) : undefined;
    cardInfo.textContent = c ? `${tab.card ? 'In the press' : 'Next'}: ${c.label}${r?.person ? ` — ${r.person.sex === 'M' ? 'male' : 'female'}, ${r.person.age}` : r?.telegram ? ` — for ${r.telegram.city.name}` : ''}` : 'No card.';
    p2d?.refresh();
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
  offs.push(model.changed.on(later), tab.changed.on(later));
  refresh();
  return () => {
    for (const o of offs) o();
    p2d?.dispose();
    root.remove();
  };
}
