/**
 * A5's Code lens. The teleprinter is not programmable: this shows how it is
 * set up. The line (code, framing, speed), the far receiver's clock (to see
 * what start-stop absorbs and lockstep does not), the code table drawn as the
 * tape punches it, your tape as a grid of holes to read by eye, and the
 * operator's speed.
 */
import { fiveUnitName, tapeRow5 } from '../../codes';
import type { ViewContext } from '../../contracts/station';
import { bitGrid, section, slider, type BitGrid } from '../../ui/controls';
import { h } from '../../ui/dom';
import { charUs, lineSpeed, unitUs } from './common';
import type { TeleprinterModel } from './model';

export function mountTeleprinterCode(el: HTMLElement, _ctx: ViewContext, model: TeleprinterModel): () => void {
  const cfg = model.config;
  const code = cfg.code;
  const sp = lineSpeed(cfg);
  const units = cfg.framing === 'lockstep' ? '5 units (no start, no stop)' : `1 start + 5 + ${cfg.format.stopBits} stop = ${1 + 5 + cfg.format.stopBits} units`;

  const line = section(
    'The line',
    h(
      'p',
      null,
      `${code.name === 'US TTY' ? 'ITA2 letters with the US Teletype figures' : code.name === 'Murray' ? 'Murray’s code' : 'ITA2'}; ${cfg.framing}; ${cfg.format.baud} baud (a unit is ${(unitUs(cfg.format) / 1000).toFixed(1)} ms); ${units}, ${(charUs(cfg) / 1000).toFixed(0)} ms a character; ${Math.round(sp.cpm)} characters, about ${Math.round(sp.wpm)} words, a minute. ${cfg.exchange ? 'Dialled through the telex exchange.' : 'A private wire.'} ${Math.round(cfg.lineAmps * 1000)} mA neutral loop on ${cfg.lineVolts} V.`,
    ),
    slider({
      label: 'Far receiver’s clock',
      min: -6,
      max: 6,
      step: 0.5,
      value: model.clockError * 100,
      unit: '%',
      format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} % ${v > 0 ? 'fast' : v < 0 ? 'slow' : ''}`,
      hint:
        cfg.framing === 'lockstep'
          ? 'Lockstep: the far distributor slides off the units a little more every character. Even 1 % garbles a sentence; then put it back in phase.'
          : 'Start-stop: the far cam starts afresh on every start unit, so it only has to keep time for one character. A few per cent changes nothing.',
      onInput: (v) => (model.clockError = v / 100),
    }).el,
    cfg.framing === 'lockstep' ? h('button', { class: 'btn', onclick: () => model.rephase() }, 'Put the far distributor back in phase') : null,
  );

  // the code table, as the punch makes it
  const tbl = h('table', { class: 'mono', style: 'border-collapse:collapse; font-size:12px;' });
  tbl.append(
    h(
      'tr',
      null,
      ['#', 'units 1–5', 'tape', 'letters', 'figures'].map((t) => h('th', { style: 'padding:1px 8px; text-align:left;' }, t)),
    ),
  );
  const rows: HTMLElement[] = [];
  for (let c = 0; c < 32; c++) {
    const unitsStr = [0, 1, 2, 3, 4].map((k) => ((c >> k) & 1 ? '1' : '0')).join('');
    const r = h(
      'tr',
      null,
      h('td', { style: 'padding:1px 8px;' }, String(c)),
      h('td', { style: 'padding:1px 8px;' }, unitsStr),
      h('td', { style: 'padding:1px 8px; white-space:pre; background:#ece2bd; color:#1a1712;' }, tapeRow5(c, { hole: '●', blank: '·', feed: '•' })),
      h('td', { style: 'padding:1px 8px;' }, fiveUnitName(code, c, 'letters')),
      h('td', { style: 'padding:1px 8px;' }, fiveUnitName(code, c, 'figures')),
    );
    rows.push(r);
    tbl.append(r);
  }
  const table = section(`The code both ends share: ${code.name}`, h('p', { class: 'dim' }, 'Unit 1 goes first on the line and is the hole nearest the edge. The row lit is the last one the far machine selected.'), tbl);

  // your tape, as holes
  const tapeBox = h('div', null);
  let grid: BitGrid | null = null;
  let gridKey = '';
  const drawTape = () => {
    const t = model.tape;
    const key = `${t.version}|${t.length}`;
    if (key === gridKey) return;
    gridKey = key;
    tapeBox.innerHTML = '';
    const from = Math.max(0, t.length - 28);
    const n = t.length - from;
    if (!n) {
      tapeBox.append(h('p', { class: 'dim' }, 'Nothing punched yet. Switch to LOCAL and type, or turn the punch on.'));
      return;
    }
    let k: 'letters' | 'figures' = 'letters';
    const names: string[] = [];
    for (let i = 0; i < t.length; i++) {
      const c = t.row(i);
      names.push(c === 0 ? 'blank' : fiveUnitName(code, c, k));
      if (c === code.ltrs) k = 'letters';
      if (c === code.figs) k = 'figures';
    }
    grid = bitGrid({
      rows: n,
      cols: 6,
      look: 'hole',
      cell: 13,
      get: (r, c) => {
        if (c === 2) return true; // the feed hole
        const ch = c < 2 ? c : c - 1;
        return t.holes(from + r)[ch];
      },
      colLabel: (c) => (c === 2 ? '•' : String(c < 2 ? c + 1 : c)),
      rowLabel: (r) => names[from + r].padStart(5, ' '),
    });
    tapeBox.append(grid.el);
  };
  const tapeSec = section('Your tape (the newest rows at the bottom)', tapeBox);

  const operator = section(
    'The operator',
    slider({ label: 'Typing speed', min: 20, max: 60, step: 1, value: cfg.operatorWpm, unit: 'wpm', hint: 'Six characters to the word, as teleprinter speeds were rated.', onInput: (v) => (cfg.operatorWpm = v) }).el,
  );

  el.append(line, table, tapeSec, operator);
  drawTape();
  let lastHi = -1;
  const timer = setInterval(() => {
    drawTape();
    const c = model.far.lastCode ?? -1;
    if (c !== lastHi) {
      if (lastHi >= 0) rows[lastHi].style.background = '';
      if (c >= 0) rows[c].style.background = 'rgba(111,211,255,0.25)';
      lastHi = c;
    }
  }, 250);
  void grid;
  return () => clearInterval(timer);
}
