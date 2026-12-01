/**
 * The light gun's and light pen's look. Two looks, one part:
 *
 *  - 'sage-gun': SAGE's data-selecting light gun (MX-1900/FSQ): a pistol with
 *    a long barrel, a protruding plunger at the front that is held against the
 *    screen, a trigger, and a cable out of the grip. A red lamp inside threw a
 *    small red circle on the screen for aiming ("no real function other than
 *    positioning the sensor"): drawn here round the aim point.
 *  - 'pen': a 1960s light pen (the PDP-1's Type 32, the TX-2's): a slim tube
 *    with a cable out of its back.
 *
 * Held to the screen (pen.aim set) it sits on the face at that point, pointing
 * in; otherwise it lies at its rest pose. A pulse lights the photocell and the
 * tip for a moment of WALL time (a pulse is microseconds of sim time).
 * Inside: the barrel goes clear, the lens and photocell show, and a cone shows
 * the patch of the face the photocell looks at.
 *
 * Local frame: the tip at the origin, pointing along +z (so `lookAt` aims it).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { glowMaterial, mat } from '../materials';
import type { LightPen } from './model';

export interface LightPenViewOptions {
  look?: 'sage-gun' | 'pen';
  name?: string;
  /** World point of face point (x, y), face units (−1..1). Without it the pen stays at rest. */
  faceToWorld?: (x: number, y: number) => THREE.Vector3;
  /** The face's outward normal, world (default +z). */
  faceNormal?: () => THREE.Vector3;
  /** Where it lies when not held to the screen (world). */
  rest?: { position: [number, number, number]; rotation?: [number, number, number] };
  /** The cable's far end (world): the console it plugs into. */
  cableFrom?: [number, number, number];
  /** 0.5 for a half-size console. */
  scale?: number;
}

export interface LightPenView extends PartView {
  /** World position of the tip (where a hand guides it, or a label goes). */
  tip(target?: THREE.Vector3): THREE.Vector3;
  /** World position of the grip (for a hand to hold). */
  grip(target?: THREE.Vector3): THREE.Vector3;
}

