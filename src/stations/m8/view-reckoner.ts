/**
 * Leibniz's stepped reckoner on the bench, at full size (about 67 × 27 × 17
 * cm). The fixed part holds sixteen result wheels under a row of windows, with
 * a pentagonal disc between each pair that stands up through the lid when a
 * carry is left for the hand. In front, the movable carriage carries the eight
 * setting dials, each over its stepped drum; a small crank at the left end
 * shifts it a place at a time. At the right, the multiplier dial with its pin
 * and stop, and the main crank.
 *
 * Inside: the stepped drums turning, each counting gear sitting where its
 * dial puts it along the drum and met by that many teeth; the result drums;
 * the carries passing (parts/gear).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { SteppedDrum } from '../../parts/gear/model';
import { buildWheelsView, spurGear, steppedDrum, type WheelsView } from '../../parts/gear/view';
import { defineMaterial, mat } from '../../parts/materials';
import { RESULT_PLACES, SETTING_PLACES, type Reckoner } from './reckoner';

defineMaterial('reckoner-brass', { color: 0xb88f3e, metalness: 0.82, roughness: 0.42 });
defineMaterial('reckoner-oak', { color: 0x6b4a2a, metalness: 0, roughness: 0.7 });

export const R_SIZE = { x: 0.67, y: 0.12, z: 0.27 };
const PITCH = 0.034;
const RES_Z = -0.085;
const RES_R = 0.011;
const RES_LEN = 0.02;
const CAR_Z = 0.015;
const CAR_D = 0.1;
const CAR_H = 0.03;
const DRUM_R = 0.0085;
const DRUM_LEN = 0.06;
const MUL = { x: 0.282, z: 0.102, r: 0.03 };
const TAU = Math.PI * 2;

/** x of result wheel i (units at the right). */
const xr = (i: number) => ((RESULT_PLACES - 1) / 2 - i) * PITCH;

export interface ReckonerView {
  readonly group: THREE.Group;
  /** Where the main crank's handle is (world), for the operator. */
  crankAt(): THREE.Vector3;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildReckonerView(stage: Stage, r: Reckoner, o: { live: boolean }): ReckonerView {
  const g = new THREE.Group();
  g.name = 'reckoner';
  const { x: LX, y: HY, z: DZ } = R_SIZE;
  const sim = r.sim;

  const box = (w: number, h: number, d: number, m: string, x: number, y: number, z: number, casing = true, parent: THREE.Object3D = g) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    b.userData.casing = casing;
    parent.add(b);
    return b;
  };

  // ---- the fixed part ---------------------------------------------------------------------
  box(LX + 0.04, 0.012, DZ + 0.04, 'reckoner-oak', 0, 0.006, 0, false); // the oak board
  box(LX, HY - 0.016, DZ, 'reckoner-brass', 0, 0.012 + (HY - 0.016) / 2, 0); // the body
  box(LX, 0.004, DZ, 'reckoner-brass', 0, HY - 0.002, 0); // the lid

