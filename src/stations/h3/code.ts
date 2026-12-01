/**
 * H3's Code lens: Ethernet isn't programmable, so this is how it is set up:
 * the version's figures, what is in a frame, the load (which stations send,
 * what size, how hard), and Metcalfe and Boggs's 1976 estimate beside the
 * live measurement.
 */
import { formatDuration } from '../../core/time';
import { frameBits, frameTime, metcalfeBoggsEfficiency } from '../../systems/net';
import { section, slider } from '../../ui/controls';
import { h, rafThrottle } from '../../ui/dom';
import { YOU, type H3Model } from './model';
import './h3.css';

export function mountConfig(el: HTMLElement, model: H3Model): () => void {
  const spec = model.spec;
  const v1 = model.version === 'v1';
  const cfg = model.config;
  const bitUs = 1e6 / spec.bitsPerSecond;
  const endToEnd = model.segment.endToEnd;
  const figures = h(
    'table',
    { class: 'h3-table' },
    row('Data rate', v1 ? '2.94 Mbit/s (a bit every 340 ns: two ticks of the Alto’s 170 ns clock)' : '10 Mbit/s, Manchester encoded (a bit every 100 ns)'),
    row('Cable', `${model.segment.lengthM} m of coax${v1 ? ' (up to 1 km)' : ' (one segment; up to 2.5 km with repeaters)'}, signals at 0.77 c: ${formatDuration(endToEnd)} end to end`),
    row('Before each frame', v1 ? 'a single sync bit' : '64-bit preamble (10101010 … 10101011), 6.4 µs'),
    row('Addresses', v1 ? '8 bits, in octal, set by wires on each Alto; 0 = everyone' : '48 bits (six bytes)'),
    row('Type, check', `16-bit type; ${spec.crcBits}-bit CRC`),
    row('Frame', v1 ? `${spec.minFrameBits} bits (no data) to ${spec.maxFrameBits} bits (a full Pup; Metcalfe and Boggs kept packets "near 4000 bits")` : '64 to 1518 bytes (46 to 1500 of data)'),
    row('Gap between frames', v1 ? `"only a few bit times": ${spec.gapUs.toFixed(2)} µs here (4 bits, assumed)` : '9.6 µs (96 bit times)'),
    row('On a collision', `jam ${spec.jamUs} µs${v1 ? '' : ' (32 bits)'}, stop, wait r slots of ${spec.slotUs} µs, r random in 0 … 2^min(n, ${spec.backoffLimit}) − 1 after the n-th collision; give up after ${spec.attemptLimit}`),
    row('Bit time · slot', `${(bitUs * 1000).toFixed(0)} ns · ${spec.slotUs} µs (${Math.round(spec.slotUs / bitUs)} bit times)`),
  );

  const layout = h(
    'div',
    { class: 'h3-frame' },
    (v1
      ? [
          ['sync', 1],
          ['destination', 8],
          ['source', 8],
          ['type', 16],
          ['data (16-bit words)', 0],
          ['CRC', 16],
        ]
      : [
          ['preamble', 64],
          ['destination', 48],
          ['source', 48],
          ['type', 16],
          ['data: 46–1500 bytes', 0],
          ['CRC', 32],
        ]
    ).map(([name, bits]) => h('span', { class: 'h3-field' + (bits === 0 ? ' data' : ''), style: bits ? `flex:${Math.max(1, Math.log2(Number(bits) + 1))}` : 'flex:6' }, h('b', null, String(name)), bits ? h('small', null, `${bits} bits`) : null)),
  );

  // the load
  const busyRow = h('div', { class: 'h3-busy' });
  const renderBusy = () => {
    busyRow.replaceChildren(
      ...model.stations.map((s) =>
        h(
          'button',
          {
            class: 'btn small' + (s.busy ? ' on' : ''),
            disabled: s.index === YOU,
            title: s.index === YOU ? 'your station sends only your message' : s.busy ? 'sending frames: click to stop' : 'idle: click to make it send frames',
            onclick: () => model.toggleBusy(s.index),
          },
          s.index === YOU ? `${s.index + 1} (you)` : String(s.index + 1),
        ),
      ),
      h('button', { class: 'btn small', onclick: () => model.everyoneElse(true) }, 'Everyone else sends'),
      h('button', { class: 'btn small', onclick: () => model.everyoneElse(false) }, 'Everyone stops'),
    );
  };
  renderBusy();
  const frameNote = h('p', { class: 'h3-note' });
  const setFrameNote = () => {
    const bits = frameBits(spec, cfg.trafficBytes);
    frameNote.textContent = `Each busy station’s frames: ${cfg.trafficBytes} data bytes, ${bits} bits (${(bits / 8).toFixed(0)} bytes) on the cable, ${frameTime(spec, bits).toFixed(1)} µs with its ${v1 ? 'sync bit' : 'preamble'}. Each offers ${Math.round(cfg.offered * 100)}% of the cable, so ${Math.round(model.load * cfg.offered * 100)}% is offered now.`;
  };
  setFrameNote();
  const load = section(
    'The load',
    busyRow,
    slider({
      label: 'Frame size',
      min: spec.minDataBytes,
      max: spec.maxDataBytes,
      value: cfg.trafficBytes,
      unit: 'data bytes',
      hint: v1 ? 'Shoch and Hupp measured a median packet of about 32 bytes on the PARC Ethernet.' : '46 is the shortest frame (64 bytes), 1500 the longest.',
      onInput: (v) => {
        model.configure({ trafficBytes: v });
        setFrameNote();
        renderModel();
      },
    }).el,
    slider({
      label: 'Each busy station offers',
      min: 5,
      max: 100,
      step: 5,
      value: Math.round(cfg.offered * 100),
      unit: '% of the cable',
      hint: 'How much of the cable one busy station would use if it were alone. Starting a new size or share starts a new curve.',
      onInput: (v) => {
        model.configure({ offered: v / 100 });
        setFrameNote();
      },
    }).el,
    frameNote,
  );

  // Metcalfe and Boggs's estimate for this frame size
  const mb = h('div');
  const renderModel = () => {
    const P = frameBits(spec, cfg.trafficBytes);
    const T = v1 ? 16 : spec.slotUs;
    const qs = [1, 2, 3, 4, 5, 9, 32, 256];
    mb.replaceChildren(
      h('table', { class: 'h3-table' }, h('tr', null, h('th', null, 'Stations always ready (Q)'), ...qs.map((q) => h('th', null, String(q)))), h('tr', null, h('td', null, 'Share carrying packets'), ...qs.map((q) => h('td', { class: 'mono' }, `${Math.round(metcalfeBoggsEfficiency(q, P, spec.bitsPerSecond, T) * 100)}%`)))),
      h(
        'p',
        { class: 'h3-note' },
        `Metcalfe and Boggs (1976): with Q stations always ready, each takes a slot with chance A = (1 − 1/Q)^(Q−1); about (1 − A)/A slots of ${T} µs are lost to contention per packet of ${P} bits. Their model has no gap and an ideal backoff; the bench’s graph measures the real algorithm.`,
      ),
    );
  };
  renderModel();

  const refresh = rafThrottle(() => {
    renderBusy();
    setFrameNote();
  });
  const off = model.changed.on(refresh);
  el.append(
    h(
      'div',
      { class: 'h3-code' },
      h('div', { class: 'h3-cols' }, h('div', null, section(v1 ? 'The experimental Ethernet (1973)' : 'Ethernet, Version 1.0 (DEC, Intel, Xerox, 1980)', figures)), h('div', null, section('A frame', layout), load)),
      section('The 1976 estimate', mb),
    ),
  );
  return () => off();
}

function row(k: string, v: string): HTMLElement {
  return h('tr', null, h('td', null, k), h('td', null, v));
}
