/**
 * M6's bench: the print shop as a model at about a quarter of full size (the
 * type case and the compositor on the left, the hand press with its beater and
 * puller in the middle, the paper and the printed heap on the right, the boys
 * by the door), and in front, at full size, the composing stick, the forme as
 * it is made up, and two printed copies side by side, the first and the latest.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView, PersonFigure } from '../../contracts/view';
import { formatDuration, formatTimeOfDay, minutes } from '../../core/time';
import { defineMaterial, mat } from '../../parts/materials';
import { buildComposingStickView, buildFormeView, buildHandPressView, buildTypeCaseView } from '../../parts/press/view';
import type { PrintedSheet } from '../../parts/press/model';
import { h } from '../../ui/dom';
import type { M6Model } from './model';
import { SCRIBE_CHARS_PER_MINUTE } from './model';
import './m6.css';

defineMaterial('m6-stone', { color: 0x9a948a, metalness: 0, roughness: 0.8 });

/** The shop's scale, and the figures' to match (a 1.7 m pressman at 0.25 is 0.43 m: figure scale 1.42). */
const S = 0.25;
const FIG = 1.42;
const PRESS_AT = new THREE.Vector3(-0.2, 0, -0.42);
const CASE_AT = new THREE.Vector3(-0.74, 0, -0.36);

