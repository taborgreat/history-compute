/**
 * A1's bench: the line from Lille to Paris as a table-top country, every
 * tower's semaphore worked by its stationnaire, the directors' desks at the
 * ends (Lille's with the manipulator, enlarged, that you can work by hand),
 * the telescope, fog banks, and daylight that rises and sets with the clock.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import type { JourneyView } from '../../contracts/view';
import type { Sim } from '../../core/sim';
import { formatDuration } from '../../core/time';
import type { PersonFigureExt } from '../../parts/people';
import { FLOW, mat } from '../../parts/materials';
import { displayFromPose, nextInd, poseFor, type Display } from '../../parts/semaphore/model';
import { buildManipulator, buildSemaphoreView, type SemaphoreView } from '../../parts/semaphore/view';
import { BOOK } from './codebook';
import { buildDispatchPanel, buildLinePanel, buildParisPanel } from './hud';
import { Terrain, buildLille, buildParis, buildStationHouse, buildWoods, lineDirection, towerPlaces } from './landscape';
import { DELIVER_KM, type OpticalTelegraphModel } from './model';
import { declination, dayOfYear, addDays } from './sun';
import { Telescope } from './telescope';
import './a1.css';

/** Real metres to bench metres for the semaphores (1:50). */
const SEM_SCALE = 0.025;
const SKY_DAY = new THREE.Color(0xa9c8e4);
const SKY_DUSK = new THREE.Color(0xd59a72);
const SKY_NIGHT = new THREE.Color(0x0d1424);
const FOG_COLOR = new THREE.Color(0xdfe2e3);

