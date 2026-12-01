/**
 * E1 v3: the Ferranti Mark 1 on the bench.
 *
 *   the console: two monitor tubes (a page of the store, 64 lines shown as two
 *   columns of 32; and the accumulator, D, C and the B-lines), the 20 hand
 *   switches, the hooter; beside it the drum, turning once in 30 ms; the
 *   tape reader, the perforator and the teleprinter; behind, the racks (1:5)
 *
 * The hooter sounds: one click a /V order, so the loop of Turing's handbook
 * (8 beats a pulse) is a note of 521 cycles a second at real speed.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { ToneHandle } from '../../contracts/view';
import { CrtFace } from '../../parts/crt/model';
import { buildCrtView } from '../../parts/crt/view';
import { mat } from '../../parts/materials';
import { FERRANTI_DRUM, MagneticDrum } from '../../parts/memory/drum';
import { buildDrumView } from '../../parts/memory/view';
import { buildPunchView, buildReaderView } from '../../parts/paper-tape/view';
import { bit } from '../../systems/cpu/bits';
import { lineChars, LINES_PER_PAGE } from '../../systems/cpu/machines/ferranti';
import type { FerrantiStation } from './ferranti-station';
import { detailWatcher, pushKey, rackModel, tagAt, teleprinterModel, toggleSwitch } from './view-shared';

export function buildFerrantiView(ctx: ViewContext, model: FerrantiStation): StationView {
  const { stage, hud, audio, sim } = ctx;
  const { mk1, runner } = model;
  const root = new THREE.Group();
  root.name = 'mk1';
  stage.root.add(root);

  const racks = rackModel({ racks: 8, width: 1.3, height: 0.48, depth: 0.1, name: 'mk1-racks', shelves: 4, valvesPerShelf: 7 });
  racks.position.set(0, 0, -0.64);
  root.add(racks);
  stage.label(racks, 'the Ferranti Mark 1 · scale model, 1:5', { offset: [0, 0.53, 0], className: 'e1-tag dim' });

  // ---- the console --------------------------------------------------------------------------------
  const consoleG = new THREE.Group();
  consoleG.name = 'mk1-console';
  root.add(consoleG);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.36, 0.08), mat('enamel-grey'));
  back.position.set(-0.05, 0.25, -0.3);
  back.castShadow = true;
  consoleG.add(back);
  const deskM = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.07, 0.28), mat('enamel-grey'));
  deskM.position.set(-0.05, 0.035, -0.12);
  deskM.castShadow = true;
  consoleG.add(deskM);

  // the page monitor: lines r and r + 32 side by side, 20 digits each
  const pageFace = new CrtFace(sim);
  const pageLine = (r: number, c: number) => mk1.store.read(model.monitorTube * LINES_PER_PAGE + r + (c >= 20 ? 32 : 0));
  pageFace.raster = {
    rows: 32,
    cols: 40,
    splitAfter: [19],
    bit: (r, c) => bit(pageLine(r, c), c % 20) === 1,
    bright: () => {
      const pc = runner.current?.preview.pc;
      return pc !== undefined && Math.floor(pc / LINES_PER_PAGE) === model.monitorTube ? pc % 32 : null;
    },
  };
  const pageCrt = buildCrtView(stage, pageFace, { name: 'mk1-monitor', diameterM: 0.152, housing: 'panel', panel: { width: 0.2, height: 0.2 } });
  pageCrt.object.position.set(-0.2, 0.27, -0.255);
  consoleG.add(pageCrt.object);
  const pageTag = tagAt(stage, consoleG, 'page 0', [-0.2, 0.39, -0.25], { className: 'e1-tag dim' });
  // A, D, C and the B-lines
  const regFace = new CrtFace(sim);
  const regRows = (r: number): { v: bigint | number; w: number } => {
    if (r === 0) return { v: mk1.L, w: 40 };
    if (r === 1) return { v: mk1.M, w: 40 };
    if (r === 2) return { v: mk1.D, w: 40 };
    if (r === 3) return { v: mk1.C, w: 10 };
    if (r >= 5 && r < 13) return { v: mk1.bTube.read(r - 5), w: 20 };
    return { v: 0, w: 0 };
  };
  regFace.raster = {
    rows: 14,
    cols: 40,
    bit: (r, c) => {
      const { v, w } = regRows(r);
      if (c >= w) return false;
      return typeof v === 'bigint' ? ((v >> BigInt(c)) & 1n) === 1n : bit(v, c) === 1;
    },
  };
  const regCrt = buildCrtView(stage, regFace, { name: 'mk1-registers', diameterM: 0.152, housing: 'panel', panel: { width: 0.2, height: 0.2 } });
  regCrt.object.position.set(0.1, 0.27, -0.255);
  consoleG.add(regCrt.object);
  tagAt(stage, consoleG, 'L, M, D, C; B0–B7', [0.1, 0.39, -0.25], { className: 'e1-tag dim' });

  // the hand switches
  const hand = Array.from({ length: 20 }, (_, k) => {
    const s = toggleSwitch(`hand-${k}`);
    s.group.position.set(-0.36 + k * 0.016, 0.07, -0.05);
    consoleG.add(s.group);
    stage.interact(s.group, { onClick: () => ((mk1.hand ^= 1 << k), audio.play('tick')) });
    return s;
  });
  tagAt(stage, consoleG, 'hand switches (20)', [-0.21, 0.1, -0.02], { className: 'e1-tag dim' });

  // the hooter
  const hooter = new THREE.Group();
  hooter.name = 'mk1-hooter';
  hooter.position.set(0.24, 0.07, -0.12);
  consoleG.add(hooter);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.012, 0.03, 20, 1, true), mat('enamel-black'));
  cone.rotation.x = -Math.PI / 2;
  cone.position.y = 0.02;
  hooter.add(cone);
  tagAt(stage, hooter, 'hooter', [0, 0.06, 0], { className: 'e1-tag small' });

  // buttons for the operator: run from line 0, stop
  const go = pushKey('mk1-start', 'magnet-red', 0.009);
  go.group.position.set(0.14, 0.07, -0.05);
  consoleG.add(go.group);
  stage.interact(go.group, { onClick: () => model.run(0) });
  tagAt(stage, go.group, 'start at 0', [0, 0.025, 0], { className: 'e1-tag small' });

  // ---- the drum ------------------------------------------------------------------------------------
  const drumModel = new MagneticDrum(sim, FERRANTI_DRUM);
  const drum = buildDrumView(stage, drumModel, { name: 'mk1-drum', reading: () => runner.current?.preview.decoded.op === '/:' });
  drum.object.position.set(0.6, 0, -0.1);
  root.add(drum.object);
  tagAt(stage, drum.object, 'the drum: about 30 ms a turn', [0, 0.25, 0], { className: 'e1-tag dim' });

  // ---- tape and teleprinter ---------------------------------------------------------------------------
  const punch = buildPunchView(stage, model.punch, { name: 'mk1-perforator' });
  punch.object.position.set(-0.62, 0, 0.36);
  root.add(punch.object);
  const reader = buildReaderView(stage, model.reader, { name: 'mk1-reader' });
  reader.object.position.set(-0.35, 0, 0.3);
  root.add(reader.object);
  tagAt(stage, reader.object, 'photo-electric reader, 200 a second', [0, 0.09, 0], { className: 'e1-tag dim' });
  const tty = teleprinterModel(stage, 'mk1-teleprinter');
  tty.group.position.set(-0.74, 0, -0.12);
  tty.group.rotation.y = 0.45;
  root.add(tty.group);

  stage.addView('The Ferranti Mark 1', { position: [0.05, 0.72, 1.15], target: [0, 0.14, -0.15] });
  stage.addView('The console', { position: [-0.05, 0.36, 0.35], target: [-0.05, 0.22, -0.25] });
  stage.addView('The drum', { position: [0.72, 0.32, 0.32], target: [0.6, 0.08, -0.1] });
  stage.setView('The Ferranti Mark 1', false);

  // ---- the hooter's sound -----------------------------------------------------------------------------
  let tone: ToneHandle | null = null;
  let hootsThisFrame = 0;
  let lastHootSim: number | null = null;
  let intervalSim = 0;
  mk1.hooted.on((t) => {
    if (lastHootSim !== null) intervalSim = t - lastHootSim;
    lastHootSim = t;
    hootsThisFrame++;
  });

  const p = hud.panel({ title: 'The Ferranti Mark 1 · 1951', corner: 'tr', className: 'e1-hud' });
  const rC = hud.readout(p, 'C', '');
  const rOrder = hud.readout(p, 'order', '');
  const rA = hud.readout(p, 'A', '0');
  const rN = hud.readout(p, 'orders obeyed', '0');
  const rStatus = hud.readout(p, 'now', '');
  hud.button(p, 'Hoot (Turing’s loop)', () => model.hoot(), { primary: true, title: '/V then a jump back: a pulse every 8 beats, 521 cycles a second' });
  hud.button(p, 'Page to the drum and back', () => model.run(0));
  hud.button(p, 'Stop', () => model.stop());
  hud.button(p, 'Monitor: next page', () => {
    model.monitorTube = (model.monitorTube + 1) % 8;
  });

  const watch = detailWatcher(sim, model);
  stage.onMode((m) => {
    const on = m === 'inside';
    pageCrt.setInside(on);
    regCrt.setInside(on);
    drum.setInside(on);
    reader.setInside(on);
    punch.setInside(on);
  });

  return {
    frame(dt) {
      const rate = watch(dt);
      pageCrt.update();
      regCrt.update();
      drum.update();
      reader.update();
      punch.update();
      hand.forEach((s, k) => s.set(((mk1.hand >> k) & 1) === 1));
      pageTag.set(`page ${model.monitorTube} (lines ${model.monitorTube * 64}–${model.monitorTube * 64 + 63})`);
      tty.setText(model.printed);
      // the hooter: a note at the pulse rate, as heard at the clock's speed
      const hooting = hootsThisFrame > 0 && intervalSim > 0;
      cone.scale.setScalar(hooting ? 1.06 : 1);
      if (hooting && rate > 0) {
        const hz = (1e6 / intervalSim) * (rate / 1e6);
        if (hz >= 30 && hz <= 4000) {
          if (!tone) tone = audio.startTone(hz, { volume: 0.12, type: 'square' });
          else tone.setFreq(hz);
        } else if (hz < 30 && hootsThisFrame) audio.play('click', { volume: 0.4 });
      } else if (tone && !runner.running) {
        tone.stop();
        tone = null;
      }
      hootsThisFrame = 0;
      const c = runner.current;
      rC(String(mk1.C));
      rOrder(c ? `${lineChars(c.preview.word)} ${c.preview.decoded.text}: ${c.preview.decoded.meaning}` : (mk1.haltReason ?? ''));
      rA(mk1.Asigned.toString());
      rN(runner.count.toLocaleString('en-GB'));
      rStatus(model.status || (runner.running ? 'running' : (mk1.haltReason ?? 'stopped')));
    },
    dispose() {
      tone?.stop();
      drumModel.dispose();
    },
  };
}
