/**
 * The telephone's look, and its Inside views (born at B1).
 *
 *  - buildCandlestickView: the desk stand of about 1900–1930. A weighted base,
 *    a tubular pillar, the transmitter and its mouthpiece at the top, the
 *    switch hook on the side with the receiver hanging on it by a cord.
 *    Inside: the transmitter's case opens on its diaphragm and carbon button,
 *    and the current runs up the pillar.
 *  - buildBellBoxView: the wooden box with the bell (two gongs and a clapper)
 *    and, for a magneto set, the hand generator's crank on its side. Inside:
 *    the ringer's coils and the generator's magnets and armature.
 *  - buildTransmitterCutaway: a carbon transmitter cut open and enlarged:
 *    diaphragm, front electrode, the cell of granules, the back electrode on
 *    its solid back, moving with the voice (the motion exaggerated, the
 *    resistance shown live).
 *  - buildReceiverCutaway: a receiver cut open and enlarged: the horseshoe
 *    magnet, the coils on the pole pieces, the iron diaphragm moving.
 *
 * Units are metres; scale 1 is real size (the desk stand about 30 cm tall).
 * Every view reads its part's model every frame (`update()`); the dots of
 * current move on simulated time (`step(dt)`). No station logic here: what a
 * click means is the station's (`onReceiver`, `onCrank`).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import './telephone.css';
import { FieldLines } from '../relay/view';
import { block, bindingPost, WireRun, type V3 } from '../wire/view';
import type { CarbonTransmitter, TelephoneReceiver, TelephoneSet } from './model';

defineMaterial('telephone-black', { color: 0x141416, metalness: 0.35, roughness: 0.28 });
defineMaterial('telephone-carbon', { color: 0x2b2b2e, metalness: 0.05, roughness: 0.9 });
defineMaterial('telephone-aluminium', { color: 0xc5c9cd, metalness: 0.8, roughness: 0.32 });
defineMaterial('telephone-cord', { color: 0x5a4632, metalness: 0, roughness: 0.92 });
defineMaterial('telephone-mica', { color: 0xd9ceb0, metalness: 0, roughness: 0.25, transparent: true, opacity: 0.45 });
defineMaterial('telephone-gong', { color: 0xd8dade, metalness: 0.95, roughness: 0.16 });

const tmpV = new THREE.Vector3();

function mesh(geo: THREE.BufferGeometry, m: string | THREE.Material, at?: V3): THREE.Mesh {
  const x = new THREE.Mesh(geo, typeof m === 'string' ? mat(m) : m);
  if (at) x.position.set(...at);
  x.castShadow = true;
  x.receiveShadow = true;
  return x;
}

/** A cylinder whose axis runs along x. */
function xCylinder(rTop: number, rBottom: number, len: number, m: string | THREE.Material, segs = 24, open = false, thetaStart = 0, thetaLength = Math.PI * 2): THREE.Mesh {
  const c = mesh(new THREE.CylinderGeometry(rTop, rBottom, len, segs, 1, open, thetaStart, thetaLength), m);
  c.rotation.z = -Math.PI / 2;
  return c;
}

/** A two-sided copy of a shared material, owned by the mesh that uses it (shared ones are never changed). */
function twoSided(name: string): THREE.MeshStandardMaterial {
  const c = mat(name).clone();
  c.side = THREE.DoubleSide;
  return c;
}

/** A half cylinder along x, open toward +z (the side cut away to show the inside). */
function halfShell(r: number, len: number, m: string, rEnd = r, open = true): THREE.Mesh {
  const g = new THREE.CylinderGeometry(rEnd, r, len, 28, 1, open, Math.PI / 2, Math.PI);
  const x = mesh(g, twoSided(m));
  x.rotation.z = -Math.PI / 2;
  return x;
}

/** A half disk across x (a section through a disk on the x axis), its flat face toward +z. */
function halfDisk(r: number, thick: number, m: string | THREE.Material): THREE.Mesh {
  return xCylinder(r, r, thick, m, 28, false, Math.PI / 2, Math.PI);
}

