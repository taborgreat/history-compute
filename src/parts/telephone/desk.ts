/**
 * The telephone's later look: the Western Electric 500-type desk set (1949)
 * and its one-piece handset. (The candlestick and bell box of B1–B4 are
 * view.ts.)
 *
 *  - buildHandsetView(): the G-type handset in one piece: the receiver cap
 *    (earpiece) at −x and the transmitter cap (mouthpiece) at +x, 16 cm apart,
 *    both facing −y; the handle arching over them; the cord going in at the
 *    mouthpiece end. About 21 cm long.
 *  - buildDeskSetView(stage, set, { dial }): the molded housing on its steel
 *    chassis; the dial in the sloped face (the dial part, born at B3: dots in
 *    the finger holes, the numbers and letters round the plate's rim); the
 *    cradle with a plunger on each side, the handset lying on it, mouthpiece
 *    to the left over the cord; the cord out of the base's left side near the
 *    back, the line cord out of the back. The set's switch hook (the hook
 *    switch of model.ts: a TelephoneSet's, or one of the station's own) poses
 *    it: the handset comes up off the cradle over its 0.45 s and the plungers
 *    rise behind it. A station may take the handset somewhere else (into an
 *    acoustic coupler's cups) and give it back with `cradle()`. Inside, the
 *    housing goes see-through on the ringer's two gongs and its striker, the
 *    425-type network, the hook switch's springs and the talking current.
 *
 * Real size at scale 1, about 20 × 22 cm and 13 cm high with its handset on.
 *
 * Sources: The Henry Ford, "Model 500 Rotary Dial Telephone, 1955" (object
 * 577819): 5 in high, 8 in wide, 8.5 in long. Wikipedia, "Model 500
 * telephone" (checked for this part): designed by Henry Dreyfuss's firm,
 * announced in 1949; black only until 1953, colours from 1954 (ivory, green,
 * dark gray, red, brown, beige, yellow, blue); the new G-type handset; "the
 * numbers and letters on the 500 were moved to the circumference of the dial
 * plate", and "dots were placed in the center of the finger holes as
 * targets"; a round plastic plunger on each side of the cradle; an
 * electromechanical ringer with two gongs and a striker; the 425-type
 * network; a molded plastic housing over a steel chassis; the handset cord
 * leaving the base's left side near the back. Assumed (no drawing found): the
 * housing's profile; the handset's length and its caps 16 cm apart (as the
 * acoustic coupler of H5 takes them); the cord entering the handset at its
 * mouthpiece end; and the colours' shades (the names are Western Electric's,
 * the values the Bench's).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { RotaryDial } from '../dial/model';
import { buildDialView, type DialView } from '../dial/view';
import { defineMaterial, FLOW, mat } from '../materials';
import { WireRun, type V3 } from '../wire/view';
import type { HookSwitch, Ringer } from './model';

export type DeskSetColour = 'black' | 'ivory' | 'green' | 'gray' | 'red' | 'brown' | 'beige' | 'yellow' | 'blue';

/** The shades are the Bench's; the names are the 500's colours (black only until 1953; the rest from 1954). */
const SHADES: Record<DeskSetColour, number> = {
  black: 0x151517,
  ivory: 0xe6dcc2,
  green: 0x5d8566,
  gray: 0x55585c,
  red: 0x9a2a2a,
  brown: 0x5e3f2b,
  beige: 0xc9b38c,
  yellow: 0xdcc054,
  blue: 0x5a7da3,
};
for (const [c, color] of Object.entries(SHADES)) defineMaterial(`telephone-500-${c}`, { color, metalness: 0.08, roughness: 0.3 });
defineMaterial('telephone-500-face', { color: 0x1c1c1f, metalness: 0.05, roughness: 0.6 });

/** The 500 set's size with its handset on, m (The Henry Ford's 1955 set: 5 in high, 8 in wide, 8.5 in long). */
export const DESK_SET_500 = { width: 0.203, depth: 0.216, height: 0.127 };

/** The dial's letters, as on Bell System dials (no Q or Z; OPER under 0). */
const LETTERS: Record<number, string> = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PRS', 8: 'TUV', 9: 'WXY', 0: 'OPER' };

// --- the handset ----------------------------------------------------------------------------------------------

export interface HandsetView {
  readonly object: THREE.Group;
  /** The receiver cap (earpiece, at −x) and the transmitter cap (mouthpiece, at +x): their faces' centres. */
  readonly earpiece: THREE.Object3D;
  readonly mouthpiece: THREE.Object3D;
  /** Where the cord goes in (the mouthpiece end). */
  readonly cordEnd: THREE.Object3D;
  dispose(): void;
}

