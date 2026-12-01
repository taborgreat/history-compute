/**
 * M7's bench.
 *
 *   v1  a computer's desk: the open book of logarithms, the worksheet, Napier's 1614 book closed beside them
 *   v2  the same desk with a slide rule in front of the computer, the book pushed aside
 *   v3  Prony's workshop: a model of the room, its three sections and the great board
 *
 * The letters (the question coming in, the answer going back) on the right.
 */
import { disposeTree } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonAction } from '../../contracts/view';
import type { PersonFigureExt } from '../../parts/people';
import { h } from '../../ui/dom';
import { LogTable } from './logtable';
import type { M7Model } from './model';
import { fmt, TABLE_STEPS } from './tables';
import { RULE_STEPS } from './rule';
import { buildLetterBench, type LetterBench } from './view-letters';
import { buildRuleView, type RuleView } from './view-rule';
import { buildTablesView, type TablesView } from './view-tables';
import { buildWorkshopView, type WorkshopView } from './view-workshop';
import { ERROR_RATES } from './workshop';
import './m7.css';

type V3 = [number, number, number];
const SEAT: V3 = [-0.12, 0, -0.16];
const LETTER_DESK: V3 = [0.52, 0, 0.1];

export function buildM7View(ctx: ViewContext, model: M7Model): StationView {
  const { stage, hud, people, sim } = ctx;
  const t = model.tables;
  const r = model.rule;
  const w = model.workshop;

  // ---- the machine in front of you ------------------------------------------------------------
  let tv: TablesView | null = null;
  let rv: RuleView | null = null;
  let wv: WorkshopView | null = null;
  if (t) {
    tv = buildTablesView(stage, t, { book: [-0.12, 0.0, 0.06], sheet: [0.22, 0, 0.08], napier: [-0.52, 0, 0.0] });
    stage.root.add(tv.group);
  }
  if (r) {
    rv = buildRuleView(stage, r, new LogTable({ figures: 7 }), { rule: [-0.12, 0, 0.1], book: [-0.55, 0, 0.06], sheet: [0.24, 0, 0.08] });
    stage.root.add(rv.group);
  }
  if (w) wv = buildWorkshopView(ctx, w);

  const letters: LetterBench = w
    ? buildLetterBench(ctx, model.post, { desk: [0.9, 0, 0.36], door: [1.1, 0, 0.02], map: [0.28, 0, 0.44] })
    : buildLetterBench(ctx, model.post, { desk: LETTER_DESK, door: [1.02, 0, -0.26], map: [0.5, 0, 0.42] });

  // ---- the computer (v1, v2) or Prony at his desk (v3) -------------------------------------------
  const spots: Record<string, { x: number; z: number }> = w
    ? { work: { x: 0.9, z: 0.21 }, desk: { x: 0.9, z: 0.21 } }
    : { work: { x: SEAT[0], z: SEAT[2] }, desk: { x: LETTER_DESK[0], z: LETTER_DESK[2] - 0.15 } };
  const you = people.figure({ name: w ? 'Prony' : 'the computer', role: 'seated', position: [spots.work.x, 0, spots.work.z] }) as PersonFigureExt;
  you.setSeated(true);
  let youAt = 'work';
  let youDoing = '';
  const goTo = (spot: string) => {
    if (spot === youAt) return;
    youAt = spot;
    const s = spots[spot];
    you.setSeated(false);
    you.walkTo(s.x, s.z, (Math.hypot(s.x - you.object.position.x, s.z - you.object.position.z) / 0.22) * 1e6);
  };

  // ---- the HUD ------------------------------------------------------------------------------------
  const panel = hud.panel({ title: t ? 'The tables of logarithms' : r ? 'The slide rule' : "Prony's workshop", corner: 'br', className: 'm7-hud' });
  const row = (...els: (HTMLElement | null)[]) => panel.append(h('div', { class: 'm7-row' }, ...els.filter(Boolean)));
  const btn = (label: string, fn: () => void, title = '', primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: fn }, label);
  const input = (value: string, title: string) => h('input', { type: 'text', class: 'm7-input mono', value, title }) as HTMLInputElement;
  const num = (el: HTMLInputElement) => Number(el.value.replace(/[\s, ]/g, ''));
  let refresh = () => {};
  let roomSig = w ? `${w.config.mathematicians},${w.config.planners},${w.config.workers}` : '';
  if (t || r) {
    const setQ = hud.readout(panel, 'Question', '');
    const setStep = hud.readout(panel, 'Step', '');
    const setRead = r ? hud.readout(panel, 'Hairline', '') : null;
    const setP = hud.readout(panel, 'Product', '');
    const setL = hud.readout(panel, 'Letter', '');
    const a = input(String(model.question.a), 'The first number');
    const b = input(String(model.question.b), 'The second number');
    let lastQ = '';
    row(a, h('span', { class: 'm7-times' }, '×'), b, btn('Ask', () => num(a) > 0 && num(b) > 0 && model.ask(num(a), num(b)), 'Set the two numbers to multiply'));
    row(btn('Next step', () => model.work(false), 'One step, done by the computer'), btn(t ? 'Work it through' : 'Work it on the rule', () => model.work(true), 'Every step left', true));
    row(btn('Send the answer', () => model.sendAnswer(), 'Write it in a letter and send the boy', true));
    panel.append(h('div', { class: 'm7-hint' }, r ? 'Or drag the slide and the cursor yourself. Space: the next step.' : 'Space: the next step.'));
    refresh = () => {
      const q = model.question;
      const qs = `${q.a}×${q.b}`;
      if (qs !== lastQ) {
        lastQ = qs;
        a.value = String(q.a);
        b.value = String(q.b);
      }
      setQ(`${fmt(q.a)} × ${fmt(q.b)}`);
      if (t) {
        const j = t.job;
        const cur = t.current ? TABLE_STEPS.find((s) => s.id === t.current!.step)?.label : null;
        setStep(cur ? `${j!.done + 1} of 8: ${cur}` : j ? `${j.done} of 8 done` : 'not begun');
        setP(j?.product ? fmt(j.product) : '—');
      } else if (r) {
        const j = r.job;
        const cur = r.current ? RULE_STEPS.find((s) => s.id === r.current!.step)?.label : null;
        setStep(cur ? `${j!.done + 1} of 4: ${cur}` : j ? `${j.done} of 4 done` : r.hand === 'you' ? 'in your hands' : 'not begun');
        const rd = (s: 'A' | 'B' | 'C' | 'D') => (r.rule.onScale(s, r.rule.cursor.at()) ? r.read(s).shown : '–');
        setRead?.(`D ${rd('D')} · C ${rd('C')} · A ${rd('A')} · B ${rd('B')}`);
        setP(j?.product ? `about ${fmt(j.product)}` : '—');
      }
      setL(letters.status());
    };
  } else if (w) {
    const setPhase = hud.readout(panel, 'Phase', '');
    const setSheets = hud.readout(panel, 'Sheets', '');
    const setAdds = hud.readout(panel, 'Additions', '');
    const setSlips = hud.readout(panel, 'Slips · found', '');
    const setL = hud.readout(panel, 'Letter', '');
    const counts: [HTMLElement, 'mathematicians' | 'planners' | 'workers'][] = [];
    const rankRow = (label: string, key: 'mathematicians' | 'planners' | 'workers', lo: number, hi: number) => {
      const val = h('span', { class: 'm7-count mono' }, String(w.config[key]));
      counts.push([val, key]);
      const set = (n: number) => {
        if (w.phase !== 'not begun') return;
        w.assign({ [key]: Math.max(lo, Math.min(hi, n)) });
      };
      row(h('span', { class: 'm7-rank' }, label), btn('−', () => set(w.config[key] - 1)), val, btn('+', () => set(w.config[key] + 1)));
    };
    rankRow('Mathematicians', 'mathematicians', 1, 6);
    rankRow('Planners', 'planners', 1, 8);
    rankRow('Workers', 'workers', 1, 16);
    const rate = h('select', { class: 'm7-select', title: 'How often a hand slips in one addition' }, ERROR_RATES.map((e) => h('option', { value: String(e.value) }, e.label))) as HTMLSelectElement;
    rate.value = String(w.config.errorRate);
    rate.addEventListener('change', () => w.assign({ errorRate: Number(rate.value) }));
    row(rate);
    row(btn('Begin the work', () => model.work(), 'The first section chooses the formulas; the sheets go round', true), btn('Send the table', () => model.sendAnswer(), 'When it is done', true));
    refresh = () => {
      const tod = sim.timeOfDay();
      const hh = tod === null ? '' : ` · ${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}`;
      setPhase(`${w.phase}${hh}`);
      const done = w.sheets.filter((s) => s.status === 'done').length;
      setSheets(w.sheets.length ? `${done} of ${w.sheets.length} checked` : '—');
      setAdds(String(w.stats.additions));
      setSlips(`${w.stats.slips} · ${w.stats.found}`);
      setL(letters.status());
      rate.disabled = w.phase !== 'not begun';
      for (const [el, key] of counts) el.textContent = String(w.config[key]);
      // the ranks may change here or in the Code lens: rebuild the room when they do
      const sig = `${w.config.mathematicians},${w.config.planners},${w.config.workers}`;
      if (sig !== roomSig) {
        roomSig = sig;
        rebuildRoom();
      }
    };
  }
  const rebuildRoom = () => {
    if (!w) return;
    if (wv) {
      wv.dispose();
      stage.root.remove(wv.group);
      disposeTree(wv.group);
    }
    wv = buildWorkshopView(ctx, w);
    stage.applyCasings();
  };

  // ---- keys: space for the computer's next step (v1, v2) -------------------------------------------
  if (t || r) stage.keys.on(' ', { down: () => model.work(false) });

  // ---- camera views ---------------------------------------------------------------------------
  if (t) {
    stage.addView('The desk', { position: [0.04, 0.5, 0.78], target: [0.0, 0.03, 0.04] });
    stage.addView('The page', { position: [-0.04, 0.3, 0.27], target: [-0.04, 0.02, 0.07] });
    stage.addView('The worksheet', { position: [0.22, 0.3, 0.3], target: [0.22, 0, 0.08] });
    stage.addView("Napier's book", { position: [-0.5, 0.22, 0.22], target: [-0.52, 0.02, 0.0] });
  } else if (r) {
    stage.addView('The slide rule', { position: [-0.12, 0.2, 0.38], target: [-0.12, 0.0, 0.1] });
    stage.addView('The scales', { position: [-0.08, 0.1, 0.27], target: [-0.08, 0.0, 0.1] });
    stage.addView('The desk', { position: [0.04, 0.5, 0.78], target: [0.0, 0.03, 0.04] });
  } else {
    stage.addView('The room', { position: [0, 0.9, 1.1], target: [0, 0.1, -0.25] });
    stage.addView('The board', { position: [0.32, 0.36, -0.24], target: [0.32, 0.3, -0.67] });
    stage.addView('The workers', { position: [0, 0.42, 0.55], target: [0, 0.06, -0.08] });
    stage.addView('The first section', { position: [-0.62, 0.36, -0.1], target: [-0.62, 0.1, -0.54] });
  }
  stage.addView('The letter', w ? { position: [0.85, 0.32, 0.72], target: [0.9, 0, 0.36] } : { position: [0.55, 0.32, 0.42], target: [0.52, 0, 0.1] });
  stage.setView(t ? 'The desk' : r ? 'The slide rule' : 'The room', false);

  stage.onMode((m) => {
    rv?.setInside(m === 'inside');
    tv?.setInside(m === 'inside');
  });

  return {
    frame(dt) {
      tv?.update();
      rv?.update(dt);
      wv?.update();
      letters.frame();
      refresh();
      const act = letters.activity();
      goTo(act ? 'desk' : 'work');
      if (!you.walking) {
        you.setSeated(true);
        you.face(0, 200_000);
        let doing: PersonAction = 'idle';
        if (act) doing = act === 'reading' ? 'read' : 'write';
        else if (t?.current) doing = t.current.step.startsWith('find') ? 'read' : t.current.step === 'add' ? 'think' : 'write';
        else if (r?.current) doing = r.current.step === 'read' ? 'look' : r.current.step === 'point' ? 'write' : 'press';
        else if (w && w.phase === 'fair copy') doing = 'read';
        if (doing !== youDoing) {
          youDoing = doing;
          you.do(doing);
        }
      } else youDoing = '';
    },
    dispose() {
      tv?.dispose();
      rv?.dispose();
      wv?.dispose();
      letters.dispose();
      you.dispose();
    },
  };
}
