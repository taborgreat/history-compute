/**
 * A2's Code lens: the telegraph is not programmable, so this is how it is set
 * up: the code both ends share, the speed, the line, the battery, the relay
 * and repeaters (v1, v2) or the duplex balance (v3). A live check says whether
 * the current that reaches the far end is enough to work what is there.
 */
import { AMERICAN_MORSE, INTERNATIONAL_MORSE, type MorseVariant } from '../../codes';
import type { ViewContext } from '../../contracts/station';
import { fmtAmps } from '../../parts/relay/model';
import { LINE_WIRES } from '../../parts/wire/model';
import { h } from '../../ui/dom';
import { section, segmented, slider, toggle } from '../../ui/controls';
import type { TelegraphModel } from './model';
import type { QuadModel } from './quad';
import type { SimplexModel } from './simplex';
import { prettyCode } from './view-shared';
import './a2.css';

export function mountConfig(el: HTMLElement, _ctx: ViewContext, model: TelegraphModel): () => void {
  const cfg = model.config;
  const check = h('div', { class: 'a2-check' });
  const table = h('div', { class: 'a2-table' });
  const quad = model.kind === 'quadruplex';

  const code = section(
    'The code both ends share',
    segmented<MorseVariant>({
      label: 'Morse',
      value: cfg.variant,
      options: [
        { value: 'american', label: 'American', title: 'Morse and Vail’s code, used on American lines (Pope 1891)' },
        { value: 'international', label: 'International', title: 'The European code of 1851, later the ITU’s' },
      ],
      onChange: (v) => model.configure({ variant: v }),
    }).el,
    slider({
      label: 'Speed',
      min: 5,
      max: 25,
      value: cfg.wpm,
      unit: 'words a minute',
      hint: 'The speed the operator keys at and the clerk expects (PARIS words).',
      onInput: (v) => model.configure({ wpm: v }),
    }).el,
  );

  const wire = quad ? LINE_WIRES['iron-no9'] : LINE_WIRES[model.version === 'v1' ? 'copper-no16' : 'iron-no9'];
  const line = section(
    'The line',
    slider({
      label: 'Length',
      min: 1,
      max: 500,
      value: cfg.miles,
      unit: 'miles',
      format: (v) => `${v} miles · ${Math.round(v * wire.ohmsPerMile)} Ω`,
      hint: `${wire.name}, about ${wire.ohmsPerMile} Ω a mile; the earth is the return. Washington to Baltimore is about 40.`,
      onInput: (v) => model.configure({ miles: v }),
    }).el,
    slider({
      label: quad ? 'Battery (short end)' : 'Battery',
      min: 1,
      max: quad ? 30 : 100,
      value: cfg.cells,
      unit: 'Grove cells',
      format: (v) => (quad ? `${v} + ${v * 3} cells · ${(v * 1.956).toFixed(1)} / ${(v * 4 * 1.956).toFixed(1)} V` : `${v} cells · ${(v * 1.956).toFixed(1)} V`),
      hint: quad ? 'The long end has three times as many cells (Prescott 1878).' : 'Grove cells, 1.956 V each; Morse’s 1844 line had eighty.',
      onInput: (v) => model.configure({ cells: v }),
    }).el,
  );

  if (!quad) {
    line.append(
      toggle({
        label: 'Relay at Baltimore',
        value: cfg.relay,
        hint: 'In: the line works a 150 Ω relay, whose contact closes a local circuit for the instrument. Out: the instrument itself is in the line.',
        onChange: (v) => model.configure({ relay: v }),
      }).el,
      segmented<string>({
        label: 'Repeaters along the line',
        value: String(cfg.repeaters),
        options: ['0', '1', '2', '3'].map((v) => ({ value: v, label: v })),
        hint: 'Each repeater is a relay with its own battery: it starts a fresh current down the next section.',
        onChange: (v) => model.configure({ repeaters: Number(v) }),
      }).el,
    );
  } else {
    line.append(
      slider({
        label: 'Artificial line',
        min: 25,
        max: 200,
        step: 5,
        value: Math.round(cfg.balance * 100),
        format: (v) => `${v}% of the balancing value`,
        hint: 'The duplex works only while the artificial line matches the real one: then each end’s relays feel nothing of its own sending.',
        onInput: (v) => model.configure({ balance: v / 100 }),
      }).el,
    );
  }

  const tableSection = section('The code', table);
  const refresh = () => {
    const title = tableSection.querySelector('.ctl-title');
    if (title) title.textContent = `The code: ${cfg.variant === 'american' ? 'American' : 'International'} Morse`;
    check.replaceChildren(...(model.kind === 'quadruplex' ? quadCheck(model) : simplexCheck(model)));
    const t = cfg.variant === 'american' ? AMERICAN_MORSE : INTERNATIONAL_MORSE;
    table.replaceChildren(...Object.entries(t).map(([ch, c]) => h('span', null, h('b', null, ch), ' ', prettyCode(c))));
  };
  refresh();
  const off = model.changed.on(refresh);
  const rebuilt = model.kind === 'simplex' ? model.rebuilt.on(refresh) : () => {};

  el.append(
    h(
      'div',
      { class: 'a2-code' },
      h('div', { class: 'a2-cols' }, h('div', null, code, section('What reaches the far end', check)), h('div', null, line)),
      tableSection,
    ),
  );
  return () => {
    off();
    rebuilt();
  };
}