/** Half the distance between the caps' centres, m. */
const CAP_X = 0.08;
const CAP_H = 0.026;

/** The 500's one-piece G-type handset (no station logic: a station or the desk set places it). */
export function buildHandsetView(o: { name?: string; colour?: DeskSetColour } = {}): HandsetView {
  const g = new THREE.Group();
  g.name = o.name ?? 'handset';
  const shell = mat(`telephone-500-${o.colour ?? 'black'}`);
  const owned: THREE.Material[] = [];
  const cap = (x: number, name: string, earpiece: boolean) => {
    const c = new THREE.Group();
    c.name = name;
    c.position.set(x, 0, 0);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.026, CAP_H, 28), shell);
    body.castShadow = true;
    c.add(body);
    // the face: the receiver's with its ring of holes round a dimpled centre, the transmitter's with its grid of holes
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.0228, 28), mat('telephone-500-face'));
    face.rotation.x = Math.PI / 2;
    face.position.y = -CAP_H / 2 - 0.0002;
    c.add(face);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x050506 });
    owned.push(holeMat);
    const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0011, 6), holeMat, earpiece ? 12 : 19);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    const at = (i: number, hx: number, hz: number) => holes.setMatrixAt(i, m.compose(new THREE.Vector3(hx, -CAP_H / 2 - 0.0004, hz), q, new THREE.Vector3(1, 1, 1)));
    if (earpiece) for (let i = 0; i < 12; i++) at(i, Math.cos((i / 12) * Math.PI * 2) * 0.0085, Math.sin((i / 12) * Math.PI * 2) * 0.0085);
    else {
      let i = 0;
      at(i++, 0, 0);
      for (let k = 0; k < 6; k++) at(i++, Math.cos((k / 6) * Math.PI * 2) * 0.006, Math.sin((k / 6) * Math.PI * 2) * 0.006);
      for (let k = 0; k < 12; k++) at(i++, Math.cos((k / 12) * Math.PI * 2) * 0.012, Math.sin((k / 12) * Math.PI * 2) * 0.012);
    }
    c.add(holes);
    const centre = new THREE.Object3D();
    centre.position.y = -CAP_H / 2;
    c.add(centre);
    g.add(c);
    return centre;
  };
  const earpiece = cap(-CAP_X, 'receiver cap', true);
  const mouthpiece = cap(CAP_X, 'transmitter cap', false);
  // the handle: wide and flat-backed, arching from cap to cap
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-CAP_X, 0.008, 0), new THREE.Vector3(-0.048, 0.022, 0), new THREE.Vector3(0.048, 0.022, 0), new THREE.Vector3(CAP_X, 0.008, 0)]);
  const handle = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0105, 10), shell);
  handle.scale.z = 1.35;
  handle.castShadow = true;
  g.add(handle);
  const cordEnd = new THREE.Object3D();
  cordEnd.position.set(CAP_X + 0.024, 0.002, 0);
  g.add(cordEnd);
  return {
    object: g,
    earpiece,
    mouthpiece,
    cordEnd,
    dispose() {
      for (const x of owned) x.dispose();
    },
  };
}

// --- the desk set ------------------------------------------------------------------------------------------------

/** What the desk set's view reads: its switch hook, and (from a TelephoneSet) the talking current and the ringer. */
export interface DeskSetModel {
  /** The hook switch: its receiver motion lifts the handset, its hook motion the plungers. */
  readonly hook: HookSwitch;
  /** The talking current now, A (for the Inside dots). */
  readonly current?: number;
  /** The bell: its clapper throws the striker between the gongs. */
  readonly ringer?: Ringer | null;
  state?(): Record<string, string | number | boolean>;
}

export interface DeskSetOptions {
  name?: string;
  scale?: number;
  /** The housing's colour: black (default, and the only one until 1953) or one of the 500's later colours. */
  colour?: DeskSetColour;
  /** The rotary dial in the face (the dial part); without one, a blank plate, as on a set for a manual exchange. */
  dial?: RotaryDial;
  /** What a click on a finger hole does (default: dial.pull(digit)). */
  onDial?: (digit: number) => void;
  /** A click on the handset or a plunger: the station decides what it does (lift, hang up). */
  onHandset?: () => void;
  /** Where the lifted handset is held, in the set's own space; null (default): it rises away and is hidden (someone holds it at the ear). */
  liftedAt?: V3 | null;
  /** Inside: the talking current's colour and its reference current. */
  color?: THREE.ColorRepresentation;
  iRef?: number;
}

