/**
 * D5's Code lens. Nothing here is programmed: this is how the bench is wired
 * and set. The flag's three wires (what sets it, what resets it, which neon is
 * the lamp); the gate and which face it shows, with the three faces side by
 * side (parts, power, time); the opened tube's knob and heater; the figures.
 */
import type { ViewContext } from '../../contracts/station';
import { GATES } from '../../parts/logic/gates';
import { TUBE_6J5 } from '../../parts/tube/model';
import { TELEPHONE_RELAY } from '../../parts/relay/model';
import { section, segmented, select, slider, toggle } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { FACE_KINDS, type FaceName } from './faces';
import type { D5Model, FlagSource } from './model';
import './d5.css';

const SOURCES: { value: FlagSource; label: string; title: string }[] = [
  { value: 'none', label: 'nothing', title: 'not wired' },
  { value: 'line', label: 'the line', title: 'a pulse when a telegram starts coming in' },
  { value: 'read', label: 'READ', title: 'a pulse when your friend presses READ' },
];

export function mountCode(el: HTMLElement, _ctx: ViewContext, model: D5Model): () => void {
  const m = model;
  // ---- the flag -------------------------------------------------------------------------------------
  const setCtl = segmented<FlagSource>({ label: 'SET (A’s grid: stores 1) ←', value: m.wiring.set, options: SOURCES, onChange: (v) => m.setWiring({ set: v }) });
  const resetCtl = segmented<FlagSource>({ label: 'RESET (B’s grid: stores 0) ←', value: m.wiring.reset, options: SOURCES, onChange: (v) => m.setWiring({ reset: v }) });
  const lampCtl = segmented<'0' | '1'>({
    label: 'The lamp on the desk is the neon of',
    value: m.wiring.lamp ? '1' : '0',
    options: [
      { value: '0', label: 'tube A', title: 'lit while tube A conducts' },
      { value: '1', label: 'tube B', title: 'lit while tube B conducts' },
    ],
    onChange: (v) => m.setWiring({ lamp: v === '1' ? 1 : 0 }),
  });
  const flagNow = h('div', { class: 'd5-readout mono' });
  const flagHelp = h(
    'p',
    { class: 'd5-p' },
    'A pulse on a tube’s grid cuts that tube off, so the other conducts: SET (on A’s grid) leaves B conducting, which is 1; RESET (on B’s grid) leaves A conducting, 0. A neon across a tube’s plate resistor glows while that tube conducts. Wire it so the lamp lights when a telegram comes in and goes out when it has been read.',
  );

  // ---- the gate ---------------------------------------------------------------------------------------------
  const kindCtl = select<string>({ label: 'Gate', value: m.faces.kind, options: FACE_KINDS.map((k) => ({ value: k, label: `${k}: ${GATES[k].says}` })), onChange: (v) => m.faces.setKind(v as never) });
  const faceCtl = segmented<FaceName>({
    label: 'Show it as',
    value: m.faces.shown,
    options: [
      { value: 'relay', label: 'relays', title: 'A2’s relay, Shannon’s contacts' },
      { value: 'tube', label: 'tubes', title: 'triodes: inverters and cathode followers' },
      { value: 'symbol', label: 'symbol', title: 'the rule, as drawn today' },
    ],
    onChange: (v) => m.faces.setShown(v),
  });
  const table = h('div', { class: 'd5-faces' });

  // ---- the opened tube ---------------------------------------------------------------------------------------
  const grid = slider({ label: 'Grid', min: -20, max: 0, step: 0.5, value: m.demo.gridVolts, unit: 'V', onInput: (v) => m.demo.setGrid(v), hint: 'The knob on the stand (or ↑ ↓ on the bench).' });
  const heater = toggle({ label: 'Heater', value: m.demo.tube.heater, onChange: (v) => m.demo.setHeater(v), hint: 'Off, the cathode cools in some seconds and nothing flows, whatever the grid says (H on the bench).' });
  const tubeNow = h('div', { class: 'd5-readout mono' });

  // ---- figures -----------------------------------------------------------------------------------------------------
  const T = TUBE_6J5;
  const op = (TELEPHONE_RELAY.tau! / 1000) * Math.log(0.06 / (0.06 - TELEPHONE_RELAY.pullIn)) + TELEPHONE_RELAY.travel! / 1000;
  const figures = h(
    'div',
    { class: 'd5-figs' },
    h('p', { class: 'd5-p' }, `The ${T.id} (one section of the ${'6SN7'}): heater ${T.heaterVolts} V at ${T.heaterAmps} A, ${(T.heaterVolts * T.heaterAmps).toFixed(1)} W, always; ${T.rated.plateAmps * 1000} mA at ${T.rated.plateVolts} V on the plate and ${T.rated.gridVolts} V on the grid; µ ${T.mu}: a volt on the grid counts ${T.mu} on the plate.`),
    h('p', { class: 'd5-p' }, `A flip-flop changes over in about 1 µs, and the counters of 1938 resolved pulses 6.5 µs apart. A telephone relay takes about ${op.toFixed(0)} ms to pull in and 10 ms to let go: ten thousand times slower.`),
  );

  el.append(
    h(
      'div',
      { class: 'd5-code' },
      h(
        'div',
        { class: 'd5-cols' },
        h('div', null, section('The message-waiting flag', flagHelp, setCtl.el, resetCtl.el, lampCtl.el, flagNow), section('The opened tube', grid.el, heater.el, tubeNow)),
        h('div', null, section('One gate, three faces', kindCtl.el, faceCtl.el, table), section('The figures', figures)),
      ),
    ),
  );

  const render = () => {
    setCtl.set(m.wiring.set);
    resetCtl.set(m.wiring.reset);
    lampCtl.set(m.wiring.lamp ? '1' : '0');
    flagNow.textContent = `holds ${m.flag.value} (tube ${m.flag.conductingSide ? 'B' : 'A'} conducts) · lamp ${m.lampOn ? 'LIT' : 'dark'} · ${m.line.calls} telegram${m.line.calls === 1 ? '' : 's'} in · your friend: ${m.friend.phase}`;
    kindCtl.set(m.faces.kind);
    faceCtl.set(m.faces.shown);
    const cmp = m.faces.compare();
    const f = m.faces.followed;
    const fmtT = (t: number | null) => (t === null ? '—' : t < 1000 ? `${t.toFixed(1)} µs` : `${(t / 1000).toFixed(1)} ms`);
    table.replaceChildren(
      h('div', { class: 'd5-face-row head' }, h('span', null, ''), h('span', null, 'made of'), h('span', null, 'power'), h('span', null, 'switches in'), h('span', null, 'last time')),
      ...(['relay', 'tube', 'symbol'] as FaceName[]).map((k) =>
        h(
          'div',
          { class: 'd5-face-row' + (k === m.faces.shown ? ' on' : '') },
          h('span', null, k === 'relay' ? 'relays' : k === 'tube' ? 'tubes' : 'the rule'),
          h('span', null, cmp[k].parts),
          h('span', null, cmp[k].power),
          h('span', null, cmp[k].time),
          h('span', { class: 'mono' }, `${fmtT(f[k])} → ${m.faces.outs[k].value ? 1 : 0}`),
        ),
      ),
    );
    grid.set(m.demo.gridVolts);
    heater.set(m.demo.tube.heater);
    const t = m.demo.tube;
    tubeNow.textContent = `${(t.plateCurrent * 1000).toFixed(2)} mA at ${t.plateVolts.toFixed(0)} V on the plate · ${t.conducting ? 'conducting' : 'cut off'} · cut-off below ${m.demo.cutoffVolts.toFixed(1)} V · cathode ${Math.round(t.temperature() * 100)}% hot`;
  };
  render();
  const again = rafThrottle(render);
  const off = m.changed.on(again);
  // the cathode warms between events: refresh now and then while the lens is open
  const timer = setInterval(again, 250);
  return () => {
    off();
    clearInterval(timer);
  };
}
