/**
 * D7's bench: ENIAC's units as a scale model (1:6), standing in a row at the
 * back of the table: the initiating unit (its buttons work), the cycling unit,
 * the master programmer, the constant transmitter, four accumulators with
 * their neon lamps (a column of ten for each decade, the lit one the digit),
 * the printer and the IBM punch with its cards (the punched-card part). In
 * front, standing up, the cable board (the plugboard part, upright), showing
 * the set-up sheet: drag hub to hub to add a cable to it (a program cable
 * won't go into a digit terminal: the board says why), click a cable to pull
 * it, and the six programmers plug it in. To the left, one decade of
 * accumulator 3 opened: its ten flip-flops in a ring (the flip-flop part's own
 * views; this decade's flip-flops are solved as circuits, OPENED_DECADE). To
 * the right, the Teletype from Aberdeen.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonAction, PersonFigure } from '../../contracts/view';
import { formatDuration, formatTimeOfDay } from '../../core/time';
import { buildFlipFlopView, type FlipFlopView } from '../../parts/flip-flop/view';
import { defineMaterial, mat } from '../../parts/materials';
import { CardDeck, IBM_80 } from '../../parts/punched-card';
import { DeckView } from '../../parts/punched-card/view';
import { buildPlugboardView } from '../../parts/plugboard/view';
import { block } from '../../parts/wire/view';
import { OPENED_DECADE } from './eniac';
import { ENIAC_BOARD, constantValue, type StepperId } from './layout';
import type { D7Model } from './model';
import './d7.css';

defineMaterial('d7-panel', { color: 0x1d1e21, metalness: 0.45, roughness: 0.5 });
defineMaterial('d7-trim', { color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 });
defineMaterial('d7-floor', { color: 0x4a3a2c, metalness: 0, roughness: 0.8 });
defineMaterial('d7-punch', { color: 0x6c7378, metalness: 0.3, roughness: 0.5 });

type V3 = [number, number, number];
const PANEL = { w: 0.1, h: 0.41, d: 0.08, gap: 0.006 };
const ROW_Z = -0.42;
const UNITS = ['initiating', 'cycling', 'master', 'constant', 'acc1', 'acc2', 'acc3', 'acc4', 'printer'] as const;
type UnitId = (typeof UNITS)[number];
/** The cable board stands upright on the table in front of the units, as ENIAC's terminals stood on its panels' fronts. */
const BOARD_AT: V3 = [0.02, 0, 0.2];
/** Leaning back a little from upright, toward the people looking at it. */
const BOARD_LEAN = -0.3;
const DECADE_AT: V3 = [-0.82, 0, 0.18];
const TTY_AT: V3 = [0.86, 0, 0.22];

function box(w: number, h: number, d: number, material: string | THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = block(w, h, d, material);
  m.position.set(x, y + h / 2, z);
  return m;
}