export interface DeskSetView extends PartView {
  readonly handset: HandsetView;
  readonly dialView: DialView | null;
  /** Where the handset lies on the cradle, in the set's own space. */
  readonly cradlePose: { position: THREE.Vector3; rotation: THREE.Euler };
  /** Where the line cord leaves the set, at the back (for a line wire). */
  readonly terminal: THREE.Object3D;
  /** Take the handset back after a station put it somewhere else: on the cradle, or held as the hook says. */
  cradle(): void;
  step(dt: number): void;
}

/** The housing's side profile (z toward the front, y up), extruded across x. */
const PROFILE: [number, number][] = [
  [0.098, 0],
  [0.098, 0.004],
  [0.024, 0.068],
  [0.012, 0.071],
  [-0.068, 0.072],
  [-0.09, 0.056],
  [-0.098, 0.022],
  [-0.098, 0],
];
/** The housing is raised this much on its chassis, and its bevel stands this far out of the profile. */
const LIFT = 0.004;
const BEVEL = 0.01;
const BEVEL_T = 0.012;
const BODY_W = 0.176;
/** The housing's top, where the cradle is. */
const TOP_Y = 0.072 + LIFT + BEVEL;
const CRADLE_Z = -0.022;
/** The plungers' centres: down (the handset's weight on them) and up. */
const PLUNGER_DOWN = TOP_Y - 0.004;
const PLUNGER_UP = TOP_Y + 0.004;

