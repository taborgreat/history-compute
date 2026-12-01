/**
 * E3's Code lens: nothing here is programmed, so this is how the bench is set
 * up. The NAND gate's switches and the side-by-side of the three (what each is
 * made of, its size, its power, its speed, with sources); the three flags'
 * wiring, done by hand one flag at a time; the opened transistor's knob.
 */
import type { ViewContext } from '../../contracts/station';
import { section, select, slider } from '../../ui/controls';
import { clear, h, rafThrottle } from '../../ui/dom';
import type { FlagSource } from './flags';
import type { E3Model } from './model';
import { TECHS, TECH_NAME, type Tech } from './nand';
import './e3.css';

const SOURCES: { value: FlagSource; label: string }[] = [
  { value: 'none', label: 'nothing (not wired)' },
  { value: 'line', label: 'the line watcher (a telegram starts)' },
  { value: 'read', label: 'READ (on your friend’s desk)' },
];

function fmtT(t: number | null): string {
  if (t === null) return '—';
  if (t >= 1000) return `${(t / 1000).toFixed(2)} ms`;
  if (t >= 1) return `${t.toFixed(2)} µs`;
  return `${(t * 1000).toFixed(0)} ns`;
}
function fmtW(w: number): string {
  return w >= 1 ? `${w.toFixed(2)} W` : w >= 0.001 ? `${(w * 1000).toFixed(1)} mW` : `${(w * 1e6).toFixed(0)} µW`;
}

export function mountE3Code(el: HTMLElement, ctx: ViewContext, model: E3Model): () => void {
  const m = model;
  const root = h('div', { class: 'e3-code' });
  el.append(root);

  // ---- the NAND, three ways ---------------------------------------------------------------------------------
  const swA = h('button', { class: 'btn', onclick: () => m.nand.setInput(0, !m.nand.inputs[0].value) });
  const swB = h('button', { class: 'btn', onclick: () => m.nand.setInput(1, !m.nand.inputs[1].value) });
  const outs = h('div', { class: 'e3-outs mono' });
  const table = h('table', { class: 'e3-table' });
  const nandSec = section(
    'One NAND gate, made three ways',
    h('div', { class: 'e3-note' }, 'The same two switches feed all three. The output is 0 only when both inputs are 1. Throw them and watch each follow in its own time (the Wire lens shows the three outputs).'),
    h('div', { class: 'e3-row' }, swA, swB, outs),
    table,
  );

  // ---- the flags, wired by hand -------------------------------------------------------------------------------
  const flagRows = TECHS.map((t) => {
    const setSel = select<FlagSource>({ label: 'SET ←', value: m.flags.wiring[t].set, options: SOURCES, onChange: (v) => m.setWiring(t, { set: v }) });
    const resetSel = select<FlagSource>({ label: 'RESET ←', value: m.flags.wiring[t].reset, options: SOURCES, onChange: (v) => m.setWiring(t, { reset: v }) });
    const status = h('div', { class: 'e3-note mono' });
    const box = h(
      'div',
      { class: 'e3-flag' },
      h('h5', null, `The flag of ${TECH_NAME[t]}`),
      setSel.el,
      resetSel.el,
      h('div', { class: 'e3-row' }, h('button', { class: 'btn', onclick: () => m.pulse(t, 'set') }, 'SET it'), h('button', { class: 'btn', onclick: () => m.pulse(t, 'reset') }, 'RESET it')),
      status,
    );
    return { t, setSel, resetSel, status, box };
  });
  const flagSec = section(
    'The “message waiting” flag, three ways: wire each by hand',
    h('div', { class: 'e3-note' }, 'A relay that holds itself in through its own contact; Eccles and Jordan’s pair of triodes; the same pair of transistors. Each has two inputs: a pulse on SET stores 1 (the lamp lights), a pulse on RESET stores 0. Wire each one: what pulses it, and when.'),
    h('div', { class: 'e3-flags' }, ...flagRows.map((r) => r.box)),
    h(
      'div',
      { class: 'e3-row' },
      h('button', { class: 'btn primary', onclick: () => m.adapter.carry?.() }, 'The far office sends the telegram'),
      h('button', { class: 'btn', onclick: () => m.readNow() }, 'Your friend reads it now'),
      h('button', { class: 'btn', onclick: () => m.pressRead() }, 'Press READ'),
    ),
  );

  // ---- the opened transistor ------------------------------------------------------------------------------------
  const knob = slider({ label: 'Base knob', min: 0, max: 5, step: 0.05, value: m.demo.driveVolts, unit: 'V', onInput: (v) => m.demo.setDrive(v) });
  const demoOut = h('div', { class: 'e3-note mono' });
  const demoSec = section('The opened transistor', h('div', { class: 'e3-note' }, 'The knob drives the base through 4.7 kΩ; a 5 V, 25 mA lamp sits in the collector. A few tens of microamps into the base set a collector current β times larger, until the lamp takes all it can (saturated).'), knob.el, demoOut);

  root.append(h('div', { class: 'e3-cols' }, h('div', null, nandSec, demoSec), flagSec));

  const render = () => {
    const n = m.nand;
    swA.textContent = `Switch A: ${n.inputs[0].value ? 1 : 0}`;
    swB.textContent = `Switch B: ${n.inputs[1].value ? 1 : 0}`;
    outs.textContent = `out: relays ${+n.outs.relay.value} · tubes ${+n.outs.tube.value} · transistors ${+n.outs.transistor.value} · the rule ${+n.outs.symbol.value}`;
    clear(table);
    table.append(
      h('tr', null, ['made of', 'parts', 'size', 'power now', 'power', 'followed in', 'speed', 'source'].map((x) => h('th', null, x))),
      ...n.compare().map((r) =>
        h(
          'tr',
          null,
          h('td', null, TECH_NAME[r.tech]),
          h('td', null, r.parts),
          h('td', null, r.size),
          h('td', { class: 'mono' }, fmtW(r.wattsNow)),
          h('td', null, r.power),
          h('td', { class: 'mono' }, fmtT(r.followedUs)),
          h('td', null, r.speed),
          h('td', { class: 'dim' }, r.source),
        ),
      ),
    );
    for (const r of flagRows) {
      const t: Tech = r.t;
      r.setSel.set(m.flags.wiring[t].set);
      r.resetSel.set(m.flags.wiring[t].reset);
      const rec = m.flags.records[t];
      const w = m.flags.flags[t].watts();
      const p = m.flags.flags[t].parts();
      r.status.textContent = `${m.flags.lit(t) ? 'LIT' : 'dark'} · lit in ${fmtT(rec.setTook)} · ${fmtW(w.flag)} (+ lamp ${fmtW(w.lamp)}) · ${p.list}: ${p.joints} joints`;
    }
    const tr = m.demo.transistor;
    knob.set(m.demo.driveVolts);
    demoOut.textContent = `base ${(tr.ib * 1e6).toFixed(1)} µA · collector ${(tr.ic * 1e3).toFixed(2)} mA · ${tr.region}${tr.region === 'active' && tr.ib > 1e-9 ? ` · gain ${(tr.ic / tr.ib).toFixed(0)}` : ''}`;
  };
  const refresh = rafThrottle(render);
  const off = m.changed.on(refresh);
  render();
  void ctx;
  return off;
}
