/**
 * D6's Code lens: Colossus's program is its switches and plugs. The run
 * (which condition each counter counts, which wheels step, the set total),
 * the scores as they come (all of them drawn, the set total across them, the
 * best marked), the settings found (the setting jacks), the wheel patterns as
 * Bletchley wrote them, and the tape.
 */
import type { ViewContext } from '../../contracts/station';
import { numberInput, section, segmented } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { Colossus, COUNTER_LETTERS, RUNS, standardSetTotal, type RunId } from './colossus';
import { bpChar, patternText, settingText, WHEELS } from './lorenz';
import { CHI_NAMES, WHEEL_NAMES, type D6Model } from './model';
import './d6.css';

export function mountD6Code(el: HTMLElement, _ctx: ViewContext, model: D6Model): { update(): void; dispose(): void } {
  const m = model;
  const col = m.colossus;
  let runId: RunId = '1+2';
  let setTotal = 0;

  // ---- the run -----------------------------------------------------------------------------------------------------
  const runSel = segmented<RunId>({
    label: 'Run',
    value: runId,
    options: [
      { value: '1+2', label: '1+2 break in', title: 'χ1 and χ2, all 1,271 settings' },
      { value: 'short', label: 'short runs χ3–χ5', title: 'needs χ1 and χ2' },
    ],
    onChange: (v) => {
      runId = v;
      render();
    },
  });
  const total = numberInput({ label: 'Set total (>)', value: 0, min: 0, max: 9999, hint: 'Scores over this are printed. 0: the standard (2½σ for the 1+2 run, off for the short runs).', onChange: (v) => (setTotal = v) });
  const switches = h('table', { class: 'd6-switches' });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => m.runColossus(runId, setTotal > 0 ? setTotal : undefined) }, 'Set up and start the run') as HTMLButtonElement;
  const takeBtn = h('button', { class: 'btn', type: 'button', onclick: () => col.run && m.accept(col.run.id) }, 'Take the best score') as HTMLButtonElement;
  const testBtn = h('button', { class: 'btn', type: 'button', onclick: () => m.toTestery() }, 'Send the settings to the Testery') as HTMLButtonElement;
  const autoBtn = h('button', { class: 'btn', type: 'button', onclick: () => m.setAuto(!m.auto) }, '') as HTMLButtonElement;
  const status = h('p', { class: 'd6-p mono' });
  const runSec = section(
    'Colossus’s program: the switches and plugs',
    h('p', { class: 'd6-p' }, 'Colossus does one job: it counts, for each setting of the wheels it steps, the places on the tape where the condition its switches set holds. Set the run up here (the Wrens set the switches and plugs, two minutes), start the tape, and read the scores.'),
    runSel.el,
    total.el,
    switches,
    h('div', { class: 'd6-tools' }, startBtn, takeBtn, testBtn, autoBtn),
    status,
  );

  // ---- the scores --------------------------------------------------------------------------------------------------
  const chart = h('canvas', { class: 'd6-chart', width: 640, height: 200 }) as HTMLCanvasElement;
  const best = h('table', { class: 'd6-best mono' });
  const printout = h('pre', { class: 'd6-print mono' });
  const scoreSec = section('The scores', h('p', { class: 'd6-p' }, 'Every setting’s count, in the order tried: by chance about half the places, give or take a few standard deviations; the right setting stands out. The line is the set total: only scores over it reach the typewriter.'), chart, best, h('h5', null, 'The typewriter'), printout);

  // ---- settings, patterns, tape ------------------------------------------------------------------------------------------
  const jacks = h('div', { class: 'd6-jacks' });
  const jackInputs = CHI_NAMES.map((n, i) => {
    const inp = h('input', { type: 'number', min: 1, max: WHEELS[i].size, class: 'ctl-number mono' }) as HTMLInputElement;
    inp.addEventListener('change', () => {
      const v = Number(inp.value);
      if (v >= 1 && v <= WHEELS[i].size) m.setChi(i + 1, v - 1);
    });
    jacks.append(h('label', { class: 'd6-jack' }, h('span', null, n), inp));
    return inp;
  });
  const others = h('p', { class: 'd6-p mono' });
  const setSec = section('The setting jacks', h('p', { class: 'd6-p' }, 'The settings found (Bletchley numbered the cams from 01). Taking a run’s best score plugs them here; you can set them by hand.'), jacks, others);
  const pats = h('pre', { class: 'd6-pats mono' }, WHEELS.map((w, i) => `${w.name.padEnd(4)} ${String(w.size).padStart(2)}  ${patternText(m.patterns[i])}`).join('\n'));
  const patSec = section('The wheel patterns (this month’s, broken already)', pats);
  const tapeP = h('pre', { class: 'd6-tape mono' });
  const tapeSec = section('The tape (Z, in Bletchley’s letters)', tapeP);

  el.append(h('div', { class: 'd6-code' }, h('div', { class: 'd6-cols' }, h('div', null, runSec, setSec), h('div', null, scoreSec, tapeSec, patSec))));

  // ---- rendering --------------------------------------------------------------------------------------------------------
  let scoreKey = '';
  const drawChart = () => {
    const run = col.run?.id ?? runId;
    const scores = col.scores.filter((s) => s.run === run);
    const key = `${run}:${scores.length}:${col.setTotal}`;
    if (key === scoreKey) return;
    scoreKey = key;
    const g = chart.getContext('2d')!;
    const W = chart.width;
    const H = chart.height;
    g.fillStyle = '#1b1d20';
    g.fillRect(0, 0, W, H);
    const n = RUNS[run].settings * (run === 'short' ? 1 : 1);
    if (!scores.length) {
      g.fillStyle = '#888';
      g.font = '13px sans-serif';
      g.fillText('No scores yet: start a run.', 12, 24);
      return;
    }
    const counts = scores.map((s) => s.count);
    const lo = Math.min(...counts);
    const hi = Math.max(...counts, col.setTotal);
    const y = (c: number) => H - 14 - ((c - lo) / Math.max(1, hi - lo)) * (H - 30);
    const bestScore = col.best(run);
    scores.forEach((s, i) => {
      const x = run === '1+2' ? (i / n) * W : ((s.pass * 3 + s.counter) / (29 * 3)) * W;
      g.fillStyle = s === bestScore ? '#7ee081' : s.printed ? '#ffd27a' : '#5d6d7e';
      g.fillRect(x, y(s.count), Math.max(1, W / n), H - 14 - y(s.count));
    });
    if (col.setTotal > 0) {
      g.strokeStyle = '#ff7a5a';
      g.beginPath();
      g.moveTo(0, y(col.setTotal));
      g.lineTo(W, y(col.setTotal));
      g.stroke();
      g.fillStyle = '#ff7a5a';
      g.font = '11px sans-serif';
      g.fillText(`set total ${col.setTotal}`, 6, y(col.setTotal) - 4);
    }
    g.fillStyle = '#aaa';
    g.font = '11px sans-serif';
    g.fillText(`${scores.length} scores · lowest ${lo} · highest ${Math.max(...counts)}${col.places ? ` · half the places ${Math.round(col.places / 2)}` : ''}`, 6, H - 2);
  };
  const render = () => {
    runSel.set(runId);
    const run = RUNS[runId];
    switches.replaceChildren(
      h('tr', null, h('th', null, 'panel'), h('th', null, 'switch or plug'), h('th', null, 'set to')),
      ...run.switches.map((s) => h('tr', null, h('td', null, s.panel), h('td', null, s.switch), h('td', null, s.set))),
      ...run.conditions.map((c, k) => h('tr', { class: 'cond' }, h('td', null, `counter ${COUNTER_LETTERS[k]}`), h('td', { colspan: 2 }, c))),
    );
    const canRun = m.stage === 'on Colossus' && col.phase !== 'running' && (runId === '1+2' || (m.found['χ1'] !== undefined && m.found['χ2'] !== undefined));
    startBtn.disabled = !canRun;
    takeBtn.disabled = col.phase !== 'done';
    testBtn.disabled = m.stage !== 'on Colossus' || CHI_NAMES.some((n) => m.found[n] === undefined);
    autoBtn.textContent = m.auto ? 'The Newmanry carries on by itself (stop)' : 'Let the Newmanry carry on by itself';
    status.textContent = `${m.doing}${col.phase === 'running' ? ` · pass ${col.pass + 1} of ${col.run!.passes}` : ''}${col.places ? ` · tape ${col.z.length} characters · standard set total ${standardSetTotal(col.places)}` : ''}`;
    drawChart();
    const ranked = col.scores.filter((s) => s.run === (col.run?.id ?? runId)).sort((a, b) => b.count - a.count).slice(0, 6);
    best.replaceChildren(h('tr', null, h('th', null, 'best scores'), h('th', null, 'count'), h('th', null, 'above chance')), ...ranked.map((s) => h('tr', null, h('td', null, Colossus.lineFor(s)), h('td', null, String(s.count)), h('td', null, s.run === '1+2' ? `${col.sigma(s.count).toFixed(1)} σ` : ''))));
    printout.textContent = col.printout.filter((p) => p.doneAt !== null).slice(-24).map((p) => p.text).join('\n') || '(nothing printed yet)';
    CHI_NAMES.forEach((n, i) => {
      const v = m.found[n];
      if (document.activeElement !== jackInputs[i]) jackInputs[i].value = v !== undefined ? String(v + 1) : '';
    });
    const rest = WHEEL_NAMES.slice(5).filter((n) => m.found[n] !== undefined);
    others.textContent = rest.length ? `The Testery: ${rest.map((n) => `${n} ${settingText(m.found[n]!)}`).join(' ')}` : 'The ψ and motor wheels: set by the Testery, by hand, from the de-chi and a crib.';
    const z = col.z.length ? col.z : m.link.current?.cipher ?? new Uint8Array(0);
    const text = Array.from(z.slice(0, 600), bpChar).join('');
    tapeP.textContent = text ? `${text.replace(/(.{60})/g, '$1\n')}${z.length > 600 ? `\n… ${z.length} characters in all` : ''}` : '(no tape yet)';
  };
  render();
  const again = rafThrottle(render);
  const off = m.changed.on(again);
  return {
    update() {},
    dispose() {
      off();
    },
  };
}
