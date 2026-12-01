/**
 * M4's bench: on the left, the Easter table on a lectern and Bede at a trestle
 * with the counting board and his writing slope; on the right, the water clock
 * on its stand, its float hung over two pulleys to a pointer that climbs a scale
 * of the hours beside it, the alarm bell, the sacristan and the brothers, and a
 * window that shows day and night. A strip map shows the messenger's walk to
 * Lindisfarne. The pot, the board and the pages are at full size; the monks
 * are figurines.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import { formatDuration, formatTimeOfDay, minutes } from '../../core/time';
import { toRoman } from '../../parts/abacus/roman';
import { buildCountingBoardView } from '../../parts/abacus/view';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import { h } from '../../ui/dom';
import { dayText, inEighth } from './clock';
import { cycleStart, easter, plainDate, romanDate } from './computus';
import type { M4Model } from './model';
import { jetSpeed, radiusAt } from './waterclock';
import './m4.css';

defineMaterial('m4-terracotta', { color: 0xa65a35, metalness: 0, roughness: 0.85 });
defineMaterial('m4-water', { color: 0x3f7fa8, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.72 });
defineMaterial('m4-bell', { color: 0xb08a3e, metalness: 0.9, roughness: 0.3 });
defineMaterial('m4-float', { color: 0xd8c39a, metalness: 0, roughness: 0.7 });

/** The pot's inner bottom (it stands on a ring over a basin). */
const POT = new THREE.Vector3(0.36, 0.1, -0.1);
/** The scale beside it: its foot, and where the pulleys hang. */
const SCALE_X = 0.64;
const SCALE_Y0 = 0.1;
const PULLEY_Y = 0.6;
const BELL = new THREE.Vector3(0.82, 0, 0.12);
const TOP = 0.085; // the trestle's top

type Surface = CanvasSurface;

