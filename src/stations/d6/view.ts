/**
 * D6's bench. Left: the German end (teleprinter, the SZ42 with its twelve
 * wheels, the radio mast) and Knockholt (the receiver and the reperforator
 * punching the intercept, the paper-tape part), the landline to Bletchley.
 * Middle: Colossus Mark 2 as a scale model: the bedstead with the tape loop
 * running past the photocells, the racks of valves, the switch panel, the
 * counters, the electric typewriter printing scores, two Wrens. Right: Tunny,
 * the Testery's desk. Inside: the twelve thyratron rings (one lamp a cam, the
 * active cam bright), each counter's decades as a scale of two and a ring of
 * five, and the condition as gates with its bits.
 */
import * as THREE from 'three';
import type { CanvasSurface } from '../../bench/stage';
import { ITA2 } from '../../codes/ita2';
import type { StationView, ViewContext } from '../../contracts/station';
import type { PersonAction, PersonFigure } from '../../contracts/view';
import { formatDuration, formatTimeOfDay } from '../../core/time';
import { drawGate } from '../../parts/logic/symbol';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import { buildPunchView, TapeStrip } from '../../parts/paper-tape/view';
import { buildPoleLine, block } from '../../parts/wire/view';
import { Colossus, COUNTER_LETTERS, decadeState, LOOP, RUNS } from './colossus';
import { bpChar, WHEELS } from './lorenz';
import { CHI_NAMES, type D6Model } from './model';
import './d6.css';

defineMaterial('d6-rack', { color: 0x2b2d30, metalness: 0.55, roughness: 0.5 });
defineMaterial('d6-panel', { color: 0x4d5257, metalness: 0.4, roughness: 0.55 });
defineMaterial('d6-desk', { color: 0x5e4630, metalness: 0, roughness: 0.7 });
defineMaterial('d6-valve', { color: 0x7c7466, metalness: 0.3, roughness: 0.2, transparent: true, opacity: 0.7 });
defineMaterial('d6-chassis', { color: 0x9a9da2, metalness: 0.6, roughness: 0.4 });
defineMaterial('d6-wheel', { color: 0x8c8f94, metalness: 0.8, roughness: 0.35 });
defineMaterial('d6-navy', { color: 0x1f2a44, metalness: 0.1, roughness: 0.7 });

type V3 = [number, number, number];
const GERMAN: V3 = [-0.86, 0, -0.44];
const KNOCKHOLT: V3 = [-0.84, 0, 0.16];
const COLOSSUS: V3 = [-0.02, 0, -0.3];
const TUNNY: V3 = [0.82, 0, -0.3];
const TESTERY: V3 = [0.78, 0, 0.18];

/** A box standing on y = 0 at (x, z), its own material if given. */
function box(w: number, h: number, d: number, material: string | THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = block(w, h, d, material);
  m.position.set(x, y + h / 2, z);
  return m;
}

/** A row of wheels on a cipher machine's top: one disc per wheel, numbered round. */
function wheelRow(names: readonly { name: string; size: number }[], width: number): { group: THREE.Group; discs: THREE.Mesh[] } {
  const g = new THREE.Group();
  const discs: THREE.Mesh[] = [];
  const pitch = width / names.length;
  names.forEach((w, i) => {
    const r = 0.006 + (w.size / 61) * 0.006;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.004, 18), mat('d6-wheel'));
    disc.rotation.z = Math.PI / 2;
    disc.position.set((i - (names.length - 1) / 2) * pitch, r, 0);
    // a mark on the rim, to see it turn
    const notch = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0015, 0.0015), mat('brass'));
    notch.position.set(0, r, 0);
    disc.add(notch);
    g.add(disc);
    discs.push(disc);
  });
  return { group: g, discs };
}

