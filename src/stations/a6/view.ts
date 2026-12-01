/**
 * A6's bench: the chart of the code standing at the back; in front, your
 * terminal with its code bars (the bits of the last character, and the parity
 * bit) on the left, the line, and on the right another maker's printer, whose
 * carriage shows what CR, LF, BS and BEL physically do. Type on your own
 * keyboard, or click a square of the chart.
 */
import * as THREE from 'three';
import { asciiEntry } from '../../codes';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonFigureExt } from '../../parts/people';
import { buildCarriageView } from '../../parts/carriage/view';
import { FLOW, glowMaterial, mat } from '../../parts/materials';
import { block, WireRun } from '../../parts/wire/view';
import { cellAt, drawBits, drawChart } from './chart';
import type { AsciiModel } from './model';

const CHART_W = 0.96;
const CHART_H = 0.66;

export function buildAsciiView(ctx: ViewContext, m: AsciiModel): StationView {
  const { stage, hud, people, audio, sim } = ctx;
  const root = stage.root;
  const offs: (() => void)[] = [];
  let design = true;

  // ---- the chart, on its stand -------------------------------------------------------------------
  const chartGroup = new THREE.Group();
  chartGroup.name = 'chart';
  chartGroup.position.set(0, 0, -0.42);
  const chart = stage.surface({ width: CHART_W, height: CHART_H, pxPerMetre: 1700, name: 'chart' });
  const tilt = 0.12;
  const board = new THREE.Group();
  board.position.y = 0.06;
  board.rotation.x = -tilt;
  chart.mesh.position.set(0, CHART_H / 2, 0.006);
  const backing = new THREE.Mesh(new THREE.BoxGeometry(CHART_W + 0.03, CHART_H + 0.03, 0.01), mat('walnut'));
  backing.position.set(0, CHART_H / 2, 0);
  backing.castShadow = true;
  board.add(backing, chart.mesh);
  chartGroup.add(board);
  for (const x of [-CHART_W / 2 + 0.05, CHART_W / 2 - 0.05]) {
    const leg = block(0.02, 0.07, 0.12, 'walnut');
    leg.position.set(x, 0, 0.02);
    chartGroup.add(leg);
  }
  root.add(chartGroup);
  stage.interact(chart.mesh, {
    cursor: 'pointer',
    onClick: (e) => {
      if (!e.uv) return;
      const p = chart.toPixels(e.uv);
      const cell = cellAt(chart.canvas.width, chart.canvas.height, p.x, p.y);
      if (cell) m.sendCode(cell.column * 16 + cell.row);
    },
  });

  // ---- your terminal and its code bars -------------------------------------------------------------
  const term = new THREE.Group();
  term.name = 'terminal';
  term.position.set(-0.5, 0, 0.18);
  const body = block(0.5, 0.1, 0.24, 'enamel-grey');
  term.add(body);
  const bits = stage.surface({ width: 0.46, height: 0.15, pxPerMetre: 2400, name: 'bits' });
  const face = new THREE.Group();
  face.position.set(0, 0.1, 0.02);
  face.rotation.x = -Math.PI / 2 + 0.55;
  bits.mesh.position.set(0, 0.075, 0.002);
  face.add(bits.mesh);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.17, 0.008), mat('enamel-black'));
  bezel.position.set(0, 0.075, -0.003);
  face.add(bezel);
  term.add(face);
  root.add(term);
  stage.label(term, 'Your terminal', { offset: [0, 0.27, 0] });

  // ---- the line between them ---------------------------------------------------------------------------
  const wire = new WireRun({
    points: [
      [-0.25, 0.03, 0.22],
      [-0.1, 0.004, 0.32],
      [0.25, 0.004, 0.32],
      [0.42, 0.03, 0.12],
    ],
    current: () => (m.line.value ? 0.02 : 0),
    iRef: 0.02,
    color: FLOW.signal,
    smooth: true,
  });
  root.add(wire.object);
  const lineLabel = new THREE.Object3D();
  lineLabel.position.set(0.08, 0.02, 0.33);
  root.add(lineLabel);
  stage.label(lineLabel, 'the line', { className: 'dim' });

  // ---- the other maker's printer: a carriage, a bell, a parity lamp ------------------------------------------
  const printer = new THREE.Group();
  printer.name = 'printer';
  printer.position.set(0.66, 0, 0.06);
  const base = block(0.4, 0.1, 0.26, 'enamel-green');
  printer.add(base);
  const carriageView = buildCarriageView(stage, m.carriage, { name: 'carriage', strikeFrom: 'front', visibleLines: 10, ribbon: true, bell: false, pxPerMetre: 7000 });
  carriageView.object.position.set(0, 0.14, 0.02);
  carriageView.object.scale.setScalar(1.25);
  printer.add(carriageView.object);
  for (const x of [-0.17, 0.17]) {
    const post = block(0.02, 0.06, 0.04, 'enamel-green');
    post.position.set(x, 0.1, 0.0);
    printer.add(post);
  }
  // the signal bell, rung by BEL
  const bell = new THREE.Group();
  bell.name = 'bell';
  bell.position.set(0.17, 0.1, 0.1);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.022, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat('brass'));
  dome.castShadow = true;
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.02, 8), mat('steel'));
  stalk.position.y = -0.008;
  bell.add(dome, stalk);
  printer.add(bell);
  // the parity lamp: green while characters check, red when one fails
  const lampMat = glowMaterial(0x7ee081, 0);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 10), lampMat);
  lamp.position.set(-0.16, 0.11, 0.12);
  printer.add(lamp);
  const lampLabel = new THREE.Object3D();
  lampLabel.position.set(-0.16, 0.13, 0.12);
  printer.add(lampLabel);
  stage.label(lampLabel, 'parity check', { inside: true });
  root.add(printer);
  stage.label(printer, 'Your friend’s printer · another maker', { offset: [0, 0.4, -0.05] });

  const friend = people.figure({ name: 'your friend', position: [1.02, 0, 0.34] }) as PersonFigureExt;
  friend.object.rotation.y = -Math.PI * 0.62;
  friend.do('read');

  // ---- cameras ------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0.1, 1.0, 1.62], target: [0.1, 0.24, -0.12] });
  stage.addView('The chart', { position: [0, 0.48, 0.48], target: [0, 0.38, -0.42] });
  stage.addView('Your terminal', { position: [-0.5, 0.42, 0.64], target: [-0.5, 0.1, 0.14] });
  stage.addView('The printer', { position: [0.66, 0.42, 0.62], target: [0.66, 0.2, 0.0] });
  stage.addView('The paper', { position: [0.62, 0.27, 0.27], target: [0.62, 0.19, 0.0] });
  stage.setView('The bench', false);

  // ---- HUD and keys ------------------------------------------------------------------------------------
  const p = hud.panel({ title: `ASCII ${m.year} · your terminal`, corner: 'tl' });
  const setSent = hud.readout(p, 'Sent', '—');
  const setGot = hud.readout(p, 'Printed', '—');
  const setCaught = hud.readout(p, 'Caught by parity', '0');
  const hint = document.createElement('div');
  hint.style.cssText = 'font-size:11.5px;line-height:1.35;color:var(--panel-dim);margin:4px 0 8px;max-width:310px;white-space:normal;';
  hint.textContent =
    m.year === 1963
      ? 'Type, or click the chart. No small letters in 1963: they go as capitals. Enter = CR, ↓ = LF.'
      : 'Type, or click the chart. Enter = CR, ↓ = LF, Backspace = BS.';
  p.append(hint);
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
  p.append(row);
  for (const [label, code, title] of [
    ['CR', 0x0d, 'Carriage return: the carriage goes back to the left margin'],
    ['LF', 0x0a, 'Line feed: the platen turns the paper up one line'],
    ['BS', 0x08, m.year === 1963 ? 'Position 0/8 is "format effector 0" in 1963: no motion' : 'Backspace: the carriage moves back one space'],
    ['BEL', 0x07, 'Bell: rings the printer’s bell'],
  ] as const)
    hud.button(row, label, () => m.sendCode(code), { title });
  let nextFlip = 0;
  hud.button(row, '⚡ Flip a bit', () => {
    m.flipNext(nextFlip);
    nextFlip = (nextFlip + 3) % 8;
  }, { title: 'A burst of noise turns one bit of the next character over on the line' });
  const sendBtn = hud.button(p, 'Type the message for me', () => (m.autoRunning ? m.stopAuto() : m.sendAll()), { primary: true });
  const d = hud.panel({ title: 'The design', corner: 'tr' });
  const designBtn = hud.button(d, 'Hide the design', () => {
    design = !design;
    designBtn.textContent = design ? 'Hide the design' : 'Show the design';
    dirty = true;
  });

  // the keys of your terminal: the printable ASCII characters, RETURN, LINE FEED (↓) and BACKSPACE
  // (bound one by one, so the browser keeps F5, Tab and the rest)
  for (let c = 0x20; c < 0x7f; c++) {
    const ch = String.fromCharCode(c);
    // '*' is the stage's wildcard (every key): the asterisk is sent from the chart instead
    if (ch === '*') continue;
    stage.keys.on(ch, { down: () => m.type(ch) });
  }
  stage.keys.on('Enter', { down: () => m.sendCode(0x0d) });
  stage.keys.on('ArrowDown', { down: () => m.sendCode(0x0a) });
  stage.keys.on('Backspace', { down: () => m.sendCode(0x08) });

  // ---- Inside / Use ---------------------------------------------------------------------------------------
  const setInside = (on: boolean) => {
    carriageView.setInside(on);
    wire.setInside(on);
  };
  offs.push(stage.onMode((mode) => setInside(mode === 'inside')));
  setInside(stage.mode === 'inside');

  // ---- every frame ----------------------------------------------------------------------------------------
  let dirty = true;
  let seenSent: number | null = -1;
  let seenGot: number | null = -1;
  let seenSentT = -1;
  let lastGlow = -1;
  let strikes = m.carriage.strikes.length;
  let returns = m.carriage.returns;
  let bellsHeard = m.bells;
  const drawAll = () => {
    const ls = m.lastSent;
    const lr = m.lastReceived;
    const glow = ls ? Math.max(0, 1 - (sim.now - ls.t) / 1.2e6) : 0;
    drawChart(chart, { year: m.year, sent: ls?.code ?? null, received: lr?.code ?? null, error: lr ? !lr.parityOk : false, glow, design });
    drawBits(bits, {
      year: m.year,
      code: ls?.code ?? null,
      parity: ls && m.config.parity !== 'none' ? (ls.byte >> 7) & 1 : null,
      hasParity: m.config.parity !== 'none',
      parityName: m.config.parity,
      check: lr && ls && lr.t >= ls.t ? (lr.parityOk ? 'ok' : 'error') : null,
      design,
    });
  };

  return {
    frame(dt) {
      carriageView.update();
      wire.update(Math.min(dt, 0.1));
      const ls = m.lastSent;
      const lr = m.lastReceived;
      const glow = ls ? Math.round(Math.max(0, 1 - (sim.now - ls.t) / 1.2e6) * 10) : 0;
      if (dirty || (ls?.code ?? null) !== seenSent || (ls?.t ?? -1) !== seenSentT || (lr?.t ?? null) !== seenGot || glow !== lastGlow) {
        dirty = false;
        seenSent = ls?.code ?? null;
        seenSentT = ls?.t ?? -1;
        seenGot = lr?.t ?? null;
        lastGlow = glow;
        drawAll();
      }
      // the parity lamp
      if (lr) {
        const fresh = Math.max(0, 1 - (sim.now - lr.t) / 0.8e6);
        lampMat.color.set(lr.parityOk ? 0x7ee081 : 0xff5a5a);
        lampMat.emissive.set(lr.parityOk ? 0x7ee081 : 0xff5a5a);
        lampMat.emissiveIntensity = lr.parityOk ? 0.4 + fresh : 2.2;
      }
      // the bell swings for a moment when rung
      const since = m.lastBell === null ? Infinity : sim.now - m.lastBell;
      bell.rotation.z = since < 400_000 ? Math.sin(since / 12_000) * (1 - since / 400_000) * 0.35 : 0;
      // sounds
      if (m.bells !== bellsHeard) {
        bellsHeard = m.bells;
        audio.play('bell', { volume: 0.5 });
      }
      if (m.carriage.strikes.length !== strikes) {
        strikes = m.carriage.strikes.length;
        audio.play('typebar', { volume: 0.25 });
      }
      if (m.carriage.returns !== returns) {
        returns = m.carriage.returns;
        audio.play('carriage', { volume: 0.35 });
      }
      // HUD
      setSent(ls ? `${describe(ls.code)}  ${ls.code.toString(2).padStart(7, '0')}${m.config.parity !== 'none' ? ` · P ${(ls.byte >> 7) & 1}` : ''}` : '—');
      setGot(lr ? `${describe(lr.code)} · ${lr.action}` : '—');
      setCaught(String(m.caught) + (m.flipArmed !== null ? ' · a flip is waiting for the next character' : ''));
      sendBtn.textContent = m.autoRunning ? 'Stop typing' : 'Type the message for me';
    },
    dispose() {
      for (const off of offs) off();
      carriageView.dispose();
      wire.dispose();
      lampMat.dispose();
    },
  };

  function describe(code: number): string {
    const e = asciiEntry(code, m.year);
    return e.kind === 'graphic' ? `“${e.abbr}” ${code.toString(16).toUpperCase().padStart(2, '0')}h` : `${e.abbr || 'unassigned'} ${code.toString(16).toUpperCase().padStart(2, '0')}h`;
  }
}