export function buildM6View(ctx: ViewContext, model: M6Model): StationView {
  const { stage, people, hud, sim, audio, courier } = ctx;
  const root = stage.root;
  const disposers: (() => void)[] = [];

  // --- the shop (scale model) -----------------------------------------------------------------------------
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.006, 0.62), mat('m6-stone'));
  floor.position.set(-0.08, 0.003, -0.38);
  floor.receiveShadow = true;
  root.add(floor);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.5, 0.02), mat('stone'));
  back.position.set(-0.08, 0.25, -0.7);
  back.receiveShadow = true;
  root.add(back);

  const caseView = buildTypeCaseView(stage, model.case, { scale: S, name: 'type-case' });
  caseView.object.position.copy(CASE_AT);
  // side-on to the bench, so the compositor works it in profile
  caseView.object.rotation.y = Math.PI / 2;
  root.add(caseView.object);
  const pressView = buildHandPressView(stage, model.press, { scale: S, name: 'printing-press' });
  pressView.object.position.copy(PRESS_AT);
  // three-quarters on: the carriage runs out toward the front right, the bar on the far side
  pressView.object.rotation.y = 0.97;
  root.add(pressView.object);
  const spots = () => {
    pressView.object.updateMatrixWorld(true);
    return pressView.spots();
  };

  // paper: a heap of white sheets, and the printed heap that grows
  const paperHeap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.065), mat('sheet-paper'));
  paperHeap.position.set(0.32, 0.015 + 0.06, -0.38);
  const paperTable = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.09), mat('press-oak'));
  paperTable.position.set(0.32, 0.03, -0.38);
  const printedHeap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1, 0.065), mat('sheet-paper'));
  printedHeap.name = 'printed-copies';
  const printedTable = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.09), mat('press-oak'));
  printedTable.position.set(0.48, 0.03, -0.38);
  root.add(paperHeap, paperTable, printedHeap, printedTable);
  for (const m of [paperHeap, paperTable, printedHeap, printedTable]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  // a line of sheets hung to dry
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.7, 6).rotateZ(Math.PI / 2), mat('cloth'));
  line.position.set(0.15, 0.4, -0.62);
  root.add(line);
  const drying: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.045), mat('sheet-paper'));
    sh.position.set(-0.16 + i * 0.085, 0.375, -0.62);
    sh.visible = false;
    root.add(sh);
    drying.push(sh);
  }

  // the people
  const faceToward = (f: PersonFigure, x: number, z: number) => f.face(Math.atan2(x - f.object.position.x, z - f.object.position.z), 0);
  const compositor = people.figure({ name: 'the compositor', role: 'compositor', position: [CASE_AT.x + 0.16, 0, CASE_AT.z + 0.02], scale: FIG });
  faceToward(compositor, CASE_AT.x, CASE_AT.z);
  const sp = spots();
  const puller = people.figure({ name: 'the puller', role: 'pressman', position: [sp.puller.x, 0, sp.puller.z], scale: FIG });
  faceToward(puller, PRESS_AT.x, PRESS_AT.z);
  const beater = people.figure({ name: 'the beater', role: 'pressman', position: [sp.beater.x, 0, sp.beater.z], scale: FIG, color: '#6b4a2c' });
  faceToward(beater, sp.formeOut.x, sp.formeOut.z);
  const boys = [0, 1].map((i) => people.figure({ name: i === 0 ? 'the shop boys' : '', role: 'boy', position: [0.68 + i * 0.09, 0, -0.3], scale: FIG, label: i === 0 }));

  // --- the work at full size, in front -------------------------------------------------------------------------
  const stone = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.26), mat('m6-stone'));
  stone.position.set(-0.7, 0.015, 0.17);
  stone.castShadow = true;
  stone.receiveShadow = true;
  root.add(stone);
  const stickView = buildComposingStickView(stage, () => model.stick, { scale: 1, name: 'composing-stick' });
  stickView.object.position.set(-0.86, 0.03, 0.23);
  root.add(stickView.object);
  let bigForme = buildFormeView(stage, () => model.forme, { scale: 1, name: 'forme', lines: 12 });
  bigForme.object.position.set(-0.6, 0.03, 0.14);
  root.add(bigForme.object);
  let formeKey: unknown = model.forme;

  const copyA = stage.surface({ width: 0.15, height: 0.2, pxPerMetre: 5200, name: 'copy-first' });
  const copyB = stage.surface({ width: 0.15, height: 0.2, pxPerMetre: 5200, name: 'copy-latest' });
  copyA.mesh.rotation.x = -Math.PI / 2;
  copyB.mesh.rotation.x = -Math.PI / 2;
  copyA.mesh.position.set(0.16, 0.0016, 0.17);
  copyB.mesh.position.set(0.36, 0.0016, 0.17);
  const copies = new THREE.Group();
  copies.name = 'printed-copies';
  copies.add(copyA.mesh, copyB.mesh);
  root.add(copies);
  const tagA = stage.label(copyA.mesh, 'copy 1', { offset: [0, 0.02, -0.11] });
  const tagB = stage.label(copyB.mesh, 'the latest copy', { offset: [0, 0.02, -0.11] });
  disposers.push(() => {
    tagA.dispose();
    tagB.dispose();
  });

  // --- interaction ----------------------------------------------------------------------------------------------
  stage.interact(caseView.face, { onClick: () => model.setNext() });
  stage.interact(pressView.bar, { onClick: () => model.pullOne() });
  stage.keys.on(' ', { down: () => model.setNext() });
  stage.keys.on('p', { down: () => model.pullOne() });

  // --- HUD -------------------------------------------------------------------------------------------------------
  const left = hud.panel({ title: 'The notice', corner: 'tl', className: 'm6-hud' });
  const copyText = h('div', { class: 'm6-copy' });
  left.append(copyText);
  const setSet = hud.readout(left, 'Set', '');
  const setJob = hud.readout(left, 'The job', '');
  const btnSet = hud.button(left, 'Set it all', () => model.setAll(), { primary: true, title: 'The compositor sets the rest (space sets one letter)' });
  const btnLock = hud.button(left, 'Lock up the forme', () => model.lockUp());
  const btnPrint = hud.button(left, 'Print the run', () => model.printRun(), { title: 'The beater and the puller print every copy (P pulls one)' });
  const btnSend = hud.button(left, 'Send the boys out', () => model.deliver());
  const right = hud.panel({ title: '100 copies', corner: 'tr', className: 'm6-hud' });
  const setPress = hud.readout(right, 'On the press', '');
  const setHand = hud.readout(right, `By hand (${SCRIBE_CHARS_PER_MINUTE}/min)`, '');
  const setCopies = hud.readout(right, 'Printed', '0');
  const setSame = hud.readout(right, 'All the same?', '—');
  const setDoors = hud.readout(right, 'Doors', '0');

  // --- views ------------------------------------------------------------------------------------------------------
  stage.addView('The shop', { position: [-0.05, 0.95, 1.1], target: [-0.08, 0.08, -0.12] });
  stage.addView('The case and the compositor', { position: [-0.6, 0.4, 0.2], target: [-0.7, 0.18, -0.34] });
  stage.addView('The composing stick (full size)', { position: [-0.79, 0.2, 0.42], target: [-0.79, 0.03, 0.23] });
  stage.addView('The forme (full size)', { position: [-0.6, 0.26, 0.37], target: [-0.6, 0.03, 0.14] });
  stage.addView('The press', { position: [0.05, 0.5, 0.42], target: [-0.12, 0.2, -0.38] });
  stage.addView('Copy 1 and the latest', { position: [0.26, 0.36, 0.43], target: [0.26, 0, 0.17] });
  stage.setView('The shop', false);

  // --- every frame --------------------------------------------------------------------------------------------------
  let inside = stage.mode === 'inside';
  stage.onMode((m) => {
    inside = m === 'inside';
    pressView.setInside(inside);
    bigForme.setInside(inside);
  });
  let compAct = '';
  let pullAct = '';
  let beatAct = '';
  let copiesShown = -1;
  let lastPulls = 0;
  let journey: JourneyView | null = null;
  let journeyKey = -1;
  let boysOut = false;
  let tympanKey = '';
  const act = (f: PersonFigure, cur: string, a: string, set: (v: string) => void, drive?: () => number) => {
    if (a === cur) return;
    set(a);
    f.do(a as Parameters<PersonFigure['do']>[0], drive ? { drive } : undefined);
  };

  const frameFn = () => {
    const j = model.job;
    const press = model.press;
    caseView.update();
    pressView.update();
    stickView.update();
    if (formeKey !== model.forme) {
      // a new job: a fresh forme on the stone
      formeKey = model.forme;
      root.remove(bigForme.object);
      bigForme.dispose();
      bigForme = buildFormeView(stage, () => model.forme, { scale: 1, name: 'forme', lines: 12 });
      bigForme.object.position.set(-0.6, 0.03, 0.14);
      root.add(bigForme.object);
      bigForme.setInside(inside);
    }
    bigForme.update();
    // once locked up, the forme has gone to the press
    bigForme.object.visible = !model.forme.locked;

    // the heaps
    const n = press.printed.length;
    const want = j?.copiesWanted ?? model.config.copies;
    const hh = 0.002 + 0.03 * Math.min(1, n / Math.max(1, want));
    printedHeap.scale.y = hh;
    printedHeap.position.set(0.48, 0.06 + hh / 2, -0.38);
    printedHeap.visible = n > 0 && j?.phase !== 'delivering' && j?.phase !== 'delivered';
    paperHeap.scale.y = Math.max(0.05, 1 - n / Math.max(1, want) * 0.9);
    paperHeap.position.y = 0.06 + (0.03 * paperHeap.scale.y) / 2;
    drying.forEach((d, i) => (d.visible = n > i * 12));

    // the copies at full size
    if (n !== copiesShown) {
      copiesShown = n;
      drawCopy(copyA, press.printed[0] ?? null, 'copy 1');
      drawCopy(copyB, press.printed[n - 1] ?? null, n ? `copy ${n}` : '');
    }
    // the sheet on the tympan: blank, half printed, printed
    const tk = press.sheet ? `${press.sheet.halves[0]}${press.sheet.halves[1]}` : `none${press.printed.length}`;
    if (tk !== tympanKey) {
      tympanKey = tk;
      drawTympanSheet(pressView.sheet, press);
    }
    if (press.pulls !== lastPulls) {
      lastPulls = press.pulls;
      audio.play('thunk', { volume: 0.5 });
    }

    // the people
    const picking = model.picking;
    act(compositor, compAct, picking ? 'type' : j?.phase === 'locking' ? 'press' : 'idle', (v) => (compAct = v), picking ? () => {
      const p = model.picking;
      if (!p) return 0;
      const u = (sim.now - p.t0) / Math.max(1, p.t1 - p.t0);
      return u > 0.7 ? 1 : 0;
    } : undefined);
    const printing = j?.phase === 'printing';
    const b = press.bar.at();
    const c = press.carriage.at();
    const moving = Math.abs(press.carriage.target - c) > 0.01;
    act(puller, pullAct, !printing ? 'idle' : moving ? 'crank' : b > 0.02 ? 'press' : 'hand-over', (v) => (pullAct = v), printing && moving ? () => c * Math.PI * 6 : printing && b > 0.02 ? () => press.bar.at() : undefined);
    act(beater, beatAct, printing ? 'press' : 'idle', (v) => (beatAct = v), printing ? () => press.balls.at() : undefined);

    // the boys and their round
    if (j && (j.phase === 'delivering' || j.phase === 'delivered') && j.boyRounds.length) {
      const r = j.boyRounds[0];
      if (r.departsAt !== journeyKey) {
        journeyKey = r.departsAt;
        journey?.dispose();
        journey = people.journey({ from: 'the print shop', to: 'the last house', km: 3, by: 'messenger-boy', departsAt: r.departsAt, arrivesAt: r.arrivesAt, position: [0.56, 0, 0.44] });
      }
      if (!boysOut && j.phase === 'delivering') {
        boysOut = true;
        boys.forEach((bf, i) => {
          bf.do('carry');
          bf.walkTo(1.3, -0.2 + i * 0.15, minutes(2));
        });
      }
      if (boysOut && j.phase === 'delivered') {
        boysOut = false;
        boys.forEach((bf, i) => {
          bf.walkTo(0.68 + i * 0.09, -0.3, minutes(2));
          bf.do('idle');
        });
      }
    }

    // the HUD
    const copy = courier.message?.text ?? '';
    copyText.textContent = `“${clip(j?.copy ?? copy, 150)}”`;
    const setN = j ? Array.from(j.copy).slice(0, j.pos).length : 0;
    setSet(j ? `${setN} of ${Array.from(j.copy).length} letters, ${model.forme.lines.length} line${model.forme.lines.length === 1 ? '' : 's'}${model.forme.locked ? ', locked up' : ''}` : courier.allSent ? 'all set' : 'not begun');
    setJob(phaseText(model, sim.now));
    btnSet.disabled = !!j && j.phase !== 'setting' && j.phase !== 'delivered';
    btnLock.disabled = !j || j.phase !== 'setting' || j.pos < Array.from(j.copy).length;
    btnPrint.disabled = !j || (j.phase !== 'ready' && j.phase !== 'printed') || n >= want;
    btnPrint.textContent = `Print the run (${want})`;
    btnSend.disabled = !j || j.phase !== 'printed';
    const actual = j?.printedAt != null ? j.printedAt - j.startedAt : null;
    setPress(actual !== null ? `${formatDuration(actual)} (this run)` : `about ${formatDuration(model.pressTime(want))}`);
    setHand(formatDuration(model.handTime(want)));
    setCopies(`${n} of ${want} · ${press.pulls} pulls`);
    setSame(n ? (model.identical() ? 'yes, letter for letter' : 'no') : '—');
    setDoors(j ? `${j.doors} of ${n || want}${j.deliveredAt !== null ? ` by ${formatTimeOfDay(sim.timeOfDay(j.deliveredAt) ?? 0)}` : ''}` : '0');
  };

  pressView.setInside(inside);
  bigForme.setInside(inside);
  return {
    frame: frameFn,
    dispose() {
      journey?.dispose();
      bigForme.dispose();
      stickView.dispose();
      pressView.dispose();
      for (const d of disposers) d();
    },
  };
}