export function buildM4View(ctx: ViewContext, model: M4Model): StationView {
  const { stage, people, hud, sim, audio, courier } = ctx;
  const root = stage.root;
  const now = () => sim.now;
  const disposers: (() => void)[] = [];

  // --- the trestle, the counting board, the writing slope ------------------------------------------------
  const trestle = new THREE.Group();
  trestle.name = 'trestle';
  trestle.position.set(-0.42, 0, 0.06);
  root.add(trestle);
  trestle.add(box(0.64, 0.012, 0.38, 0, TOP - 0.006, 0, mat('wood')));
  for (const [x, z] of [
    [-0.29, -0.16],
    [0.29, -0.16],
    [-0.29, 0.16],
    [0.29, 0.16],
  ])
    trestle.add(box(0.025, TOP - 0.012, 0.025, x, (TOP - 0.012) / 2, z, mat('walnut')));
  const boardView = buildCountingBoardView(stage, model.board, { name: 'counting-board', width: 0.36, depth: 0.26, now, anim: () => model.computist.boardAnim });
  boardView.object.position.set(0.1, TOP, 0.04);
  trestle.add(boardView.object);
  const slope = box(0.13, 0.02, 0.16, -0.21, TOP + 0.016, -0.02, mat('walnut'));
  slope.rotation.x = 0.3;
  trestle.add(slope);
  const page = stage.surface({ width: 0.11, height: 0.145, pxPerMetre: 3200, name: 'letter' });
  page.mesh.rotation.x = -Math.PI / 2 + 0.3;
  page.mesh.position.set(-0.21, TOP + 0.03, -0.018);
  trestle.add(page.mesh);
  const letterTag = stage.label(page.mesh, 'the letter', { offset: [0, 0.035, 0], inside: true });
  disposers.push(() => letterTag.dispose());

  // Bede, seated behind the board
  const bede = people.figure({ name: 'Bede, the computist', role: 'seated monk', position: [-0.38, 0, -0.23] });
  bede.setSeated(true);
  bede.object.name = 'computist';

  // --- the Easter table on a lectern, at full size -----------------------------------------------------------
  const tableGroup = new THREE.Group();
  tableGroup.name = 'easter-table';
  tableGroup.position.set(-0.86, 0, 0.32);
  root.add(tableGroup);
  const TILT = 0.55;
  const tableSurf = stage.surface({ width: 0.46, height: 0.33, pxPerMetre: 2800, name: 'easter-table-page' });
  tableSurf.mesh.rotation.x = -Math.PI / 2 + TILT;
  tableSurf.mesh.position.set(0, 0.075 + 0.165 * Math.sin(TILT), 0);
  const lectern = box(0.48, 0.012, 0.35, 0, 0, 0, mat('walnut'));
  lectern.rotation.x = TILT;
  lectern.position.set(0, 0.075 + 0.165 * Math.sin(TILT) - 0.008, -0.004);
  tableGroup.add(lectern, tableSurf.mesh, box(0.04, 0.09, 0.2, -0.18, 0.045, -0.02, mat('walnut')), box(0.04, 0.09, 0.2, 0.18, 0.045, -0.02, mat('walnut')));

  // the messenger, by the door until the letter is ready
  const messenger = people.figure({ name: 'the messenger', role: 'messenger', position: [-0.08, 0, -0.38] });
  messenger.setVisible(false);

  // --- the water clock ------------------------------------------------------------------------------------------
  const clockGroup = new THREE.Group();
  clockGroup.name = 'water-clock';
  root.add(clockGroup);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    clockGroup.add(cyl(0.008, 0.008, POT.y, POT.x + Math.cos(a) * 0.12, POT.y / 2, POT.z + Math.sin(a) * 0.12, mat('walnut')));
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.008, 8, 40).rotateX(Math.PI / 2), mat('walnut'));
  ring.position.set(POT.x, POT.y - 0.004, POT.z);
  clockGroup.add(ring);
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.045, 32, 1, true), mat('m4-terracotta'));
  basin.position.set(POT.x, 0.0225, POT.z);
  clockGroup.add(basin, cyl(0.07, 0.07, 0.004, POT.x, 0.002, POT.z, mat('m4-terracotta')), cyl(0.08, 0.08, 0.002, POT.x, 0.03, POT.z, mat('m4-water')));

  const potParts: THREE.Object3D[] = [];
  const markLabels: { dispose(): void }[] = [];
  const trueRings: THREE.Mesh[] = [];
  let potKey = '';
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), mat('m4-water'));
  const waterBody = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), mat('m4-water'));
  waterBody.visible = false;
  clockGroup.add(water, waterBody);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 0.9 });
  const trueMat = glowMaterial(FLOW.mark, 0.7);
  disposers.push(() => {
    ringMat.dispose();
    trueMat.dispose();
  });
  const buildPot = () => {
    const v = model.clock.vessel;
    const key = `${v.id}|${model.clock.current.marks}`;
    if (key === potKey) return;
    potKey = key;
    for (const m of potParts) {
      clockGroup.remove(m);
      m.traverse((x) => (x as THREE.Mesh).geometry?.dispose());
    }
    potParts.length = 0;
    for (const l of markLabels) l.dispose();
    markLabels.length = 0;
    trueRings.length = 0;
    const wall = 0.012;
    const profile = [
      new THREE.Vector2(0.0, -0.012),
      new THREE.Vector2(v.r0 + wall, -0.012),
      new THREE.Vector2(v.r1 + wall, v.H),
      new THREE.Vector2(v.r1 + wall + 0.006, v.H + 0.008),
      new THREE.Vector2(v.r1, v.H + 0.006),
      new THREE.Vector2(v.r0, 0),
      new THREE.Vector2(0.0, 0),
    ];
    const pot = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), mat('m4-terracotta'));
    pot.position.copy(POT);
    pot.castShadow = true;
    pot.receiveShadow = true;
    pot.userData.casing = true;
    clockGroup.add(pot);
    potParts.push(pot);
    model.clock.marks.forEach((lv, i) => {
      const r = radiusAt(v, lv) - 0.0008;
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0014, 4, 48).rotateX(Math.PI / 2), ringMat);
      m.position.set(POT.x, POT.y + lv, POT.z);
      clockGroup.add(m);
      potParts.push(m);
      const a = new THREE.Object3D();
      a.position.set(POT.x - r * 0.75, POT.y + lv, POT.z + r * 0.66);
      clockGroup.add(a);
      potParts.push(a);
      markLabels.push(stage.label(a, toRoman(i + 1), { inside: true, offset: [0, 0, 0], className: 'm4-mark' }));
    });
    for (let k = 1; k <= 12; k++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.0012, 4, 48).rotateX(Math.PI / 2), trueMat);
      m.visible = false;
      clockGroup.add(m);
      potParts.push(m);
      trueRings.push(m);
    }
    stage.applyCasings();
    scaleKey = '';
  };
  stage.tagPart(clockGroup, 'water-clock', () => {
    const c = model.clock;
    const lv = c.level();
    return {
      level: `${(lv * 100).toFixed(1)} cm`,
      'jet speed, √(2gh)': `${jetSpeed(lv).toFixed(2)} m/s`,
      'mark passed': c.markReached() || 'none yet',
      'true hour of the night': c.hourOfNight()?.toFixed(2) ?? 'day',
      'alarm at mark': c.current.alarm,
      hole: `${(c.hole * 1000).toFixed(2)} mm across`,
    };
  });

  // the jet from the hole into the basin
  const jetMat = glowMaterial(0x7fb8e0, 0.25);
  disposers.push(() => jetMat.dispose());
  const jet = cyl(1, 1, 1, POT.x, 0, POT.z, jetMat);
  jet.visible = false;
  clockGroup.add(jet);
  const jetAnchor = new THREE.Object3D();
  jetAnchor.position.set(POT.x + 0.04, 0.06, POT.z + 0.12);
  clockGroup.add(jetAnchor);
  const jetLabel = stage.label(jetAnchor, '', { inside: true });
  disposers.push(() => jetLabel.dispose());

  // the float, hung over two pulleys to a pointer that climbs the scale as the water falls
  const float = cyl(0.035, 0.035, 0.012, POT.x, POT.y, POT.z, mat('m4-float'));
  clockGroup.add(float);
  const gallows = new THREE.Group();
  gallows.add(
    box(0.014, PULLEY_Y + 0.02, 0.014, POT.x - 0.17, (PULLEY_Y + 0.02) / 2, POT.z - 0.13, mat('walnut')),
    box(0.014, PULLEY_Y + 0.02, 0.014, SCALE_X + 0.05, (PULLEY_Y + 0.02) / 2, POT.z - 0.13, mat('walnut')),
    box(SCALE_X + 0.05 - (POT.x - 0.17) + 0.014, 0.014, 0.014, (SCALE_X + 0.05 + POT.x - 0.17) / 2, PULLEY_Y + 0.02, POT.z - 0.13, mat('walnut')),
    box(0.01, 0.01, 0.14, POT.x, PULLEY_Y + 0.02, POT.z - 0.065, mat('walnut')),
    box(0.01, 0.01, 0.14, SCALE_X, PULLEY_Y + 0.02, POT.z - 0.065, mat('walnut')),
  );
  for (const x of [POT.x, SCALE_X]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 20).rotateX(Math.PI / 2), mat('brass-dark'));
    p.position.set(x, PULLEY_Y, POT.z);
    gallows.add(p);
  }
  clockGroup.add(gallows);
  const pointer = new THREE.Group();
  pointer.add(cyl(0.012, 0.012, 0.03, 0, 0, 0, mat('iron-dark')), box(0.03, 0.004, 0.004, -0.024, 0, 0.012, mat('brass')));
  clockGroup.add(pointer);
  const cordGeo = new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3].map(() => new THREE.Vector3()));
  const cordMat = new THREE.LineBasicMaterial({ color: 0x4a3a28 });
  const cord = new THREE.Line(cordGeo, cordMat);
  clockGroup.add(cord);
  disposers.push(() => {
    cordGeo.dispose();
    cordMat.dispose();
  });

  // the scale of the hours: the pot's marks, turned upside down (mark 1 at the foot, 12 at the top)
  const SCALE_H = 0.3;
  const scaleSurf = stage.surface({ width: 0.07, height: SCALE_H, pxPerMetre: 2600, name: 'clock-scale' });
  scaleSurf.mesh.position.set(SCALE_X - 0.05, SCALE_Y0 + SCALE_H / 2, POT.z + 0.006);
  const scaleBack = box(0.074, SCALE_H + 0.01, 0.008, SCALE_X - 0.05, SCALE_Y0 + SCALE_H / 2, POT.z, mat('walnut'));
  scaleBack.name = 'clock-scale';
  clockGroup.add(scaleBack, scaleSurf.mesh, box(0.014, SCALE_Y0, 0.05, SCALE_X - 0.05, SCALE_Y0 / 2, POT.z - 0.01, mat('walnut')));
  const pointerY = (level: number) => SCALE_Y0 + (model.clock.vessel.fill - level);
  let scaleKey = '';
  const drawScale = () => {
    const key = `${potKey}|${model.clock.current.alarm}`;
    if (key === scaleKey) return;
    scaleKey = key;
    const c = scaleSurf.ctx;
    const w = scaleSurf.canvas.width;
    const hh = scaleSurf.canvas.height;
    c.fillStyle = '#ddc79c';
    c.fillRect(0, 0, w, hh);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const toPx = (y: number) => hh - ((y - SCALE_Y0) / SCALE_H) * hh;
    c.strokeStyle = '#1a3f6a';
    c.lineWidth = 4;
    const y0 = toPx(pointerY(model.clock.vessel.fill));
    c.beginPath();
    c.moveTo(w * 0.1, y0);
    c.lineTo(w * 0.9, y0);
    c.stroke();
    model.clock.marks.forEach((lv, i) => {
      const y = toPx(pointerY(lv));
      const isAlarm = i + 1 === model.clock.current.alarm;
      c.strokeStyle = isAlarm ? '#a3271c' : '#3a2412';
      c.lineWidth = isAlarm ? 6 : 3;
      c.beginPath();
      c.moveTo(w * 0.05, y);
      c.lineTo(w * 0.3, y);
      c.moveTo(w * 0.7, y);
      c.lineTo(w * 0.95, y);
      c.stroke();
      c.fillStyle = isAlarm ? '#a3271c' : '#3a2412';
      c.font = `bold ${Math.round(w * (isAlarm ? 0.26 : 0.22))}px Georgia, serif`;
      c.fillText(toRoman(i + 1), w * 0.5, y);
    });
    scaleSurf.update();
  };
  stage.interact(scaleSurf.mesh, {
    cursor: 'pointer',
    onClick: (e) => {
      if (!e.uv) return;
      const y = SCALE_Y0 + e.uv.y * SCALE_H;
      let best = 1;
      let bd = Infinity;
      model.clock.marks.forEach((lv, i) => {
        const d = Math.abs(pointerY(lv) - y);
        if (d < bd) {
          bd = d;
          best = i + 1;
        }
      });
      model.configure({ alarm: best });
      hud.toast(`The alarm is set at mark ${toRoman(best)} (${best}).`);
    },
  });
  const scaleTag = stage.label(scaleBack, 'click a mark to set the alarm', { offset: [0, SCALE_H / 2 + 0.03, 0], inside: true });
  disposers.push(() => scaleTag.dispose());
  // the alarm peg on the scale: a red catch the pointer trips
  const peg = box(0.012, 0.006, 0.02, SCALE_X - 0.01, 0, POT.z + 0.01, mat('magnet-red'));
  clockGroup.add(peg);
  const tripGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
  const trip = new THREE.Line(tripGeo, cordMat);
  clockGroup.add(trip);
  disposers.push(() => tripGeo.dispose());

  // the bell on its frame, and the hammer the catch lets fall
  const bellGroup = new THREE.Group();
  bellGroup.name = 'bell';
  bellGroup.position.copy(BELL);
  root.add(bellGroup);
  bellGroup.add(box(0.012, 0.26, 0.012, -0.06, 0.13, 0, mat('walnut')), box(0.012, 0.26, 0.012, 0.06, 0.13, 0, mat('walnut')), box(0.14, 0.012, 0.016, 0, 0.26, 0, mat('walnut')));
  const bellProfile = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.032, 0.0), new THREE.Vector2(0.03, 0.006), new THREE.Vector2(0.022, 0.03), new THREE.Vector2(0.016, 0.06), new THREE.Vector2(0.006, 0.066), new THREE.Vector2(0, 0.066)];
  const bell = new THREE.Mesh(new THREE.LatheGeometry(bellProfile, 32), mat('m4-bell'));
  bell.position.set(0, 0.17, 0);
  bell.castShadow = true;
  bellGroup.add(bell);
  const hammerPivot = new THREE.Group();
  hammerPivot.position.set(-0.055, 0.24, 0);
  hammerPivot.add(box(0.06, 0.004, 0.004, 0.03, 0, 0, mat('iron')), box(0.012, 0.012, 0.012, 0.058, -0.004, 0, mat('iron-dark')));
  bellGroup.add(hammerPivot);
  const bellTag = stage.label(bellGroup, 'the alarm bell', { offset: [0, 0.32, 0], inside: true });
  disposers.push(() => bellTag.dispose());

  // --- the house: the sacristan, the brothers, a window and the dormitory lamp ------------------------------------
  const sacristan = people.figure({ name: 'the sacristan', role: 'monk', position: [0.84, 0, -0.22] });
  const brothers = [0, 1, 2].map((i) =>
    people.figure({ name: i === 0 ? 'the brothers' : `brother ${i}`, role: 'monk', position: [0.0 + i * 0.1, 0, -0.54], label: i === 0, color: ['#4a3b2e', '#3f3428', '#55442f'][i] }),
  );
  const lamp = new THREE.PointLight(0xffb060, 0, 1.0, 1.6);
  lamp.position.set(-0.1, 0.2, -0.45);
  root.add(lamp);
  const flameMat = glowMaterial(0xffb060, 2);
  disposers.push(() => flameMat.dispose());
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), flameMat);
  flame.position.set(-0.12, 0.105, -0.55);
  root.add(flame, cyl(0.004, 0.006, 0.1, -0.12, 0.05, -0.55, mat('brass-dark')));

  const sky = stage.surface({ width: 0.3, height: 0.4, pxPerMetre: 900, emissive: true, name: 'window' });
  sky.mesh.position.set(0.12, 0.4, -0.64);
  const frame = new THREE.Group();
  frame.add(box(0.34, 0.02, 0.02, 0, 0.2, 0, mat('stone')), box(0.34, 0.02, 0.02, 0, -0.2, 0, mat('stone')), box(0.02, 0.42, 0.02, -0.16, 0, 0, mat('stone')), box(0.02, 0.42, 0.02, 0.16, 0, 0, mat('stone')), box(0.012, 0.4, 0.012, 0, 0, 0.004, mat('stone')));
  frame.position.copy(sky.mesh.position);
  const wall = box(1.7, 0.66, 0.02, 0.25, 0.33, -0.665, mat('stone'));
  root.add(sky.mesh, frame, wall);
  let skyKey = '';
  const drawSky = () => {
    const tod = sim.timeOfDay() ?? 12;
    const key = String(Math.floor(tod * 6));
    if (key === skyKey) return;
    skyKey = key;
    const c = sky.ctx;
    const w = sky.canvas.width;
    const hh = sky.canvas.height;
    const n = model.clock.night;
    const rise = n.sunrise - 24;
    const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
    const light = tod < 12 ? ramp(tod, rise - 0.6, rise + 0.4) : 1 - ramp(tod, n.sunset - 0.4, n.sunset + 0.6);
    const top = mix([10, 14, 36], [96, 150, 210], light);
    const bottom = mix([22, 24, 50], [196, 214, 230], light);
    const dusk = Math.max(0, 1 - Math.abs(light - 0.4) * 3);
    const grad = c.createLinearGradient(0, 0, 0, hh);
    grad.addColorStop(0, `rgb(${top.join(',')})`);
    grad.addColorStop(1, `rgb(${mix(bottom, [235, 150, 80], dusk * 0.7).join(',')})`);
    c.fillStyle = grad;
    c.fillRect(0, 0, w, hh);
    if (light < 0.3) {
      c.fillStyle = `rgba(255,255,240,${0.8 - light * 2})`;
      for (let i = 0; i < 40; i++) c.fillRect((i * 97) % w, (i * 53) % (hh * 0.8), 2, 2);
    }
    sky.update();
  };

  // --- HUD ------------------------------------------------------------------------------------------------------------
  const left = hud.panel({ title: 'Easter', corner: 'tl', className: 'm4-hud' });
  const qBox = h('div', { class: 'm4-note' });
  left.append(qBox);
  const setStep = hud.readout(left, 'Computist', 'idle');
  const setAnswer = hud.readout(left, 'Easter', '—');
  const setLetter = hud.readout(left, 'Letter', '—');
  const workBtn = hud.button(left, 'Work it out', () => model.compute(), { primary: true, title: 'Bede works out Easter for the year, step by step (C)' });
  const sendBtn = hud.button(left, 'Write and send the letter', () => {
    if (model.question && !model.question.answered) model.answer();
    model.sendLetter();
  });
  const right = hud.panel({ title: 'The water clock', corner: 'tr', className: 'm4-hud' });
  const setNight = hud.readout(right, 'Night', '');
  const setLevel = hud.readout(right, 'Water', '');
  const setSays = hud.readout(right, 'The pot says', '');
  const setTrue = hud.readout(right, 'The stars say', '');
  const setAlarm = hud.readout(right, 'Alarm', '');
  const setRose = hud.readout(right, 'Brothers rose', '—');
  const alarmRow = h('div', { class: 'm4-row' });
  alarmRow.append(
    h('button', { class: 'btn small', onclick: () => model.configure({ alarm: Math.max(1, model.clock.current.alarm - 1) }) }, 'alarm −1'),
    h('button', { class: 'btn small', onclick: () => model.configure({ alarm: Math.min(12, model.clock.current.alarm + 1) }) }, 'alarm +1'),
  );
  right.append(alarmRow);
  stage.keys.on('c', { down: () => model.compute() });

  // --- views ---------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0, 1.0, 1.35], target: [0, 0.12, -0.05] });
  stage.addView('The Easter table', { position: [-0.86, 0.42, 0.78], target: [-0.86, 0.16, 0.26] });
  stage.addView('The counting board', { position: [-0.32, 0.46, 0.48], target: [-0.32, 0.09, 0.07] });
  stage.addView('Bede at work', { position: [-0.24, 0.3, 0.34], target: [-0.4, 0.14, -0.16] });
  stage.addView('The water clock', { position: [0.44, 0.75, 0.5], target: [0.43, 0.22, -0.1] });
  stage.addView('The scale and the bell', { position: [0.76, 0.42, 0.52], target: [0.7, 0.24, -0.02] });
  stage.addView('The brothers', { position: [0.15, 0.38, 0.3], target: [0.06, 0.12, -0.48] });
  stage.setView('The bench', false);

  // --- every frame ---------------------------------------------------------------------------------------------------
  let journey: JourneyView | null = null;
  let journeyKey = -1;
  let lastBell: number | null = null;
  let lastRiseCount = 0;
  let tableKey = '';
  let pageKey = -1;
  let houseShown = '';
  let bedeAct = '';
  let inside = stage.mode === 'inside';
  stage.onMode((m) => {
    inside = m === 'inside';
    boardView.setInside(inside);
    tableKey = '';
  });
  boardView.setInside(inside);
  const actBede = (a: 'read' | 'think' | 'press' | 'write', drive?: () => number) => {
    if (a === bedeAct) return;
    bedeAct = a;
    bede.do(a, drive ? { drive } : undefined);
  };

  const frameFn = () => {
    const c = model.clock;
    const t = sim.now;
    buildPot();
    drawScale();
    boardView.update();

    // the water, the float, the jet, the cord and the pointer
    const lv = c.level();
    const v = c.vessel;
    const r = radiusAt(v, lv) - 0.001;
    water.position.set(POT.x, POT.y + lv + 0.0008, POT.z);
    water.scale.set(Math.max(0.001, r), 1, Math.max(0.001, r));
    water.visible = lv > 0.0005;
    const rMid = radiusAt(v, lv / 2) - 0.002;
    waterBody.visible = inside && lv > 0.0005;
    waterBody.scale.set(rMid, Math.max(lv, 0.0001), rMid);
    waterBody.position.set(POT.x, POT.y + lv / 2, POT.z);
    const fy = POT.y + Math.max(lv, 0.002) + 0.006;
    float.position.set(POT.x, fy, POT.z);
    const py = pointerY(lv);
    pointer.position.set(SCALE_X, py, POT.z + 0.012);
    const cp = cordGeo.attributes.position as THREE.BufferAttribute;
    cp.setXYZ(0, POT.x, fy + 0.006, POT.z);
    cp.setXYZ(1, POT.x, PULLEY_Y + 0.014, POT.z);
    cp.setXYZ(2, SCALE_X, PULLEY_Y + 0.014, POT.z);
    cp.setXYZ(3, SCALE_X, py + 0.015, POT.z + 0.012);
    cp.needsUpdate = true;
    const alarmLevel = c.marks[c.current.alarm - 1] ?? 0;
    peg.position.y = pointerY(alarmLevel) + 0.02;
    const tp = tripGeo.attributes.position as THREE.BufferAttribute;
    tp.setXYZ(0, peg.position.x + 0.006, peg.position.y, peg.position.z);
    tp.setXYZ(1, SCALE_X + 0.05, PULLEY_Y - 0.06, POT.z + 0.01);
    tp.setXYZ(2, BELL.x - 0.055, BELL.y + 0.24, BELL.z);
    tp.needsUpdate = true;
    const flowing = lv > 0.0005;
    jet.visible = flowing;
    if (flowing) {
      const top = POT.y - 0.012;
      const bottom = 0.03;
      const thick = 0.0014 + 0.0016 * Math.sqrt(lv / v.fill);
      jet.scale.set(thick, top - bottom, thick);
      jet.position.set(POT.x, (top + bottom) / 2, POT.z);
    }
    jetLabel.set(flowing ? `out of the hole at ${jetSpeed(lv).toFixed(2)} m/s: √(2gh)` : 'the pot is empty');
    // Inside: green rings where the water will truly stand at the end of each hour of tonight
    trueRings.forEach((m, i) => {
      m.visible = inside && c.filledAt !== null && c.house !== 'day';
      if (!m.visible) return;
      const tk = c.sunsetAt + ((c.sunriseAt - c.sunsetAt) * (i + 1)) / 12;
      const lk = c.level(tk);
      const rk = radiusAt(v, lk) - 0.002;
      m.scale.set(rk, 1, rk);
      m.position.set(POT.x, POT.y + lk, POT.z);
    });

    // the hammer and the bell
    const ringing = c.bellAt !== null && t - c.bellAt < minutes(1);
    const swing = ringing ? Math.max(0, Math.sin(((t - (c.bellAt ?? 0)) / 1e6) * Math.PI * 3)) : 0;
    hammerPivot.rotation.z = ringing ? -0.15 - 0.55 * swing : 0.45;
    bell.rotation.z = ringing ? 0.08 * Math.sin(((t - (c.bellAt ?? 0)) / 1e6) * 9) : 0;
    if (c.bellAt !== null && c.bellAt !== lastBell) {
      lastBell = c.bellAt;
      if (t - c.bellAt < minutes(2)) audio.play('bell');
    }

    // the house
    if (c.house !== houseShown) {
      houseShown = c.house;
      lamp.intensity = c.house === 'day' ? 0 : 0.4;
      flame.visible = c.house !== 'day';
      switch (c.house) {
        case 'filling':
          sacristan.walkTo(POT.x + 0.18, POT.z + 0.12, minutes(1));
          sacristan.do('hand-over');
          break;
        case 'evening':
          sacristan.walkTo(0.84, -0.22, minutes(1));
          sacristan.do('idle');
          for (const b of brothers) b.do('read');
          break;
        case 'asleep':
          sacristan.do('sleep');
          for (const b of brothers) b.do('sleep');
          break;
        case 'bell':
          sacristan.do('look');
          hud.toast('The alarm bell: the water has fallen to the mark. The sacristan wakes and rings for the house.');
          break;
        case 'vigils':
          sacristan.do('read');
          brothers.forEach((b, i) => {
            b.walkTo(-0.06 + i * 0.1, -0.58, minutes(4));
            b.do('read');
          });
          break;
        case 'study':
          for (const b of brothers) b.do('read');
          break;
        case 'day':
          sacristan.do('idle');
          brothers.forEach((b, i) => {
            b.walkTo(0.0 + i * 0.1, -0.54, minutes(3));
            b.do('read');
          });
          break;
      }
    }
    if (c.risings.length !== lastRiseCount) {
      lastRiseCount = c.risings.length;
      const rr = c.lastRising!;
      hud.toast(`The brothers rose at hour ${rr.hour.toFixed(1)} of the night: ${inEighth(rr.hour) ? 'in the eighth hour, as the Rule asks.' : rr.hour < 7 ? 'too early.' : 'too late.'}`, 5000);
    }

    // Bede
    const comp = model.computist;
    const L = model.letter;
    if (L.phase === 'writing') actBede('write');
    else if (comp.phase === 'working') {
      const a = comp.boardAnim;
      if (a)
        actBede('press', () => {
          const b = comp.boardAnim;
          if (!b) return 0;
          const u = (sim.now - b.t0) / Math.max(1, b.t1 - b.t0);
          return u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
        });
      else actBede('think');
    } else actBede('read');

    // the messenger and the journey
    if (L.phase === 'sealing' || L.phase === 'waiting for morning') {
      if (!messenger.object.visible) {
        messenger.setVisible(true);
        messenger.walkTo(-0.12, -0.36, 0);
      }
      messenger.do(L.phase === 'sealing' ? 'idle' : 'hand-over');
    } else if (L.phase === 'on the road') {
      if (messenger.object.visible && !messenger.walking) {
        if (messenger.object.position.x > 1.2) messenger.setVisible(false);
        else {
          messenger.do('carry');
          messenger.walkTo(1.35, 0.3, minutes(2));
        }
      }
    } else messenger.setVisible(false);
    if (L.journey && L.journey.departsAt !== journeyKey) {
      journeyKey = L.journey.departsAt;
      journey?.dispose();
      journey = people.journey({ ...L.journey, position: [0.12, 0, 0.5] });
    }

    // the letter on the slope
    if (L.strokes !== pageKey) {
      pageKey = L.strokes;
      drawLetter(page, L.written);
    }

    // the Easter table
    const year = comp.phase !== 'idle' ? comp.year : model.config.year;
    const tKey = `${year}|${comp.index}|${comp.phase}|${inside}`;
    if (tKey !== tableKey) {
      tableKey = tKey;
      drawEasterTable(tableSurf, year, comp.phase === 'idle' ? null : (comp.steps[comp.index]?.key ?? 'done'), inside);
    }
    drawSky();

    // the HUD
    const q = model.question;
    qBox.textContent = q
      ? q.answered
        ? `Answered: “${clip(courier.message?.text ?? '', 120)}”`
        : `A letter from Lindisfarne asks when Easter falls in ${q.year}.`
      : `The letter to send: “${clip(courier.message?.text ?? '', 90)}”`;
    setStep(comp.phase === 'working' ? `${comp.index + 1} of ${comp.steps.length}: ${comp.step?.label ?? ''}` : comp.phase === 'done' ? `done in ${formatDuration((comp.finishedAt ?? 0) - (comp.startedAt ?? 0))}` : 'idle');
    const res = comp.result;
    setAnswer(res ? `${res.year}: ${plainDate(res.easter)} (${romanDate(res.easter)})` : `— (${model.config.year})`);
    workBtn.textContent = `Work out Easter ${model.config.year}`;
    workBtn.disabled = comp.busy;
    const canAnswer = !!q && !q.answered && res?.year === q.year;
    sendBtn.textContent = q && !q.answered ? 'Answer and send the letter' : 'Write and send the letter';
    sendBtn.disabled = L.busy || L.phase === 'on the road' || L.phase === 'waiting for morning' || (!!q && !q.answered && !canAnswer) || courier.allSent;
    setLetter(
      L.phase === 'writing'
        ? `writing: ${Array.from(L.written).length} of ${Array.from(L.written).length + Array.from(courier.remaining()).length} letters`
        : L.phase === 'on the road' && L.journey
          ? `on the road, ${formatDuration(Math.max(0, L.journey.arrivesAt - t))} to go`
          : L.phase === 'waiting for morning'
            ? 'sealed; the messenger leaves at first light'
            : L.phase,
    );
    const night = c.night;
    setNight(`${dayText(c.date)} · ${Math.round(night.hour * 60)}-min hours`);
    setLevel(`${(lv * 100).toFixed(1)} cm${c.markReached() ? `, past mark ${c.markReached()}` : ''}`);
    const hr = c.hourOfNight();
    setSays(hr !== null && c.filledAt !== null ? `hour ${c.markReached()}` : 'day: the pot is empty');
    setTrue(hr === null ? `day (sunset ${formatTimeOfDay(night.sunset)})` : `hour ${hr.toFixed(1)} of 12`);
    setAlarm(`mark ${c.current.alarm} (${c.current.marks === 'even' ? 'even marks' : 'sundial marks'})`);
    const rr = c.lastRising;
    setRose(rr ? `hour ${rr.hour.toFixed(1)}, ${formatTimeOfDay(sim.timeOfDay(rr.t) ?? 0)}${inEighth(rr.hour) ? ' ✓' : ''}` : '—');
  };

  return {
    frame: frameFn,
    dispose() {
      journey?.dispose();
      boardView.dispose();
      for (const l of markLabels) l.dispose();
      for (const d of disposers) d();
    },
  };
}

