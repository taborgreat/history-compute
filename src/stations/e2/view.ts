/**
 * E2's bench: the same 32 words held four ways, side by side.
 *
 *   back:   the mercury delay line, at full length (1.63 m), with its crystals
 *           and amplifier; Inside, every pulse of sound moving down the tube,
 *           the word being waited for in amber
 *   front:  the Williams tube under its pick-up plate (the CRT part, its
 *           charge fading and regenerated line by line); the drum turning under
 *           its heads (Inside, the track's magnetized patches); the core stack
 *           under a magnifier (Inside, each core's state and the X, Y, inhibit
 *           and sense wires lighting with their currents)
 *   right:  the core's buffer register, 16 flip-flops (the flip-flop part's
 *           register; Inside, the sense pulses setting it and its 0 digits
 *           driving the inhibit), its digit 0 opened in front as two
 *           triodes; the power switch
 *
 * The HUD: what the version's memory is doing now (the wait, live) and the
 * side-by-side of all four.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { CrtFace } from '../../parts/crt/model';
import { buildCrtView } from '../../parts/crt/view';
import { buildRegisterView } from '../../parts/flip-flop/register-view';
import { FLOW, mat } from '../../parts/materials';
import { buildCoreView, buildDelayLineView, buildDrumView } from '../../parts/memory/view';
import { WireRun } from '../../parts/wire/view';
import { bit } from '../../systems/cpu/bits';
import { h } from '../../ui/dom';
import { KINDS, OPENED_DIGIT, type E2Model } from './model';
import './e2.css';

const NAMES = { 'delay-line': 'mercury delay line', williams: 'Williams tube', drum: 'drum', core: 'core' } as const;

export function buildE2View(ctx: ViewContext, model: E2Model): StationView {
  const { stage, hud, audio, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'e2';
  stage.root.add(root);
  const tag = (o: THREE.Object3D, text: string, at: [number, number, number], cls = 'e2-tag') => stage.label(o, text, { offset: at, className: cls });

  // ---- the mercury delay line ---------------------------------------------------------------------
  const dl = buildDelayLineView(stage, model.delayLine, { name: 'delay-line', wanted: () => model.wanted });
  dl.object.position.set(-0.05, 0.02, -0.45);
  root.add(dl.object);
  const dlStand = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.02, 0.06), mat('walnut'));
  dlStand.position.set(-0.05, 0.01, -0.45);
  root.add(dlStand);
  tag(dl.object, 'mercury delay line · one EDSAC tank, full length (1.63 m)', [0, 0.08, 0]);

  // ---- the Williams tube --------------------------------------------------------------------------
  const face = new CrtFace(sim);
  const w = model.williams;
  face.raster = {
    rows: 32,
    cols: 32,
    bit: (r, c) => bit(w.shown(r), c) === 1,
    level: (r) => w.charge(r),
    beam: () => {
      const a = w.active;
      if (a && sim.now >= a.startsAt) return { row: a.addr, action: true, col: Math.min(31, Math.floor((sim.now - a.startsAt) / w.spec.digitUs)) };
      const s = w.scanLine();
      return s === null || !w.powered ? null : { row: s, action: false, col: Math.min(31, Math.floor((sim.now % w.beat) / w.spec.digitUs)) };
    },
    bright: () => w.active?.addr ?? null,
    marks: () => (model.wanted !== null ? [{ row: model.wanted, color: '#ffb347' }] : []),
  };
  const crt = buildCrtView(stage, face, { name: 'williams-tube', diameterM: 0.152, housing: 'tube', pickupPlate: true, partId: 'williams-tube' });
  crt.object.position.set(-0.68, 0.11, 0.12);
  crt.object.rotation.y = 0.35;
  root.add(crt.object);
  tag(crt.object, 'Williams tube · the Baby’s store', [0, 0.12, 0]);

  // ---- the drum -------------------------------------------------------------------------------------
  const drum = buildDrumView(stage, model.drum, { name: 'drum', wanted: () => model.wanted, reading: () => model.drum.busy && model.drum.active !== null && sim.now >= model.drum.active.startsAt });
  drum.object.position.set(-0.12, 0, 0.08);
  root.add(drum.object);
  tag(drum.object, 'drum · the Ferranti Mark 1’s', [0, 0.24, 0]);

  // ---- the core stack under its magnifier ---------------------------------------------------------------
  const core = buildCoreView(stage, model.core, { name: 'core-stack' });
  core.object.position.set(0.42, 0, 0.12);
  root.add(core.object);
  const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 10, 40), mat('brass'));
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(0.42, 0.26, 0.12);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.073, 40), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transmission: 0.9, transparent: true, opacity: 0.25 }));
  lens.rotation.x = -Math.PI / 2;
  lens.position.copy(lensRing.position);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.26, 8), mat('brass-dark'));
  arm.position.set(0.52, 0.13, 0.12);
  const armTop = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), mat('brass-dark'));
  armTop.rotation.z = Math.PI / 2;
  armTop.position.set(0.505, 0.26, 0.12);
  const armFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.012, 20), mat('iron-dark'));
  armFoot.position.set(0.52, 0.006, 0.12);
  root.add(lensRing, lens, arm, armTop, armFoot);
  tag(core.object, 'core · 16 planes of 16 × 16, under a magnifier', [0, 0.3, 0]);

  // ---- the core's buffer register: 16 flip-flops between the sense wires and the inhibit wires -------------------
  const buf = buildRegisterView(stage, model.buffer, {
    name: 'buffer-register',
    // digit 0's pair stands opened beside the right-hand end, where digit 0 is
    open: { digit: OPENED_DIGIT, scale: 0.42, at: [0.125, 0, 0.045] },
    card: {
      name: 'The buffer register (Whirlwind’s parity register)',
      rule: 'Sixteen flip-flops, one for each plane of cores: each two triodes, one conducting, its neon lit while the digit holds 1. A read pulses the clear line as the read currents go on, so every digit is 0; the sense pulses, strobed, set the digits of the planes whose core held a 1. The word stands in the register well inside the first two microseconds, and the CPU takes it from there. Then the write-back: half currents toward 1 on the word’s X and Y wires, and an inhibit current on every plane whose digit in the register is 0, so the word goes back into the cores from the register. A write reads the new word into it first. With the power off its flip-flops hold nothing; the cores keep theirs.',
    },
  });
  buf.object.position.set(0.66, 0, 0.06);
  root.add(buf.object);
  tag(buf.object, 'buffer register · 16 flip-flops', [0, 0.072, 0]);
  if (buf.opened) stage.label(buf.opened.object, `digit ${OPENED_DIGIT}, opened: two triodes`, { offset: [0, 0.05, 0.01], className: 'e2-tag dim', inside: true });
  // the cables between them: the strobed sense pulses set the register; its 0 digits put the inhibit current on their planes
  const setLines = new WireRun({
    points: [
      [0.485, 0.006, 0.19],
      [0.53, 0.005, 0.205],
      [0.566, 0.008, 0.09],
    ],
    current: () => (model.buffer.lastSet !== null && sim.now - model.buffer.lastSet.t < 1 ? 1 : 0),
    iRef: 1,
    radius: 0.0016,
    color: FLOW.mark,
    spacing: 0.008,
    smooth: true,
  });
  const zeroLines = new WireRun({
    points: [
      [0.566, 0.012, 0.03],
      [0.53, 0.008, 0.04],
      [0.485, 0.02, 0.065],
    ],
    current: () => (model.core.phaseAt() === 'write' && Array.from({ length: model.core.bits }, (_, p) => p).some((p) => model.core.inhibit(p)) ? 1 : 0),
    iRef: 1,
    radius: 0.0016,
    color: FLOW.signal,
    spacing: 0.008,
    smooth: true,
  });
  root.add(setLines.object, zeroLines.object);
  stage.label(setLines.object, 'the sense pulses set it', { offset: [0.53, 0.02, 0.205], className: 'e2-tag dim', inside: true });
  stage.label(zeroLines.object, 'its 0 digits: inhibit on those planes', { offset: [0.53, 0.025, 0.04], className: 'e2-tag dim', inside: true });

  // ---- the power switch ---------------------------------------------------------------------------------
  const power = new THREE.Group();
  power.name = 'power-switch';
  power.position.set(0.85, 0, 0.25);
  root.add(power);
  const pb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.03), mat('enamel-black'));
  pb.position.y = 0.06;
  power.add(pb);
  const handle = new THREE.Group();
  handle.position.set(0, 0.06, 0.02);
  const hm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.012), mat('magnet-red'));
  hm.position.y = 0.03;
  handle.add(hm);
  power.add(handle);
  const powerTag = tag(power, 'power: on', [0, 0.15, 0]);
  stage.interact(power, { onClick: () => (model.powered ? model.powerOff() : model.powerOn(), audio.play('thunk')) });

  // ---- camera -------------------------------------------------------------------------------------------
  stage.addView('All four', { position: [0, 0.75, 1.15], target: [0, 0.08, -0.08] });
  stage.addView('The mercury tank', { position: [0.05, 0.42, 0.32], target: [-0.05, 0.03, -0.45] });
  stage.addView('The Williams tube', { position: [-0.58, 0.2, 0.42], target: [-0.68, 0.11, 0.12] });
  stage.addView('The drum', { position: [-0.05, 0.32, 0.42], target: [-0.12, 0.1, 0.08] });
  stage.addView('The core plane', { position: [0.42, 0.3, 0.46], target: [0.42, 0.15, 0.12] });
  stage.addView('The buffer register', { position: [0.66, 0.24, 0.31], target: [0.7, 0.03, 0.08] });
  const own = { 'delay-line': 'The mercury tank', williams: 'The Williams tube', drum: 'The drum', core: 'The core plane' }[model.kind];
  stage.setView(own, false);

  // ---- HUD: now, and the side-by-side -------------------------------------------------------------------
  const p = hud.panel({ title: `The ${NAMES[model.kind]}`, corner: 'tr', className: 'e2-hud' });
  const rNow = hud.readout(p, 'now', '');
  const rWait = hud.readout(p, 'waited', '');
  const rKeeps = hud.readout(p, 'words intact', '');
  const rReg = model.kind === 'core' ? hud.readout(p, 'buffer register', '') : null;
  let next = 17;
  hud.button(p, 'Read a word', () => {
    model.read(next);
    next = (next * 7 + 5) % 32;
  }, { primary: true, title: 'Ask the memory for a word; see how long it makes you wait' });
  hud.button(p, 'Read it from all four', () => model.readAll(model.wanted ?? 17));
  hud.button(p, 'Cut the power for 2 s', () => model.powerCut(2e6), { title: 'All four lose power; see what each keeps' });
  const side = hud.panel({ title: 'Side by side', corner: 'bl', className: 'e2-side' });
  const sideTable = h('table', { class: 'e2-side-table' });
  side.append(sideTable);
  const fmt = (us: number | null) => (us === null ? '—' : us >= 1000 ? `${(us / 1000).toFixed(2)} ms` : `${us.toFixed(1)} µs`);
  let lastSide = '';
  const renderSide = () => {
    const rows = model.comparison();
    const sig = rows.map((r) => `${r.measuredUs}`).join('|') + model.kind;
    if (sig === lastSide) return;
    lastSide = sig;
    sideTable.replaceChildren(
      h('tr', null, h('th', null, ''), h('th', null, 'holds'), h('th', null, 'wait for it to come round?'), h('th', null, 'average'), h('th', null, 'longest'), h('th', null, 'here'), h('th', null, 'power off')),
      ...rows.map((r) =>
        h(
          'tr',
          { class: r.kind === model.kind ? 'mine' : '' },
          h('td', null, r.name),
          h('td', null, `${r.bits.toLocaleString('en-GB')} bits`),
          h('td', null, r.comesRound ? 'yes' : 'no: any word'),
          h('td', null, fmt(r.avgUs)),
          h('td', null, fmt(r.worstUs)),
          h('td', null, fmt(r.measuredUs)),
          h('td', null, r.keeps ? 'keeps' : 'lost'),
        ),
      ),
    );
  };

  let insideNow = false;
  stage.onMode((m) => {
    insideNow = m === 'inside';
    dl.setInside(insideNow);
    crt.setInside(insideNow);
    drum.setInside(insideNow);
    core.setInside(insideNow);
    buf.setInside(insideNow);
    setLines.setInside(insideNow);
    zeroLines.setInside(insideNow);
  });
  void KINDS;

  return {
    frame(dt) {
      dl.update();
      crt.update();
      drum.update();
      core.update();
      buf.update();
      buf.step(dt);
      setLines.update(dt);
      zeroLines.update(dt);
      rReg?.(model.powered ? model.buffer.binary() : 'nothing: no power');
      handle.rotation.x = model.powered ? -0.5 : 0.5;
      powerTag.set(model.powered ? 'power: on' : 'power: OFF');
      face.dark = !model.powered && w.faded;
      // the wait, live
      const a = model.current.active;
      if (a) {
        const waited = Math.min(sim.now, a.startsAt) - a.requestedAt;
        const total = a.startsAt - a.requestedAt;
        rNow(sim.now < a.startsAt ? `waiting for word ${a.addr} to come round` : `${a.op === 'read' ? 'reading' : 'writing'} word ${a.addr}`);
        rWait(`${fmt(waited)} of ${fmt(total)}`);
      } else {
        rNow(model.powered ? 'idle' : 'the power is off');
        const last = model.last[model.kind];
        rWait(last ? `${fmt(last.wait)} (word ${last.addr})` : '—');
      }
      rKeeps(`${model.intact(model.kind)} of 32`);
      renderSide();
      void insideNow;
    },
    dispose() {
      buf.dispose();
      setLines.dispose();
      zeroLines.dispose();
    },
  };
}
