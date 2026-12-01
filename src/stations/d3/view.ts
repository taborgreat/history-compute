/**
 * D3's bench. Left: the Model K on its plywood (two relays, two flashlight
 * bulbs, two tobacco-tin strips, two dry cells). Middle: the 4-bit relay adder
 * in four columns, most significant on the left as binary is written: each
 * column's input relays and carry relay, its lamp at the back, the A and B
 * switches at the front, and the carry wire from each column into the next.
 * Inside: the current, the coils' fields, and behind every column its contact
 * network drawn live. Right: the operator and the line.
 */
import * as THREE from 'three';
import { Sounds } from '../../bench/sound-throttle';
import type { CanvasSurface } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import type { Lamp, Switch } from '../../core/circuit';
import { formatTimeOfDay } from '../../core/time';
import { buildKeyView } from '../../parts/key/view';
import { defineMaterial, FLOW, glowMaterial, mat } from '../../parts/materials';
import { fmtAmps } from '../../parts/relay/model';
import type { Relay } from '../../parts/relay/model';
import { buildRelayView, contactSetsOf, type RelayView } from '../../parts/relay/view';
import { bindingPost, block, buildPoleLine, WireRun, type V3 } from '../../parts/wire/view';
import { BITS } from './adder';
import type { D3Model } from './model';
import { drawColumn } from './schematic';
import './d3.css';

defineMaterial('d3-plywood', { color: 0xb99668, metalness: 0, roughness: 0.85 });
defineMaterial('d3-tin', { color: 0xc7c3b4, metalness: 0.85, roughness: 0.35 });
defineMaterial('d3-drycell', { color: 0x2d4f78, metalness: 0.1, roughness: 0.55 });
defineMaterial('d3-board', { color: 0x6e4b2e, metalness: 0, roughness: 0.7 });

const K_AT: V3 = [-0.98, 0, 0.08];
const ADDER_X = 0.16;
const ADDER_Z = -0.04;
const COL_W = 0.27;
const colX = (i: number) => ADDER_X + 0.6 - 0.06 - COL_W * (i + 0.5);

/** A small lamp on a socket; returns its group and a per-frame update. */
function lampPart(lamp: () => Lamp, r = 0.014): { group: THREE.Group; update(): void; dispose(): void } {
  const g = new THREE.Group();
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.9, r, 14), mat('brass-dark'));
  socket.position.y = r / 2;
  const glass = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), mat('glass'));
  glass.position.y = r * 1.8;
  const fm = glowMaterial(0xffc861, 0);
  fm.color.set(0x8a7a5a);
  const fil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.42, 10, 8), fm);
  fil.position.copy(glass.position);
  const light = new THREE.PointLight(0xffc861, 0, 0.4, 2);
  light.position.copy(glass.position);
  socket.castShadow = true;
  g.add(socket, glass, fil, light);
  return {
    group: g,
    update() {
      const b = lamp().brightness;
      fm.emissiveIntensity = b * 4;
      fm.color.setHex(b > 0.05 ? 0xffd27a : 0x8a7a5a);
      light.intensity = b * 0.25;
    },
    dispose: () => fm.dispose(),
  };
}

/** A toggle switch: a lever up (open) or down (closed). */
function togglePart(sw: Switch): { group: THREE.Group; update(dt: number): void } {
  const g = new THREE.Group();
  g.add(block(0.034, 0.008, 0.03, 'bakelite'));
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.012, 0);
  const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.026, 8), mat('nickel'));
  lever.position.y = 0.013;
  lever.castShadow = true;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), mat('bakelite'));
  knob.position.y = 0.026;
  pivot.add(lever, knob);
  g.add(pivot);
  let a = 0;
  return {
    group: g,
    update(dt) {
      const target = sw.closed ? 0.55 : -0.55;
      a += (target - a) * Math.min(1, dt * 16);
      pivot.rotation.x = a;
    },
  };
}