/** With the key down, the steady current in each section and whether what is at its end will pull in. */
function simplexCheck(m: SimplexModel): HTMLElement[] {
  const net = m.net;
  const out: HTMLElement[] = [];
  net.sections.forEach((s, k) => {
    const last = k === net.sections.length - 1;
    const relay = !last ? net.repeaters[k] : net.office?.relay;
    const coil = relay ? relay.coils[0].ohms : net.instrument.coil.ohms;
    const pullIn = relay ? relay.magnet.pullIn : net.instrument.magnet.pullIn;
    const i = s.battery.volts / (s.battery.ohms + s.line.ohms + coil);
    const what = !last ? `repeater ${k + 1}` : relay ? 'the Baltimore relay' : `the ${m.version === 'v1' ? 'register' : 'sounder'} (in the line)`;
    const ok = i >= pullIn;
    out.push(
      h(
        'p',
        null,
        net.sections.length > 1 ? `Section ${k + 1}: ` : 'With the key down, ',
        `${s.battery.cells} cells (${s.battery.volts.toFixed(1)} V) through ${Math.round(s.line.ohms)} Ω of line and ${Math.round(coil)} Ω of coil: `,
        h('b', null, fmtAmps(i)),
        ` reaches ${what}, which pulls in at ${fmtAmps(pullIn)}. `,
        h('span', { class: ok ? 'ok' : 'bad' }, ok ? `It works (${(i / pullIn).toFixed(1)}×).` : 'Too weak: nothing will move.'),
      ),
    );
  });
  if (net.office) {
    const ob = net.office.battery;
    const i = ob.volts / (ob.ohms + net.instrument.coil.ohms);
    out.push(
      h(
        'p',
        null,
        `The relay’s contact closes the local circuit: ${ob.cells} cell (${ob.volts.toFixed(2)} V) through the ${Math.round(net.instrument.coil.ohms)} Ω ${m.version === 'v1' ? 'register magnet' : 'sounder'}: `,
        h('b', null, fmtAmps(i)),
        `, against the ${fmtAmps(net.instrument.magnet.pullIn)} it needs.`,
      ),
    );
  }
  return out;
}

/** The weak and strong currents the far end feels, against the relays' settings. */
function quadCheck(q: QuadModel): HTMLElement[] {
  const B = q.ends.B;
  const rBat = B.short.ohms + B.compensation.ohms;
  const X = q.balancingOhms() + 200;
  const drive = (volts: number) => {
    const iBat = volts / (rBat + X / 2);
    return (iBat / 2) * (1 + rBat / (rBat + X));
  };
  const weak = drive(B.short.volts);
  const strong = drive(B.short.volts + B.long.volts);
  const p = B.polarRelay.magnet;
  const n = B.neutralRelay.magnet;
  const okP = weak >= p.pullIn;
  const okN = weak < n.dropOut && strong >= n.pullIn;
  return [
    h('p', null, 'With the duplex balanced, each end’s relays feel only the far end’s battery: ', h('b', null, fmtAmps(weak)), ' from the short end, ', h('b', null, fmtAmps(strong)), ' from the whole battery, in either direction.'),
    h('p', null, `The polar relay is thrown by ${fmtAmps(p.pullIn)} either way: `, h('span', { class: okP ? 'ok' : 'bad' }, okP ? 'it follows the direction at both strengths.' : 'the weak current is too weak for it.')),
    h(
      'p',
      null,
      `The neutral relay pulls in at ${fmtAmps(n.pullIn)} and lets go below ${fmtAmps(n.dropOut)}: `,
      h('span', { class: okN ? 'ok' : 'bad' }, okN ? 'it tells strong from weak.' : 'it cannot tell strong from weak at these settings.'),
    ),
    h('p', null, `Artificial line: ${Math.round(B.artificialLine.ohms)} Ω (balance at ${Math.round(q.balancingOhms())} Ω).`),
  ];
}
