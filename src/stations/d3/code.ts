/**
 * D3's Code lens. The adder is not programmable: this is how it is built and
 * set. The two numbers, one column's contact network drawn live (three relays,
 * fourteen contacts, the path the current takes), the relays' timing, and the
 * office's day sheet.
 */
import type { ViewContext } from '../../contracts/station';
import { TELEPHONE_RELAY } from '../../parts/logic/relay-face';
import { numberInput, section, segmented } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { BITS } from './adder';
import type { D3Model } from './model';
import { drawColumn } from './schematic';
import './d3.css';

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: D3Model): () => void {
  const bin = (n: number, w: number) => n.toString(2).padStart(w, '0');
  const aIn = numberInput({ label: 'A', value: model.adder.a, min: 0, max: 15, hint: 'Sets the four A switches at once (8s 4s 2s 1s).', onChange: (v) => model.setA(v) });
  const bIn = numberInput({ label: 'B', value: model.adder.b, min: 0, max: 15, onChange: (v) => model.setB(v) });
  const readout = h('div', { class: 'd3-readout mono' });

  let column = 1;
  const canvas = h('canvas', { class: 'd3-schematic', width: 640, height: 360 }) as HTMLCanvasElement;
  const colCtl = segmented<string>({
    label: 'Column',
    value: String(column),
    options: Array.from({ length: BITS }, (_, i) => ({ value: String(i), label: `${i} (${1 << i}s)`, title: i === 0 ? 'a half adder: no carry comes in' : 'a full adder: A, B and the carry in' })),
    onChange: (v) => {
      column = Number(v);
      draw();
    },
  });
  const sheetBox = h('div', { class: 'd3-sheet' });

  const draw = () => {
    const c = model.adder.columns[column];
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawColumn(ctx, c.adder, {
      column,
      w: canvas.width,
      h: canvas.height,
      carryTo: column < BITS - 1 ? `carry relay C${column + 1}` : `lamp S${BITS}`,
      title: column === 0 ? 'Column 0: a half adder on relays A0 and B0' : `Column ${column}: a full adder on relays A${column}, B${column} and the carry relay C${column}`,
    });
  };
  const render = () => {
    const a = model.adder;
    aIn.set(a.a);
    bIn.set(a.b);
    readout.textContent = `${bin(a.a, 4)} + ${bin(a.b, 4)} → lamps ${bin(a.value(), 5)} = ${a.value()}${model.last ? `   (settled in ${model.last.settleMs.toFixed(1)} ms)` : ''}`;
    draw();
    sheetBox.replaceChildren(
      ...model.sheet.lines.map((l) =>
        h(
          'div',
          { class: 'd3-line' + (l.done ? ' done' : '') },
          h('span', null, l.done ? '✓' : '·'),
          h('span', null, l.label),
          h('span', { class: 'mono' }, `+${l.add}`),
          h('span', { class: 'mono' }, l.total !== null ? `= ${l.total} (${bin(l.total, 5)})` : ''),
          h('span', { class: 'dim' }, l.by ? `by ${l.by}` : ''),
        ),
      ),
    );
  };
  const P = TELEPHONE_RELAY;
  const operate = (P.tau! / 1000) * Math.log(0.06 / (0.06 - P.pullIn)) + P.travel! / 1000;
  const timing = h(
    'div',
    { class: 'd3-timing' },
    h('p', null, `Each relay pulls in about ${operate.toFixed(0)} ms after its coil is fed and lets go about 10 ms after it is cut off. A switch works its input relay; the column’s contacts then feed the next column’s carry relay, which takes another relay time before the next column can use the carry.`),
    h('p', null, `The worst case is a carry that runs the whole way (15 + 1): the input relays, then C1, C2 and C3 one after another, about ${(operate * 4).toFixed(0)} ms in all. Set the time bar to 1/100× and watch it ripple.`),
  );
  el.append(
    h(
      'div',
      { class: 'd3-code' },
      h(
        'div',
        { class: 'd3-cols' },
        h('div', null, section('The two numbers', aIn.el, bIn.el, readout), section('The relays’ time', timing), section('The day sheet', sheetBox)),
        h('div', null, section('One column, as its contacts', colCtl.el, canvas, h('div', { class: 'dim d3-small' }, 'A contact drawn closed is touching; ′ marks a back contact (closed at rest). Orange: the path the current takes now.'))),
      ),
    ),
  );
  render();
  const again = rafThrottle(render);
  const offs = [model.changed.on(again)];
  // follow the lamps and contacts every frame while the lens is open (the ripple lasts milliseconds)
  let sig = '';
  let raf = requestAnimationFrame(function tick() {
    const a = model.adder;
    const s = `${a.a},${a.b},${a.lamps().join('')},${a.carryStates().join('')},${a.columns[column].adder.network.contacts.map((c) => (c.sw.closed ? 1 : 0)).join('')}`;
    if (s !== sig) {
      sig = s;
      render();
    }
    raf = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(raf);
    offs.forEach((o) => o());
  };
}