export function buildD3View(ctx: ViewContext, model: D3Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const sounds = new Sounds(audio);
  const offs: (() => void)[] = [];
  const relayViews: RelayView[] = [];
  const runs: WireRun[] = [];
  const lamps: { update(): void; dispose(): void }[] = [];
  const toggles: { update(dt: number): void }[] = [];
  const labels: ReturnType<typeof stage.label>[] = [];
  const label = (obj: THREE.Object3D, text: string, offset: V3, className = 'd3-tag', inside = false) => {
    const l = stage.label(obj, text, { offset, className, inside });
    labels.push(l);
    return l;
  };
  const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

  // ---- the Model K on its plywood ------------------------------------------------------------------------
  const k = model.modelK;
  const kg = new THREE.Group();
  kg.name = 'model-k';
  kg.position.set(...K_AT);
  kg.add(block(0.34, 0.012, 0.24, 'd3-plywood'));
  stage.root.add(kg);
  const T = 0.012;
  // telephone relays (the relay part's 1930s style), each with its contact sets in the pile-up
  const telephone = (r: Relay) => ({ style: 'telephone' as const, contactSets: Math.max(1, contactSetsOf(r).length) });
  const kRelays = k.relays.map((r, i) => {
    const rv = buildRelayView(stage, r, { name: `k-relay-${i + 1}`, ...telephone(r), scale: 0.72, labels: false, coilRef: 0.2, contactRef: 0.35 });
    rv.object.position.set(i === 0 ? -0.075 : 0.075, T, -0.015);
    kg.add(rv.object);
    relayViews.push(rv);
    return rv;
  });
  // the bulbs: the carry (2s) on the left, the sum (1s) on the right, as binary is written
  const kCarry = lampPart(() => k.carryBulb, 0.012);
  kCarry.group.position.set(-0.04, T, -0.095);
  const kSum = lampPart(() => k.sumBulb, 0.012);
  kSum.group.position.set(0.04, T, -0.095);
  kg.add(kCarry.group, kSum.group);
  lamps.push(kCarry, kSum);
  stage.tagPart(kCarry.group, 'lamp', () => ({ bulb: 'the carry (the 2s digit)', current: fmtAmps(k.carryBulb.current) }));
  stage.tagPart(kSum.group, 'lamp', () => ({ bulb: 'the sum (the 1s digit)', current: fmtAmps(k.sumBulb.current) }));
  label(kCarry.group, '2s', [0, 0.045, 0], 'd3-tag');
  label(kSum.group, '1s', [0, 0.045, 0], 'd3-tag');
  // the tobacco-tin strips: pressed down onto a contact screw
  const strips = [0, 1].map((i) => {
    const sg = new THREE.Group();
    sg.name = `strip-${i + 1}`;
    sg.position.set(i === 0 ? -0.075 : 0.075, T, 0.075);
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), mat('brass'));
    screw.position.set(-0.022, 0.002, 0);
    const contact = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.003, 10), mat('brass'));
    contact.position.set(0.022, 0.0015, 0);
    const hinge = new THREE.Group();
    hinge.position.set(-0.022, 0.004, 0);
    const tin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.0012, 0.016), mat('d3-tin'));
    tin.position.set(0.025, 0, 0);
    tin.castShadow = true;
    hinge.add(tin);
    sg.add(screw, contact, hinge);
    kg.add(sg);
    stage.tagPart(sg, 'switch', () => ({ switch: `strip ${i + 1}, cut from a tobacco can`, state: k.strips[i].closed ? 'pressed: touching its contact' : 'up' }));
    stage.interact(sg, {
      cursor: 'pointer',
      onDown: () => {
        k.press(i as 0 | 1, true);
        sounds.play('key-down', { volume: 0.4 });
      },
      onUp: () => k.press(i as 0 | 1, false),
    });
    return hinge;
  });
  for (const [i, key] of [
    [0, 'a'],
    [1, 'b'],
  ] as [0 | 1, string][])
    stage.keys.on(key, { down: (e) => !e.repeat && k.press(i, true), up: () => k.press(i, false) });
  label(strips[0].parent!, 'press · A', [0, 0.03, 0.02], 'd3-tag');
  label(strips[1].parent!, 'press · B', [0, 0.03, 0.02], 'd3-tag');
  // two dry cells
  const cells = new THREE.Group();
  cells.name = 'dry-cells';
  for (const z of [-0.02, 0.025]) {
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.058, 16), mat('d3-drycell'));
    cell.rotation.x = Math.PI / 2;
    cell.position.set(0.145, T + 0.014, z);
    cell.castShadow = true;
    cells.add(cell);
  }
  kg.add(cells);
  stage.tagPart(cells, 'battery', () => k.battery.state());
  label(kg, 'the Model K (1937), a replica', [0, 0.12, -0.08], 'd3-title');
  // its wiring, with the solved currents
  kg.updateMatrixWorld(true);
  const kWire = (pts: V3[], current: () => number, color: THREE.ColorRepresentation = FLOW.current, iRef = 0.2) => {
    const r = new WireRun({ points: pts, current, iRef, material: 'copper', radius: 0.0009, color, spacing: 0.012 });
    kg.add(r.object);
    runs.push(r);
  };
  /** A relay terminal, in the plywood's space. */
  const inK = (o: THREE.Object3D): V3 => {
    const v = kg.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    return [v.x, v.y, v.z];
  };
  kWire([[0.145, T + 0.002, -0.05], [0.0, T + 0.002, 0.11], [-0.097, T + 0.004, 0.075]], () => k.relays[0].coils[0].current);
  kWire([[0.145, T + 0.002, -0.05], [0.12, T + 0.002, 0.11], [0.053, T + 0.004, 0.075]], () => k.relays[1].coils[0].current);
  // each strip to its relay's coil
  const coil0 = inK(kRelays[0].posts.coilA);
  const coil1 = inK(kRelays[1].posts.coilA);
  kWire([[-0.053, T + 0.003, 0.075], [coil0[0] - 0.008, T + 0.002, 0.03], [coil0[0] - 0.008, T + 0.002, coil0[2]], coil0], () => k.relays[0].coils[0].current);
  kWire([[0.097, T + 0.003, 0.075], [coil1[0] - 0.008, T + 0.002, 0.03], [coil1[0] - 0.008, T + 0.002, coil1[2]], coil1], () => k.relays[1].coils[0].current);
  // the bulbs from relay 2's springs: the sum from its changeover's common, the carry from its make contact
  const sumTag = inK(kRelays[1].posts.sets[0].common);
  const carryTag = inK(kRelays[1].posts.sets[Math.min(1, kRelays[1].posts.sets.length - 1)].front);
  kWire([sumTag, [sumTag[0] - 0.004, T + 0.002, sumTag[2] - 0.012], [0.04, T + 0.002, -0.095]], () => k.sumBulb.current, FLOW.signal, 0.3);
  kWire([carryTag, [carryTag[0] - 0.006, T + 0.002, carryTag[2] - 0.02], [-0.04, T + 0.002, -0.095]], () => k.carryBulb.current, FLOW.signal, 0.3);

  // ---- the 4-bit adder -----------------------------------------------------------------------------------------------
  const ag = new THREE.Group();
  ag.name = 'adder';
  stage.root.add(ag);
  const boardW = COL_W * BITS + 0.2;
  const base = block(boardW, 0.014, 0.5, 'd3-board');
  base.position.set(ADDER_X + 0.6 - 0.06 - (COL_W * BITS) / 2 - 0.05, 0, ADDER_Z);
  ag.add(base);
  const B = 0.014;
  const a = model.adder;
  const schematics: { surface: CanvasSurface; col: number; dirty: boolean }[] = [];
  for (let i = 0; i < BITS; i++) {
    const cx = colX(i);
    const col = new THREE.Group();
    col.name = `column-${i}`;
    ag.add(col);
    const place = (rv: RelayView, x: number) => {
      rv.object.position.set(x, B, ADDER_Z - 0.03);
      col.add(rv.object);
      relayViews.push(rv);
    };
    const ra = buildRelayView(stage, a.relaysA[i], { name: `relay-A${i}`, ...telephone(a.relaysA[i]), scale: 0.65, labels: false, coilRef: 0.06, contactRef: 0.12 });
    const rb = buildRelayView(stage, a.relaysB[i], { name: `relay-B${i}`, ...telephone(a.relaysB[i]), scale: 0.65, labels: false, coilRef: 0.06, contactRef: 0.12 });
    place(ra, cx - 0.08);
    place(rb, cx);
    label(ra.object, `A${i}`, [0, 0.07, 0], 'd3-relay');
    label(rb.object, `B${i}`, [0, 0.07, 0], 'd3-relay');
    if (i > 0) {
      const rc = buildRelayView(stage, a.carries[i - 1], { name: `carry-C${i}`, ...telephone(a.carries[i - 1]), scale: 0.65, labels: false, coilRef: 0.06, contactRef: 0.12 });
      place(rc, cx + 0.085);
      label(rc.object, `C${i}`, [0, 0.07, 0], 'd3-relay d3-carry');
    }
    // the lamp at the back
    const lp = lampPart(() => a.columns[i].sumLamp, 0.016);
    lp.group.position.set(cx, B, ADDER_Z - 0.19);
    col.add(lp.group);
    lamps.push(lp);
    stage.tagPart(lp.group, 'lamp', () => ({ lamp: `S${i}, the ${1 << i}s`, current: fmtAmps(a.columns[i].sumLamp.current) }));
    label(lp.group, `${1 << i}s`, [0, 0.06, 0], 'd3-place');
    // the A and B switches at the front
    for (const [row, which, sws] of [
      [0, 'A', a.switchesA],
      [1, 'B', a.switchesB],
    ] as [number, 'A' | 'B', Switch[]][]) {
      const t = togglePart(sws[i]);
      t.group.name = `switch-${which}${i}`;
      t.group.position.set(cx, B, ADDER_Z + 0.12 + row * 0.075);
      col.add(t.group);
      toggles.push(t);
      stage.tagPart(t.group, 'switch', () => ({ switch: `${which}${i}, the ${1 << i}s of ${which}`, state: sws[i].closed ? 'closed: 1' : 'open: 0' }));
      stage.interact(t.group, {
        cursor: 'pointer',
        onClick: () => {
          a.setSwitch(which, i, !sws[i].closed);
          sounds.play('key-down', { volume: 0.4 });
        },
      });
    }
    // Inside: this column's contact network, live, on a card behind it
    const surface = stage.surface({ width: 0.255, height: 0.1435, pxPerMetre: 2560, emissive: true, name: `column ${i} network` });
    surface.mesh.position.set(cx, 0.082, ADDER_Z - 0.285);
    surface.mesh.rotation.x = -0.42;
    surface.mesh.visible = false;
    col.add(surface.mesh);
    schematics.push({ surface, col: i, dirty: true });
    offs.push(a.columns[i].circuit.solved.on(() => (schematics[i].dirty = true)));
  }
  // the last carry: a fifth lamp on the far left
  const c4 = lampPart(() => a.carryLamp, 0.016);
  c4.group.position.set(colX(BITS - 1) - COL_W * 0.62, B, ADDER_Z - 0.19);
  ag.add(c4.group);
  lamps.push(c4);
  stage.tagPart(c4.group, 'lamp', () => ({ lamp: 'S4, the 16s: the last carry', current: fmtAmps(a.carryLamp.current) }));
  label(c4.group, '16s', [0, 0.06, 0], 'd3-place');
  // row labels
  for (const [row, text] of [
    [0, 'A'],
    [1, 'B'],
  ] as [number, string][]) {
    const o = new THREE.Object3D();
    o.position.set(colX(BITS - 1) - COL_W * 0.6, B + 0.02, ADDER_Z + 0.12 + row * 0.075);
    ag.add(o);
    label(o, text, [0, 0, 0], 'd3-row');
  }
  label(base, 'the 4-bit relay adder', [0, 0.16, -0.24], 'd3-title');
  ag.updateMatrixWorld(true);
  // wires: each switch to its relay's coil, each column to its lamp, and the carry into the next column
  const Y = B + 0.002;
  const wire = (pts: V3[], current: () => number, color: THREE.ColorRepresentation, iRef = 0.06, material: string | null = 'wire-insulated') => {
    const r = new WireRun({ points: pts, current, iRef, material, radius: 0.001, color, spacing: 0.014 });
    ag.add(r.object);
    runs.push(r);
  };
  for (let i = 0; i < BITS; i++) {
    const cx = colX(i);
    wire([[cx, Y, ADDER_Z + 0.12], [cx - 0.08, Y, ADDER_Z + 0.06], [cx - 0.08, Y, ADDER_Z - 0.01]], () => a.relaysA[i].coils[0].current, FLOW.current);
    wire([[cx + 0.01, Y, ADDER_Z + 0.195], [cx + 0.03, Y, ADDER_Z + 0.06], [cx, Y, ADDER_Z - 0.01]], () => a.relaysB[i].coils[0].current, FLOW.current);
    wire([[cx - 0.02, Y, ADDER_Z - 0.06], [cx, Y, ADDER_Z - 0.17]], () => a.columns[i].sumLamp.current, FLOW.signal, 0.12);
    // the carry out of column i into the carry relay of column i + 1 (or the last lamp), drawn raised so it reads
    const to: V3 = i < BITS - 1 ? [colX(i + 1) + 0.085, Y, ADDER_Z - 0.01] : [c4.group.position.x, Y, ADDER_Z - 0.17];
    const from: V3 = [cx - 0.04, Y, ADDER_Z - 0.09];
    wire(
      [from, [from[0], 0.05, from[2] - 0.02], [(from[0] + to[0]) / 2, 0.075, ADDER_Z - 0.115], [to[0], 0.05, to[2] - 0.04], to],
      () => (i < BITS - 1 ? a.carries[i].coils[0].current : a.carryLamp.current),
      FLOW.mark,
      0.06,
      'brass-dark',
    );
  }

  // ---- the clerk and the operator ------------------------------------------------------------------------------------
  const clerk = people.figure({ name: 'the clerk', role: 'clerk', position: [0.9, 0, 0.16] });
  clerk.object.rotation.y = -Math.PI / 2;
  const opDesk = block(0.2, 0.045, 0.16, 'walnut');
  opDesk.position.set(-0.98, 0, -0.3);
  stage.root.add(opDesk);
  const key = buildKeyView(stage, model.sender.key, { name: 'key', current: () => model.sender.line.current, iRef: 0.05 });
  key.object.position.set(-0.98, 0.045, -0.3);
  stage.root.add(key.object);
  const operator = people.figure({ name: 'the operator', role: 'operator', position: [-1.13, 0, -0.3] });
  operator.setSeated(true);
  operator.object.rotation.y = Math.PI / 2;
  const poles = buildPoleLine(stage, () => model.sender.line, { from: [-0.8, 0, -0.58], to: [-1.24, 0, -0.58], poles: 3, current: () => model.sender.line.current, iRef: 0.05, label: 'the line' });
  stage.root.add(poles.object);
  stage.root.updateMatrixWorld(true);
  const kb = at(key.posts.b);
  const toLine = new WireRun({ points: [[kb.x, kb.y, kb.z], [kb.x, 0.05, kb.z - 0.04], [kb.x, 0.003, kb.z - 0.1], [poles.start.x, 0.003, poles.start.z + 0.02], [poles.start.x, poles.start.y, poles.start.z]], current: () => model.sender.line.current, iRef: 0.05, material: 'rubber', radius: 0.0015 });
  stage.root.add(toLine.object);
  runs.push(toLine);

  // ---- cameras --------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [-0.08, 0.84, 1.0], target: [-0.08, 0.0, -0.06] });
  stage.addView('The Model K', { position: [-0.98, 0.3, 0.42], target: [-0.98, 0.02, 0.05] });
  stage.addView('The adder', { position: [ADDER_X, 0.7, 0.62], target: [ADDER_X, 0.0, ADDER_Z] });
  stage.addView('The carry', { position: [ADDER_X, 0.34, 0.28], target: [ADDER_X, 0.04, ADDER_Z - 0.08] });
  stage.addView('The operator', { position: [-0.78, 0.32, 0.22], target: [-1.02, 0.05, -0.32] });
  stage.setView('Overview', false);

  // ---- HUD ------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'The relay adder', corner: 'br' });
  panel.classList.add('d3-hud');
  const setA = hud.readout(panel, 'A', '');
  const setB = hud.readout(panel, 'B', '');
  const setLamps = hud.readout(panel, 'Lamps', '');
  const setOffice = hud.readout(panel, 'Office', '');
  const btn = hud.button(panel, 'Let the clerk count your telegram', () => model.adapter.carry?.(), { primary: true, title: 'The clerk works the rest of the day sheet on the adder, your telegram last, and the operator sends it on' });
  const sheetPanel = hud.panel({ title: 'The day sheet', corner: 'tr' });
  sheetPanel.classList.add('d3-sheet-hud');
  const sheetList = document.createElement('div');
  sheetList.className = 'd3-sheet-list';
  sheetPanel.append(sheetList);
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.innerHTML = `<div class="d3-legend">
    <div><span class="dot" style="background:#ffb347"></span>current into the relay coils</div>
    <div><span class="dot" style="background:#7ee081"></span>a carry, column to column</div>
    <div><span class="dot" style="background:#6fd3ff"></span>current to the lamps</div>
    <div class="dim">Behind each column: its contacts, live. Try 15 + 1 at 1/100×.</div></div>`;
  const onMode = (m: string) => {
    const inside = m === 'inside';
    for (const rv of relayViews) rv.setInside(inside);
    for (const r of runs) r.setInside(inside);
    key.setInside(inside);
    poles.setInside(inside);
    for (const s of schematics) {
      s.surface.mesh.visible = inside;
      s.dirty = true;
    }
    legend.style.display = inside ? '' : 'none';
  };
  stage.onMode(onMode);
  onMode(stage.mode);
  for (const r of [...a.relays, ...k.relays]) offs.push(r.magnet.struck.on(() => sounds.play('relay', { volume: 0.2 }, `relay-${r.name}`)));

  const bin = (n: number, w: number) => n.toString(2).padStart(w, '0');
  const phase: Record<string, string> = {
    waiting: 'the day sheet is on the desk',
    counting: 'the clerk sets the switches',
    writing: 'the clerk writes the total down',
    sending: 'the operator sends your telegram',
    sent: 'your telegram is counted and sent',
    full: 'the sheet is full',
  };
  let sheetSig = '';
  let lastSim = sim.now;
  let hudAt = 0;
  let clerkDoing = '';
  let opDoing = '';
  return {
    frame(dt) {
      const simDt = Math.max(0, sim.now - lastSim) / 1e6;
      lastSim = sim.now;
      sounds.setRate(dt > 0 ? simDt / dt : 0);
      const step = Math.min(simDt, dt * 3);
      for (const rv of relayViews) {
        rv.update();
        rv.step(step);
      }
      for (const r of runs) r.update(step);
      key.update();
      key.step(step);
      poles.step(step);
      for (const l of lamps) l.update();
      for (const t of toggles) t.update(dt);
      strips.forEach((h, i) => (h.rotation.z = k.strips[i].closed ? -0.02 : 0.16));
      if (stage.mode === 'inside')
        for (const s of schematics) {
          if (!s.dirty) continue;
          s.dirty = false;
          const c = s.surface.ctx;
          drawColumn(c, a.columns[s.col].adder, { column: s.col, w: s.surface.canvas.width, h: s.surface.canvas.height, carryTo: s.col < BITS - 1 ? `C${s.col + 1}` : 'S4' });
          s.surface.update();
        }
      const p = model.office.phase;
      const cd = p === 'counting' ? 'press' : p === 'writing' ? 'write' : 'idle';
      if (cd !== clerkDoing) {
        clerkDoing = cd;
        clerk.do(cd);
      }
      const od = model.sender.sending ? 'key' : 'idle';
      if (od !== opDoing) {
        opDoing = od;
        if (od === 'key') operator.do('key', { drive: () => model.sender.key.lever.at() });
        else operator.do('idle');
      }
      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        setA(`${bin(a.a, 4)} = ${a.a}`);
        setB(`${bin(a.b, 4)} = ${a.b}`);
        setLamps(`${bin(a.value(), 5)} = ${a.value()}${model.last ? ` · ${model.last.settleMs.toFixed(0)} ms` : ''}`);
        const tod = sim.timeOfDay();
        setOffice(`${phase[p] ?? p}${tod !== null ? ` · ${formatTimeOfDay(tod)}` : ''}`);
        btn.disabled = model.office.busy || ctx.courier.allSent;
        const sig = model.sheet.lines.map((l) => `${l.done}${l.total}`).join('|') + model.sheet.running;
        if (sig !== sheetSig) {
          sheetSig = sig;
          sheetList.replaceChildren(
            ...model.sheet.lines.map((l) => {
              const row = document.createElement('div');
              row.className = 'd3-sheet-row' + (l.done ? ' done' : l === model.sheet.next ? ' next' : '');
              row.textContent = `${l.done ? '✓' : l === model.sheet.next ? '→' : '·'} ${l.label}  +${l.add}${l.total !== null ? `  = ${l.total} (${bin(l.total, 5)})` : ''}`;
              return row;
            }),
          );
        }
      }
    },
    dispose() {
      for (const o of offs) o();
      for (const rv of relayViews) rv.dispose();
      for (const r of runs) r.dispose();
      for (const l of lamps) l.dispose();
      for (const l of labels) l.dispose();
      key.dispose();
      poles.dispose();
    },
  };
}
