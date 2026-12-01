/**
 * A3b's Code lens. The typewriter is not programmable: this shows how it is
 * set up. The keyboard's four banks; the typebar basket drawn from above with
 * every bar in its place (Yasuoka and Yasuoka's Fig. 11), lighting as bars
 * swing; how far apart the bars of the commonest letter pairs are; the line;
 * and the auto-typist's speed.
 */
import type { ViewContext } from '../../contracts/station';
import { SHOLES_GLIDDEN_BANKS, SG_PARAGRAPH } from '../../parts/keyboard';
import { section, slider } from '../../ui/controls';
import { h } from '../../ui/dom';
import type { TypewriterModel } from './model';

/** Common English pairs and their frequency per thousand pairs (Griffith 1949, as Yasuoka and Yasuoka give them). */
const PAIRS: [string, number][] = [
  ['TH', 31.28],
  ['ER', 28.63],
  ['HE', 25.75],
  ['IN', 21.67],
  ['AN', 19.61],
  ['IT', 18.49],
  ['AT', 17.93],
  ['EN', 17.86],
  ['ET', 17.79],
  ['ON', 17.49],
  ['ES', 16.73],
  ['OR', 15.3],
  ['AR', 14.67],
  ['TO', 14.01],
  ['ED', 13.92],
  ['ST', 13.84],
];

export function mountTypewriterCode(el: HTMLElement, ctx: ViewContext, model: TypewriterModel): () => void {
  // the keyboard
  const banks = h(
    'div',
    { class: 'mono', style: 'display:grid; gap:4px; margin:6px 0 2px;' },
    SHOLES_GLIDDEN_BANKS.map((bank, r) =>
      h(
        'div',
        { style: `padding-left:${[0, 0.62, -0.25, 0.07][r] * 26 + 8}px; display:flex; gap:4px;` },
        bank.map((c) =>
          h(
            'span',
            {
              style:
                'display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; border:1px solid var(--line, #5a5040); background:#f4f1e6; color:#16130f; font-weight:700; font-size:12px;',
              title: c === SG_PARAGRAPH ? 'the paragraph mark' : c,
            },
            c,
          ),
        ),
      ),
    ),
  );

  // the basket, from above
  const size = 300;
  const canvas = h('canvas', { width: size, height: size, style: `width:${size}px; height:${size}px; display:block;` }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  const drawBasket = () => {
    g.clearRect(0, 0, size, size);
    const c = size / 2;
    const R = size * 0.4;
    g.strokeStyle = '#8a6a2c';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(c, c, R, 0, Math.PI * 2);
    g.stroke();
    g.font = '700 13px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const n = model.basket.bars.length;
    for (const b of model.basket.bars) {
      // plan: front (+z) is down the page, back up; x to the right
      const x = c + Math.sin(b.theta) * R;
      const y = c + Math.cos(b.theta) * R;
      const st = model.basket.state(b);
      const s = model.basket.swingAt(b);
      g.strokeStyle = st === 'tangled' ? '#ff5a5a' : st === 'rest' ? 'rgba(200,190,170,0.35)' : '#6fd3ff';
      g.lineWidth = st === 'rest' ? 1 : 2.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (c - x) * Math.max(0.12, s), y + (c - y) * Math.max(0.12, s));
      g.stroke();
      g.fillStyle = st === 'tangled' ? '#ff5a5a' : st === 'rest' ? '#e8dfca' : '#6fd3ff';
      const lx = c + Math.sin(b.theta) * (R + 14);
      const ly = c + Math.cos(b.theta) * (R + 14);
      g.fillText(b.char, lx, ly);
    }
    g.fillStyle = 'rgba(232,223,202,0.6)';
    g.font = '11px sans-serif';
    g.fillText('back', c, 10);
    g.fillText('front (keyboard)', c, size - 8);
    g.fillText(`${n} bars`, c, c);
  };

  // the pairs
  const table = h('table', { class: 'mono', style: 'border-collapse:collapse; font-size:12px; margin-top:4px;' });
  table.append(h('tr', null, h('th', { style: 'text-align:left; padding:2px 8px;' }, 'pair'), h('th', { style: 'padding:2px 8px;' }, 'per 1000'), h('th', { style: 'padding:2px 8px;' }, 'bars apart'), h('th', { style: 'padding:2px 8px;' }, 'degrees')));
  for (const [pair, freq] of PAIRS) {
    const d = model.basket.slotDistance(pair[0], pair[1]);
    const deg = Math.round(model.basket.angleBetween(pair[0], pair[1]));
    table.append(
      h(
        'tr',
        { style: d <= 2 ? 'color:#ffb347' : '' },
        h('td', { style: 'padding:2px 8px;' }, pair),
        h('td', { style: 'padding:2px 8px; text-align:right;' }, freq.toFixed(2)),
        h('td', { style: 'padding:2px 8px; text-align:right;' }, String(d)),
        h('td', { style: 'padding:2px 8px; text-align:right;' }, `${deg}°`),
      ),
    );
  }

  const sp = model.carriage.spec;
  const typist = slider({
    label: 'Auto-typist',
    min: 10,
    max: 60,
    step: 1,
    value: Math.round(model.typistWpm),
    unit: 'wpm',
    hint: 'About 30 words a minute is what telegraph operators reached on it.',
    onInput: (v) => (model.typistWpm = v),
  });

  el.append(
    section('The keyboard: four banks of eleven, capitals only', banks, h('p', { class: 'dim' }, 'No 1 and no 0: typists used I and O. No shift: lower case came with the Remington No. 2 in 1878.')),
    section(
      'The typebar basket, seen from above',
      canvas,
      h(
        'p',
        { class: 'dim' },
        'Each bar hangs from the ring and swings up to the printing point in the middle. Bars light as they swing; red ones are tangled. The order is Yasuoka and Yasuoka’s, from surviving machines.',
      ),
    ),
    section(
      'How far apart are the commonest pairs?',
      table,
      h('p', { class: 'dim' }, 'TH, the commonest pair, is opposite across the ring; ER, the next, is only two bars apart (marked). Try typing E R quickly, then T H.'),
    ),
    section(
      'The line',
      h(
        'p',
        null,
        `${sp.columns} letter spaces of ${sp.pitchMm} mm, lines ${sp.lineMm} mm apart, the bell ${sp.columns - (sp.bellAt ?? sp.columns)} spaces before the margin, ${sp.pageLines} lines to a sheet (assumed figures).`,
      ),
    ),
    section('The auto-typist', typist.el),
  );

  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    drawBasket();
  };
  loop();
  void ctx;
  return () => cancelAnimationFrame(raf);
}