// --- the pages ----------------------------------------------------------------------------------------------------------

function drawEasterTable(s: Surface, year: number, step: string | null, inside: boolean): void {
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#ead8aa';
  c.fillRect(0, 0, w, hh);
  const vignette = c.createRadialGradient(w / 2, hh / 2, hh * 0.25, w / 2, hh / 2, w * 0.7);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(110,70,20,0.26)');
  c.fillStyle = vignette;
  c.fillRect(0, 0, w, hh);
  const start = cycleStart(year);
  const cols = [
    { head: 'Anni Domini', en: 'year', x: 0.035 },
    { head: 'Indict.', en: 'indiction', x: 0.215 },
    { head: 'Epactae', en: 'epact', x: 0.315 },
    { head: 'Conc.', en: 'concurrent', x: 0.43 },
    { head: 'Luna XIIII', en: '14th moon', x: 0.52 },
    { head: 'Dies Paschae', en: 'Easter Sunday', x: 0.7 },
    { head: 'Luna', en: 'moon', x: 0.905 },
  ];
  const top = hh * 0.135;
  const rowH = (hh * 0.83) / 19;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillStyle = '#7a1f14';
  c.font = `bold ${Math.round(hh * 0.04)}px Georgia, serif`;
  c.fillText(`Cyclus decemnovennalis · ${toRoman(start)}–${toRoman(start + 18)}${inside ? `  (${start}–${start + 18})` : ''}`, w / 2, hh * 0.035);
  c.textAlign = 'left';
  for (const col of cols) {
    c.fillStyle = '#7a1f14';
    c.font = `${Math.round(hh * 0.027)}px Georgia, serif`;
    c.fillText(col.head, col.x * w, hh * 0.085);
    if (inside) {
      c.fillStyle = '#2d5a3a';
      c.font = `${Math.round(hh * 0.022)}px Georgia, serif`;
      c.fillText(col.en, col.x * w, hh * 0.113);
    }
  }
  const hiCol: Record<string, number> = { year: 0, golden: 0, find: 0, epact: 2, concurrent: 3, term: 4, 'read-term': 4, feria: 4, easter: 5, 'read-easter': 5, done: 5 };
  for (let i = 0; i < 19; i++) {
    const y0 = start + i;
    const r = easter(y0);
    const y = top + rowH * (i + 0.5);
    if (i % 2 === 1) {
      c.fillStyle = 'rgba(120,80,30,0.07)';
      c.fillRect(w * 0.02, y - rowH / 2, w * 0.96, rowH);
    }
    if (y0 === year) {
      c.fillStyle = 'rgba(201,162,74,0.5)';
      c.fillRect(w * 0.02, y - rowH / 2, w * 0.96, rowH);
      if (step && hiCol[step] !== undefined) {
        const col = cols[hiCol[step]];
        const next = cols[hiCol[step] + 1]?.x ?? 0.985;
        c.strokeStyle = '#a3271c';
        c.lineWidth = 5;
        c.strokeRect(col.x * w - 8, y - rowH / 2 + 2, (next - col.x) * w - 4, rowH - 4);
      }
    }
    const cells = [toRoman(y0), toRoman(r.indiction), r.epact ? toRoman(r.epact) : 'nullae', toRoman(r.concurrent), romanDate(r.term), romanDate(r.easter), toRoman(r.lunaOnEaster)];
    c.font = `${Math.round(rowH * 0.58)}px Georgia, serif`;
    cells.forEach((txt, k) => {
      c.fillStyle = k === 4 || k === 5 ? '#7a1f14' : '#2a1a0c';
      c.fillText(txt, cols[k].x * w, y);
    });
    if (inside) {
      c.fillStyle = '#2d5a3a';
      c.font = `${Math.round(rowH * 0.44)}px ui-monospace, Consolas, monospace`;
      c.fillText(String(y0), cols[0].x * w + w * 0.115, y);
      c.fillText(plainDate(r.easter), cols[5].x * w + w * 0.12, y);
    }
  }
  s.update();
}