  // result windows: one canvas strip, digits sliding as the drums turn
  const winW = RESULT_PLACES * PITCH + 0.01;
  const winD = 0.018;
  const win = stage.surface({ width: winW, height: winD, pxPerMetre: 4500, name: 'reckoner windows' });
  win.mesh.rotation.x = -Math.PI / 2;
  win.mesh.position.set(0, HY + 0.0003, RES_Z);
  win.mesh.userData.casing = true;
  g.add(win.mesh);
  let lastWin = '';
  const drawWindows = () => {
    const sig = r.result.wheels.map((w) => w.pos.at().toFixed(3)).join(',');
    if (sig === lastWin) return;
    lastWin = sig;
    const { ctx, canvas } = win;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#b08a40';
    ctx.fillRect(0, 0, W, H);
    const ww = (0.022 / winW) * W;
    const wh = (0.012 / winD) * H;
    r.result.wheels.forEach((w, i) => {
      const cx = ((xr(i) + winW / 2) / winW) * W;
      const cy = H / 2;
      ctx.fillStyle = '#3a2b14';
      ctx.fillRect(cx - ww / 2 - 3, cy - wh / 2 - 3, ww + 6, wh + 6);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - ww / 2, cy - wh / 2, ww, wh);
      ctx.clip();
      ctx.fillStyle = '#efe6cf';
      ctx.fillRect(cx - ww / 2, cy - wh / 2, ww, wh);
      const pos = w.pos.at();
      const frac = ((pos % 10) + 10) % 10;
      const d0 = Math.floor(frac);
      const u = frac - d0;
      ctx.fillStyle = '#1d1a16';
      ctx.font = `600 ${Math.round(wh * 0.82)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d0), cx - u * ww * 1.1, cy + wh * 0.04);
      ctx.fillText(String((d0 + 1) % 10), cx + (1 - u) * ww * 1.1, cy + wh * 0.04);
      ctx.restore();
    });
    win.update();
  };

  // the result wheels and their pentagons
  const wheels: WheelsView = buildWheelsView(stage, r.result, {
    name: 'result-wheels',
    pitch: PITCH,
    radius: RES_R,
    length: RES_LEN,
    title: 'result wheels',
    pentagonY: 0.0075, // at rest just under the lid; raised, an edge stands above it
    pentagonZ: -RES_LEN / 2 - 0.008,
    pentagonRise: 0.009,
  });
  wheels.object.position.set(0, HY - 0.004 - RES_R - 0.002, RES_Z);
  g.add(wheels.object);

  // ---- the carriage -------------------------------------------------------------------------
  const carriage = new THREE.Group();
  carriage.name = 'carriage';
  g.add(carriage);
  const carX = (xr(0) + xr(SETTING_PLACES - 1)) / 2;
  const carL = SETTING_PLACES * PITCH + 0.016;
  box(carL, CAR_H, CAR_D, 'reckoner-brass', carX, HY + CAR_H / 2, CAR_Z, true, carriage);
  // the setting windows on the carriage
  const setW = carL - 0.01;
  const setWin = stage.surface({ width: setW, height: 0.016, pxPerMetre: 4500, name: 'setting windows' });
  setWin.mesh.rotation.x = -Math.PI / 2;
  setWin.mesh.position.set(carX, HY + CAR_H + 0.0003, CAR_Z - 0.03);
  setWin.mesh.userData.casing = true;
  carriage.add(setWin.mesh);
  let lastSet = '';
  const drawSetting = () => {
    const sig = r.drums.map((d) => d.setting).join('');
    if (sig === lastSet) return;
    lastSet = sig;
    const { ctx, canvas } = setWin;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#b08a40';
    ctx.fillRect(0, 0, W, H);
    r.drums.forEach((d, j) => {
      const cx = ((xr(j) - carX + setW / 2) / setW) * W;
      const ww = (0.02 / setW) * W;
      ctx.fillStyle = '#3a2b14';
      ctx.fillRect(cx - ww / 2 - 3, H * 0.12 - 3, ww + 6, H * 0.76 + 6);
      ctx.fillStyle = '#efe6cf';
      ctx.fillRect(cx - ww / 2, H * 0.12, ww, H * 0.76);
      ctx.fillStyle = '#1d1a16';
      ctx.font = `600 ${Math.round(H * 0.62)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(d.setting), cx, H * 0.52);
    });
    setWin.update();
  };
  // knobs, the drums and their counting gears
  const knobs: THREE.Group[] = [];
  const drums: THREE.Group[] = [];
  const gears: THREE.Group[] = [];
  for (let j = 0; j < SETTING_PLACES; j++) {
    const k = new THREE.Group();
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0095, 0.012, 20), mat('reckoner-brass'));
    knob.castShadow = true;
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.0016, 0.0016, 0.007), mat('iron-dark'));
    pointer.position.set(0, 0.0065, -0.004);
    k.add(knob, pointer);
    k.position.set(xr(j), HY + CAR_H + 0.006, CAR_Z + 0.022);
    carriage.add(k);
    knobs.push(k);
    if (o.live)
      stage.interact(k, {
        onClick: (e) => r.setDial(j, (r.drums[j].setting + (e.native.shiftKey ? 9 : 1)) % 10),
      });
    const d = steppedDrum({ radius: DRUM_R, length: DRUM_LEN });
    d.position.set(xr(j) - 0.004, HY + CAR_H / 2 - 0.002, CAR_Z);
    carriage.add(d);
    drums.push(d);
    const gear = spurGear({ radius: 0.0062, teeth: 10, thick: 0.003 });
    gear.position.set(xr(j) + 0.0105, HY + CAR_H / 2 - 0.002, CAR_Z);
    carriage.add(gear);
    gears.push(gear);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.0025, DRUM_LEN + 0.01), mat('gear-steel'));
    shaft.position.set(xr(j) + 0.0105, HY + CAR_H / 2 - 0.002, CAR_Z);
    carriage.add(shaft);
  }

  // ---- the multiplier dial: ten holes, a pin, a stop ------------------------------------------------
  const mulBase = new THREE.Mesh(new THREE.CylinderGeometry(MUL.r + 0.006, MUL.r + 0.006, 0.004, 40), mat('reckoner-brass'));
  mulBase.position.set(MUL.x, HY + 0.002, MUL.z);
  g.add(mulBase);
  const ring = new THREE.Group();
  ring.position.set(MUL.x, HY + 0.005, MUL.z);
  const ringTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    x.fillStyle = '#1e1b18';
    x.beginPath();
    x.arc(128, 128, 128, 0, TAU);
    x.fill();
    x.fillStyle = '#c9a050';
    x.beginPath();
    x.arc(128, 128, 70, 0, TAU);
    x.fill();
    x.fillStyle = '#e9dcc0';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = '700 24px Georgia, serif';
    for (let d = 0; d < 10; d++) {
      const a = Math.PI / 2 + (d * TAU) / 10;
      x.fillText(String(d), 128 + Math.cos(a) * 112, 128 - Math.sin(a) * 112);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(MUL.r, 40), new THREE.MeshStandardMaterial({ map: ringTex, metalness: 0.3, roughness: 0.5 }));
  disc.rotation.x = -Math.PI / 2;
  ring.add(disc);
  const holes: THREE.Mesh[] = [];
  for (let d = 0; d < 10; d++) {
    const a = Math.PI / 2 + (d * TAU) / 10;
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.0015, 10), mat('iron-dark'));
    h.position.set(Math.cos(a) * MUL.r * 0.66, 0.0006, -Math.sin(a) * MUL.r * 0.66);
    ring.add(h);
    holes.push(h);
    if (o.live) stage.interact(h, { onClick: () => r.setPin(d) });
  }
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.012, 8), mat('steel'));
  pin.castShadow = true;
  ring.add(pin);
  g.add(ring);
  const stopPost = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.012, 0.003), mat('iron-dark'));
  // the stop sits where hole 0 is at rest: a pin set in hole d meets it after d turns
  stopPost.position.set(MUL.x + Math.cos(Math.PI / 2 - TAU / 40) * MUL.r * 0.66, HY + 0.01, MUL.z - Math.sin(Math.PI / 2 - TAU / 40) * MUL.r * 0.66);
  g.add(stopPost);

  // ---- the cranks ------------------------------------------------------------------------------
  const crank = new THREE.Group();
  crank.name = 'crank';
  crank.position.set(LX / 2 + 0.008, HY * 0.55, 0.06);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.07, 0.01), mat('steel'));
  arm.position.set(0.004, 0.035, 0);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.035, 12).rotateZ(Math.PI / 2), mat('reckoner-oak'));
  handle.position.set(0.022, 0.068, 0);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 16).rotateZ(Math.PI / 2), mat('steel'));
  crank.add(arm, handle, hub);
  arm.castShadow = handle.castShadow = true;
  g.add(crank);
  if (o.live) stage.interact(crank, { onClick: () => r.turn() });
  const shiftCrank = new THREE.Group();
  shiftCrank.name = 'shift-crank';
  shiftCrank.position.set(-LX / 2 - 0.008, HY * 0.6, 0.0);
  const sArm = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.035, 0.007), mat('steel'));
  sArm.position.set(-0.003, 0.0175, 0);
  const sHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.02, 10).rotateZ(Math.PI / 2), mat('reckoner-oak'));
  sHandle.position.set(-0.012, 0.034, 0);
  shiftCrank.add(sArm, sHandle);
  g.add(shiftCrank);
  if (o.live) stage.interact(shiftCrank, { onClick: (e) => r.shiftTo(r.carriage + (e.native.shiftKey ? -1 : 1)) });

  const labels: ReturnType<Stage['label']>[] = [];
  const anchor = (text: string, at: [number, number, number], inside: boolean) => {
    const a = new THREE.Object3D();
    a.position.set(...at);
    g.add(a);
    labels.push(stage.label(a, text, { inside, offset: [0, 0, 0], className: 'm8-tag' }));
  };
  anchor('stepped drums', [carX + 0.17, HY + 0.02, CAR_Z], true);
  anchor('multiplier dial', [MUL.x, HY + 0.03, MUL.z + 0.03], false);
  stage.tagPart(carriage, 'stepped-drum', () => r.state());
  stage.tagPart(crank, 'stepped-drum', () => r.state());

  return {
    group: g,
    crankAt() {
      return crank.localToWorld(new THREE.Vector3(0.02, 0.03, 0));
    },
    update(dt) {
      const now = sim.now;
      carriage.position.x = -r.carriageMotion.at(now) * PITCH;
      r.drums.forEach((d, j) => {
        const turns = d.angle.at(now);
        drums[j].rotation.z = turns * TAU;
        // the counting gear sits along the drum where its dial puts it, and turns a tooth for each tooth met
        const front = DRUM_LEN / 2;
        const depth = ((9.5 - d.setting) / 9) * DRUM_LEN;
        const target = front - Math.min(DRUM_LEN + 0.004, depth);
        gears[j].position.z += (CAR_Z + target - gears[j].position.z) * Math.min(1, dt * 10);
        const whole = Math.floor(turns + 1e-9);
        const frac = turns - whole;
        let met = 0;
        for (let k = 1; k <= d.setting; k++) if (SteppedDrum.toothAngle(k) < frac) met++;
        gears[j].rotation.z = -((whole * d.setting + met) * TAU) / 10;
        knobs[j].rotation.y = (-d.setting * TAU) / 10;
      });
      ring.rotation.y = (-r.ring.at(now) * TAU) / 10;
      if (r.pin !== null) {
        const a = Math.PI / 2 + (r.pin * TAU) / 10;
        pin.visible = true;
        pin.position.set(Math.cos(a) * MUL.r * 0.66, 0.006, -Math.sin(a) * MUL.r * 0.66);
      } else pin.visible = false;
      crank.rotation.x = -r.crank.at(now) * TAU;
      shiftCrank.rotation.x = -r.carriageMotion.at(now) * 2 * TAU;
      drawWindows();
      drawSetting();
      wheels.update();
      wheels.step(dt);
    },
    setInside(on) {
      wheels.setInside(on);
    },
    dispose() {
      wheels.dispose();
      ringTex.dispose();
      for (const l of labels) l.dispose();
    },
  };
}