function phaseText(model: M6Model, now: number): string {
  const j = model.job;
  if (!j) return 'waiting for the copy';
  switch (j.phase) {
    case 'setting':
      return model.picking ? `setting “${model.picking.ch}”` : 'setting';
    case 'locking':
      return 'making up the page, locking it in the chase';
    case 'ready':
      return 'the forme is on the press';
    case 'printing':
      return `printing copy ${model.press.printed.length + 1}`;
    case 'printed':
      return `${model.press.printed.length} copies printed`;
    case 'delivering':
      return `the boys are out: ${j.doors} doors`;
    case 'delivered':
      return `delivered ${j.deliveredAt !== null ? `${formatDuration(now - j.deliveredAt)} ago` : ''}`;
    default:
      return j.phase;
  }
}

function drawCopy(s: CanvasSurface, sheet: PrintedSheet | null, label: string): void {
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#f3eddc';
  c.fillRect(0, 0, w, hh);
  if (!sheet) {
    c.fillStyle = 'rgba(80,70,50,0.35)';
    c.font = `${Math.round(w * 0.05)}px Georgia, serif`;
    c.textAlign = 'center';
    c.fillText('(not printed yet)', w / 2, hh / 2);
    s.update();
    return;
  }
  const lines = sheet.lines;
  const margin = w * 0.08;
  // the type size the measure allows: the longest line fills the width
  c.font = `100px Georgia, 'Times New Roman', serif`;
  const widest = Math.max(1, ...lines.map((l) => c.measureText(l).width));
  const fit = (100 * (w - 2 * margin)) / widest;
  const lh = Math.min(hh * 0.075, (hh * 0.84) / Math.max(1, lines.length), fit / 0.74);
  c.fillStyle = '#1a1714';
  c.textBaseline = 'top';
  c.textAlign = 'left';
  c.font = `${Math.round(lh * 0.74)}px Georgia, 'Times New Roman', serif`;
  lines.forEach((ln, i) => {
    // justified lines: spread the words to the measure, as the type was
    const words = ln.split(' ').filter(Boolean);
    const y = hh * 0.07 + i * lh;
    const last = i === lines.length - 1;
    const total = words.reduce((a, x) => a + c.measureText(x).width, 0);
    const room = w - 2 * margin;
    if (last || words.length < 2 || total > room) c.fillText(ln, margin, y, room);
    else {
      const gap = (room - total) / (words.length - 1);
      let x = margin;
      for (const wd of words) {
        c.fillText(wd, x, y);
        x += c.measureText(wd).width + gap;
      }
    }
  });
  c.fillStyle = 'rgba(80,60,30,0.6)';
  c.font = `${Math.round(w * 0.04)}px Georgia, serif`;
  c.textAlign = 'right';
  c.textBaseline = 'bottom';
  c.fillText(label, w - margin, hh - w * 0.03);
  s.update();
}

function drawTympanSheet(s: CanvasSurface, press: M6Model['press']): void {
  const sh = press.sheet;
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#f3eddc';
  c.fillRect(0, 0, w, hh);
  const lines = press.forme?.text() ?? [];
  const lh = (hh * 0.84) / Math.max(8, lines.length);
  c.fillStyle = '#1a1714';
  c.font = `${Math.round(lh * 0.7)}px Georgia, serif`;
  c.textBaseline = 'top';
  lines.forEach((ln, i) => {
    // the first pull prints the half that went under the platen first: the top of the page
    const top = i < lines.length / 2;
    if (!sh || !(top ? sh.halves[0] : sh.halves[1])) return;
    c.fillText(ln, w * 0.08, hh * 0.08 + i * lh, w * 0.84);
  });
  s.update();
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