// --- the desk stand ----------------------------------------------------------------------------

export interface CandlestickOptions {
  name?: string;
  scale?: number;
  /** A click on the receiver or the hook: the station decides what it does (lift, hang up). */
  onReceiver?: () => void;
  /** Where the lifted receiver is held, in the stand's own space. */
  liftedAt?: V3;
  /** Lean of the lifted receiver, radians about z. */
  liftedTilt?: number;
  /** Flow colour and reference current for the dots. */
  color?: THREE.ColorRepresentation;
  iRef?: number;
}

export interface CandlestickView extends PartView {
  readonly receiverObj: THREE.Object3D;
  readonly transmitterObj: THREE.Object3D;
  /** Where the set's cord leaves the base (for a hookup wire). */
  readonly terminal: THREE.Object3D;
  step(dt: number): void;
}

const HOOK_DOWN = -0.26;
const HOOK_UP = 0.1;

export function buildCandlestickView(stage: Stage, set: TelephoneSet, o: CandlestickOptions = {}): CandlestickView {
  const g = new THREE.Group();
  g.name = o.name ?? 'telephone';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);

  // the base and pillar
  body.add(mesh(new THREE.CylinderGeometry(0.056, 0.058, 0.006, 40), 'telephone-black', [0, 0.003, 0]));
  body.add(mesh(new THREE.CylinderGeometry(0.03, 0.052, 0.018, 40), 'telephone-black', [0, 0.015, 0]));
  body.add(mesh(new THREE.CylinderGeometry(0.0098, 0.0112, 0.2, 20), 'telephone-black', [0, 0.124, 0]));
  body.add(mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.012, 20), 'nickel', [0, 0.228, 0]));

  // the transmitter on its tilting mount, mouthpiece toward +z
  const tx = new THREE.Group();
  tx.name = 'transmitter';
  tx.position.set(0, 0.238, 0);
  tx.rotation.x = -0.32;
  body.add(tx);
  const arm = mesh(new THREE.BoxGeometry(0.012, 0.02, 0.026), 'nickel', [0, 0, 0.004]);
  tx.add(arm);
  const caseGroup = new THREE.Group();
  caseGroup.userData.casing = true;
  tx.add(caseGroup);
  const housing = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.026, 32), 'telephone-black', [0, 0, 0.03]);
  housing.rotation.x = Math.PI / 2;
  const backCap = mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.01, 32), 'telephone-black', [0, 0, 0.013]);
  backCap.rotation.x = Math.PI / 2;
  caseGroup.add(housing, backCap);
  const face = mesh(new THREE.TorusGeometry(0.03, 0.0035, 8, 32), 'nickel', [0, 0, 0.044]);
  tx.add(face);
  const mouthpiece = mesh(new THREE.CylinderGeometry(0.027, 0.012, 0.038, 28, 1, true), twoSided('bakelite'), [0, 0, 0.065]);
  mouthpiece.rotation.x = Math.PI / 2;
  tx.add(mouthpiece);
  // inside the case: the diaphragm and the carbon button
  const diaphragm = mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.0008, 32), 'telephone-aluminium', [0, 0, 0.041]);
  diaphragm.rotation.x = Math.PI / 2;
  const buttonMat = glowMaterial(0x3a3a3e, 0);
  buttonMat.color.set(0x2b2b2e);
  const button = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 24), buttonMat, [0, 0, 0.033]);
  button.rotation.x = Math.PI / 2;
  tx.add(diaphragm, button);
  stage.tagPart(tx, 'carbon-transmitter', () => set.transmitter.state());

  // the switch hook, pivoted on the pillar's left side
  const hook = new THREE.Group();
  hook.name = 'hook';
  hook.position.set(-0.011, 0.192, 0);
  body.add(hook);
  hook.add(mesh(new THREE.BoxGeometry(0.052, 0.005, 0.008), 'nickel', [-0.026, 0, 0]));
  for (const z of [-0.0085, 0.0085]) hook.add(mesh(new THREE.BoxGeometry(0.004, 0.012, 0.003), 'nickel', [-0.05, 0.005, z]));
  stage.tagPart(hook, 'hook-switch', () => set.hook.state());

  // the receiver: a hard-rubber shell with its ear cap, on a cord
  const rx = new THREE.Group();
  rx.name = 'receiver';
  body.add(rx);
  rx.add(mesh(new THREE.CylinderGeometry(0.0125, 0.011, 0.1, 22), 'bakelite', [0, 0, 0]));
  rx.add(mesh(new THREE.CylinderGeometry(0.025, 0.016, 0.016, 28), 'bakelite', [0, 0.056, 0]));
  rx.add(mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.002, 28), 'telephone-black', [0, 0.0645, 0]));
  rx.add(mesh(new THREE.CylinderGeometry(0.005, 0.009, 0.012, 14), 'bakelite', [0, -0.055, 0]));
  stage.tagPart(rx, 'telephone-receiver', () => set.receiver.state());
  const hangAt = new THREE.Vector3(-0.058, 0.13, 0);
  const liftAt = new THREE.Vector3(...(o.liftedAt ?? [-0.1, 0.27, 0.07]));
  const liftTilt = o.liftedTilt ?? 0.75;

  // the cord, from the back of the base to the foot of the receiver (redrawn as the receiver moves)
  const cordFrom = new THREE.Vector3(-0.02, 0.012, -0.03);
  let cord: THREE.Mesh | null = null;
  let cordKey = '';
  const drawCord = () => {
    const foot = new THREE.Vector3(0, -0.062, 0).applyEuler(rx.rotation).add(rx.position);
    const key = `${foot.x.toFixed(4)},${foot.y.toFixed(4)},${foot.z.toFixed(4)}`;
    if (key === cordKey) return;
    cordKey = key;
    const mid = cordFrom.clone().lerp(foot, 0.5);
    mid.y = Math.min(cordFrom.y, foot.y) - 0.01;
    mid.x -= 0.03;
    const curve = new THREE.CatmullRomCurve3([cordFrom, new THREE.Vector3(-0.05, 0.004, -0.01), mid, foot]);
    const geo = new THREE.TubeGeometry(curve, 28, 0.0024, 6, false);
    if (!cord) {
      cord = mesh(geo, 'telephone-cord');
      body.add(cord);
    } else {
      cord.geometry.dispose();
      cord.geometry = geo;
    }
  };

  const terminal = new THREE.Object3D();
  terminal.position.set(0, 0.004, -0.058);
  body.add(terminal);

  // the current, up the pillar to the transmitter (Inside)
  const run = new WireRun({
    points: [
      [0, 0.006, -0.058],
      [0, 0.02, -0.01],
      [0, 0.23, -0.004],
      [0, 0.245, 0.02],
    ],
    current: () => set.current,
    iRef: o.iRef ?? 0.05,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.014,
  });
  body.add(run.object);

  if (o.onReceiver) {
    stage.interact(rx, { onClick: () => o.onReceiver?.(), cursor: 'pointer' });
    stage.interact(hook, { onClick: () => o.onReceiver?.(), cursor: 'pointer' });
  }
  stage.tagPart(g, 'telephone', () => set.state());

  const pose = () => {
    hook.rotation.z = HOOK_DOWN + (HOOK_UP - HOOK_DOWN) * set.hook.hook.at();
    const u = set.hook.receiver.at();
    rx.position.lerpVectors(hangAt, liftAt, u);
    rx.position.y += Math.sin(Math.PI * u) * 0.03;
    rx.rotation.z = liftTilt * u;
    rx.rotation.x = -0.25 * u;
    drawCord();
    // the diaphragm moves with the voice (exaggerated); the button glows as it conducts better
    diaphragm.position.z = 0.041 - set.transmitter.x * 0.002;
    const k = Math.max(0, set.transmitter.preset.ohms / set.transmitter.ohms - 1);
    buttonMat.emissive.set(0xff8a3a);
    buttonMat.emissiveIntensity = set.offHook && set.current > 1e-4 ? 0.15 + 2.5 * k : 0;
  };
  pose();

  return {
    partId: 'telephone',
    object: g,
    receiverObj: rx,
    transmitterObj: tx,
    terminal,
    update: pose,
    step: (dt) => run.update(dt),
    setInside(on) {
      run.setInside(on);
    },
    state: () => set.state(),
    dispose() {
      run.dispose();
      buttonMat.dispose();
    },
  };
}

