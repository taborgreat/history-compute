/**
 * I2's bench: the TX-2's display console (at reduced size on the table): the
 * scope (the crt part with a P7 screen, every spot of the display file
 * painted as it glows), the light pen (the light-pen part) on its cable, the
 * push-button box, a row of toggle switches and the four knobs. You sit at it.
 *
 * Use: press on the scope and drag to hold the light pen there; let go to take
 * it away (the termination flick). The buttons are on the box, in the HUD,
 * and on your keyboard (d c m x i s p r e h f u).
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { buildCrtView } from '../../parts/crt/view';
import type { LightPen } from '../../parts/light-pen';
import { buildLightPenView } from '../../parts/light-pen/view';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { h } from '../../ui/dom';
import { BUTTONS, K, TUBE_DIAMETER, type I2Model, type Toggles } from './model';

defineMaterial('tx2-grey', { color: 0x8c949a, metalness: 0.2, roughness: 0.5 });
defineMaterial('tx2-panel', { color: 0x3b4248, metalness: 0.25, roughness: 0.45 });

/** The console's size on the table (a scale model). */
const S = 0.55;
const D = TUBE_DIAMETER * S * 1.6;

export function buildI2View(ctx: ViewContext, model: I2Model): StationView {
  const { stage, hud, people } = ctx;
  const root = new THREE.Group();
  root.name = 'tx-2 console';
  stage.root.add(root);
  const offs: (() => void)[] = [];

  // ---- the console and the scope -------------------------------------------------------------------------------
  const console0 = new THREE.Group();
  console0.position.set(0, 0, -0.1);
  root.add(console0);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.34), mat('tx2-grey'));
  body.position.set(0, 0.25, -0.12);
  body.castShadow = true;
  body.receiveShadow = true;
  body.userData.casing = true;
  console0.add(body);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.34), mat('tx2-panel'));
  desk.position.set(0, 0.12, 0.17);
  desk.castShadow = true;
  desk.receiveShadow = true;
  console0.add(desk);
  for (const x of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.3), mat('tx2-panel'));
    leg.position.set(x, 0.06, 0.17);
    console0.add(leg);
  }
  // the crt part draws the tube and every spot of the display still glowing: thousands a frame, each a
  // dot (summed into the face's pixels), yellow-green, blue-white where the beam has just been
  const crt = buildCrtView(stage, model.face, {
    name: 'scope',
    diameterM: D,
    housing: 'panel',
    phosphor: 'P7',
    spotSize: 0.0042,
    flashUs: 2500,
    panel: { width: 0.5, height: 0.36 },
    pxPerMetre: 512 / D,
  });
  crt.object.position.set(0, 0.33, 0.075);
  crt.object.rotation.x = -0.08;
  console0.add(crt.object);
  stage.label(crt.object, 'The TX-2’s scope', { offset: [0, 0.22, 0] });

  // ---- knobs and toggles --------------------------------------------------------------------------------------
  const knobs = new THREE.Group();
  knobs.name = 'knobs';
  for (let i = 0; i < 4; i++) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.018, 18), mat('bakelite'));
    k.rotation.x = Math.PI / 2;
    k.position.set(-0.075 + i * 0.05, 0.155, 0.065);
    knobs.add(k);
  }
  console0.add(knobs);
  stage.tagPart(knobs, 'tx2-knobs', undefined, { name: 'The knobs', rule: 'Four shaft-encoder knobs below the scope moved the picture and changed its scale (one turned it). On the bench they are drawn but do not work; the master is shown at four times the page’s scale.' });

  const toggles = new THREE.Group();
  toggles.name = 'toggles';
  const toggleDefs: { id: keyof Toggles | 'master'; label: string }[] = [
    { id: 'satisfy', label: 'SATISFY' },
    { id: 'showConstraints', label: 'CONSTRAINTS' },
    { id: 'twinkle', label: 'TWINKLE' },
    { id: 'interlace', label: 'INTERLACE' },
    { id: 'master', label: 'MASTER' },
  ];
  const toggleArms: { id: string; arm: THREE.Object3D }[] = [];
  toggleDefs.forEach((t, i) => {
    const g = new THREE.Group();
    g.name = `toggle ${t.id}`;
    g.position.set(-0.36 + i * 0.045, 0.138, 0.06);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.006, 0.02), mat('nickel'));
    g.add(base);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.022, 8), mat('nickel'));
    arm.position.y = 0.011;
    const pivot = new THREE.Group();
    pivot.add(arm);
    g.add(pivot);
    toggles.add(g);
    toggleArms.push({ id: t.id, arm: pivot });
    stage.interact(g, { cursor: 'pointer', onClick: () => flip(t.id) });
  });
  // the toggles' legends, on a strip of the desk in front of them
  const strip = stage.surface({ width: 0.24, height: 0.02, pxPerMetre: 2400, name: 'toggle-legends' });
  strip.ctx.fillStyle = '#2b3136';
  strip.ctx.fillRect(0, 0, strip.canvas.width, strip.canvas.height);
  strip.ctx.fillStyle = '#e8e2d0';
  strip.ctx.font = 'bold 15px Arial, Helvetica, sans-serif';
  strip.ctx.textAlign = 'center';
  strip.ctx.textBaseline = 'middle';
  toggleDefs.forEach((t, i) => strip.ctx.fillText(t.label, ((0.012 + i * 0.045) / 0.24) * strip.canvas.width, strip.canvas.height / 2));
  strip.update();
  strip.mesh.rotation.x = -Math.PI / 2;
  strip.mesh.position.set(-0.36 - 0.012 + 0.12, 0.1361, 0.085);
  toggles.add(strip.mesh);
  console0.add(toggles);
  const flip = (id: string) => {
    if (id === 'master') model.showPicture(model.showing === model.page ? model.house : model.page);
    else model.setToggle(id as keyof Toggles, !model.toggles[id as keyof Toggles]);
  };

  // ---- the push-button box --------------------------------------------------------------------------------------
  const box = new THREE.Group();
  box.name = 'buttons';
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.16), mat('tx2-panel'));
  boxBody.position.y = 0.02;
  boxBody.castShadow = true;
  box.add(boxBody);
  const btnMat = new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.4 });
  const btnLit = new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: new THREE.Color(0xffb347), emissiveIntensity: 1.2, roughness: 0.4 });
  const btnMeshes = new Map<string, THREE.Mesh>();
  let litUntil = new Map<string, number>();
  BUTTONS.forEach((b, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.01, 16), btnMat);
    m.name = `button ${b.id}`;
    m.position.set(-0.066 + col * 0.044, 0.045, -0.045 + row * 0.045);
    box.add(m);
    btnMeshes.set(b.id, m);
    stage.interact(m, { cursor: 'pointer', onClick: () => press(b.id) });
  });
  // the legends, engraved on the box's top under each button
  const legends = stage.surface({ width: 0.2, height: 0.16, pxPerMetre: 2600, name: 'button-legends' });
  {
    const g2 = legends.ctx;
    const Wc = legends.canvas.width;
    const Hc = legends.canvas.height;
    g2.fillStyle = '#3b4248';
    g2.fillRect(0, 0, Wc, Hc);
    g2.fillStyle = '#f0ead8';
    g2.textAlign = 'center';
    g2.textBaseline = 'top';
    BUTTONS.forEach((b, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = ((0.1 - 0.066 + col * 0.044) / 0.2) * Wc;
      const y = ((0.08 - 0.045 + row * 0.045 + 0.013) / 0.16) * Hc;
      let size = 17;
      g2.font = `bold ${size}px Arial, Helvetica, sans-serif`;
      while (g2.measureText(b.label).width > 0.04 * 2600 && size > 9) g2.font = `bold ${--size}px Arial, Helvetica, sans-serif`;
      g2.fillText(b.label, x, y);
    });
    legends.update();
  }
  legends.mesh.rotation.x = -Math.PI / 2;
  legends.mesh.position.y = 0.0402;
  box.add(legends.mesh);
  box.position.set(0.3, 0.135, 0.22);
  box.rotation.x = 0.25;
  console0.add(box);
  stage.tagPart(box, 'tx2-buttons', undefined, { name: 'The push buttons', rule: 'Sketchpad’s commands: DRAW, CIRCLE CENTER, MOVE, DELETE, INSTANCE, STOP and the constraints. Each acts on what the light pen is aimed at (the bright dot locks onto it), or attaches something to the pen until you lift it.' });
  const press = (id: (typeof BUTTONS)[number]['id']) => {
    model.press(id);
    litUntil.set(id, performance.now() + 300);
  };

  // ---- the light pen ----------------------------------------------------------------------------------------------
  const faceMesh = crt.face.mesh;
  const faceToWorld = (fx: number, fy: number) => crt.faceToWorld(fx, fy);
  const faceNormal = () => crt.faceNormal();
  root.updateMatrixWorld(true);
  const pv = buildLightPenView(stage, model.pen as unknown as LightPen<unknown>, {
    look: 'pen',
    name: 'light-pen',
    faceToWorld,
    faceNormal,
    rest: { position: [-0.2, 0.15, 0.2], rotation: [-Math.PI / 2, 0, 0.6] },
    cableFrom: [-0.24, 0.13, -0.08],
    scale: 1,
  });
  root.add(pv.object);

  // holding the pen: press and drag on the scope's face
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const scopeAt = (ev: PointerEvent): { x: number; y: number } | null => {
    const dom = stage.renderer?.domElement;
    if (!dom) return null;
    const r = dom.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(faceNormal(), faceMesh.getWorldPosition(new THREE.Vector3()));
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!p) return null;
    // face units, then scope units (the 7-inch square is ±1)
    const f = crt.worldToFace(p);
    return { x: f.x / K, y: f.y / K };
  };
  // holding the pen to the scope is the console's own click: in Inside it doesn't also open the tube's card
  stage.interact(faceMesh, {
    cursor: 'crosshair',
    card: false,
    onDown: (e) => {
      const p = scopeAt(e.native);
      if (p) model.holdPen(p.x, p.y);
    },
    onDrag: (e) => {
      const p = scopeAt(e.native);
      if (p) model.holdPen(p.x, p.y);
    },
    onUp: () => model.holdPen(null),
  });

  // ---- you ---------------------------------------------------------------------------------------------------------
  // you sit to the left, the pen in your right hand and the buttons under your left (as Sutherland did, mirrored for the camera)
  const you = people.figure({ name: 'you', role: 'seated', position: [-0.4, 0, 0.5], scale: 1.5 }) as PersonFigureExt;
  you.face(Math.atan2(0 - -0.4, -0.1 - 0.5), 0);
  // a figurine beside the console: the pen is worked with your pointer on the scope
  you.do('look');

  // ---- keys ---------------------------------------------------------------------------------------------------------
  for (const b of BUTTONS) offs.push(stage.keys.on(b.key, { down: () => press(b.id) }));

  // ---- HUD -----------------------------------------------------------------------------------------------------------
  const panelEl = hud.panel({ title: 'Sketchpad on the TX-2 · light pen and push buttons', corner: 'tr' });
  const setSaid = hud.readout(panelEl, 'Sketchpad', '');
  const setPen = hud.readout(panelEl, 'The pen', '');
  const setFile = hud.readout(panelEl, 'Display file', '');
  const setRelax = hud.readout(panelEl, 'Constraints', '');
  const rows = [h('div', { class: 'hud-row' }), h('div', { class: 'hud-row' }), h('div', { class: 'hud-row' })];
  panelEl.append(...rows);
  BUTTONS.forEach((b, i) => hud.button(rows[Math.floor(i / 4)], b.label, () => press(b.id), { title: `${b.does} (key ${b.key})` }));
  const rowT = h('div', { class: 'hud-row' });
  panelEl.append(rowT);
  const tBtns = toggleDefs.map((t) => ({ id: t.id, el: hud.button(rowT, t.label, () => flip(t.id), { title: t.id === 'master' ? 'Show the house master to change it (every house changes)' : `Toggle ${t.label}` }) }));

  // Inside: the display file and the ring structure in words
  const insidePanel = hud.panel({ title: 'Inside: the display file and the pen', corner: 'bl' });
  const insideBox = h('pre', { class: 'mono', style: 'margin:0; font-size:11px; line-height:1.35; max-width:460px; white-space:pre-wrap;' });
  insidePanel.append(insideBox);
  insidePanel.style.display = 'none';

  // ---- camera views ------------------------------------------------------------------------------------------------
  const scopeW = crt.object.getWorldPosition(new THREE.Vector3());
  stage.addView('The console', { position: [0.3, 0.62, 1.1], target: [0, 0.24, -0.05] });
  stage.addView('The scope', { position: [scopeW.x, scopeW.y + 0.04, scopeW.z + 0.42], target: [scopeW.x, scopeW.y, scopeW.z] });
  stage.addView('The button box', { position: [0.42, 0.45, 0.55], target: [0.3, 0.14, 0.12] });
  stage.setView('The scope', false);

  // ---- Inside ----------------------------------------------------------------------------------------------------------
  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    crt.setInside(inside);
    pv.setInside(inside);
    insidePanel.style.display = inside ? '' : 'none';
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  return {
    frame() {
      crt.update();
      pv.update();
      const now = performance.now();
      for (const [id, m] of btnMeshes) m.material = (litUntil.get(id) ?? 0) > now ? btnLit : btnMat;
      for (const t of toggleArms) {
        const on = t.id === 'master' ? model.showing === model.house : model.toggles[t.id as keyof Toggles];
        t.arm.rotation.x = on ? -0.5 : 0.5;
      }
      if (now - hudAt < 150) return;
      hudAt = now;
      const st = model.stats();
      setSaid(model.said);
      const aim = model.aimedAt();
      setPen(model.scope.tracking ? `tracking${aim ? `, aimed at ${aim.kind} ${aim.id}` : ''}${model.moving ? `; ${model.moving.kind} ${model.moving.id} on the pen` : ''}` : model.pen.aim ? 'inking up…' : 'away from the scope (press and drag on it)');
      setFile(`${st.spots} spots · a pass every ${(st.cycleUs / 1000).toFixed(1)} ms${st.cycleUs > 40_000 ? ' (it flickers)' : ''} · showing ${model.showing === model.page ? 'the page' : 'the house master (×4)'}`);
      setRelax(`${st.constraints} on the page · worst error ${(st.worstError / (2 / 7)).toFixed(4)} in · ${st.sweeps} relaxation sweeps${model.toggles.satisfy ? '' : ' (SATISFY off)'}`);
      for (const t of tBtns) {
        const on = t.id === 'master' ? model.showing === model.house : model.toggles[t.id as keyof Toggles];
        t.el.classList.toggle('primary', on);
      }
      if (stage.mode === 'inside') {
        const f = model.scope.file;
        const first = f.slice(model.scope.pos, model.scope.pos + 6).map((s, i) => `  ${String(model.scope.pos + i).padStart(5)}  x ${s.x.toFixed(3).padStart(6)}  y ${s.y.toFixed(3).padStart(6)}  ${s.tag.kind}${'id' in s.tag ? ` ${s.tag.id}` : ''}`);
        const seen = model.scope.seenLastCycle.slice(-4).map((s) => `${s.tag.kind}${'id' in s.tag ? ` ${s.tag.id}` : ''}`);
        insideBox.textContent =
          `The display program is at word ${model.scope.pos} of ${f.length} (each: 20 bits of x and y, 16 of tag):\n${first.join('\n')}\n` +
          `Pass ${model.scope.cycles}: ${(model.scope.lastCycleUs / 1000).toFixed(1)} ms.\n` +
          `The pen's last pulses named: ${seen.length ? seen.join(', ') : '—'}\n` +
          `Tracking cross: ${model.scope.tracking ? `at ${model.scope.tracking.x.toFixed(3)}, ${model.scope.tracking.y.toFixed(3)}` : 'not shown (not tracking)'}; pulses ${model.pen.hits}.`;
      }
    },
    dispose() {
      for (const off of offs) off();
      crt.dispose();
      pv.dispose();
      btnMat.dispose();
      btnLit.dispose();
      litUntil = new Map();
    },
  };
}