function drawLetter(s: Surface, text: string): void {
  const c = s.ctx;
  const w = s.canvas.width;
  const hh = s.canvas.height;
  c.fillStyle = '#ecdcb0';
  c.fillRect(0, 0, w, hh);
  c.strokeStyle = 'rgba(120,90,50,0.25)';
  for (let y = hh * 0.08; y < hh * 0.95; y += w * 0.09) {
    c.beginPath();
    c.moveTo(w * 0.06, y + w * 0.06);
    c.lineTo(w * 0.94, y + w * 0.06);
    c.stroke();
  }
  c.fillStyle = '#2a1a0c';
  c.font = `${Math.round(w * 0.068)}px Georgia, serif`;
  c.textBaseline = 'alphabetic';
  let line = '';
  let y = hh * 0.08 + w * 0.055;
  for (const wd of text.split(/\s+/)) {
    const tryLine = line ? `${line} ${wd}` : wd;
    if (c.measureText(tryLine).width > w * 0.86 && line) {
      c.fillText(line, w * 0.07, y);
      y += w * 0.09;
      line = wd;
    } else line = tryLine;
    if (y > hh * 0.95) break;
  }
  if (line && y <= hh * 0.95) c.fillText(line, w * 0.07, y);
  s.update();
}

// --- small helpers ---------------------------------------------------------------------------------------------------------

function box(w: number, hh: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
  b.position.set(x, y, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function cyl(rt: number, rb: number, hh: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, 20), m);
  c.position.set(x, y, z);
  c.castShadow = true;
  return c;
}

function mix(a: number[], b: number[], u: number): number[] {
  return a.map((x, i) => Math.round(x + (b[i] - x) * u));
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