// --- the bell box (and the magneto) ------------------------------------------------------------------

export interface BellBoxOptions {
  name?: string;
  scale?: number;
  /** Pressing (true) and letting go of (false) the crank: the station turns the generator. */
  onCrank?: (down: boolean) => void;
  /** A plate on the front ('Your friend', 'No. 15'). */
  plate?: string;
  color?: THREE.ColorRepresentation;
  iRef?: number;
}

export interface BellBoxView extends PartView {
  readonly crank: THREE.Object3D | null;
  /** Where the line wires come in (top back). */
  readonly terminal: THREE.Object3D;
  step(dt: number): void;
}

export function buildBellBoxView(stage: Stage, set: TelephoneSet, o: BellBoxOptions = {}): BellBoxView {
  const g = new THREE.Group();
  g.name = o.name ?? 'bell';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const W = 0.13;
  const H = 0.17;
  const D = 0.075;
  const box = block(W, H, D, 'walnut');
  box.userData.casing = true;
  body.add(box);
  const lid = block(W + 0.008, 0.008, D + 0.008, 'walnut');
  lid.position.y = H;
  lid.userData.casing = true;
  body.add(lid);

  // the gongs on the front, the clapper between them
  for (const x of [-0.032, 0.032]) {
    const gong = mesh(new THREE.SphereGeometry(0.03, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.4), 'telephone-gong', [x, 0.128, D / 2 + 0.006]);
    gong.rotation.x = Math.PI / 2;
    body.add(gong);
    body.add(mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.008, 8), 'nickel', [x, 0.128, D / 2 + 0.003]));
  }
  const clapper = new THREE.Group();
  clapper.position.set(0, 0.07, D / 2 + 0.012);
  clapper.add(mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.06, 8), 'steel', [0, 0.03, 0]));
  clapper.add(mesh(new THREE.SphereGeometry(0.0055, 12, 8), 'steel', [0, 0.06, 0]));
  body.add(clapper);
  const plate = o.plate ? stage.label(body, o.plate, { offset: [0, 0.035, D / 2 + 0.01], className: 'tel-plate' }) : null;

  // inside: the ringer's two coils and its armature
  const coilY = 0.085;
  for (const x of [-0.016, 0.016]) {
    const c = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.032, 18), 'copper-coil', [x, coilY, 0.005]);
    body.add(c);
  }
  const ringerArm = new THREE.Group();
  ringerArm.position.set(0, coilY + 0.02, 0.005);
  ringerArm.add(mesh(new THREE.BoxGeometry(0.05, 0.004, 0.01), 'iron', [0, 0, 0]));
  body.add(ringerArm);
  const field = new FieldLines(0.032, 0.011, 'y', 2);
  field.object.position.set(0, coilY, 0.005);
  body.add(field.object);
  if (set.ringer) stage.tagPart(clapper, 'ringer', () => set.ringer!.state());

  // the hand generator: magnets and armature inside, the crank outside on the right
  let crank: THREE.Group | null = null;
  let armature: THREE.Group | null = null;
  if (set.generator) {
    for (let i = 0; i < 3; i++) {
      const shoe = mesh(new THREE.TorusGeometry(0.022, 0.0035, 8, 20, Math.PI), 'magnet-red', [-0.012 + i * 0.012, 0.03, 0]);
      shoe.rotation.y = Math.PI / 2;
      shoe.rotation.z = Math.PI;
      body.add(shoe);
    }
    armature = new THREE.Group();
    armature.position.set(0, 0.03, 0);
    armature.add(xCylinder(0.008, 0.008, 0.05, 'iron', 12));
    armature.add(mesh(new THREE.BoxGeometry(0.05, 0.02, 0.004), 'copper-coil'));
    body.add(armature);
    crank = new THREE.Group();
    crank.name = 'crank';
    crank.position.set(W / 2 + 0.004, 0.06, 0);
    crank.add(xCylinder(0.006, 0.006, 0.014, 'nickel', 14));
    const armM = mesh(new THREE.BoxGeometry(0.005, 0.05, 0.008), 'nickel', [0.01, -0.02, 0]);
    crank.add(armM);
    const knob = xCylinder(0.006, 0.006, 0.024, 'walnut', 12);
    knob.position.set(0.022, -0.042, 0);
    crank.add(knob);
    body.add(crank);
    stage.tagPart(crank, 'magneto', () => set.generator!.state());
    if (o.onCrank) stage.interact(crank, { onDown: () => o.onCrank?.(true), onUp: () => o.onCrank?.(false), cursor: 'grab' });
  }
  const terminal = new THREE.Object3D();
  terminal.position.set(0, H + 0.004, -D / 2 + 0.01);
  body.add(terminal);
  for (const x of [-0.03, 0.03]) {
    const p = bindingPost(0.012, 0.0035);
    p.position.set(x, H + 0.004, -D / 2 + 0.012);
    body.add(p);
  }
  stage.tagPart(g, set.ringer ? 'ringer' : 'telephone', () => (set.ringer ? set.ringer.state() : set.state()));

  // the ringing current through the coils (Inside)
  const run = new WireRun({
    points: [
      [-0.03, H + 0.01, -D / 2 + 0.012],
      [-0.03, coilY + 0.03, 0.0],
      [-0.016, coilY + 0.02, 0.005],
      [0.016, coilY + 0.02, 0.005],
      [0.03, coilY + 0.03, 0.0],
      [0.03, H + 0.01, -D / 2 + 0.012],
    ],
    current: () => set.ringer?.coil.current ?? 0,
    iRef: o.iRef ?? 0.03,
    material: null,
    color: o.color ?? FLOW.signal,
    spacing: 0.012,
  });
  body.add(run.object);

  const pose = () => {
    const r = set.ringer;
    if (r) {
      const a = r.clapper.at();
      clapper.rotation.z = (a - 0.5) * 0.34;
      ringerArm.rotation.z = (a - 0.5) * 0.18;
      field.set(r.magnet.strength());
    }
    if (set.generator && crank && armature) {
      const ang = set.generator.crankAngle();
      crank.rotation.x = -ang;
      armature.rotation.x = -ang * set.generator.preset.gear;
    }
  };
  pose();
  return {
    partId: set.ringer ? 'ringer' : 'telephone',
    object: g,
    crank,
    terminal,
    update: pose,
    step: (dt) => run.update(dt),
    setInside(on) {
      field.setInside(on);
      run.setInside(on);
    },
    state: () => (set.ringer ? set.ringer.state() : set.state()),
    dispose() {
      field.dispose();
      run.dispose();
      plate?.dispose();
    },
  };
}