export function buildD6View(ctx: ViewContext, model: D6Model): StationView {
  const { stage, hud, audio, people, sim, clock } = ctx;
  const m = model;
  const col = m.colossus;
  const labels: ReturnType<typeof stage.label>[] = [];
  const owned: THREE.Material[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'd6-tag', inside = false) => {
    const l = stage.label(obj, text, { offset, className, inside });
    labels.push(l);
    return l;
  };
  let inside = stage.mode === 'inside';

  // ---- the German end ------------------------------------------------------------------------------------------------
  const germanG = new THREE.Group();
  germanG.name = 'german-end';
  germanG.position.set(...GERMAN);
  stage.root.add(germanG);
  germanG.add(box(0.34, 0.05, 0.2, 'd6-desk'));
  const tpG = box(0.12, 0.055, 0.1, 'enamel-grey', -0.08, 0.05, 0);
  tpG.userData.casing = true;
  germanG.add(tpG);
  const sz = box(0.15, 0.045, 0.09, 'iron-dark', 0.075, 0.05, 0);
  sz.name = 'sz42';
  germanG.add(sz);
  const szWheels = wheelRow(WHEELS, 0.14);
  szWheels.group.position.set(0.075, 0.095, 0);
  germanG.add(szWheels.group);
  stage.tagPart(sz, 'lorenz', () => {
    const tr = m.transmission();
    return { machine: 'Lorenz SZ42A: 12 wheels (χ 41 31 29 26 23, ψ 43 47 51 53 59, μ 61 37)', sent: tr ? `${m.link.sentCodes} of ${tr.cipher.length} characters` : 'nothing yet', limitation: 'χ2 one back' };
  }, { name: 'The Lorenz SZ42 (Tunny)', rule: 'Twelve pinwheels. For each character the teleprinter sends, the five χ wheels and the five ψ wheels each give one impulse of the key, which is added (exclusive or) to the character’s five impulses. The χ wheels move every character; the ψ wheels move together only when the motor wheels say so (a dot on μ37 with a cross on the limitation stops them). The receiving machine, set the same, adds the same key and gets the plain text back.' });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.004, 0.42, 8), mat('iron'));
  mast.position.set(0.2, 0.21, -0.06);
  germanG.add(mast);
  const waves: THREE.Mesh[] = [];
  const waveMat = new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.0, depthWrite: false });
  owned.push(waveMat);
  for (let i = 0; i < 3; i++) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.0012, 6, 32), waveMat);
    w.position.set(0.2, 0.42, -0.06);
    w.rotation.x = Math.PI / 2;
    germanG.add(w);
    waves.push(w);
  }
  label(germanG, 'the German end: teleprinter and SZ42', [0, 0.5, 0], 'd6-title');
  const operator = people.figure({ name: 'the German operator', role: 'operator', position: [GERMAN[0] - 0.06, 0, GERMAN[2] + 0.17], scale: 0.85, label: false });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI;

  // ---- Knockholt ---------------------------------------------------------------------------------------------------------
  const knockG = new THREE.Group();
  knockG.name = 'knockholt';
  knockG.position.set(...KNOCKHOLT);
  stage.root.add(knockG);
  knockG.add(box(0.36, 0.05, 0.2, 'd6-desk'));
  const receiver = box(0.1, 0.08, 0.07, 'enamel-black', -0.11, 0.05, -0.04);
  knockG.add(receiver);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 18), mat('bakelite'));
  dial.rotation.x = Math.PI / 2;
  dial.position.set(-0.11, 0.1, -0.003);
  knockG.add(dial);
  const punchV = buildPunchView(stage, m.link.punch, { name: 'reperforator', rows: 34 });
  punchV.object.position.set(0.06, 0.05, 0.02);
  punchV.object.scale.setScalar(0.9);
  knockG.add(punchV.object);
  label(knockG, 'Knockholt: the intercept', [0, 0.22, -0.02], 'd6-title');
  label(punchV.object, 'reperforator', [0.06, 0.1, 0], 'd6-tag');
  const ats = people.figure({ name: 'an ATS operator', role: 'telephone-operator', position: [KNOCKHOLT[0] - 0.08, 0, KNOCKHOLT[2] + 0.16], scale: 0.85, label: false });
  ats.setSeated(true);
  ats.object.rotation.y = Math.PI;
  const landline = buildPoleLine(stage, () => null, { from: [KNOCKHOLT[0] + 0.22, 0, KNOCKHOLT[2] - 0.13], to: [COLOSSUS[0] - 0.5, 0, COLOSSUS[2] + 0.06], poles: 3, height: 0.2, current: () => (m.stage === 'to Bletchley' ? 0.02 : 0), iRef: 0.02, label: 'landline to Bletchley Park' });
  stage.root.add(landline.object);

  // ---- Colossus -------------------------------------------------------------------------------------------------------------
  const colG = new THREE.Group();
  colG.name = 'colossus';
  colG.position.set(...COLOSSUS);
  stage.root.add(colG);
  const H = 0.28;
  // the bedstead: a frame of pulleys with the tape loop, the photocell gate in front
  const bed = new THREE.Group();
  bed.name = 'bedstead';
  bed.position.set(-0.36, 0, 0);
  colG.add(bed);
  for (const x of [-0.07, 0.07]) {
    const post = box(0.008, H, 0.008, 'steel', x, 0, -0.03);
    bed.add(post);
  }
  bed.add(box(0.15, 0.006, 0.012, 'steel', 0, H - 0.006, -0.03));
  const pulleys: THREE.Mesh[] = [];
  const loopPts: THREE.Vector3[] = [];
  const pulleyAt: V3[] = [
    [-0.055, 0.07, -0.02],
    [-0.055, H - 0.03, -0.02],
    [0.055, H - 0.03, -0.02],
    [0.055, 0.07, -0.02],
  ];
  for (const p of pulleyAt) {
    const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.02, 20), mat('nickel'));
    pl.rotation.x = Math.PI / 2;
    pl.position.set(...p);
    bed.add(pl);
    pulleys.push(pl);
  }
  // the loop's path: round the pulleys, down to the gate in front
  for (const p of [
    [-0.055, 0.057, -0.02],
    [-0.068, 0.07, -0.02],
    [-0.068, H - 0.03, -0.02],
    [-0.055, H - 0.017, -0.02],
    [0.055, H - 0.017, -0.02],
    [0.068, H - 0.03, -0.02],
    [0.068, 0.07, -0.02],
    [0.055, 0.057, -0.02],
    [0.03, 0.03, 0.03],
    [-0.03, 0.03, 0.03],
    [-0.055, 0.057, -0.02],
  ] as V3[])
    loopPts.push(new THREE.Vector3(...p));
  const loopTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loopPts, true), 80, 0.0018, 4, true), mat('paper-tape'));
  bed.add(loopTube);
  // the gate: a short straight run of the tape under the light and the photocells
  const gateBase = box(0.13, 0.025, 0.05, 'd6-panel', 0, 0, 0.045);
  bed.add(gateBase);
  let strip: TapeStrip | null = null;
  const lightMat = glowMaterial(0xfff1c0, 0);
  owned.push(lightMat);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.022), lightMat);
  lamp.position.set(0, 0.05, 0.045);
  bed.add(lamp);
  label(bed, 'the bedstead: the tape loop', [0, H + 0.04, 0], 'd6-tag');
  label(lamp, 'photocells', [0, 0.02, 0.02], 'd6-tag', true);
  // the five impulses of the character under the photocells: the carried 5-unit code (born at A4), the code Colossus broke
  const showCode = (v: string | null | undefined) => (v === null || v === undefined ? '—' : v === ' ' ? 'space' : v === '\n' ? 'line feed' : v === '\r' ? 'carriage return' : v);
  const fiveUnitCard = () => {
    const i = col.charIndexNow();
    if (i < 0) return { 'under the photocells': col.phase === 'running' ? 'the blanks: no character' : 'the tape is still', code: 'five impulses a character: × a hole (mark), • none (space)' };
    const c = col.z[i];
    const named = ITA2.names?.[c];
    return {
      'under the photocells': `character ${i + 1} of ${col.z.length}`,
      'impulses 1–5': [0, 1, 2, 3, 4].map((b) => ((c >> b) & 1 ? '×' : '•')).join(' '),
      'Bletchley wrote it': bpChar(c),
      'ITA2 letters · figures': named ?? `${showCode(ITA2.letters[c])} · ${showCode(ITA2.figures[c])}`,
      'what it is': 'cipher text: the plain character with the key added to it, impulse by impulse',
    };
  };
  stage.tagPart(lamp, 'five-unit-code', fiveUnitCard);
  stage.tagPart(bed, 'paper-tape', () => ({
    tape: col.tape ? `${col.z.length} characters of cipher text in a loop, with a start hole, a stop hole and ${LOOP.blanks} blanks` : 'none on the bedstead',
    speed: '5,000 characters a second (about 40 feet a second), read by eight photocells',
    'under the photocells': col.charIndexNow() >= 0 ? `${bpChar(col.z[col.charIndexNow()])} (character ${col.charIndexNow() + 1})` : '—',
  }));
  // the racks of valves
  const racks = new THREE.Group();
  racks.name = 'racks';
  colG.add(racks);
  const rackW = 0.16;
  const valvesPer = 8 * 7;
  const valveGeo = new THREE.CylinderGeometry(0.0032, 0.0032, 0.01, 8);
  const valves = new THREE.InstancedMesh(valveGeo, mat('d6-valve'), valvesPer * 3);
  const heaterMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.55, toneMapped: false });
  owned.push(heaterMat);
  const heaters = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0016, 6, 4), heaterMat, valvesPer * 3);
  const tmp = new THREE.Matrix4();
  let vi = 0;
  for (let r = 0; r < 3; r++) {
    const x0 = -0.2 + r * (rackW + 0.012);
    racks.add(box(rackW, H, 0.11, 'd6-rack', x0 + rackW / 2, 0, -0.03));
    // the chassis shelves the valves stand on
    for (let j = 0; j < 7; j++) racks.add(box(rackW - 0.01, 0.003, 0.02, 'd6-chassis', x0 + rackW / 2, 0.114 + j * 0.022, 0.03));
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 7; j++) {
        const x = x0 + 0.014 + i * 0.019;
        const y = 0.122 + j * 0.022;
        tmp.makeTranslation(x, y, 0.03);
        valves.setMatrixAt(vi, tmp);
        heaters.setMatrixAt(vi, tmp);
        vi++;
      }
  }
  valves.castShadow = false;
  racks.add(valves, heaters);
  stage.tagPart(racks, 'tube', () => ({ valves: '2,400 in a Mark 2 (about 1,600 in the Mark 1)', heaters: 'always on: Flowers kept them lit, because valves failed when switched on and off', 'what they do': 'generate the wheel patterns (thyratron rings), combine the streams in the switch panel’s logic, and count' }), { name: 'Valves', rule: 'Colossus’s switches were valves (vacuum tubes): thermionic triodes and pentodes for the logic and counters, thyratrons (gas-filled) for the rings that held the wheel patterns. Nothing moved but the tape, so it could count 5,000 characters a second.' });
  // the switch panel, the counters and the set total, the start button (a surface on the middle rack)
  const panel = stage.surface({ width: 0.15, height: 0.1, pxPerMetre: 4200, name: 'switch panel' });
  panel.mesh.position.set(-0.2 + rackW + 0.012 + rackW / 2, 0.06, 0.0255);
  racks.add(panel.mesh);
  const counters = stage.surface({ width: 0.15, height: 0.1, pxPerMetre: 4200, emissive: true, name: 'counters' });
  counters.mesh.position.set(-0.2 + 2 * (rackW + 0.012) + rackW / 2, 0.06, 0.0255);
  racks.add(counters.mesh);
  const start = new THREE.Group();
  start.name = 'start-button';
  const startCap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.008, 18), mat('magnet-red'));
  startCap.rotation.x = Math.PI / 2;
  start.add(startCap);
  start.position.set(-0.2 + rackW / 2, 0.06, 0.03);
  racks.add(start);
  label(start, 'START · R', [0, 0.02, 0.01], 'd6-tag');
  stage.interact(start, { cursor: 'pointer', onClick: () => nextRun() });
  label(racks, 'Colossus Mark 2 (a scale model)', [0.05, H + 0.08, 0], 'd6-title');
  label(panel.mesh, 'switch panel', [0, 0.065, 0], 'd6-tag');
  label(counters.mesh, 'counters a–e', [0, 0.065, 0], 'd6-tag');
  stage.tagPart(panel.mesh, 'colossus-switches', () => ({ run: col.run?.name ?? 'none set up', switches: col.run ? col.run.switches.map((s) => `${s.switch}: ${s.set}`).join('; ') : '—', 'switches and plugs set so far': col.switchesSet }), { name: 'The switch panel', rule: 'Colossus’s program: switches pick which streams go in (the tape, the wheels, their deltas), the Q panel’s switches and the plugs combine them into the condition each counter counts, and the stepping switches say which wheels move on between passes. A new kind of run means setting them again by hand.' });
  stage.tagPart(counters.mesh, 'colossus-counters', () => Object.fromEntries(COUNTER_LETTERS.map((l, k) => [`counter ${l}`, col.counterNow(k)])), { name: 'The counters', rule: 'Five counters of four decades each, counting to 9,999. Each decade is a scale of two (a flip-flop) followed by a ring of five: two pulses move the ring one place, so the ring and the flip-flop together hold 0–9, and the ring going round carries into the next decade. At the stop hole the counts go onto relays and, if over the set total, are printed while the tape goes round again.' });
  // the typewriter
  const typeG = new THREE.Group();
  typeG.name = 'typewriter';
  typeG.position.set(0.2, 0, 0.12);
  colG.add(typeG);
  typeG.add(box(0.2, 0.06, 0.12, 'd6-desk'));
  typeG.add(box(0.1, 0.03, 0.07, 'enamel-black', 0, 0.06, 0.01));
  const paper = stage.surface({ width: 0.09, height: 0.11, pxPerMetre: 5200, name: 'printed scores' });
  paper.mesh.position.set(0, 0.14, -0.02);
  paper.mesh.rotation.x = -0.25;
  typeG.add(paper.mesh);
  label(typeG, 'the typewriter: scores', [0, 0.23, 0], 'd6-tag');
  stage.tagPart(typeG, 'typewriter', () => ({ printed: col.printout.filter((p) => p.doneAt !== null).length, waiting: col.printout.filter((p) => p.doneAt === null).length }), { name: 'The typewriter', rule: 'An electric typewriter driven by relays prints each score over the set total, with the counter and the settings, while the tape goes round for the next pass. A codebreaker reads the column of scores: the one far above the rest is the setting.' });
  // the Wrens
  const wren1 = people.figure({ name: 'a Wren at the bedstead', position: [COLOSSUS[0] - 0.36, 0, COLOSSUS[2] + 0.16], scale: 0.75, color: '#1f2a44', label: false });
  const wren2 = people.figure({ name: 'a Wren at the switches', position: [COLOSSUS[0] - 0.02, 0, COLOSSUS[2] + 0.17], scale: 0.75, color: '#1f2a44', label: false });
  wren1.object.rotation.y = Math.PI;
  wren2.object.rotation.y = Math.PI;
  const breaker = people.figure({ name: 'a codebreaker', position: [COLOSSUS[0] + 0.2, 0, COLOSSUS[2] + 0.3], scale: 0.75, label: false });
  breaker.object.rotation.y = Math.PI;

  // ---- Inside: the thyratron rings, the decades, the condition ----------------------------------------------------------------
  // the twelve rings stand on a board beside Colossus: the χ rings, the ψ rings, the motors (shown in Inside)
  const ringsG = new THREE.Group();
  ringsG.name = 'thyratron-rings';
  ringsG.position.set(0.44, 0, -0.36);
  stage.root.add(ringsG);
  ringsG.add(box(0.4, 0.3, 0.012, 'd6-rack', 0, 0, -0.012));
  const lampGeo = new THREE.SphereGeometry(0.0021, 6, 4);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  owned.push(lampMat);
  const ringLamps = new THREE.InstancedMesh(lampGeo, lampMat, WHEELS.reduce((s, w) => s + w.size, 0));
  ringLamps.frustumCulled = false;
  const ringBase: number[] = [];
  {
    let i = 0;
    const rows = [WHEELS.slice(0, 5), WHEELS.slice(5, 10), WHEELS.slice(10)];
    rows.forEach((ws, rowIx) => {
      const radii = ws.map((w) => 0.011 + w.size * 0.00036);
      const width = radii.reduce((s, r) => s + 2 * r + 0.008, -0.008);
      let x = -width / 2;
      const y = 0.255 - rowIx * 0.095;
      ws.forEach((w, j) => {
        const r = radii[j];
        x += r;
        ringBase.push(i);
        for (let c = 0; c < w.size; c++) {
          const a = Math.PI / 2 - (c / w.size) * Math.PI * 2;
          tmp.makeTranslation(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.004);
          ringLamps.setMatrixAt(i++, tmp);
        }
        const tag = new THREE.Object3D();
        tag.position.set(x, y, 0.006);
        ringsG.add(tag);
        label(tag, w.name, [0, 0, 0], 'd6-ring-tag', true);
        x += r + 0.008;
      });
    });
  }
  ringsG.add(ringLamps);
  label(ringsG, 'the thyratron rings: a lamp a cam (crosses dim), the active cam bright', [0, 0.33, 0], 'd6-tag', true);
  stage.tagPart(ringsG, 'thyratron-rings', () => ({ rings: 12, thyratrons: 501, stepping: 'one place per sprocket hole, from the start hole' }), { name: 'Thyratron rings', rule: 'Each of the twelve wheels is a ring of thyratrons, one per cam (501 in all), its pattern set by U-shaped pins. One thyratron in a ring is struck at the setting when the start hole passes; each sprocket hole moves it on one place, so the ring gives the wheel’s stream of dots and crosses in step with the tape, as the German wheel would have.' });
  // the condition as gates, and counter a's decades
  const logic = stage.surface({ width: 0.2, height: 0.1, pxPerMetre: 3600, emissive: true, name: 'the condition' });
  logic.mesh.position.set(0.39, 0.07, 0.29);
  logic.mesh.rotation.set(-0.7, -0.2, 0, 'YXZ');
  colG.add(logic.mesh);
  label(logic.mesh, 'counter a’s condition, now', [0, 0.065, 0], 'd6-tag', true);

  // ---- Tunny and the Testery ---------------------------------------------------------------------------------------------------
  const tunnyG = new THREE.Group();
  tunnyG.name = 'tunny';
  tunnyG.position.set(...TUNNY);
  stage.root.add(tunnyG);
  tunnyG.add(box(0.34, 0.05, 0.2, 'd6-desk'));
  const tunny = box(0.15, 0.06, 0.09, 'enamel-green', -0.07, 0.05, -0.02);
  tunnyG.add(tunny);
  const tunnyWheels = wheelRow(WHEELS, 0.14);
  tunnyWheels.group.position.set(-0.07, 0.11, -0.02);
  tunnyG.add(tunnyWheels.group);
  tunnyG.add(box(0.1, 0.05, 0.08, 'enamel-grey', 0.1, 0.05, -0.02));
  const decr = stage.surface({ width: 0.12, height: 0.12, pxPerMetre: 4600, name: 'the decrypt' });
  decr.mesh.position.set(0.1, 0.17, -0.04);
  decr.mesh.rotation.x = -0.2;
  tunnyG.add(decr.mesh);
  label(tunnyG, 'Tunny: the British copy, and the decrypt', [0, 0.3, 0], 'd6-title');
  stage.tagPart(tunny, 'tunny', () => ({ set: CHI_NAMES.map((n) => (m.found[n] !== undefined ? `${n} ${String(m.found[n]! + 1).padStart(2, '0')}` : `${n} ?`)).join(' '), printed: `${m.decrypt.length} characters` }), { name: 'Tunny (the British machine)', rule: 'A copy of the German machine built at Dollis Hill from Tutte’s reconstruction, its wheels set by plugs and switches. Set to the χ wheels alone it makes the de-chi for the Testery; set to all twelve, it adds the key again and prints the plain text.' });
  const testG = new THREE.Group();
  testG.name = 'testery';
  testG.position.set(...TESTERY);
  stage.root.add(testG);
  testG.add(box(0.28, 0.05, 0.16, 'd6-desk'));
  const sheet = box(0.1, 0.002, 0.07, 'paper', 0, 0.05, 0);
  testG.add(sheet);
  label(testG, 'the Testery', [0, 0.2, 0], 'd6-title');
  const tester = people.figure({ name: 'a Testery codebreaker', position: [TESTERY[0], 0, TESTERY[2] + 0.14], scale: 0.75, label: false });
  tester.setSeated(true);
  tester.object.rotation.y = Math.PI;

  // ---- cameras ------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.82, 1.02], target: [-0.02, 0.04, -0.12] });
  stage.addView('The German end', { position: [-0.8, 0.42, 0.22], target: [-0.84, 0.12, -0.44] });
  stage.addView('Knockholt', { position: [-0.78, 0.38, 0.68], target: [-0.82, 0.08, 0.16] });
  stage.addView('The bedstead', { position: [-0.3, 0.26, 0.28], target: [-0.38, 0.12, -0.3] });
  stage.addView('Colossus', { position: [0.0, 0.42, 0.62], target: [-0.02, 0.16, -0.3] });
  stage.addView('The typewriter', { position: [0.2, 0.32, 0.25], target: [0.18, 0.13, -0.18] });
  stage.addView('Tunny and the Testery', { position: [0.78, 0.42, 0.7], target: [0.8, 0.1, -0.06] });
  stage.setView('Overview', false);

  // ---- HUD ------------------------------------------------------------------------------------------------------------------------
  const hudP = hud.panel({ title: 'Bletchley Park', corner: 'tr' });
  hudP.classList.add('d6-hud');
  const setStage = hud.readout(hudP, 'Now', '');
  const setTime = hud.readout(hudP, 'Time', '');
  const setBest = hud.readout(hudP, 'Best 1+2', '');
  const setFound = hud.readout(hudP, 'Set', '');
  const bReport = hud.button(hudP, 'Tonight’s report (a long message)', () => m.takeReport(), { title: 'Colossus’s counts need thousands of letters: put the German high command’s long situation report on the link as the message' });
  const bSend = hud.button(hudP, 'The German operator sends', () => m.send(), { title: 'Start the night’s transmission' });
  const bRun = hud.button(hudP, 'Start the next run (R)', () => nextRun(), { primary: true, title: 'The Wrens set the switches and start the tape' });
  const bTake = hud.button(hudP, 'Take the best score (T)', () => takeBest(), { title: 'The codebreaker takes the highest count as the setting' });
  const bTest = hud.button(hudP, 'To the Testery', () => m.toTestery(), { title: 'De-chi, the ψ and motor wheels by hand, then Tunny prints the plain text' });
  const bAuto = hud.button(hudP, 'Let the Newmanry carry on', () => m.setAuto(!m.auto), { title: 'The Wrens and codebreakers do the rest at their own pace' });
  const cnt = hud.panel({ title: 'Counters', corner: 'br' });
  cnt.classList.add('d6-hud');
  const setRun = hud.readout(cnt, 'Run', '');
  const setPass = hud.readout(cnt, 'Pass', '');
  const setCounts = hud.readout(cnt, 'a b c d e', '');
  const setTotal = hud.readout(cnt, 'Set total', '');
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="d6-legend">
    <div><span class="dot" style="background:#ffd27a"></span>a thyratron ring’s lamp: a cross cam (dim) or the active cam (bright)</div>
    <div><span class="dot" style="background:#7ee081"></span>the condition holds: the counter counts</div>
    <div class="dim">Watch the tape at 1/1000×: each row is one character.</div></div>`;
  const nextRun = () => {
    if (m.stage !== 'on Colossus' || col.phase === 'running') return;
    if (m.found['χ1'] === undefined) m.runColossus('1+2');
    else if (CHI_NAMES.some((n) => m.found[n] === undefined)) m.runColossus('short');
  };
  const takeBest = () => {
    if (col.phase !== 'done' || !col.run) return;
    m.accept(col.run.id);
  };
  stage.keys.on('r', { down: (e) => !e.repeat && nextRun() });
  stage.keys.on('t', { down: (e) => !e.repeat && takeBest() });

  const onMode = (mode: string) => {
    inside = mode === 'inside';
    ringsG.visible = inside;
    logic.mesh.visible = inside;
    legend.style.display = inside ? '' : 'none';
    punchV.setInside(inside);
    landline.setInside(inside);
  };
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- drawing -----------------------------------------------------------------------------------------------------------------
  const drawPanel = (c: CanvasSurface) => {
    const { ctx: g, canvas } = c;
    g.fillStyle = '#3a3f45';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#e8e2d0';
    g.font = `${Math.round(canvas.height * 0.07)}px sans-serif`;
    g.fillText(col.run ? col.run.name : 'no run set up', canvas.width * 0.04, canvas.height * 0.1);
    const sw = col.run?.switches ?? RUNS['1+2'].switches;
    const rows = Math.min(10, sw.length);
    for (let i = 0; i < rows; i++) {
      const y = canvas.height * (0.18 + i * 0.08);
      const on = !!col.run;
      g.fillStyle = on ? '#ffd27a' : '#777';
      g.beginPath();
      g.arc(canvas.width * 0.06, y - canvas.height * 0.02, canvas.height * 0.018, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#d8d2c2';
      g.font = `${Math.round(canvas.height * 0.052)}px sans-serif`;
      g.fillText(`${sw[i].switch}: ${sw[i].set}`.slice(0, 40), canvas.width * 0.11, y);
    }
    c.update();
  };
  let panelKey = '';
  let countersKey = '';
  const drawCounters = () => {
    const key = COUNTER_LETTERS.map((_, k) => col.counterNow(k)).join(',');
    if (key === countersKey) return;
    countersKey = key;
    const { ctx: g, canvas } = counters;
    const W = canvas.width;
    const Hh = canvas.height;
    g.fillStyle = '#121212';
    g.fillRect(0, 0, W, Hh);
    for (let k = 0; k < 5; k++) {
      const v = col.counterNow(k);
      const y = Hh * (0.08 + k * 0.17);
      g.fillStyle = '#ffd27a';
      g.font = `bold ${Math.round(Hh * 0.08)}px monospace`;
      g.fillText(COUNTER_LETTERS[k], W * 0.03, y + Hh * 0.08);
      const digits = String(v).padStart(4, '0');
      for (let d = 0; d < 4; d++) {
        const dig = Number(digits[d]);
        const st = decadeState(dig);
        const x0 = W * (0.12 + d * 0.22);
        // the scale of two (one lamp) and the ring of five (five lamps)
        g.fillStyle = st.two ? '#ff8a3a' : '#3a2a20';
        g.beginPath();
        g.arc(x0 + W * 0.012, y + Hh * 0.04, Hh * 0.018, 0, Math.PI * 2);
        g.fill();
        for (let r = 0; r < 5; r++) {
          g.fillStyle = st.ring === r ? '#ff8a3a' : '#3a2a20';
          g.beginPath();
          g.arc(x0 + W * (0.045 + r * 0.026), y + Hh * 0.04, Hh * 0.016, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = '#ffb070';
        g.font = `${Math.round(Hh * 0.06)}px monospace`;
        g.fillText(String(dig), x0 + W * 0.07, y + Hh * 0.13);
      }
    }
    counters.update();
  };
  let paperKey = '';
  const drawPaper = () => {
    const done = col.printout.filter((p) => p.doneAt !== null);
    const key = `${done.length}`;
    if (key === paperKey) return;
    paperKey = key;
    const { ctx: g, canvas } = paper;
    g.fillStyle = '#f3ecd8';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#2a2418';
    g.font = `${Math.round(canvas.height * 0.052)}px "Courier New", monospace`;
    const lines = done.slice(-14).map((p) => p.text);
    lines.forEach((ln, i) => g.fillText(ln, canvas.width * 0.05, canvas.height * (0.08 + i * 0.065)));
    paper.update();
  };
  let decrKey = '';
  const drawDecrypt = () => {
    const key = `${m.decrypt.length}`;
    if (key === decrKey) return;
    decrKey = key;
    const { ctx: g, canvas } = decr;
    g.fillStyle = '#f3ecd8';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#2a2418';
    g.font = `${Math.round(canvas.height * 0.05)}px "Courier New", monospace`;
    const per = 26;
    const text = m.decrypt;
    const lines: string[] = [];
    for (let i = Math.max(0, text.length - per * 14); i < text.length; i += per) lines.push(text.slice(i, i + per));
    lines.slice(-14).forEach((ln, i) => g.fillText(ln, canvas.width * 0.04, canvas.height * (0.08 + i * 0.066)));
    decr.update();
  };
  let logicKey = '';
  const drawLogic = () => {
    const i = col.charIndexNow();
    const s = col.passSettings[0];
    const run = col.run;
    let bits = [false, false, false, false];
    let out = false;
    if (i > 0 && s && run?.id === '1+2') {
      const z = col.z;
      const dz1 = ((z[i] ^ z[i - 1]) & 1) === 1;
      const dz2 = (((z[i] ^ z[i - 1]) >> 1) & 1) === 1;
      const p1 = m.patterns[0];
      const p2 = m.patterns[1];
      const dc1 = (p1[(s.chi1 + i) % 41] ^ p1[(s.chi1 + i - 1) % 41]) === 1;
      const dc2 = (p2[(s.chi2 + i) % 31] ^ p2[(s.chi2 + i - 1) % 31]) === 1;
      bits = [dz1, dz2, dc1, dc2];
      out = col.conditionAt(0, i);
    }
    const key = `${bits.join()}${out}${run?.id ?? ''}`;
    if (key === logicKey) return;
    logicKey = key;
    const { ctx: g, canvas } = logic;
    g.fillStyle = '#16140f';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const Hh = canvas.height;
    const names = ['ΔZ1', 'ΔZ2', 'Δχ1', 'Δχ2'];
    g.font = `${Math.round(Hh * 0.08)}px sans-serif`;
    names.forEach((n, k) => {
      g.fillStyle = bits[k] ? '#7ee081' : '#9a9a9a';
      g.fillText(`${n} ${bits[k] ? '×' : '•'}`, canvas.width * 0.02, Hh * (0.2 + k * 0.2));
    });
    drawGate(g, 'XOR', { x: canvas.width * 0.28, y: Hh * 0.12, size: Hh * 0.28, lit: [bits[0], bits[1]], out: bits[0] !== bits[1], lineWidth: 3 });
    drawGate(g, 'XOR', { x: canvas.width * 0.28, y: Hh * 0.55, size: Hh * 0.28, lit: [bits[2], bits[3]], out: bits[2] !== bits[3], lineWidth: 3 });
    drawGate(g, 'XNOR', { x: canvas.width * 0.6, y: Hh * 0.33, size: Hh * 0.3, lit: [bits[0] !== bits[1], bits[2] !== bits[3]], out, lineWidth: 3 });
    g.fillStyle = out ? '#7ee081' : '#9a9a9a';
    g.font = `bold ${Math.round(Hh * 0.09)}px sans-serif`;
    g.fillText(out ? 'dot: count' : 'cross', canvas.width * 0.82, Hh * 0.5);
    logic.update();
  };
  const colors = { cross: new THREE.Color(0x6a5326), dot: new THREE.Color(0x1d1b18), active: new THREE.Color(0xffe38a) };
  const updateRings = () => {
    const i = Math.max(0, col.charIndexNow());
    const tr = m.transmission();
    const running = col.phase === 'running';
    const s = col.passSettings[0];
    WHEELS.forEach((w, k) => {
      const p = m.patterns[k];
      // the ring's position: for χ1 and χ2 on the 1+2 run, the setting tried plus the place; else at rest
      let pos = -1;
      if (running && s && k === 0 && s.chi1 !== undefined) pos = (s.chi1 + i) % w.size;
      else if (running && s && k === 1 && s.chi2 !== undefined) pos = (s.chi2 + i) % w.size;
      else if (running && k < 5 && m.found[CHI_NAMES[k]] !== undefined) pos = (m.found[CHI_NAMES[k]]! + i) % w.size;
      for (let c = 0; c < w.size; c++) ringLamps.setColorAt(ringBase[k] + c, c === pos ? colors.active : p[c] ? colors.cross : colors.dot);
      void tr;
    });
    if (ringLamps.instanceColor) ringLamps.instanceColor.needsUpdate = true;
  };

  // ---- every frame ---------------------------------------------------------------------------------------------------------------
  const acts = new Map<object, PersonAction>();
  const act = (fig: PersonFigure, a: PersonAction) => {
    if (acts.get(fig) === a) return;
    acts.set(fig, a);
    fig.do(a);
  };
  let hudAt = 0;
  let lastSim = sim.now;
  let printed = 0;
  let wasOp = '';
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      m.setWatching(clock.speed <= 0.011);
      punchV.update();
      landline.step(Math.min(simDt, dt * 3));
      // the German machine's wheels turn as it sends
      const tr = m.transmission();
      const k = m.link.sentCodes;
      if (tr) {
        WHEELS.forEach((w, j) => {
          const pos = j < 5 ? (tr.settings[j] + k) % w.size : j < 10 ? (tr.settings[j] + (tr.key.psiSteps[Math.min(k, tr.key.psiSteps.length - 1)] ?? 0)) % w.size : j === 10 ? tr.key.mu61[Math.min(k, tr.key.mu61.length - 1)] : tr.key.mu37[Math.min(k, tr.key.mu37.length - 1)];
          szWheels.discs[j].rotation.x = (pos / w.size) * Math.PI * 2;
        });
      }
      // radio waves while the link is busy
      const sending = m.link.sending;
      const ph = (performance.now() / 900) % 1;
      waves.forEach((w, i) => {
        const u = (ph + i / 3) % 1;
        w.scale.setScalar(0.4 + u * 2.2);
      });
      waveMat.opacity = sending ? 0.55 : 0;
      // the tape on the bedstead
      if (col.tape && (!strip || strip.tape !== col.tape)) {
        if (!strip) {
          strip = new TapeStrip(col.tape, { rows: 44, name: 'the tape at the photocells', highlight: () => (col.phase === 'running' ? Math.floor(col.placeNow() - LOOP.startBefore) + 3 : null) });
          strip.object.position.set(0, 0.026, 0.045);
          strip.object.rotation.y = 0;
          bed.add(strip.object);
          stage.tagPart(strip.object, 'five-unit-code', fiveUnitCard);
        } else strip.setTape(col.tape);
      }
      if (strip && col.tape) {
        const row = col.phase === 'running' ? col.placeNow() - LOOP.startBefore + 3 : 0;
        const whole = Math.floor(row);
        strip.show(whole - 22, row - whole);
      }
      lightMat.emissiveIntensity = col.phase === 'running' ? 2.2 : 0.2;
      const spin = col.phase === 'running' ? sim.now / 1e6 * 40 : 0;
      pulleys.forEach((p) => (p.rotation.y = spin));
      // panel, counters, typewriter, decrypt
      const pk = `${col.run?.id ?? ''}${col.phase}`;
      if (pk !== panelKey) {
        panelKey = pk;
        drawPanel(panel);
      }
      drawCounters();
      drawPaper();
      drawDecrypt();
      if (inside) {
        drawLogic();
        updateRings();
      }
      // sounds: the typewriter
      const nowPrinted = col.printout.filter((p) => p.doneAt !== null).length;
      if (nowPrinted > printed && clock.running && clock.speed <= 2) audio.play('typebar', { volume: 0.25 });
      printed = nowPrinted;
      // people
      const op = m.link.sending ? 'type' : 'idle';
      if (op !== wasOp) {
        wasOp = op;
        operator.do(op as 'type' | 'idle');
        ats.do(m.link.sending ? 'listen' : 'idle');
      }
      act(wren1, m.stage === 'making the loop' ? 'press' : 'idle');
      act(wren2, col.phase === 'running' ? 'look' : 'idle');
      act(breaker, col.printing || col.phase === 'done' ? 'read' : 'idle');
      act(tester, m.stage === 'Testery' ? 'write' : m.stage === 'reading' || m.stage === 'read' ? 'read' : 'idle');
      const now = performance.now();
      if (now - hudAt > 150) {
        hudAt = now;
        setStage(m.doing);
        const tod = sim.timeOfDay();
        setTime(`${tod !== null ? formatTimeOfDay(tod) : ''}${m.log.readAt !== null ? ' · read' : ''} · deadline 05:30`);
        const best = col.best('1+2');
        setBest(best ? `${Colossus.lineFor(best)} · ${col.sigma(best.count).toFixed(1)} σ` : '—');
        setFound(CHI_NAMES.map((n) => (m.found[n] !== undefined ? `${n} ${String(m.found[n]! + 1).padStart(2, '0')}` : `${n} ··`)).join(' '));
        bSend.disabled = m.link.sending || ctx.courier.allSent;
        const long = (ctx.courier.message?.text.length ?? 0) >= 2000;
        bReport.style.display = long ? 'none' : '';
        bRun.disabled = m.stage !== 'on Colossus' || col.phase === 'running' || CHI_NAMES.every((n) => m.found[n] !== undefined);
        bTake.disabled = col.phase !== 'done';
        bTest.disabled = m.stage !== 'on Colossus' || CHI_NAMES.some((n) => m.found[n] === undefined);
        bAuto.textContent = m.auto ? 'The Newmanry carries on (on)' : 'Let the Newmanry carry on';
        setRun(col.run ? `${col.run.name}${col.phase === 'done' ? ' (done)' : ''}` : '—');
        setPass(col.phase === 'running' ? `${col.pass + 1} of ${col.run!.passes} · ${formatDuration(col.passUs)} a pass` : '—');
        setCounts(COUNTER_LETTERS.map((_, k2) => String(col.counterNow(k2)).padStart(4, '0')).join(' '));
        setTotal(col.run ? (col.setTotal > 0 ? `${col.setTotal} (>)` : 'off: every score printed') : '—');
      }
    },
    dispose() {
      punchV.dispose();
      landline.dispose();
      strip?.dispose();
      for (const l of labels) l.dispose();
      for (const o of owned) o.dispose();
      m.setWatching(false);
    },
  };
}
