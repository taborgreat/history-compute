/**
 * F2 v1's bench: EDSAC's tape room, in small scale models. The coding sheet
 * (the orders as letters and decimal addresses) on the desk; the keyboard
 * perforator and its typist; the tape reader; the uniselectors that held
 * Initial Orders 1 until the starting button copied them into the store; a
 * sheet showing the store from 31 on, each order in binary as Initial Orders
 * puts it there; and the teleprinter.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import { glowMaterial, mat } from '../../parts/materials';
import { buildPunchView, buildReaderView } from '../../parts/paper-tape/view';
import { edsacOrderText, INITIAL_ORDERS_1 } from '../../systems/cpu/machines/edsac';
import { h } from '../../ui/dom';
import { orderBinary, type EdsacOrdersStation } from './edsac-station';

function paper(s: CanvasSurface, title: string, lines: { text: string; hot?: boolean; dim?: boolean }[], rows = 24): void {
  const { ctx, canvas } = s;
  ctx.fillStyle = '#f2ecdc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // the typing sized to the sheet: about `rows` lines to a page
  const lh = Math.floor(canvas.height / (rows + 1.5));
  const fs = Math.round(lh * 0.82);
  ctx.fillStyle = '#5b4a35';
  ctx.font = `bold ${fs}px Georgia, serif`;
  if (title) ctx.fillText(title, fs * 0.6, lh);
  ctx.font = `${fs}px "Courier New", Courier, monospace`;
  const top = title ? lh * 2.2 : lh;
  const max = Math.floor((canvas.height - top) / lh) + 1;
  lines.slice(Math.max(0, lines.length - max)).forEach((l, i) => {
    const y = top + i * lh;
    if (l.hot) {
      ctx.fillStyle = 'rgba(255,179,71,0.35)';
      ctx.fillRect(fs * 0.3, y - lh * 0.8, canvas.width - fs * 0.6, lh);
    }
    ctx.fillStyle = l.dim ? '#8a7f6a' : '#1d1a16';
    ctx.fillText(l.text, fs * 0.6, y);
  });
  s.update();
}

export function buildEdsacOrdersView(ctx: ViewContext, model: EdsacOrdersStation): StationView {
  const { stage, hud, audio, people } = ctx;
  const { edsac, runner } = model;
  const root = new THREE.Group();
  root.name = 'f2 edsac';
  stage.root.add(root);

  // ---- the desk with the coding sheet ----------------------------------------------------------------------------------
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.012, 0.3), mat('walnut'));
  desk.position.set(-0.55, 0.006, 0.2);
  root.add(desk);
  const sheetS = stage.surface({ width: 0.2, height: 0.27, pxPerMetre: 3200, name: 'coding sheet' });
  sheetS.mesh.rotation.x = -Math.PI / 2 + 0.8;
  sheetS.mesh.position.set(-0.68, 0.1, 0.2);
  root.add(sheetS.mesh);

  // ---- the perforator, the reader, the uniselectors, the teleprinter -----------------------------------------------------
  const punch = buildPunchView(stage, model.punch, { name: 'edsac-perforator' });
  punch.object.position.set(-0.42, 0, 0.25);
  root.add(punch.object);
  const reader = buildReaderView(stage, edsac.input.reader, { name: 'edsac-reader' });
  reader.object.position.set(-0.1, 0, 0.2);
  root.add(reader.object);
  stage.label(reader.object, 'tape reader · 6⅔ rows a second', { offset: [0, 0.1, 0] });
  stage.label(punch.object, 'keyboard perforator', { offset: [0.05, 0.1, 0] });

  const uni = new THREE.Group();
  uni.name = 'initial-orders';
  uni.position.set(-0.05, 0, -0.25);
  root.add(uni);
  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.08), mat('enamel-grey'));
  rack.position.y = 0.11;
  rack.userData.casing = true;
  uni.add(rack);
  const wipers: THREE.Mesh[] = [];
  const bank = glowMaterial(0xffb347, 0);
  for (let k = 0; k < 6; k++) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 20), mat('brass-dark'));
    disc.rotation.x = Math.PI / 2;
    disc.position.set(-0.1 + (k % 3) * 0.1, 0.07 + Math.floor(k / 3) * 0.08, 0.046);
    uni.add(disc);
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.026, 0.004), bank);
    wiper.position.set(disc.position.x, disc.position.y, 0.054);
    wiper.geometry.translate(0, 0.012, 0);
    uni.add(wiper);
    wipers.push(wiper);
  }
  stage.label(uni, 'Initial Orders 1 on uniselectors · scale model', { offset: [0, 0.26, 0] });
  stage.tagPart(uni, 'initial-orders', () => ({ orders: INITIAL_ORDERS_1.length, 'stored so far': model.assembled.length, 'order obeyed': runner.current?.preview.decoded.text ?? '—' }), {
    name: 'Initial Orders 1',
    rule: 'Thirty-one orders, wired on uniselectors and copied into store locations 0–30 when the starting button is pressed. They read the tape a row at a time: the first row of an order is its letter, whose five holes are already the order’s function digits; then decimal digits, each one making the address so far ten times bigger plus the digit (the binary is made by multiplying, as it is read); then S or L, the last digit. Each finished order is stored in the next location from 31; when the address reaches the one in the first order, they jump to the program.',
  });

  const storeS = stage.surface({ width: 0.26, height: 0.3, pxPerMetre: 3000, name: 'store sheet' });
  storeS.mesh.position.set(0.3, 0.17, -0.18);
  storeS.mesh.rotation.y = -0.35;
  root.add(storeS.mesh);
  stage.label(storeS.mesh, 'the store from 31: each order in binary as it lands', { offset: [0, 0.17, 0] });

  const tty = new THREE.Group();
  tty.name = 'edsac-teleprinter';
  tty.position.set(0.62, 0, 0.18);
  tty.rotation.y = -0.4;
  root.add(tty);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.13, 0.28), mat('enamel-grey'));
  body.position.y = 0.065;
  body.castShadow = true;
  tty.add(body);
  const ttyS = stage.surface({ width: 0.26, height: 0.16, pxPerMetre: 2600, name: 'teleprinter sheet' });
  ttyS.mesh.position.set(0, 0.22, -0.08);
  ttyS.mesh.rotation.x = -0.18;
  tty.add(ttyS.mesh);
  stage.label(tty, 'Creed teleprinter', { offset: [0, 0.34, 0] });
  edsac.printer.printed.on(() => audio.play('typebar', { volume: 0.4 }));

  const typist = people.figure({ name: 'the typist', role: 'clerk', position: [-0.4, 0, 0.03], scale: 1.2 });
  typist.face(0, 0);

  stage.addView('EDSAC’s tape room', { position: [0.0, 0.62, 1.2], target: [0.0, 0.12, 0.0] });
  stage.addView('The coding sheet', { position: [-0.66, 0.36, 0.55], target: [-0.66, 0.05, 0.2] });
  stage.addView('The store, filling', { position: [0.18, 0.28, 0.28], target: [0.3, 0.17, -0.18] });
  stage.addView('The reader and the uniselectors', { position: [-0.05, 0.4, 0.75], target: [-0.08, 0.1, -0.05] });
  stage.setView('EDSAC’s tape room', false);

  const p = hud.panel({ title: 'EDSAC · Initial Orders 1 · 1949', corner: 'tr', className: 'f2-hud' });
  const rNow = hud.readout(p, 'now', '');
  const rStored = hud.readout(p, 'orders stored', '0');
  const rOut = hud.readout(p, 'printed', '');
  const row = h('div', { class: 'hud-row' });
  p.append(row);
  hud.button(row, 'Start', () => model.start(), { primary: true, title: 'The starting button: Initial Orders into 0–30, and go' });
  hud.button(row, 'Stop', () => model.stop());
  hud.button(row, 'Punch the coding sheet', () => model.threadSource(), { title: 'The coding sheet punched (at once: the bench’s shortcut) and threaded into the reader' });

  stage.onMode((mm) => {
    const on = mm === 'inside';
    punch.setInside(on);
    reader.setInside(on);
  });

  // the speed decides how much is traced (orders on the Wire lens: 667 a second at real speed)
  let lastSim = ctx.sim.now;
  let rate = 1e6;
  let key = '';
  let hudAt = 0;
  return {
    frame(dt) {
      const adv = ctx.sim.now - lastSim;
      lastSim = ctx.sim.now;
      if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
      model.setDetail(rate > 3e7 ? 'quiet' : 'instructions');
      punch.update();
      reader.update();
      typist.do(model.punch.idle ? 'idle' : 'type');
      const c = runner.current;
      const turning = c && c.preview.pc <= 30;
      bank.emissiveIntensity = turning ? 1.4 : 0;
      wipers.forEach((w, i) => (w.rotation.z = turning ? ((c!.preview.pc + i * 5) % 25) * 0.25 : 0));
      const k = `${model.assembled.length}|${model.source.length}|${edsac.printedText.length}|${c ? c.preview.pc > 30 : ""}`;
      if (k !== key) {
        key = k;
        paper(sheetS, 'Orders, as written', model.lines.filter((l) => l.order || l.error).map((l) => ({ text: l.error ? `${l.text.trim().slice(0, 12)}  ← ?` : l.order!.replace(/^(.)(\d*)(.)$/, (_m, a, n, s) => `${a} ${n.padStart(4, ' ')} ${s}`), dim: !!l.error })));
        paper(storeS, 'The store', model.assembled.map((a, i) => ({ text: `${String(a.at).padStart(3, ' ')}  ${orderBinary(a.word)}  ${edsacOrderText(a.word)}`, hot: i === model.assembled.length - 1 })));
        paper(ttyS, '', edsac.printedText.split('\n').map((t) => ({ text: t })), 8);
      }
      if (performance.now() - hudAt < 150) return;
      hudAt = performance.now();
      rNow(model.status || (c ? `${c.preview.pc <= 30 ? 'Initial Orders' : 'the program'}: ${c.preview.decoded.text}` : edsac.halted ? (edsac.haltReason ?? 'stopped') : ''));
      rStored(String(model.assembled.length));
      rOut(edsac.printedText.split('\n').pop()?.slice(-28) ?? '');
    },
    dispose() {
      bank.dispose();
    },
  };
}