// --- the carbon transmitter, opened -------------------------------------------------------------------------

export interface CutawayOptions {
  name?: string;
  scale?: number;
  /** The title shown over it in both lenses. */
  title?: string;
  color?: THREE.ColorRepresentation;
  iRef?: number;
  /** How many times the diaphragm's real motion is drawn (it really moves microns). */
  exaggerate?: number;
}

export interface CutawayView extends PartView {
  step(dt: number): void;
  /** Show or hide the small tags naming its parts (they crowd each other from far away). */
  setDetail(on: boolean): void;
}

/**
 * A solid-back transmitter cut in half along its axis and enlarged (the axis
 * runs left to right; sound comes in at the left). The diaphragm and the front
 * electrode move together; the granules between the electrodes pack and loosen.
 */
export function buildTransmitterCutaway(stage: Stage, tx: CarbonTransmitter, o: CutawayOptions = {}): CutawayView {
  const g = new THREE.Group();
  g.name = o.name ?? 'transmitter-opened';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  body.add(block(0.2, 0.012, 0.12, 'walnut'));
  const post = block(0.012, 0.05, 0.012, 'brass-dark');
  post.position.set(0.02, 0.012 + 0.025, -0.03);
  body.add(post);
  const m = new THREE.Group();
  m.position.set(0, 0.085, -0.01);
  body.add(m);

  // the case and the mouthpiece, cut away toward the viewer; the parts inside are drawn whole
  const shell = halfShell(0.066, 0.036, 'nickel');
  shell.position.x = 0.004;
  m.add(shell);
  const back = halfDisk(0.066, 0.004, 'nickel');
  back.position.x = 0.024;
  m.add(back);
  const mouth = halfShell(0.022, 0.05, 'bakelite', 0.05);
  mouth.position.x = -0.041;
  m.add(mouth);
  // the diaphragm (aluminium), the stud and front electrode it carries
  const moving = new THREE.Group();
  m.add(moving);
  const diaphragm = xCylinder(0.062, 0.062, 0.0012, 'telephone-aluminium', 40);
  diaphragm.position.x = -0.014;
  moving.add(diaphragm);
  const stud = xCylinder(0.003, 0.003, 0.012, 'brass', 10);
  stud.position.x = -0.008;
  moving.add(stud);
  const front = xCylinder(0.022, 0.022, 0.005, 'telephone-carbon', 28);
  front.position.x = -0.0005;
  moving.add(front);
  // the granule cell: a brass cup (cut open) with a mica washer, the back electrode on the solid back
  const cup = halfShell(0.027, 0.022, 'brass', 0.027);
  cup.position.x = 0.009;
  m.add(cup);
  const mica = halfDisk(0.03, 0.0008, 'telephone-mica');
  mica.position.x = -0.0035;
  m.add(mica);
  const backE = xCylinder(0.022, 0.022, 0.005, 'telephone-carbon', 28);
  backE.position.x = 0.0185;
  m.add(backE);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.12, 0.01), mat('brass-dark'));
  bridge.position.set(0.026, 0, -0.012);
  m.add(bridge);
  // the granules: carbon grains packed between the electrodes
  const N = 90;
  const grainMat = glowMaterial(0xff8a3a, 0);
  grainMat.color.set(0x343438);
  const grains = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0024, 6, 5), grainMat, N);
  grains.castShadow = true;
  m.add(grains);
  const rest: THREE.Vector3[] = [];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const X0 = 0.0025;
  const X1 = 0.0158;
  while (rest.length < N) {
    const r = 0.021 * Math.sqrt(rnd());
    const a = Math.PI / 2 + Math.PI * rnd();
    const y = r * Math.cos(a);
    const z = r * Math.sin(a) * -1;
    if (z > 0.001) continue;
    rest.push(new THREE.Vector3(X0 + (X1 - X0) * rnd(), y, -Math.abs(z) + 0.001));
  }
  const tmpM = new THREE.Matrix4();
  const place = (squeeze: number) => {
    for (let i = 0; i < N; i++) {
      const p = rest[i];
      // the front electrode pushes in: grains near it move most
      const x = X1 - (X1 - p.x) * (1 - squeeze);
      tmpM.makeTranslation(x, p.y, p.z);
      grains.setMatrixAt(i, tmpM);
    }
    grains.instanceMatrix.needsUpdate = true;
  };
  place(0);

  // leads to two posts, and the current through the cell (Inside)
  const posts = [-0.06, 0.06].map((x) => {
    const p = bindingPost(0.014, 0.004);
    p.position.set(x, 0.012, 0.035);
    body.add(p);
    return p;
  });
  void posts;
  const run = new WireRun({
    points: [
      [-0.06, 0.026, 0.035],
      [-0.06, 0.03, -0.01],
      [-0.012, 0.085, -0.015],
      [-0.001, 0.085, -0.015],
      [0.019, 0.085, -0.015],
      [0.03, 0.085, -0.015],
      [0.06, 0.03, -0.01],
      [0.06, 0.026, 0.035],
    ],
    current: () => tx.resistor.current,
    iRef: o.iRef ?? 0.05,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.01,
  });
  body.add(run.object);

  const title = stage.label(g, o.title ?? 'Carbon transmitter, opened', { offset: [0, 0.2 * (o.scale ?? 1), 0], className: 'tel-title' });
  const reading = stage.label(g, '', { offset: [0, 0.172 * (o.scale ?? 1), 0], className: 'tel-reading' });
  const tags = [
    stage.label(diaphragm, 'diaphragm', { offset: [-0.004, 0.07, 0.004], inside: true, className: 'tel-tag' }),
    stage.label(m, 'carbon granules', { offset: [0.009, -0.034, 0.01], inside: true, className: 'tel-tag' }),
    stage.label(front, 'front electrode (moves)', { offset: [-0.01, 0.03, 0.006], inside: true, className: 'tel-tag' }),
    stage.label(bridge, 'back electrode, on the solid back', { offset: [0.02, 0.068, 0.006], inside: true, className: 'tel-tag' }),
    stage.label(mouth, 'sound comes in', { offset: [0, -0.04, 0.0], inside: true, className: 'tel-tag' }),
  ];
  stage.tagPart(g, 'carbon-transmitter', () => tx.state());
  const ex = o.exaggerate ?? 6000;
  let shown = '';
  const pose = () => {
    // a voice moves a diaphragm by microns; drawn larger to be seen
    const dx = Math.max(-0.0055, Math.min(0.0055, tx.x * ex * 1e-6));
    moving.position.x = dx;
    place(Math.max(0, Math.min(0.6, (dx / 0.0055) * 0.45 + 0.05)));
    const k = Math.max(0, tx.preset.ohms / tx.ohms - 0.6);
    grainMat.emissiveIntensity = tx.resistor.current > 1e-4 ? 0.2 + 1.8 * k : 0;
    const text = `${tx.ohms.toFixed(1)} Ω · ${(tx.resistor.current * 1000).toFixed(1)} mA`;
    if (text !== shown) {
      shown = text;
      reading.set(text);
    }
  };
  pose();
  return {
    partId: 'carbon-transmitter',
    object: g,
    update: pose,
    step: (dt) => run.update(dt),
    setInside: (on) => run.setInside(on),
    setDetail: (on) => tags.forEach((t) => t.el.classList.toggle('tel-hidden', !on)),
    state: () => tx.state(),
    dispose() {
      run.dispose();
      grainMat.dispose();
      title.dispose();
      reading.dispose();
      for (const t of tags) t.dispose();
    },
  };
}