export function buildLightPenView<T>(stage: Stage, pen: LightPen<T>, o: LightPenViewOptions = {}): LightPenView {
  const look = o.look ?? (pen.kind === 'gun' ? 'sage-gun' : 'pen');
  const s = o.scale ?? 1;
  const g = new THREE.Group();
  g.name = o.name ?? (look === 'sage-gun' ? 'light-gun' : 'light-pen');
  const body = new THREE.Group();
  body.scale.setScalar(s);
  g.add(body);

  const shellMat = look === 'sage-gun' ? mat('enamel-grey') : mat('enamel-black');
  const casing = new THREE.Group();
  casing.userData.casing = true;
  body.add(casing);
  const cellMat = glowMaterial(0x6fd3ff, 0);
  const tipMat = glowMaterial(0x9fdcff, 0);
  let trigger: THREE.Object3D | null = null;
  let gripPoint = new THREE.Vector3();
  let cablePoint = new THREE.Vector3();

  if (look === 'sage-gun') {
    // the protruding plunger, held against the screen
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.022, 16), mat('rubber'));
    plunger.rotation.x = Math.PI / 2;
    plunger.position.z = -0.011;
    body.add(plunger);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0048, 16), tipMat);
    lens.position.z = 0.0002;
    body.add(lens);
    // the barrel: the photocell sits at its back, behind the optics
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.15, 20), shellMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -0.022 - 0.075;
    barrel.castShadow = true;
    casing.add(barrel);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.012, 20), mat('enamel-black'));
    cap.rotation.x = Math.PI / 2;
    cap.position.z = -0.022 - 0.15 - 0.006;
    body.add(cap);
    // grip and trigger guard
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.09, 0.034), mat('bakelite'));
    grip.position.set(0, -0.052, -0.15);
    grip.rotation.x = -0.28;
    grip.castShadow = true;
    body.add(grip);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0025, 6, 16, Math.PI), mat('iron-dark'));
    guard.position.set(0, -0.018, -0.11);
    guard.rotation.set(0, Math.PI / 2, Math.PI);
    body.add(guard);
    const trig = new THREE.Group();
    trig.position.set(0, -0.016, -0.112);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.02, 0.005), mat('steel'));
    blade.position.y = -0.008;
    trig.add(blade);
    body.add(trig);
    trigger = trig;
    // inside: the optics and the photocell
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 16), mat('glass'));
    optic.rotation.x = Math.PI / 2;
    optic.position.z = -0.03;
    body.add(optic);
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 16), cellMat);
    cell.rotation.x = Math.PI / 2;
    cell.position.z = -0.14;
    cell.name = 'photocell';
    body.add(cell);
    gripPoint = new THREE.Vector3(0, -0.06, -0.152);
    cablePoint = new THREE.Vector3(0, -0.096, -0.165);
  } else {
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.006, 0.02, 16), mat('nickel'));
    nose.rotation.x = Math.PI / 2;
    nose.position.z = -0.01;
    body.add(nose);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.003, 12), tipMat);
    lens.position.z = 0.0002;
    body.add(lens);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.12, 16), shellMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = -0.02 - 0.06;
    tube.castShadow = true;
    casing.add(tube);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0068, 0.0012, 6, 16), mat('nickel'));
    ring.position.z = -0.05;
    body.add(ring);
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.018, 12), cellMat);
    cell.rotation.x = Math.PI / 2;
    cell.position.z = -0.035;
    cell.name = 'photocell';
    body.add(cell);
    gripPoint = new THREE.Vector3(0, 0, -0.07);
    cablePoint = new THREE.Vector3(0, 0, -0.14);
  }

  // the patch the photocell sees (Inside), and SAGE's red aiming circle (Use and Inside), on the face
  const coneMat = new THREE.MeshBasicMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.1, 1, 24, 1, true), coneMat);
  cone.visible = false;
  g.add(cone);
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const red = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 32), redMat);
  red.visible = false;
  g.add(red);

  // the cable
  const cableMat = mat('rubber');
  let cable: THREE.Mesh | null = null;
  const lastCable = new THREE.Vector3(Infinity, 0, 0);
  const rebuildCable = () => {
    if (!o.cableFrom) return;
    const a = body.localToWorld(cablePoint.clone());
    if (a.distanceToSquared(lastCable) < 1e-8) return;
    lastCable.copy(a);
    const b = new THREE.Vector3(...o.cableFrom);
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.min(a.y, b.y) - 0.05 * s;
    const curve = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5).add(new THREE.Vector3(0, -0.02 * s, 0)), mid, b]);
    const geo = new THREE.TubeGeometry(curve, 24, 0.003 * s, 6, false);
    if (!cable) {
      cable = new THREE.Mesh(geo, cableMat);
      cable.castShadow = true;
      cable.matrixAutoUpdate = false;
      stage.root.add(cable);
    } else {
      cable.geometry.dispose();
      cable.geometry = geo;
    }
  };

  // pose
  const normal = () => (o.faceNormal ? o.faceNormal().clone().normalize() : new THREE.Vector3(0, 0, 1));
  const restPos = new THREE.Vector3(...(o.rest?.position ?? [0, 0.02, 0.1]));
  const restRot = new THREE.Euler(...(o.rest?.rotation ?? [-Math.PI / 2, 0, 0]));
  let inside = false;
  let glowUntil = 0;
  let lastHits = pen.hits;
  const tmp = new THREE.Vector3();

  // where the photocell sits along the barrel (local z, before scale): the field of view starts there
  const cellZ = look === 'sage-gun' ? -0.14 : -0.035;
  const toParent = (w: THREE.Vector3) => (g.parent ? g.parent.worldToLocal(w.clone()) : w.clone());
  const pose = () => {
    const aim = pen.aim;
    if (aim && o.faceToWorld) {
      const p = o.faceToWorld(aim.x, aim.y);
      const n = normal();
      g.position.copy(toParent(tmp.copy(p).addScaledVector(n, 0.0015)));
      g.lookAt(tmp.copy(p).addScaledVector(n, -1));
      g.updateMatrixWorld(true);
      // the patch the photocell sees, and the red aiming circle, both on the face (local +z points into it)
      const edge = o.faceToWorld(aim.x + pen.aperture, aim.y);
      const r = edge.distanceTo(p);
      const pl = g.worldToLocal(p.clone());
      red.position.set(pl.x, pl.y, pl.z - 0.0004);
      red.scale.setScalar(r * 1.15);
      red.visible = look === 'sage-gun';
      // the cone from the photocell, through the optics, to the patch on the face
      const z0 = cellZ * s;
      const len = Math.max(0.001, pl.z - z0);
      cone.scale.set(r, len, r);
      cone.position.set(0, 0, z0 + len / 2);
      cone.rotation.set(Math.PI / 2, 0, 0);
      cone.visible = inside;
    } else {
      g.position.copy(toParent(restPos));
      g.rotation.copy(restRot);
      red.visible = false;
      cone.visible = false;
    }
    g.updateMatrixWorld(true);
  };

  stage.tagPart(g, 'light-pen', () => pen.state());
  pose();

  const view: LightPenView = {
    partId: 'light-pen',
    object: g,
    update() {
      pose();
      if (pen.hits !== lastHits) {
        lastHits = pen.hits;
        glowUntil = performance.now() + 450;
      }
      const lit = pen.photocell.value || performance.now() < glowUntil;
      const k = lit ? Math.max(0.2, (glowUntil - performance.now()) / 450) : 0;
      cellMat.emissiveIntensity = lit ? 2.5 * k + (pen.photocell.value ? 2 : 0) : inside ? 0.25 : 0;
      tipMat.emissiveIntensity = lit ? 2 * k : 0;
      redMat.opacity = 0.55 + (pen.armed ? 0.3 : 0);
      if (trigger) trigger.rotation.x = pen.armed ? 0.35 : 0;
      rebuildCable();
    },
    setInside(on) {
      inside = on;
      pose();
    },
    state: () => pen.state(),
    tip(target = new THREE.Vector3()) {
      return g.localToWorld(target.set(0, 0, 0));
    },
    grip(target = new THREE.Vector3()) {
      return body.localToWorld(target.copy(gripPoint));
    },
    dispose() {
      coneMat.dispose();
      redMat.dispose();
      cellMat.dispose();
      tipMat.dispose();
      if (cable) {
        cable.geometry.dispose();
        cable.removeFromParent();
      }
    },
  };
  return view;
}