export function buildA1View(ctx: ViewContext, model: OpticalTelegraphModel): StationView {
  const { stage, people, hud, sim, audio } = ctx;
  const scene = stage.scene;
  const line = model.line;
  const N = line.length;

  // ---- the world: no workbench; a sky that follows the sun ------------------------------------------
  const hemi = scene.children.find((o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight) ?? null;
  const dirs = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight);
  const key = dirs.find((d) => d.castShadow) ?? dirs[0] ?? null;
  const fill = dirs.find((d) => d !== key) ?? null;
  const saved = {
    table: stage.table.visible,
    bg: scene.background,
    fog: scene.fog,
    env: scene.environmentIntensity,
    hemi: hemi ? { i: hemi.intensity, c: hemi.color.clone(), g: hemi.groundColor.clone() } : null,
    key: key ? { i: key.intensity, c: key.color.clone(), p: key.position.clone(), cam: { l: key.shadow.camera.left, r: key.shadow.camera.right, t: key.shadow.camera.top, b: key.shadow.camera.bottom, f: key.shadow.camera.far } } : null,
    fill: fill ? { i: fill.intensity } : null,
    maxDist: stage.controls?.maxDistance ?? 6,
  };
  stage.table.visible = false;
  const sky = new THREE.Color();
  scene.background = sky;
  const airFog = new THREE.Fog(sky.getHex(), 3.2, 8.5);
  scene.fog = airFog;
  if (key) {
    key.shadow.camera.left = -2.2;
    key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 1.6;
    key.shadow.camera.bottom = -1.6;
    key.shadow.camera.far = 12;
    key.shadow.camera.updateProjectionMatrix();
  }
  if (stage.controls) stage.controls.maxDistance = 7;

  // ---- the country ----------------------------------------------------------------------------------------
  const places = towerPlaces(N);
  const terrain = new Terrain(places, model.config.date.month);
  stage.root.add(terrain.mesh);
  for (const p of places) p.y = terrain.height(p.x, p.z);
  const lilleAt = places[0];
  const parisAt = places[N - 1];
  const deskLille = new THREE.Vector3(lilleAt.x - 0.24, 0, lilleAt.z + 0.3);
  const deskParis = new THREE.Vector3(parisAt.x + 0.3, 0, parisAt.z + 0.26);
  deskLille.y = terrain.height(deskLille.x, deskLille.z);
  deskParis.y = terrain.height(deskParis.x, deskParis.z);
  stage.root.add(buildWoods(terrain, places, [deskLille, deskParis, new THREE.Vector3(parisAt.x + 0.1, 0, parisAt.z + 0.1)]));

  // ---- the towers -----------------------------------------------------------------------------------------
  const yawAt = (i: number) => {
    const d = lineDirection(places, i);
    return Math.atan2(d.x, d.z);
  };
  const lille = buildLille(terrain, lilleAt, yawAt(0));
  const paris = buildParis(terrain, parisAt, yawAt(N - 1) + Math.PI / 2);
  stage.root.add(lille.group, paris.group);
  const windows: THREE.MeshStandardMaterial[] = [lille.windowMat, paris.windowMat];
  const sems: SemaphoreView[] = [];
  const towerGroups: THREE.Group[] = [];
  const stationnaires: (PersonFigureExt | null)[] = [];
  for (let k = 0; k < N; k++) {
    const g = new THREE.Group();
    g.name = `tower-${k + 1}`;
    g.position.copy(places[k]);
    stage.root.add(g);
    towerGroups.push(g);
    let base: number;
    if (k === 0) base = lille.towerTop.y - places[k].y;
    else if (k === N - 1) base = paris.pavilionTop.y - places[k].y;
    else {
      const house = buildStationHouse();
      house.group.rotation.y = yawAt(k) + Math.PI / 2;
      g.add(house.group);
      windows.push(house.windowMat);
      base = house.roofTop;
    }
    const sem = buildSemaphoreView(stage, line.towers[k].sem, { scale: SEM_SCALE, mastHeight: 4.2, name: `semaphore-${k + 1}`, labels: k === 2 });
    sem.object.position.y = base;
    sem.object.rotation.y = yawAt(k);
    g.add(sem.object);
    sems.push(sem);
    // the stationnaire at his manipulator, inside (seen in Inside, when the walls go clear)
    if (k > 0 && k < N - 1) {
      const fig = people.figure({ name: `stationnaire ${k + 1}`, role: 'operator', position: [places[k].x, places[k].y + 0.001, places[k].z], scale: 0.11, label: false }) as PersonFigureExt;
      fig.object.rotation.y = yawAt(k);
      const s = line.towers[k].sem;
      fig.do('crank', { drive: () => ((s.indA.at() + s.regulator.at()) * Math.PI) / 180 });
      stationnaires.push(fig);
    } else stationnaires.push(null);
  }

  // ---- Lille: the director's desk and the manipulator ----------------------------------------------------------
  const desk = (at: THREE.Vector3, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.008, 0.09), mat('walnut'));
    top.position.y = 0.062;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);
    for (const [x, z] of [
      [-0.09, -0.035],
      [0.09, -0.035],
      [-0.09, 0.035],
      [0.09, 0.035],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.06, 0.008), mat('walnut'));
      leg.position.set(x, 0.03, z);
      g.add(leg);
    }
    stage.root.add(g);
    return g;
  };
  const lilleDesk = desk(deskLille, 'lille-desk');
  const parisDesk = desk(deskParis, 'paris-desk');
  // the codebook, open on the Lille desk, at the page the director is looking at
  const book = stage.surface({ width: 0.09, height: 0.06, pxPerMetre: 5000, name: 'codebook' });
  book.mesh.rotation.x = -Math.PI / 2;
  book.mesh.position.set(-0.04, 0.0665, 0);
  lilleDesk.add(book.mesh);
  const sheet = stage.surface({ width: 0.075, height: 0.055, pxPerMetre: 5000, name: 'fair-copy' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.position.set(-0.03, 0.0665, 0);
  parisDesk.add(sheet.mesh);
  const manip = buildManipulator(line.towers[0].sem, 0.11);
  manip.object.position.set(deskLille.x + 0.17, deskLille.y, deskLille.z + 0.02);
  manip.object.rotation.y = -0.25;
  stage.root.add(manip.object);
  stage.tagPart(manip.object, 'semaphore', () => ({ ...line.towers[0].sem.state(), 'works': "Lille's arms, through cables and pulleys" }));
  stage.label(manip.object, "Lille's manipulator (enlarged)", { offset: [0, 0.2, 0], inside: true, className: 'a1-tag' });

  const director = people.figure({ name: 'the director at Lille', role: 'clerk seated', position: [deskLille.x - 0.05, deskLille.y, deskLille.z - 0.075], scale: 0.3 }) as PersonFigureExt;
  director.do('read');
  const lilleOp = people.figure({ name: 'the Lille stationnaire', role: 'operator', position: [manip.object.position.x - 0.01, deskLille.y, manip.object.position.z - 0.075], scale: 0.3, label: false }) as PersonFigureExt;
  const lsem = line.towers[0].sem;
  lilleOp.do('crank', { drive: () => (lsem.indA.at() * Math.PI) / 180 });
  const parisDirector = people.figure({ name: 'the director at Paris', role: 'clerk seated', position: [deskParis.x - 0.04, deskParis.y, deskParis.z - 0.075], scale: 0.3 }) as PersonFigureExt;
  parisDirector.do('idle');

  // ---- fog banks ---------------------------------------------------------------------------------------------
  const fogBanks = new Map<number, { group: THREE.Group; mat: THREE.MeshBasicMaterial; level: number }>();
  const fogBank = (k: number) => {
    let f = fogBanks.get(k);
    if (f) return f;
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: FOG_COLOR, transparent: true, opacity: 0, depthWrite: false });
    let s = 7 + k * 13;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 16; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.05 + r() * 0.05, 12, 8), m);
      puff.position.set((r() - 0.5) * 0.26, 0.03 + r() * 0.15, (r() - 0.5) * 0.22);
      puff.scale.y = 0.6;
      g.add(puff);
    }
    g.position.copy(places[k]);
    g.renderOrder = 3;
    stage.root.add(g);
    f = { group: g, mat: m, level: 0 };
    fogBanks.set(k, f);
    return f;
  };

  // ---- Inside: lines of sight between the towers -------------------------------------------------------------------
  const pivotWorld = (k: number) => sems[k].pivot.getWorldPosition(new THREE.Vector3());
  stage.root.updateMatrixWorld(true);
  const sight = places.slice(0, -1).map((_, k) => {
    const geo = new THREE.BufferGeometry().setFromPoints([pivotWorld(k), pivotWorld(k + 1)]);
    const m = new THREE.LineDashedMaterial({ color: 0x9aa4ad, dashSize: 0.012, gapSize: 0.008, transparent: true, opacity: 0.85, toneMapped: false });
    const l = new THREE.Line(geo, m);
    l.computeLineDistances();
    l.visible = false;
    stage.root.add(l);
    return { line: l, mat: m };
  });
  const towerTags = line.towers.map((t, k) => stage.label(towerGroups[k], `${k + 1}`, { offset: [0, 0.2, 0], inside: true, className: 'a1-tower-tag' }));
  stage.label(towerGroups[0], 'Lille', { offset: [0, 0.27, 0], className: 'a1-place' });
  stage.label(towerGroups[N - 1], 'Paris', { offset: [0, 0.22, 0], className: 'a1-place' });
  if (N > 3) stage.label(towerGroups[2], 'tower 3', { offset: [0, 0.22, 0], className: 'a1-place small' });
  let inside = false;
  stage.onMode((m) => {
    inside = m === 'inside';
    for (const s of sems) s.setInside(inside);
    for (const s of sight) s.line.visible = inside;
  });

  // ---- the telescope -----------------------------------------------------------------------------------------------
  const telescope = new Telescope(stage);
  let scopeAt = Math.min(1, N - 1);
  let scopeToward: 'Paris' | 'Lille' = N > 2 ? 'Paris' : 'Lille';
  const scopeTarget = () => (scopeToward === 'Paris' ? Math.min(N - 1, scopeAt + 1) : Math.max(0, scopeAt - 1));

  // ---- the HUD -------------------------------------------------------------------------------------------------------
  const dispatchPanel = buildDispatchPanel(hud, model);
  const linePanel = buildLinePanel(hud, model, {
    scope: () => ({ at: scopeAt, toward: scopeToward }),
    setScope: (at, toward) => {
      scopeAt = Math.max(0, Math.min(N - 1, at));
      scopeToward = toward;
      if (scopeAt === 0) scopeToward = 'Paris';
      if (scopeAt === N - 1) scopeToward = 'Lille';
    },
  });
  const parisPanel = buildParisPanel(hud, model);

  // ---- your hands: click a tower for its telescope; work Lille's manipulator ------------------------------------------------
  towerGroups.forEach((g, k) =>
    stage.interact(g, {
      onClick: () => {
        scopeAt = k;
        scopeToward = k === 0 ? 'Paris' : 'Lille';
        linePanel.refresh();
      },
    }),
  );
  const turnLever = () => {
    const s = line.towers[0].sem;
    const d = displayFromPose(s.regulator.target + 45, s.indA.target, s.indB.target);
    model.handSet(d);
    audio.play('thunk', { volume: 0.25 });
  };
  const turnWheel = (which: 'A' | 'B') => {
    const s = line.towers[0].sem;
    const d = s.display;
    const aIsFirst = poseFor(s.regulator.target, d).aIsFirst;
    const first = (which === 'A') === aIsFirst;
    const next: Display = first ? { ...d, a: nextInd(d.a) } : { ...d, b: nextInd(d.b) };
    model.handSet(next);
    audio.play('ratchet', { volume: 0.25 });
  };
  // the nearest registered object wins, so the wheels answer before the lever that carries them
  stage.interact(manip.lever, { onClick: () => turnLever() });
  stage.interact(manip.wheelA, { onClick: () => turnWheel('A') });
  stage.interact(manip.wheelB, { onClick: () => turnWheel('B') });
  stage.keys.on('r', { down: () => turnLever() });
  stage.keys.on('a', { down: () => turnWheel('A') });
  stage.keys.on('b', { down: () => turnWheel('B') });

  // ---- camera views -------------------------------------------------------------------------------------------------
  const back = Math.min(1.5, Math.max(1, 2.2 / stage.camera.aspect));
  stage.addView('The line', { position: [0.1, 1.55 * back, 2.25 * back], target: [0, 0.03, 0.02] });
  stage.addView('Lille', { position: [lilleAt.x + 0.15, lilleAt.y + 0.42, lilleAt.z + 0.75], target: [lilleAt.x - 0.08, lilleAt.y + 0.1, lilleAt.z + 0.16] });
  stage.addView('The manipulator', { position: [manip.object.position.x + 0.05, deskLille.y + 0.22, manip.object.position.z + 0.32], target: [manip.object.position.x - 0.06, deskLille.y + 0.08, manip.object.position.z] });
  if (N > 3) stage.addView('Tower 3', { position: [places[2].x + 0.25, places[2].y + 0.3, places[2].z + 0.5], target: [places[2].x, places[2].y + 0.12, places[2].z] });
  stage.addView('Paris', { position: [parisAt.x + 0.55, parisAt.y + 0.4, parisAt.z + 0.75], target: [parisAt.x + 0.12, parisAt.y + 0.08, parisAt.z + 0.12] });
  {
    const far = places[Math.min(5, N - 1)];
    const along = far.clone().sub(lilleAt).setY(0).normalize();
    const eye = lilleAt.clone().addScaledVector(along, -0.42).add(new THREE.Vector3(0.06, 0.34, 0.1));
    stage.addView('Down the line from Lille', { position: [eye.x, eye.y, eye.z], target: [far.x, far.y + 0.1, far.z] });
  }
  stage.setView('The line', false);

  // ---- the courier's walk ------------------------------------------------------------------------------------------------------------
  let journey: JourneyView | null = null;
  let journeyFor: number | null = null;

  // ---- drawing the book and the fair copy ---------------------------------------------------------------------------------------
  let bookFor = '';
  const drawBook = () => {
    const d = model.current;
    const word = d?.entries.find((e) => e.kind === 'book') ?? null;
    const p = word && word.kind === 'book' ? word.page : 1;
    const key = `${p}:${word?.text ?? ''}`;
    if (key === bookFor) return;
    bookFor = key;
    const c = book.ctx;
    const W = book.canvas.width;
    const Hc = book.canvas.height;
    c.fillStyle = '#efe5cc';
    c.fillRect(0, 0, W, Hc);
    c.fillStyle = '#c9b88f';
    c.fillRect(W / 2 - 2, 0, 4, Hc);
    c.fillStyle = '#3a2b1c';
    c.font = `bold ${Math.round(Hc * 0.07)}px Georgia, serif`;
    c.fillText(`Page ${p}`, W * 0.06, Hc * 0.12);
    c.font = `${Math.round(Hc * 0.055)}px Georgia, serif`;
    const entries = BOOK.filter((e) => e.page === p);
    entries.slice(0, 14).forEach((e, i) => {
      const y = Hc * (0.22 + i * 0.075);
      const x = i < 7 ? W * 0.06 : W * 0.56;
      const yy = i < 7 ? y : Hc * (0.22 + (i - 7) * 0.075);
      if (word && e.text === word.text) {
        c.fillStyle = 'rgba(201,162,74,0.45)';
        c.fillRect(x - 4, yy - Hc * 0.05, W * 0.4, Hc * 0.065);
      }
      c.fillStyle = '#3a2b1c';
      c.fillText(`${e.line}  ${e.text}`, x, yy);
    });
    book.update();
  };
  let sheetFor = '';
  const drawSheet = () => {
    const text = model.parisCopy;
    if (text === sheetFor) return;
    sheetFor = text;
    const c = sheet.ctx;
    const W = sheet.canvas.width;
    const Hc = sheet.canvas.height;
    c.fillStyle = '#f3ecd9';
    c.fillRect(0, 0, W, Hc);
    c.fillStyle = '#2b2118';
    c.font = `italic ${Math.round(Hc * 0.07)}px Georgia, serif`;
    c.fillText('Dépêche télégraphique', W * 0.06, Hc * 0.13);
    c.font = `${Math.round(Hc * 0.09)}px Georgia, serif`;
    const words = text.split(' ');
    let lineText = '';
    let y = Hc * 0.32;
    for (const w of words) {
      if (c.measureText(lineText + ' ' + w).width > W * 0.86) {
        c.fillText(lineText, W * 0.06, y);
        lineText = w;
        y += Hc * 0.13;
      } else lineText = lineText ? `${lineText} ${w}` : w;
    }
    if (lineText) c.fillText(lineText, W * 0.06, y);
    sheet.update();
  };

  // ---- sounds from the line -------------------------------------------------------------------------------------------------
  let lastSound = 0;
  const offMoved = line.moved.on((m) => {
    if (m.kind !== 'complete' || (m.k !== 0 && m.k !== N - 1)) return;
    const now = performance.now();
    if (now - lastSound < 120) return;
    lastSound = now;
    audio.play('thunk', { volume: m.k === 0 ? 0.3 : 0.18 });
  });

  // ---- every frame --------------------------------------------------------------------------------------------------------------
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  let lastWall = performance.now();
  let frames = 0;
  const offFrame = stage.onFrame(() => {
    // keep the eyepiece clear of the Lille panel when that panel reaches down to it
    if (frames++ % 20 === 0) {
      const corner = stage.hud.querySelector('.hud-tl') as HTMLElement | null;
      const canvas = stage.renderer?.domElement;
      if (corner && canvas) {
        const r = corner.getBoundingClientRect();
        const c = canvas.getBoundingClientRect();
        const eyepieceTop = c.bottom - 176 - 70;
        telescope.leftPx = r.height > 0 && r.bottom > eyepieceTop ? Math.max(16, r.right - c.left + 14) : 16;
      }
    }
    telescope.render();
  });
  return {
    frame() {
      const now = performance.now();
      const dtWall = Math.min(0.1, (now - lastWall) / 1000);
      lastWall = now;
      for (const s of sems) s.update();
      manip.update();
      // daylight
      const alt = sunAltitude(model, sim, sim.now);
      const f = THREE.MathUtils.clamp((alt + 6) / 16, 0, 1);
      const dusk = Math.max(0, 1 - Math.abs(alt - 1) / 7);
      sky.copy(SKY_NIGHT).lerp(SKY_DAY, f).lerp(SKY_DUSK, dusk * 0.55);
      airFog.color.copy(sky);
      if (hemi) hemi.intensity = 0.12 + 0.45 * f;
      if (key && saved.key) {
        key.intensity = saved.key.i * Math.max(0.04, Math.min(1, (alt + 2) / 14));
        key.color.copy(saved.key.c).lerp(SKY_DUSK, dusk * 0.6);
        const az = sunAzimuth(model, sim, sim.now);
        // the sun's bearing over the board: south is toward the far left (toward Paris), roughly
        const elev = THREE.MathUtils.degToRad(Math.max(6, alt + 4));
        key.position.set(Math.sin(az) * Math.cos(elev) * 3.5, Math.sin(elev) * 3.5 + 0.6, -Math.cos(az) * Math.cos(elev) * 3.5);
      }
      if (fill && saved.fill) fill.intensity = saved.fill.i * (0.2 + 0.8 * f);
      scene.environmentIntensity = (saved.env ?? 0.55) * (0.25 + 0.75 * f);
      const lit = alt < -2 ? 1.6 : 0;
      for (const w of windows) w.emissiveIntensity = lit;
      // fog banks fade in and out
      for (const [k, t] of line.towers.entries()) {
        if (!t.fog && !fogBanks.has(k)) continue;
        const fb = fogBank(k);
        fb.level = THREE.MathUtils.clamp(fb.level + (t.fog ? 1 : -1) * dtWall * 0.6, 0, 1);
        fb.mat.opacity = 0.55 * fb.level;
        fb.group.visible = fb.level > 0.001;
        fb.group.rotation.y += dtWall * 0.05;
      }
      // the telescope: from the chosen tower's window to its neighbour's regulator
      const target = scopeTarget();
      pivotOf(sems[scopeAt], tmpA);
      pivotOf(sems[target], tmpB);
      const dir = tmpB.clone().sub(tmpA).normalize();
      const from = tmpA.clone().addScaledVector(dir, 0.035).add(new THREE.Vector3(0, -0.035, 0));
      telescope.aim(from, tmpB, line.towers[scopeAt].fog || line.towers[target].fog, 0.16);
      telescope.setLabel(`Telescope at ${line.towers[scopeAt].name}, on ${line.towers[target].name}${line.towers[scopeAt].fog || line.towers[target].fog ? ' · fog' : !line.working(scopeAt) ? ' · night' : ''}`);
      // Inside: the lines of sight
      if (inside)
        sight.forEach((s, k) => {
          const blind = line.towers[k].fog || line.towers[k + 1].fog;
          const busy = line.towers[k + 1].sem.moving;
          s.mat.color.set(blind ? FLOW.error : busy ? FLOW.current : 0x9aa4ad);
        });
      towerTags.forEach((tag, k) => {
        const t = line.towers[k];
        const last = t.register[t.register.length - 1];
        tag.set(`${k + 1}${last ? ` · ${last.service ?? last.number}` : ''}${t.fog ? ' · fog' : ''}`);
      });
      // the directors
      const phase = model.phase;
      if (phase === 'encoding') director.do('write');
      else director.do('read');
      parisDirector.do(phase === 'decoding' || phase === 'writing out' ? 'write' : 'idle');
      // the courier
      const walk = model.courierWalk;
      if (walk && journeyFor !== walk.departs) {
        journey?.dispose();
        journey = people.journey({ from: 'the Louvre', to: "your friend's door", km: DELIVER_KM, by: 'foot', departsAt: walk.departs, arrivesAt: walk.arrives, position: [deskParis.x + 0.55, deskParis.y, deskParis.z + 0.42] });
        journeyFor = walk.departs;
      }
      drawBook();
      drawSheet();
      dispatchPanel.update();
      linePanel.update();
      parisPanel.update(walk ? formatDuration(Math.max(0, walk.arrives - sim.now)) : null);
    },
    dispose() {
      offMoved();
      offFrame();
      telescope.dispose();
      journey?.dispose();
      dispatchPanel.dispose();
      linePanel.dispose();
      parisPanel.dispose();
      for (const s of sems) s.dispose();
      manip.dispose();
      for (const s of sight) {
        s.mat.dispose();
        s.line.geometry.dispose();
      }
      for (const f of fogBanks.values()) f.mat.dispose();
      for (const w of windows) w.dispose();
      // put the stage back as we found it
      stage.table.visible = saved.table;
      scene.background = saved.bg;
      scene.fog = saved.fog;
      scene.environmentIntensity = saved.env;
      if (hemi && saved.hemi) {
        hemi.intensity = saved.hemi.i;
        hemi.color.copy(saved.hemi.c);
        hemi.groundColor.copy(saved.hemi.g);
      }
      if (key && saved.key) {
        key.intensity = saved.key.i;
        key.color.copy(saved.key.c);
        key.position.copy(saved.key.p);
        key.shadow.camera.left = saved.key.cam.l;
        key.shadow.camera.right = saved.key.cam.r;
        key.shadow.camera.top = saved.key.cam.t;
        key.shadow.camera.bottom = saved.key.cam.b;
        key.shadow.camera.far = saved.key.cam.f;
        key.shadow.camera.updateProjectionMatrix();
      }
      if (fill && saved.fill) fill.intensity = saved.fill.i;
      if (stage.controls) stage.controls.maxDistance = saved.maxDist;
      void stationnaires;
    },
  };
}