// --- the receiver, opened ------------------------------------------------------------------------------------

/**
 * A bipolar receiver cut in half along its axis and enlarged (ear cap at the
 * left). The horseshoe magnet's poles carry the coils; the iron diaphragm in
 * front of them moves with the voice current.
 */
export function buildReceiverCutaway(stage: Stage, rx: TelephoneReceiver, o: CutawayOptions = {}): CutawayView {
  const g = new THREE.Group();
  g.name = o.name ?? 'receiver-opened';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  body.add(block(0.22, 0.012, 0.12, 'walnut'));
  for (const x of [-0.06, 0.06]) {
    const p = block(0.01, 0.04, 0.01, 'brass-dark');
    p.position.set(x, 0.012 + 0.02, -0.03);
    body.add(p);
  }
  const m = new THREE.Group();
  m.position.set(0, 0.072, -0.01);
  body.add(m);
  const shell = halfShell(0.03, 0.15, 'bakelite');
  shell.position.x = 0.02;
  m.add(shell);
  const cap = halfShell(0.052, 0.022, 'bakelite', 0.034);
  cap.position.x = -0.066;
  m.add(cap);
  const capFace = halfDisk(0.052, 0.003, 'telephone-black');
  capFace.position.x = -0.077;
  m.add(capFace);
  // the iron diaphragm, drawn whole
  const diaphragm = xCylinder(0.046, 0.046, 0.0012, 'iron', 40);
  diaphragm.position.x = -0.057;
  m.add(diaphragm);
  // the horseshoe magnet: two bars and the bend
  for (const y of [-0.012, 0.012]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.007, 0.012), mat('magnet-red'));
    bar.position.set(0.01, y, -0.008);
    m.add(bar);
  }
  const bend = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0035, 8, 16, Math.PI), mat('magnet-red'));
  bend.position.set(0.06, 0, -0.008);
  bend.rotation.z = -Math.PI / 2;
  m.add(bend);
  // the pole pieces and their coils
  const coils: THREE.Mesh[] = [];
  for (const y of [-0.012, 0.012]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.005, 0.008), mat('iron'));
    pole.position.set(-0.04, y, -0.008);
    m.add(pole);
    const coil = xCylinder(0.0085, 0.0085, 0.022, 'copper-coil', 18);
    coil.position.set(-0.042, y, -0.008);
    m.add(coil);
    coils.push(coil);
  }
  const field = new FieldLines(0.026, 0.009, 'x', 2);
  field.object.position.set(-0.042, 0, -0.008);
  field.object.scale.set(1, 1.6, 1);
  m.add(field.object);
  const run = new WireRun({
    points: [
      [-0.06, 0.05, -0.03],
      [-0.03, 0.072, -0.02],
      [-0.042, 0.072 + 0.012 + 0.009, -0.008],
      [-0.042, 0.072 - 0.012 - 0.009, -0.008],
      [-0.03, 0.06, -0.02],
      [0.06, 0.05, -0.03],
    ],
    current: () => rx.coil.current,
    iRef: o.iRef ?? 0.05,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.01,
  });
  body.add(run.object);
  const title = stage.label(g, o.title ?? 'Receiver, opened', { offset: [0, 0.17 * (o.scale ?? 1), 0], className: 'tel-title' });
  const reading = stage.label(g, '', { offset: [0, 0.142 * (o.scale ?? 1), 0], className: 'tel-reading' });
  const tags = [
    stage.label(diaphragm, 'iron diaphragm', { offset: [0, 0.055, 0.004], inside: true, className: 'tel-tag' }),
    stage.label(bend, 'permanent magnet', { offset: [0, 0.03, 0.004], inside: true, className: 'tel-tag' }),
    stage.label(coils[0], 'coils on the pole pieces', { offset: [0.005, -0.03, 0.01], inside: true, className: 'tel-tag' }),
  ];
  stage.tagPart(g, 'telephone-receiver', () => rx.state());
  const ex = o.exaggerate ?? 1;
  let shown = '';
  const pose = () => {
    const dx = Math.max(-0.006, Math.min(0.006, rx.x * 0.0022 * ex));
    diaphragm.position.x = -0.057 + dx;
    diaphragm.scale.y = 1 - Math.abs(dx) * 2;
    field.set(Math.min(1, 0.25 + rx.level * 400));
    const text = rx.level > 1e-7 ? `voice current ${(rx.level * 1000).toFixed(rx.level < 1e-3 ? 3 : 2)} mA` : 'no voice current';
    if (text !== shown) {
      shown = text;
      reading.set(text);
    }
  };
  pose();
  return {
    partId: 'telephone-receiver',
    object: g,
    update: pose,
    step: (dt) => run.update(dt),
    setDetail: (on) => tags.forEach((t) => t.el.classList.toggle('tel-hidden', !on)),
    setInside(on) {
      run.setInside(on);
      field.setInside(on);
    },
    state: () => rx.state(),
    dispose() {
      run.dispose();
      field.dispose();
      title.dispose();
      reading.dispose();
      for (const t of tags) t.dispose();
    },
  };
}

/** World position of an object (for hookup wires). */
export function worldOf(o: THREE.Object3D): V3 {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(tmpV).toArray() as V3;
}