export function buildD7View(ctx: ViewContext, model: D7Model): StationView {
  const { stage, hud, people, sim, clock, audio } = ctx;
  let hurried = false;
  const m = model;
  const e = m.eniac;
  const labels: ReturnType<typeof stage.label>[] = [];
  const owned: THREE.Material[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'd7-tag', inside = false) => {
    const l = stage.label(obj, text, { offset, className, inside });
    labels.push(l);
    return l;
  };
  let inside = stage.mode === 'inside';

  // ---- the panels -----------------------------------------------------------------------------------------------------
  const row = new THREE.Group();
  row.name = 'eniac';
  stage.root.add(row);
  const x0 = -((UNITS.length - 1) * (PANEL.w + PANEL.gap)) / 2 - 0.06;
  const unitX = (u: UnitId) => x0 + UNITS.indexOf(u) * (PANEL.w + PANEL.gap);
  const faces = new Map<UnitId, CanvasSurface>();
  const unitGroups = new Map<UnitId, THREE.Group>();
  for (const u of UNITS) {
    const g = new THREE.Group();
    g.name = u === 'master' ? 'master-programmer' : u === 'initiating' ? 'initiating-unit' : u;
    g.position.set(unitX(u), 0, ROW_Z);
    row.add(g);
    g.add(box(PANEL.w, PANEL.h, PANEL.d, 'd7-panel'));
    g.add(box(PANEL.w + 0.004, 0.006, PANEL.d + 0.004, 'd7-trim', 0, PANEL.h, 0));
    const face = stage.surface({ width: PANEL.w - 0.008, height: PANEL.h - 0.03, pxPerMetre: 3000, name: `${u} face` });
    face.mesh.position.set(0, PANEL.h / 2 + 0.005, PANEL.d / 2 + 0.0008);
    g.add(face.mesh);
    faces.set(u, face);
    unitGroups.set(u, g);
  }
  const accGroup = new THREE.Group();
  accGroup.name = 'accumulators';
  row.add(accGroup);
  label(unitGroups.get('acc1')!, 'ENIAC (a 1:6 scale model of some of its units)', [0.16, PANEL.h + 0.06, 0], 'd7-title');
  const titles: Record<UnitId, string> = { initiating: 'initiating', cycling: 'cycling', master: 'master prog.', constant: 'constant tr.', acc1: 'acc. 1', acc2: 'acc. 2', acc3: 'acc. 3', acc4: 'acc. 4', printer: 'printer' };
  for (const u of UNITS) label(unitGroups.get(u)!, titles[u], [0, PANEL.h + 0.022, 0.04], 'd7-unit');

  // the neon lamps of the accumulators: ten columns (decades, units on the right) of ten (digits 0 at the bottom)
  const lampsPerAcc = 100 + 10 + 2;
  const lampGeo = new THREE.SphereGeometry(0.0027, 8, 6);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  owned.push(lampMat);
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampsPerAcc * 4);
  lamps.frustumCulled = false;
  const tm = new THREE.Matrix4();
  const lampPos = (k: number, i: number): THREE.Vector3 => {
    const ux = unitX(`acc${k + 1}` as UnitId);
    const z = ROW_Z + PANEL.d / 2 + 0.003;
    if (i < 100) {
      const dec = Math.floor(i / 10);
      const dig = i % 10;
      return new THREE.Vector3(ux + 0.0405 - dec * 0.009, 0.205 + dig * 0.0095, z);
    }
    if (i < 110) return new THREE.Vector3(ux + 0.0405 - (i - 100) * 0.009, 0.31, z); // decade flip-flops
    return new THREE.Vector3(ux - 0.0405 + (i - 110) * 0.009, 0.33, z); // P and M
  };
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < lampsPerAcc; i++) {
      const p = lampPos(k, i);
      tm.makeTranslation(p.x, p.y, p.z);
      lamps.setMatrixAt(k * lampsPerAcc + i, tm);
    }
  accGroup.add(lamps);
  for (let k = 0; k < 4; k++) {
    const g = unitGroups.get(`acc${k + 1}` as UnitId)!;
    stage.tagPart(g, 'flip-flop', () => ({ holds: e.acc[k].display, value: e.acc[k].value, rings: `${e.acc[k].decades.filter((d) => d.built).length} of 10 decades have been pulsed (their flip-flops built)`, doing: describeDoing(k) }), {
      name: `Accumulator ${k + 1}`,
      rule: 'Ten decades and a sign. Each decade is a ring of ten flip-flops with a neon each; exactly one is on, and it is the digit. A pulse turns the lit stage off and its change turns the next one on; going from 9 to 0 sets the decade flip-flop, which sends a carry to the next decade at the reset pulse. To send its number the accumulator runs every ring once round (ten pulses) and lets out, from each decade, the pulses after it passed 9: as many as its digit.',
    });
  }
  const describeDoing = (k: number) => {
    const d = e.acc[k].doing;
    const parts: string[] = [];
    if (d.transmit.A) parts.push('sending A');
    if (d.transmit.S) parts.push('sending S');
    if (d.receive.length) parts.push(`receiving ${d.receive.join(' ')}`);
    if (d.correct) parts.push('+1′P');
    return parts.join(', ') || 'nothing';
  };
  const colors = { on: new THREE.Color(0xff7a3a), off: new THREE.Color(0x3a2a24), carry: new THREE.Color(0xffd27a), m: new THREE.Color(0xff5a5a) };
  const updateLamps = () => {
    for (let k = 0; k < 4; k++) {
      const a = e.acc[k];
      a.decades.forEach((dec, d) => {
        const lit = dec.built ? dec.lit : dec.digit;
        for (let i = 0; i < 10; i++) lamps.setColorAt(k * lampsPerAcc + d * 10 + i, i === lit ? colors.on : colors.off);
        lamps.setColorAt(k * lampsPerAcc + 100 + d, dec.carry ? colors.carry : colors.off);
      });
      lamps.setColorAt(k * lampsPerAcc + 110, a.sign.negative ? colors.off : colors.on);
      lamps.setColorAt(k * lampsPerAcc + 111, a.sign.negative ? colors.m : colors.off);
    }
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };

  // the initiating unit's buttons
  const initG = unitGroups.get('initiating')!;
  const button = (color: string, y: number) => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.01, 18), mat(color));
    b.rotation.x = Math.PI / 2;
    b.position.set(0, y, PANEL.d / 2 + 0.006);
    initG.add(b);
    return b;
  };
  const goBtn = button('enamel-green', 0.2);
  const clearBtn = button('magnet-red', 0.14);
  label(goBtn, 'initiating pulse · I', [0, 0.022, 0.01], 'd7-tag');
  label(clearBtn, 'initial clear', [0, -0.02, 0.01], 'd7-tag');
  const pressAnim = (b: THREE.Mesh) => {
    b.position.z = PANEL.d / 2 + 0.002;
    setTimeout(() => (b.position.z = PANEL.d / 2 + 0.006), 160);
  };
  stage.interact(goBtn, { cursor: 'pointer', onClick: () => (m.initiate(), pressAnim(goBtn)) });
  stage.interact(clearBtn, { cursor: 'pointer', onClick: () => (m.initialClear(), pressAnim(clearBtn)) });
  stage.keys.on('i', { down: (ev) => !ev.repeat && (m.initiate(), pressAnim(goBtn)) });

  // the IBM punch and its cards
  const punchG = new THREE.Group();
  punchG.name = 'card-punch';
  punchG.position.set(unitX('printer') + 0.17, 0, ROW_Z + 0.06);
  stage.root.add(punchG);
  punchG.add(box(0.15, 0.13, 0.11, 'd7-punch'));
  const deck = new CardDeck();
  const deckView = new DeckView(deck, IBM_80, { name: 'punched cards', topIndex: () => deck.length - 1, maxHeight: 0.04 });
  deckView.object.position.set(0, 0.13, 0.0);
  deckView.object.scale.setScalar(0.75);
  punchG.add(deckView.object);
  label(punchG, 'the IBM punch: the table on cards', [0, 0.2, 0], 'd7-tag');
  stage.tagPart(punchG, 'card-punch', () => ({ cards: m.cards.length, 'last card': m.cards.length ? m.cards[m.cards.length - 1].values.join(', ') : '—', speed: 'about 100 cards a minute' }));

  // ---- the cable board (the set-up sheet) ----------------------------------------------------------------------------------
  const board = buildPlugboardView(stage, ENIAC_BOARD, {
    name: 'cable-board',
    pitch: 0.0105,
    rowPitch: 0.0105 * 1.75,
    panel: () => m.plan.panel,
    editable: () => true,
    live: () => (sim.now - e.lastRoutedAt < 400 ? e.lastRouted : null),
    describe: (hub) => hub.group.hint ?? null,
    face: '#23272b',
    upright: true,
  });
  board.object.position.set(...BOARD_AT);
  board.object.rotation.x = BOARD_LEAN;
  stage.root.add(board.object);
  label(board.object, 'the cables: the set-up sheet (the programmers plug it in)', [0, board.size.d + 0.035, 0], 'd7-title');
  // pending jobs: a ring at each end of a cable still to plug (yellow) or to pull (red)
  const ringGeo = new THREE.TorusGeometry(0.006, 0.0012, 6, 18);
  const plugMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, toneMapped: false });
  const pullMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, toneMapped: false });
  owned.push(plugMat, pullMat);
  const markers = new THREE.Group();
  board.space.add(markers);
  let markerKey = '';
  const drawMarkers = () => {
    const jobs = [...m.jobs(), ...m.crew.filter((w) => w.job).map((w) => w.job!)];
    const key = jobs.map((j) => j.key).join('|');
    if (key === markerKey) return;
    markerKey = key;
    markers.clear();
    for (const j of jobs) {
      if (j.kind === 'switch') continue;
      for (const hub of [j.a, j.b]) {
        const r = new THREE.Mesh(ringGeo, j.kind === 'plug' ? plugMat : pullMat);
        const p = board.hubLocal(hub);
        r.position.set(p.x, p.y + 0.002, p.z);
        r.rotation.x = Math.PI / 2;
        markers.add(r);
      }
    }
  };

  // ---- one decade opened: accumulator 3's units, ten flip-flops in a ring ----------------------------------------------------------
  const decG = new THREE.Group();
  decG.name = 'opened-decade';
  decG.position.set(...DECADE_AT);
  stage.root.add(decG);
  // its flip-flops are circuits (OPENED_DECADE): the views show their triodes at work
  const opened = e.acc[OPENED_DECADE.acc - 1].decades[OPENED_DECADE.decade].circuits();
  if (!opened) throw new Error('D7: the opened decade’s flip-flops must be solved as circuits');
  decG.add(box(0.36, 0.012, 0.3, 'walnut'));
  const ffViews: FlipFlopView[] = opened.stages.map((ff, k) => {
    const v = buildFlipFlopView(stage, ff, { name: `stage ${k}`, scale: 0.42, terminals: false, labels: false, neonLabels: ['', String(k)] });
    const a = Math.PI / 2 + (k / 10) * Math.PI * 2;
    v.object.position.set(Math.cos(a) * 0.12, 0.012, -Math.sin(a) * 0.1);
    v.object.rotation.y = a - Math.PI / 2;
    decG.add(v.object);
    return v;
  });
  const dffView = buildFlipFlopView(stage, opened.decadeFF, { name: 'decade flip-flop', scale: 0.42, terminals: false, labels: false, neonLabels: ['', 'carry'] });
  dffView.object.position.set(0, 0.012, 0.0);
  decG.add(dffView.object);
  label(decG, 'one decade opened: accumulator 3’s units, ten flip-flops in a ring', [0, 0.16, -0.08], 'd7-title');
  label(dffView.object, 'decade flip-flop', [0, 0.06, 0], 'd7-tag');

  // ---- the Teletype from Aberdeen ------------------------------------------------------------------------------------------------
  const ttyG = new THREE.Group();
  ttyG.name = 'teletype';
  ttyG.position.set(...TTY_AT);
  stage.root.add(ttyG);
  ttyG.add(box(0.26, 0.05, 0.18, 'walnut'));
  const ttyBody = box(0.14, 0.07, 0.11, 'enamel-grey', 0, 0.05, 0);
  ttyBody.userData.casing = true;
  ttyG.add(ttyBody);
  const ttyPaper = stage.surface({ width: 0.14, height: 0.11, pxPerMetre: 4400, name: 'the Teletype’s sheet' });
  ttyPaper.mesh.position.set(0, 0.18, -0.03);
  ttyPaper.mesh.rotation.x = -0.25;
  ttyG.add(ttyPaper.mesh);
  label(ttyG, 'the Teletype from Aberdeen', [0, 0.27, 0], 'd7-tag');

  // ---- the six programmers -------------------------------------------------------------------------------------------------------------
  const home = (i: number): [number, number] => (i < 3 ? [-0.68 + i * 0.07, -0.16 + i * 0.07] : [0.82 - (i - 3) * 0.07, -0.12 + (i - 3) * 0.06]);
  const crewFigs = m.crew.map((w, i) => {
    const [x, z] = home(i);
    const f = people.figure({ name: w.name, position: [x, 0, z], scale: 0.9, color: ['#6b3a4a', '#3d5a7a', '#5a6b3d', '#7a5a3d', '#4a4a6b', '#6b5a4a'][i] });
    f.object.rotation.y = Math.PI;
    return f;
  });
  const placeOf = (w: (typeof m.crew)[number]): [number, number] => {
    const j = w.job;
    if (!j) return home(m.crew.indexOf(w));
    if (j.key === 'check') return [unitX('initiating') + (w.name === 'Betty Snyder' ? 0.12 : 0), ROW_Z + 0.2];
    if (j.kind === 'switch') {
      const u: UnitId = j.path.startsWith('acc') ? (`acc${j.path[3]}` as UnitId) : j.path.startsWith('ct') ? 'constant' : j.path.startsWith('mp') ? 'master' : 'printer';
      return [unitX(u), ROW_Z + 0.16];
    }
    const p = board.hubLocal(j.a);
    return [BOARD_AT[0] + p.x, BOARD_AT[2] + 0.09];
  };
  const walking = new Map<string, string>();
  const facing = new Map<string, string>();
  const acts = new Map<object, PersonAction>();
  const act = (fig: PersonFigure, a: PersonAction) => {
    if (acts.get(fig) === a) return;
    acts.set(fig, a);
    fig.do(a);
  };

  // ---- cameras ---------------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.66, 0.84], target: [0, 0.12, -0.2] });
  stage.addView('The accumulators', { position: [0.12, 0.34, 0.12], target: [0.12, 0.24, ROW_Z] });
  stage.addView('The cables', { position: [0.02, 0.31, 0.68], target: [0.02, 0.15, BOARD_AT[2] - 0.02] });
  stage.addView('The master programmer', { position: [unitX('master'), 0.34, 0.05], target: [unitX('master'), 0.22, ROW_Z] });
  stage.addView('The initiating unit', { position: [unitX('initiating') + 0.04, 0.3, 0.02], target: [unitX('initiating'), 0.18, ROW_Z] });
  stage.addView('Inside a decade', { position: [DECADE_AT[0], 0.3, DECADE_AT[2] + 0.3], target: [DECADE_AT[0], 0.03, DECADE_AT[2]] });
  stage.addView('The cards', { position: [unitX('printer') + 0.17, 0.32, ROW_Z + 0.3], target: [unitX('printer') + 0.17, 0.12, ROW_Z + 0.06] });
  stage.setView('Overview', false);

  // ---- HUD -------------------------------------------------------------------------------------------------------------------------------
  const hp = hud.panel({ title: 'ENIAC', corner: 'tr' });
  hp.classList.add('d7-hud');
  const setSheet = hud.readout(hp, 'Set-up', '');
  const setRewire = hud.readout(hp, 'Rewiring', '');
  const setRun = hud.readout(hp, 'Run', '');
  const setNow = hud.readout(hp, 'Now', '');
  const bGo = hud.button(hp, 'Initiating pulse (I)', () => m.initiate(), { primary: true, title: 'Clear the accumulators and start the program' });
  const bWait = hud.button(hp, 'Wait for the programmers (10 min/s)', () => {
    hurried = true;
    clock.setSpeed(600);
  }, { title: 'Run the clock faster while they rewire; it comes back to real time when they are done' });
  const bReply = hud.button(hp, 'Send the table to Aberdeen', () => m.sendAnswer(), { title: 'The answer goes back by Teletype' });
  const tp = hud.panel({ title: 'The table, as punched', corner: 'br' });
  tp.classList.add('d7-hud');
  const tableEl = document.createElement('pre');
  tableEl.className = 'd7-table mono';
  tp.append(tableEl);
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="d7-legend">
    <div><span class="dot" style="background:#ff7a3a"></span>a neon: the flip-flop that is on (the digit)</div>
    <div><span class="dot" style="background:#ffd27a"></span>a decade flip-flop set: a carry owed</div>
    <div><span class="dot" style="background:#6fd3ff"></span>cables that carried a pulse just now</div>
    <div class="dim">Watch a ring step at 1/100,000×.</div></div>`;
  const onMode = (mode: string) => {
    inside = mode === 'inside';
    board.setInside(inside);
    for (const v of ffViews) v.setInside(inside);
    dffView.setInside(inside);
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- the faces of the panels ------------------------------------------------------------------------------------------------------
  const faceKeys = new Map<UnitId, string>();
  const drawFace = (u: UnitId) => {
    const s = faces.get(u)!;
    const sw = e.switches;
    let key = '';
    if (u.startsWith('acc')) key = JSON.stringify(sw.acc[Number(u[3]) - 1]) + describeDoing(Number(u[3]) - 1);
    else if (u === 'master') key = JSON.stringify(sw.mp) + JSON.stringify(e.steppers);
    else if (u === 'constant') key = JSON.stringify(sw.ct);
    else if (u === 'printer') key = JSON.stringify(sw.printer) + m.cards.length;
    else if (u === 'cycling') key = `${e.busy}${Math.floor(sim.now / 200)}`;
    else key = `${e.busy}`;
    if (faceKeys.get(u) === key) return;
    faceKeys.set(u, key);
    const { ctx: g, canvas } = s;
    const W = canvas.width;
    const Hh = canvas.height;
    g.fillStyle = '#17181b';
    g.fillRect(0, 0, W, Hh);
    g.strokeStyle = '#5a5f66';
    g.lineWidth = 2;
    g.strokeRect(3, 3, W - 6, Hh - 6);
    g.fillStyle = '#d8d2c2';
    const f = (px: number) => `${Math.round(px)}px "Helvetica Neue", Arial, sans-serif`;
    g.font = f(W * 0.085);
    const txt = (t: string, x: number, y: number) => g.fillText(t, x, y);
    if (u.startsWith('acc')) {
      const k = Number(u[3]) - 1;
      g.textAlign = 'center';
      txt(`ACCUMULATOR ${k + 1}`, W / 2, Hh * 0.045);
      g.font = f(W * 0.06);
      txt('decade flip-flops · P M', W / 2, Hh * 0.2);
      txt('10 9 8 7 6 5 4 3 2 1', W / 2, Hh * 0.565);
      g.textAlign = 'left';
      g.font = f(W * 0.058);
      sw.acc[k].forEach((c, i) => {
        const y = Hh * (0.61 + i * 0.03);
        g.fillStyle = e.acc[k].controls[i].left > 0 ? '#7ee081' : '#b8b2a2';
        txt(`${String(i + 1).padStart(2)} ${c.op.padEnd(2)} ${c.cc}${i >= 4 ? ` ×${c.repeat}` : ''}`, W * 0.08, y);
      });
    } else if (u === 'master') {
      g.textAlign = 'center';
      txt('MASTER PROGRAMMER', W / 2, Hh * 0.045);
      (['A', 'B'] as StepperId[]).forEach((st, i) => {
        const y0 = Hh * (0.1 + i * 0.42);
        const s2 = e.steppers[st];
        const cfg = sw.mp[st];
        g.fillStyle = '#d8d2c2';
        g.font = f(W * 0.07);
        txt(`stepper ${st}`, W / 2, y0 + Hh * 0.04);
        for (let k = 1; k <= 6; k++) {
          const y = y0 + Hh * (0.06 + k * 0.045);
          g.fillStyle = k === s2.stage ? '#ff7a3a' : '#3a2a24';
          g.beginPath();
          g.arc(W * 0.2, y - Hh * 0.012, W * 0.04, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = k <= cfg.stages ? '#d8d2c2' : '#6a6a6a';
          g.textAlign = 'left';
          g.font = f(W * 0.06);
          txt(`stage ${k}: ${cfg.counts[k - 1]}`, W * 0.3, y);
        }
        g.textAlign = 'center';
        g.fillStyle = '#ffd27a';
        txt(`count ${s2.count}`, W / 2, y0 + Hh * 0.38);
      });
    } else if (u === 'constant') {
      g.textAlign = 'center';
      txt('CONSTANT', W / 2, Hh * 0.045);
      txt('TRANSMITTER', W / 2, Hh * 0.075);
      (['J', 'K'] as const).forEach((c, i) => {
        const y = Hh * (0.2 + i * 0.2);
        const cs = sw.ct[c];
        g.font = f(W * 0.075);
        g.fillStyle = '#d8d2c2';
        txt(`${c}  ${cs.sign}`, W / 2, y);
        g.font = f(W * 0.085);
        g.fillStyle = '#ffd27a';
        txt(cs.digits.slice().reverse().join(''), W / 2, y + Hh * 0.05);
        g.font = f(W * 0.06);
        g.fillStyle = '#b8b2a2';
        txt(`= ${constantValue(cs)}`, W / 2, y + Hh * 0.09);
      });
    } else if (u === 'printer') {
      g.textAlign = 'center';
      txt('PRINTER', W / 2, Hh * 0.045);
      g.font = f(W * 0.065);
      sw.printer.forEach((on, k) => {
        g.fillStyle = on ? '#ffd27a' : '#6a6a6a';
        txt(`acc. ${k + 1}: ${on ? 'punched' : 'off'}`, W / 2, Hh * (0.15 + k * 0.05));
      });
      g.fillStyle = '#d8d2c2';
      txt(`${m.cards.length} cards`, W / 2, Hh * 0.45);
    } else if (u === 'cycling') {
      g.textAlign = 'center';
      txt('CYCLING UNIT', W / 2, Hh * 0.045);
      g.font = f(W * 0.06);
      txt('100,000 pulses a second', W / 2, Hh * 0.1);
      txt('20 pulse times = 200 µs', W / 2, Hh * 0.135);
      g.fillStyle = e.busy ? '#ff7a3a' : '#3a2a24';
      g.beginPath();
      g.arc(W / 2, Hh * 0.25, W * 0.08, 0, Math.PI * 2);
      g.fill();
    } else {
      g.textAlign = 'center';
      txt('INITIATING', W / 2, Hh * 0.045);
      txt('UNIT', W / 2, Hh * 0.075);
    }
    g.textAlign = 'left';
    s.update();
  };

  let ttyKey: string | null = null;
  const drawTty = () => {
    const text = m.teletype.text;
    if (text === ttyKey) return;
    ttyKey = text;
    const { ctx: g, canvas } = ttyPaper;
    g.fillStyle = '#f2ead6';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#2a2418';
    g.font = `${Math.round(canvas.height * 0.065)}px "Courier New", monospace`;
    const per = 30;
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += per) lines.push(text.slice(i, i + per));
    lines.slice(-12).forEach((ln, i) => g.fillText(ln, canvas.width * 0.04, canvas.height * (0.1 + i * 0.075)));
    ttyPaper.update();
  };

  m.eniac.cardPunched.on((c) => {
    deck.add(c.card);
    if (clock.running && clock.speed <= 2) audio.play('punch', { volume: 0.35 });
  });

  // ---- every frame --------------------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let hudAt = 0;
  let facesAt = 0;
  return {
    frame(dt) {
      const running = sim.now !== lastSim;
      lastSim = sim.now;
      updateLamps();
      const wall = performance.now();
      if (wall - facesAt > 90) {
        facesAt = wall;
        for (const u of UNITS) drawFace(u);
        drawMarkers();
      }
      drawTty();
      board.update(dt);
      deckView.update();
      for (const v of ffViews) {
        v.update();
        v.step(running ? dt : 0);
      }
      dffView.update();
      dffView.step(running ? dt : 0);
      // the programmers: walk to the job, work at it, come back
      m.crew.forEach((w, i) => {
        const fig = crewFigs[i];
        const [x, z] = placeOf(w);
        const key = `${x.toFixed(3)},${z.toFixed(3)}`;
        if (walking.get(w.name) !== key) {
          walking.set(w.name, key);
          const p = fig.object.position;
          const dist = Math.hypot(p.x - x, p.z - z);
          fig.walkTo(x, z, Math.max(1, dist / 0.12) * 1e6);
        }
        if (!fig.walking) {
          act(fig, w.job ? (w.job.key === 'check' ? 'look' : 'press') : 'idle');
          // at work they face the machine (away from you)
          if (facing.get(w.name) !== key) {
            facing.set(w.name, key);
            fig.face(Math.PI, 3e5);
          }
        }
      });
      const now = performance.now();
      if (now - hudAt > 150) {
        hudAt = now;
        const k = m.clocks;
        setSheet(m.plan.name);
        const left = m.jobs().length + m.crew.filter((w) => w.job).length;
        const rw = k.rewireStart !== null ? (k.rewireEnd !== null ? k.rewireEnd - k.rewireStart : sim.now - k.rewireStart) : null;
        setRewire(rw === null ? 'none yet' : `${formatDuration(rw)}${left ? ` · ${left} job${left === 1 ? '' : 's'} left` : ' · done'}`);
        const run = k.runStart !== null ? (k.runEnd !== null ? k.runEnd - k.runStart : sim.now - k.runStart) : null;
        setRun(run === null ? 'not yet' : `${formatDuration(run)} · ${k.runCards} card${k.runCards === 1 ? '' : 's'}${k.runEnd !== null ? ' · done' : ''}`);
        const tod = sim.timeOfDay();
        setNow(`${m.running ? 'running' : m.rewiring ? 'being rewired' : 'idle'}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        bGo.disabled = e.busy;
        bWait.disabled = !m.rewiring;
        if (hurried && !m.rewiring) {
          hurried = false;
          clock.setSpeed(1);
        }
        bReply.disabled = !m.cards.length || k.runEnd === null;
        const t = m.table();
        tableEl.textContent = t.length ? t.slice(-12).map(([n, v]) => `${String(n).padStart(3)}  ${String(v).padStart(8)}`).join('\n') : '(no cards yet)';
      }
    },
    dispose() {
      board.dispose();
      deckView.dispose();
      for (const v of ffViews) v.dispose();
      dffView.dispose();
      for (const l of labels) l.dispose();
      for (const o of owned) o.dispose();
      ringGeo.dispose();
    },
  };
}

