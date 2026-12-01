/**
 * E1 v2: EDSAC on the bench.
 *
 *   back:  the battery of 16 mercury tanks, full size (5 ft 4 in), in their
 *          trough; Inside, the tank holding the order being obeyed shows its
 *          pulses going round
 *   middle: a monitor tube showing that tank's 32 words
 *   front: the keyboard perforator and the tape reader (the parts library's),
 *          the starting button, and the Creed teleprinter printing
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { CrtFace } from '../../parts/crt/model';
import { buildCrtView } from '../../parts/crt/view';
import { mat } from '../../parts/materials';
import { buildDelayLineView, type DelayLineSource } from '../../parts/memory/view';
import { buildPunchView, buildReaderView } from '../../parts/paper-tape/view';
import { bit } from '../../systems/cpu/bits';
import { edsacOrderText } from '../../systems/cpu/machines/edsac';
import { PRIMES, SQUARES } from '../../systems/cpu/machines/edsac-tapes';
import type { EdsacStation } from './edsac-station';
import { detailWatcher, pushKey, rackModel, tagAt, teleprinterModel } from './view-shared';

const TANK_M = 1.63;
const DIGIT_US = (TANK_M / 1450) * 1e6 / 576;

export function buildEdsacView(ctx: ViewContext, model: EdsacStation): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { edsac, runner } = model;
  const root = new THREE.Group();
  root.name = 'edsac';
  stage.root.add(root);

  const racks = rackModel({ racks: 6, width: 1.1, height: 0.42, depth: 0.1, name: 'edsac-racks', shelves: 4, valvesPerShelf: 6 });
  racks.position.set(0, 0, -0.62);
  root.add(racks);
  stage.label(racks, 'EDSAC’s racks of valves · scale model, 1:5', { offset: [0, 0.47, 0], className: 'e1-tag dim' });

  // ---- the tanks --------------------------------------------------------------------------------------
  const tanks = new THREE.Group();
  tanks.name = 'edsac-tanks';
  tanks.position.set(0, 0, -0.4);
  root.add(tanks);
  const trough = new THREE.Mesh(new THREE.BoxGeometry(TANK_M + 0.14, 0.07, 0.19), mat('enamel-green'));
  trough.position.y = 0.035;
  trough.userData.casing = true;
  trough.castShadow = true;
  tanks.add(trough);
  const liveTank = () => (runner.current ? runner.current.preview.pc : edsac.SCT) >> 5;
  const source: DelayLineSource = {
    slots: 576,
    spec: { slotsPerWord: 18 },
    pulse: (k) => {
      const d = k % 18;
      return d < 17 && bit(edsac.store.read(liveTank() * 32 + Math.floor(k / 18)), d) === 1;
    },
    positionOf: (k, t = sim.now) => ((((t / DIGIT_US - k) % 576) + 576) % 576) / 576,
  };
  const live = buildDelayLineView(stage, source, { name: 'tank', lengthM: TANK_M, radiusM: 0.0064, amplifier: false, wanted: () => (runner.current?.preview.pc ?? edsac.SCT) & 31 });
  live.object.position.set(0, 0.04, 0.07);
  tanks.add(live.object);
  for (let i = 1; i < 16; i++) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.0064, 0.0064, TANK_M, 12), mat('steel'));
    t.rotation.z = Math.PI / 2;
    t.position.set(0, 0.046, 0.07 - (i % 8) * 0.019 - (i >= 8 ? 0.0 : 0));
    t.position.y = i >= 8 ? 0.06 : 0.046;
    t.castShadow = true;
    tanks.add(t);
  }
  tagAt(stage, tanks, '16 mercury tanks, 5 ft 4 in (full size): one battery, 512 words', [0, 0.11, 0.05], { className: 'e1-tag dim' });
  const tankTag = tagAt(stage, tanks, '', [0, 0.09, 0.12], { inside: true, className: 'e1-tag' });

  // ---- the monitor: one tank's 32 words -----------------------------------------------------------------
  const face = new CrtFace(sim);
  face.raster = {
    rows: 32,
    cols: 17,
    bit: (r, c) => bit(edsac.store.read(liveTank() * 32 + r), c) === 1,
    bright: () => ((runner.current?.preview.pc ?? -1) >> 5 === liveTank() ? (runner.current!.preview.pc & 31) : null),
  };
  const crt = buildCrtView(stage, face, { name: 'edsac-monitor', diameterM: 0.152, housing: 'panel', panel: { width: 0.24, height: 0.24 } });
  crt.object.position.set(0.05, 0.2, -0.22);
  root.add(crt.object);
  const crtStand = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.16), mat('enamel-grey'));
  crtStand.position.set(0.05, 0.045, -0.29);
  root.add(crtStand);
  tagAt(stage, crt.object, 'monitor: the tank in use', [0, 0.14, 0], { className: 'e1-tag dim' });

  // ---- tape: perforator and reader --------------------------------------------------------------------
  const punch = buildPunchView(stage, model.punch, { name: 'edsac-perforator' });
  punch.object.position.set(-0.62, 0, 0.36);
  root.add(punch.object);
  const reader = buildReaderView(stage, edsac.input.reader, { name: 'edsac-reader' });
  reader.object.position.set(-0.45, 0, 0.12);
  root.add(reader.object);
  tagAt(stage, reader.object, 'tape reader, 6⅔ rows a second', [0, 0.09, 0], { className: 'e1-tag dim' });
  tagAt(stage, punch.object, 'keyboard perforator', [0, 0.1, 0], { className: 'e1-tag dim' });

  // ---- the starting button --------------------------------------------------------------------------------
  const ctl = new THREE.Group();
  ctl.name = 'edsac-controls';
  ctl.position.set(-0.12, 0, 0.22);
  root.add(ctl);
  const ctlBox = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.08), mat('enamel-grey'));
  ctlBox.position.y = 0.025;
  ctl.add(ctlBox);
  const startKey = pushKey('start', 'magnet-red', 0.01);
  startKey.group.position.set(-0.05, 0.05, 0);
  ctl.add(startKey.group);
  const stopKey = pushKey('stop', 'enamel-black', 0.01);
  stopKey.group.position.set(0.05, 0.05, 0);
  ctl.add(stopKey.group);
  tagAt(stage, startKey.group, 'Start', [0, 0.03, 0], { className: 'e1-tag small' });
  tagAt(stage, stopKey.group, 'Stop', [0, 0.03, 0], { className: 'e1-tag small' });
  stage.interact(startKey.group, { onDown: () => startKey.set(true), onUp: () => (startKey.set(false), model.start(), audio.play('relay')) });
  stage.interact(stopKey.group, { onDown: () => stopKey.set(true), onUp: () => (stopKey.set(false), model.stop()) });

  // ---- the teleprinter ---------------------------------------------------------------------------------
  const tty = teleprinterModel(stage, 'edsac-teleprinter');
  tty.group.position.set(0.62, 0, 0.0);
  tty.group.rotation.y = -0.45;
  root.add(tty.group);
  tagAt(stage, tty.group, 'Creed teleprinter, 6⅔ characters a second', [0, 0.36, 0], { className: 'e1-tag dim' });
  edsac.printer.printed.on(() => audio.play('typebar', { volume: 0.5 }));

  const typist = people.figure({ name: 'the typist', role: 'clerk', position: [-0.78, 0, 0.42] });
  typist.face(Math.PI / 2, 0);

  stage.addView('EDSAC', { position: [0.05, 0.85, 1.3], target: [0, 0.1, -0.12] });
  stage.addView('The mercury tanks', { position: [0.25, 0.3, 0.05], target: [0, 0.05, -0.4] });
  stage.addView('Tape and teleprinter', { position: [0.0, 0.45, 0.75], target: [0.0, 0.08, 0.15] });
  stage.addView('The monitor tube', { position: [0.05, 0.22, 0.12], target: [0.05, 0.2, -0.22] });
  stage.setView('EDSAC', false);

  const p = hud.panel({ title: 'EDSAC · 1949', corner: 'tr', className: 'e1-hud' });
  const rOrder = hud.readout(p, 'order', '');
  const rSCT = hud.readout(p, 'next order', '0');
  const rAcc = hud.readout(p, 'accumulator', '0');
  const rN = hud.readout(p, 'orders obeyed', '0');
  const rOut = hud.readout(p, 'printed', '');
  const rStatus = hud.readout(p, 'now', '');
  hud.button(p, 'Start', () => model.start(), { primary: true, title: 'The starting button: Initial Orders into 0–30, then they read the tape' });
  hud.button(p, 'Stop', () => model.stop());
  hud.button(p, 'Tape: squares (June 1949)', () => model.loadTape(SQUARES));
  hud.button(p, 'Tape: primes (May 1949)', () => model.loadTape(PRIMES));

  const watch = detailWatcher(sim, model);
  stage.onMode((m) => {
    const on = m === 'inside';
    live.setInside(on);
    crt.setInside(on);
    reader.setInside(on);
    punch.setInside(on);
  });

  return {
    frame(dt) {
      watch(dt);
      live.update();
      crt.update();
      reader.update();
      punch.update();
      tty.setText(edsac.printedText);
      tty.strike(edsac.printer.busy);
      tankTag.set(`tank ${liveTank()}: words ${liveTank() * 32}–${liveTank() * 32 + 31}, going round every 1.12 ms`);
      typist.do(model.punch.idle ? 'idle' : 'type');
      const c = runner.current;
      rOrder(c ? `${c.preview.decoded.text}: ${c.preview.decoded.meaning}` : edsac.halted ? (edsac.haltReason ?? 'stopped') : edsacOrderText(edsac.orderTank));
      rSCT(String(edsac.SCT));
      rAcc(String(edsac.accShort));
      rN(runner.count.toLocaleString('en-GB'));
      const lines = edsac.printedText.split('\n').filter(Boolean);
      rOut(lines[lines.length - 1]?.slice(-28) ?? '');
      rStatus(model.status || (runner.state === 'waiting' ? 'waiting for the tape or the teleprinter' : runner.running ? 'running' : edsac.haltReason ?? 'stopped'));
    },
  };
}