function pivotOf(s: SemaphoreView, out: THREE.Vector3): THREE.Vector3 {
  return s.pivot.getWorldPosition(out);
}

/** The sun's altitude over the middle of the line (degrees) at sim time t, from the date and the clock. */
function sunAltitude(model: OpticalTelegraphModel, sim: Sim, t: number): number {
  const { lat, n, hour } = sunInputs(model, sim, t);
  const rad = Math.PI / 180;
  const dec = declination(n) * rad;
  const H = (hour - 12) * 15 * rad;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(H)) / rad;
}

/** The sun's azimuth (radians, clockwise from north). */
function sunAzimuth(model: OpticalTelegraphModel, sim: Sim, t: number): number {
  const { lat, n, hour } = sunInputs(model, sim, t);
  const rad = Math.PI / 180;
  const dec = declination(n) * rad;
  const H = (hour - 12) * 15 * rad;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat * rad) - Math.tan(dec) * Math.cos(lat * rad));
  return az + Math.PI;
}

function sunInputs(model: OpticalTelegraphModel, sim: Sim, t: number): { lat: number; n: number; hour: number } {
  const start = sim.clockStart ?? 9;
  const day = sim.dayNumber(t) - Math.floor(start / 24);
  const date = addDays(model.config.date, day);
  return { lat: 49.7, n: dayOfYear(date.year, date.month, date.day), hour: sim.timeOfDay(t) ?? 12 };
}