export function buildDeskSetView(stage: Stage, set: DeskSetModel, o: DeskSetOptions = {}): DeskSetView {
  const g = new THREE.Group();
  g.name = o.name ?? 'telephone';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const colour = o.colour ?? 'black';
  const shell = mat(`telephone-500-${colour}`);
  const owned: { dispose(): void }[] = [];

  // ---- the housing on its steel chassis ------------------------------------------------------------------------
  const shape = new THREE.Shape(PROFILE.map(([z, y]) => new THREE.Vector2(z, y)));
  const housingGeo = new THREE.ExtrudeGeometry(shape, { depth: BODY_W - 2 * BEVEL_T, bevelEnabled: true, bevelThickness: BEVEL_T, bevelSize: BEVEL, bevelSegments: 4, curveSegments: 4 });
  housingGeo.rotateY(-Math.PI / 2);
  housingGeo.translate((BODY_W - 2 * BEVEL_T) / 2, LIFT, 0);
  const housing = new THREE.Mesh(housingGeo, shell);
  housing.castShadow = true;
  housing.receiveShadow = true;
  housing.userData.casing = true;
  body.add(housing);
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(BODY_W - 0.004, 0.004, 0.214), mat('steel'));
  chassis.position.y = 0.002;
  body.add(chassis);

  // ---- the cradle: a cup at each end, a plunger in each --------------------------------------------------------------
  const plungers: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * CAP_X;
    for (const dz of [-0.036, 0.036]) {
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.022, 14), shell);
      horn.position.set(x + sx * 0.006, TOP_Y + 0.004, CRADLE_Z + dz);
      horn.castShadow = true;
      horn.userData.casing = true;
      body.add(horn);
    }
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 18), shell);
    plunger.name = sx < 0 ? 'left plunger' : 'right plunger';
    plunger.position.set(x, PLUNGER_DOWN, CRADLE_Z);
    body.add(plunger);
    plungers.push(plunger);
  }
  // the handset lies with its caps down on the plungers, mouthpiece to the left
  const cradlePose = { position: new THREE.Vector3(0, PLUNGER_DOWN + 0.006 + CAP_H / 2, CRADLE_Z), rotation: new THREE.Euler(0, Math.PI, 0) };

  // ---- the dial in the sloped face: dots in the holes, the numbers and letters round the rim -------------------------
  const face0 = new THREE.Vector2(PROFILE[1][0], PROFILE[1][1]);
  const face1 = new THREE.Vector2(PROFILE[2][0], PROFILE[2][1]);
  const tilt = Math.atan2(face1.y - face0.y, face0.x - face1.x); // the face leans back this far from upright
  const dialMount = new THREE.Group();
  dialMount.name = 'dial mount';
  const mid = face0.clone().add(face1).multiplyScalar(0.5);
  dialMount.position.set(0, mid.y + LIFT + Math.sin(Math.PI / 2 - tilt) * BEVEL, mid.x + Math.cos(Math.PI / 2 - tilt) * BEVEL);
  dialMount.rotation.x = -(Math.PI / 2 - tilt);
  body.add(dialMount);
  const R = 0.033;
  let dialView: DialView | null = null;
  const ringCanvas = document.createElement('canvas');
  ringCanvas.width = ringCanvas.height = 512;
  const rc = ringCanvas.getContext('2d')!;
  const ringTex = new THREE.CanvasTexture(ringCanvas);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  owned.push(ringTex);
  const OUTER = R * 1.46;
  if (o.dial) {
    dialView = buildDialView(stage, o.dial, { name: 'dial', radius: R, plate: 'dots', ...(o.onDial ? { onDial: o.onDial } : {}) });
    dialMount.add(dialView.object);
    // the ring round the finger wheel: each digit with its letters where its hole rests
    rc.fillStyle = '#e9e3d3';
    rc.beginPath();
    rc.arc(256, 256, 256, 0, Math.PI * 2);
    rc.fill();
    rc.fillStyle = '#1b1814';
    rc.textAlign = 'center';
    rc.textBaseline = 'middle';
    const rr = (256 * (R * 1.3)) / OUTER;
    for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
      const a = dialView.holeAngle(d);
      const x = 256 + Math.cos(a) * rr;
      const y = 256 - Math.sin(a) * rr;
      rc.font = 'bold 34px Arial, Helvetica, sans-serif';
      rc.fillText(String(d), x, y + (LETTERS[d] ? 9 : 0));
      if (LETTERS[d]) {
        rc.font = 'bold 15px Arial, Helvetica, sans-serif';
        rc.fillText(LETTERS[d], x, y - 17);
      }
    }
  } else {
    // a set for a manual exchange: a plain plate where the dial would be
    rc.fillStyle = '#d9d2c0';
    rc.beginPath();
    rc.arc(256, 256, 256, 0, Math.PI * 2);
    rc.fill();
  }
  ringTex.needsUpdate = true;
  const ringMat = new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.5 });
  owned.push(ringMat);
  const ring = new THREE.Mesh(o.dial ? new THREE.RingGeometry(R * 1.13, OUTER, 64) : new THREE.CircleGeometry(OUTER, 64), ringMat);
  ring.position.z = 0.0006;
  dialMount.add(ring);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(OUTER, 0.0022, 8, 64), shell);
  bezel.position.z = 0.0008;
  dialMount.add(bezel);

  // ---- the handset and its cord; the line cord ----------------------------------------------------------------------
  const handset = buildHandsetView({ name: 'handset', colour });
  body.add(handset.object);
  const cordFrom = new THREE.Vector3(-BODY_W / 2 - 0.004, 0.022, -0.062);
  const cordMat = shell;
  let cord: THREE.Mesh | null = null;
  let cordKey = '';
  const tmp = new THREE.Vector3();
  const drawCord = () => {
    const shown = handset.object.visible && !!handset.object.parent;
    if (!shown) {
      if (cord) cord.visible = false;
      cordKey = '';
      return;
    }
    handset.object.updateWorldMatrix(true, false);
    body.updateWorldMatrix(true, false);
    body.worldToLocal(handset.cordEnd.getWorldPosition(tmp));
    const key = `${tmp.x.toFixed(4)},${tmp.y.toFixed(4)},${tmp.z.toFixed(4)}`;
    if (key === cordKey && cord) {
      cord.visible = true;
      return;
    }
    cordKey = key;
    const end = tmp.clone();
    const sag = cordFrom.clone().lerp(end, 0.5);
    sag.y = Math.min(cordFrom.y, end.y) - 0.025;
    sag.x = Math.min(cordFrom.x, end.x) - 0.03;
    const curve = new THREE.CatmullRomCurve3([cordFrom, cordFrom.clone().add(new THREE.Vector3(-0.02, -0.012, 0.01)), sag, end]);
    const geo = new THREE.TubeGeometry(curve, 32, 0.0022, 6, false);
    if (!cord) {
      cord = new THREE.Mesh(geo, cordMat);
      cord.castShadow = true;
      cord.name = 'handset cord';
      body.add(cord);
    } else {
      cord.geometry.dispose();
      cord.geometry = geo;
    }
    cord.visible = true;
  };
  const terminal = new THREE.Object3D();
  terminal.position.set(0, 0.008, -0.108);
  body.add(terminal);
  const lineCord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.012, -0.1), new THREE.Vector3(0, 0.004, -0.13), new THREE.Vector3(0.01, 0.002, -0.16)]), 10, 0.0022, 6), mat('rubber'));
  body.add(lineCord);

  // ---- inside: the ringer, the network, the hook switch, the talking current ------------------------------------------
  const gongs = [-1, 1].map((sx) => {
    const gong = new THREE.Mesh(new THREE.SphereGeometry(0.028, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2.5), mat('telephone-gong'));
    gong.position.set(sx * 0.046, 0.006, 0.03);
    body.add(gong);
    return gong;
  });
  void gongs;
  const striker = new THREE.Group();
  striker.position.set(0, 0.012, 0.012);
  striker.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 0.036, 8), mat('steel')).translateY(0.018));
  striker.add(new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), mat('steel')).translateY(0.036));
  body.add(striker);
  const ringerCoils = [-0.012, 0.012].map((x) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.024, 14), mat('copper-coil'));
    c.position.set(x, 0.016, -0.012);
    body.add(c);
    return c;
  });
  void ringerCoils;
  const network = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.036), mat('enamel-grey'));
  network.position.set(0.035, 0.019, -0.06);
  network.name = 'network';
  body.add(network);
  const springs = [-1, 1].map((sx) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.012), mat('nickel'));
    s.position.set(sx * CAP_X, TOP_Y - 0.03, CRADLE_Z);
    body.add(s);
    return s;
  });
  void springs;
  stage.tagPart(network, 'telephone', () => ({ network: '425-type: the induction coil and condensers that join the line to the transmitter and receiver, and keep your own voice down in your ear (sidetone)' }), { name: 'The network', rule: 'The 500 set’s network joins the line to the transmitter and the receiver through an induction coil, and balances the circuit so that your own voice comes back to your ear only a little (sidetone).' });
  const run = new WireRun({
    points: [
      [0, 0.012, -0.1],
      [0.03, 0.022, -0.072],
      [0.03, 0.034, -0.06],
      [CAP_X, TOP_Y - 0.03, CRADLE_Z],
      [-0.03, 0.03, -0.05],
      [-BODY_W / 2, 0.022, -0.062],
    ],
    current: () => set.current ?? 0,
    iRef: o.iRef ?? 0.05,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.014,
  });
  body.add(run.object);

  // ---- clicks, cards ------------------------------------------------------------------------------------------------
  if (o.onHandset) {
    const click = () => o.onHandset?.();
    stage.interact(handset.object, { cursor: 'pointer', onClick: click });
    for (const p of plungers) stage.interact(p, { cursor: 'pointer', onClick: click });
  }
  stage.tagPart(g, 'telephone', () => (set.state ? set.state() : set.hook.state()));
  for (const p of plungers) stage.tagPart(p, 'hook-switch', () => set.hook.state());

  // ---- pose from the hook ----------------------------------------------------------------------------------------------
  const lifted = o.liftedAt === undefined || o.liftedAt === null ? null : new THREE.Vector3(...o.liftedAt);
  const away = cradlePose.position.clone().add(new THREE.Vector3(-0.05, 0.13, 0.08));
  const pose = () => {
    const k = set.hook.hook.at();
    for (const p of plungers) p.position.y = PLUNGER_DOWN + (PLUNGER_UP - PLUNGER_DOWN) * k;
    if (handset.object.parent === body) {
      const u = set.hook.receiver.at();
      const target = lifted ?? away;
      handset.object.position.lerpVectors(cradlePose.position, target, u);
      handset.object.position.y += Math.sin(Math.PI * u) * 0.02;
      handset.object.rotation.set(-0.5 * u, Math.PI, 0.7 * u);
      handset.object.visible = lifted !== null || u < 0.999;
    }
    if (set.ringer) striker.rotation.z = (set.ringer.clapper.at() - 0.5) * 0.5;
    drawCord();
    dialView?.update();
  };
  pose();

  return {
    partId: 'telephone',
    object: g,
    handset,
    dialView,
    cradlePose,
    terminal,
    cradle() {
      body.add(handset.object);
      handset.object.visible = true;
      cordKey = '';
      pose();
    },
    update: pose,
    step: (dt) => run.update(dt),
    setInside(on) {
      run.setInside(on);
      dialView?.setInside(on);
    },
    state: () => (set.state ? set.state() : set.hook.state()),
    dispose() {
      run.dispose();
      dialView?.dispose();
      handset.dispose();
      for (const x of owned) x.dispose();
      cord?.geometry.dispose();
    },
  };
}
