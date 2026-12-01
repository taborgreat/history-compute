/**
 * The Strowger switch's look, opened up (as a switch stood on its shelf with
 * its dust cover off): the frame; at the top the vertical, rotary and release
 * magnets with their armatures; the shaft with its ring teeth (vertical
 * ratchet) and upright teeth (rotary ratchet) and the double dog; the
 * off-normal springs; and below, the bank: ten levels, each a half-circle of
 * ten contacts, with the wipers on the shaft. The shaft rises a level for
 * every stroke of the vertical magnet and turns a contact for every stroke of
 * the rotary magnet, read every frame from the shared ratchets' wheels, so
 * each pulse is visible.
 *
 * Inside: the field round each magnet as its current rises, labels on every
 * part, and the contact under the wipers lit. About 26 cm tall at scale 1;
 * faces +z.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, defineMaterial, mat } from '../materials';
import { FieldLines } from '../relay/view';
import { block } from '../wire/view';
import type { StrowgerSwitch } from './model';

defineMaterial('selector-frame', { color: 0x2f3236, metalness: 0.55, roughness: 0.5 });
defineMaterial('selector-bank', { color: 0x8c5a2b, metalness: 0.2, roughness: 0.7 });

export interface SelectorViewOptions {
  /** Object name (for the version glow, the tour). */
  name?: string;
  scale?: number;
  /** A colour for a bank contact (your friend's line, a busy line), or null for plain brass. */
  mark?: (level: number, contact: number) => THREE.ColorRepresentation | null;
  /** The switch's name, shown before its live state over it ('connector 3 · level 4, contact 7'). */
  title?: string;
  /** Show the inside labels (default true). */
  labels?: boolean;
  /** Show the live "level · contact" readout above the switch (default true). */
  readout?: boolean;
  /** Raise the readout this much higher than usual, m (to stagger the readouts of switches side by side). */
  readoutLift?: number;
}

export interface SelectorView extends PartView {
  /** World position of a bank contact (for wiring a line to it). */
  bankPosition(level: number, contact: number, target?: THREE.Vector3): THREE.Vector3;
  /** Where the switch's wiring leaves the frame (top back), in its own space. */
  readonly terminal: THREE.Object3D;
  step(dt: number): void;
}

/** Degrees the wipers turn per rotary step, and where they stand at normal. */
const STEP_DEG = 14;
const NORMAL_DEG = -42;

export function buildSelectorView(stage: Stage, sw: StrowgerSwitch, o: SelectorViewOptions = {}): SelectorView {
  const g = new THREE.Group();
  g.name = o.name ?? 'selector';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const pitch = sw.levelPitch;
  const bankR = 0.05;
  const bankY0 = 0.035; // level 1
  const topY = 0.26;
  const shaftX = 0;
  const shaftZ = 0.0;
  const angleOf = (p: number) => THREE.MathUtils.degToRad(NORMAL_DEG + p * STEP_DEG);

  // the frame: a foot, an upright plate behind the shaft, and the top casting carrying the magnets
  const foot = block(0.14, 0.012, 0.13, 'selector-frame');
  body.add(foot);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.11, topY - 0.012, 0.005), mat('selector-frame'));
  plate.position.set(0, (topY + 0.012) / 2, -0.06);
  plate.castShadow = true;
  body.add(plate);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.075), mat('selector-frame'));
  top.position.set(0, topY - 0.005, -0.025);
  top.castShadow = true;
  body.add(top);
  const mid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.007, 0.06), mat('selector-frame'));
  mid.position.set(0, 0.155, -0.03);
  body.add(mid);

  // the bank: ten levels of ten contacts on half-circle insulating strips
  const levels = sw.levels;
  const contacts = sw.contacts;
  const bank = new THREE.Group();
  bank.name = 'bank';
  body.add(bank);
  for (let l = 1; l <= levels; l++) {
    const y = bankY0 + (l - 1) * pitch;
    // CylinderGeometry measures theta from +z toward +x; the bank's angles run from +x toward +z
    const strip = new THREE.Mesh(new THREE.CylinderGeometry(bankR + 0.012, bankR + 0.012, pitch * 0.45, 28, 1, true, Math.PI / 2 - angleOf(contacts + 0.5), THREE.MathUtils.degToRad(STEP_DEG * contacts)), mat('selector-bank'));
    strip.position.set(shaftX, y - pitch * 0.25, shaftZ);
    bank.add(strip);
  }
  const contactGeo = new THREE.BoxGeometry(0.006, pitch * 0.28, 0.0026);
  const contactMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.85, roughness: 0.3 });
  const tabs = new THREE.InstancedMesh(contactGeo, contactMat, levels * contacts);
  tabs.castShadow = false;
  const base = new THREE.Color(0xc9a24a);
  const tmp = new THREE.Object3D();
  const idx = (l: number, c: number) => (l - 1) * contacts + (c - 1);
  for (let l = 1; l <= levels; l++)
    for (let c = 1; c <= contacts; c++) {
      const a = angleOf(c);
      tmp.position.set(shaftX + Math.cos(a) * bankR, bankY0 + (l - 1) * pitch, shaftZ + Math.sin(a) * bankR);
      tmp.rotation.set(0, -a + Math.PI / 2, 0);
      tmp.updateMatrix();
      tabs.setMatrixAt(idx(l, c), tmp.matrix);
      const m = o.mark?.(l, c);
      tabs.setColorAt(idx(l, c), m !== null && m !== undefined ? new THREE.Color(m) : base);
    }
  tabs.instanceMatrix.needsUpdate = true;
  if (tabs.instanceColor) tabs.instanceColor.needsUpdate = true;
  bank.add(tabs);
  // the glow on the contact under the wipers
  const touchMat = new THREE.MeshBasicMaterial({ color: FLOW.mark, toneMapped: false });
  const touch = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), touchMat);
  touch.visible = false;
  bank.add(touch);
  stage.tagPart(bank, 'selector', () => sw.state(), undefined);

  // the shaft, which rises and turns; the wipers on it at the bank, the ratchet teeth above
  const shaft = new THREE.Group();
  shaft.name = 'shaft';
  shaft.position.set(shaftX, 0, shaftZ);
  body.add(shaft);
  const rodLen = 0.2;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, rodLen, 12), mat('steel'));
  rod.position.y = bankY0 - pitch + rodLen / 2 - 0.006;
  rod.castShadow = true;
  shaft.add(rod);
  // the wipers: a pair of springy blades reaching to the bank, at the shaft's wiper height (one pitch below level 1 at normal)
  const wipers = new THREE.Group();
  wipers.position.y = bankY0 - pitch;
  shaft.add(wipers);
  for (const dy of [-0.0011, 0.0011]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(bankR - 0.004, 0.0007, 0.004), mat('nickel'));
    blade.position.set((bankR - 0.004) / 2 + 0.002, dy, 0);
    wipers.add(blade);
  }
  const wiperHub = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 14), mat('bakelite'));
  wipers.add(wiperHub);
  // the vertical ratchet: ten ring teeth; the rotary ratchet: upright teeth (on a collar above them)
  const teethY = 0.12;
  for (let k = 0; k < levels; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0046, 0.0011, 5, 16), mat('steel'));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = teethY + k * 0.0042;
    shaft.add(ring);
  }
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.03, 20), mat('brass-dark'));
  collar.position.y = teethY + 0.06;
  shaft.add(collar);
  for (let k = 0; k < 16; k++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.0018, 0.028, 0.0026), mat('steel'));
    const a = (k / 16) * Math.PI * 2;
    t.position.set(Math.cos(a) * 0.008, teethY + 0.06, Math.sin(a) * 0.008);
    t.rotation.y = -a;
    shaft.add(t);
  }
  // the restoring spring at the top of the shaft
  const spring = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0009, 5, 24, Math.PI * 1.7), mat('steel'));
  spring.rotation.x = Math.PI / 2;
  spring.position.y = 0.212;
  shaft.add(spring);

  // magnets: a coil pair standing on the frame with an armature bar in front; each drives a pawl
  type MagView = { coil: THREE.Group; arm: THREE.Group; field: FieldLines; restArm: number; label: string };
  const magnet = (label: string, x: number, y: number, z: number, axis: 'x' | 'z', armDir: 1 | -1): MagView => {
    const coil = new THREE.Group();
    coil.position.set(x, y, z);
    for (const off of [-0.009, 0.009]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.034, 16), mat('copper-coil'));
      if (axis === 'z') c.rotation.x = Math.PI / 2;
      else c.rotation.z = Math.PI / 2;
      if (axis === 'z') c.position.x = off;
      else c.position.z = off;
      c.castShadow = true;
      coil.add(c);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 10), mat('iron'));
      if (axis === 'z') {
        core.rotation.x = Math.PI / 2;
        core.position.set(off, 0, 0.019);
      } else {
        core.rotation.z = Math.PI / 2;
        core.position.set(0.019 * armDir, 0, off);
      }
      coil.add(core);
    }
    body.add(coil);
    const arm = new THREE.Group();
    if (axis === 'z') arm.position.set(x, y - 0.012, z + 0.024);
    else arm.position.set(x + 0.024 * armDir, y - 0.012, z);
    const bar = new THREE.Mesh(axis === 'z' ? new THREE.BoxGeometry(0.03, 0.028, 0.003) : new THREE.BoxGeometry(0.003, 0.028, 0.03), mat('iron'));
    bar.position.y = 0.014;
    bar.castShadow = true;
    arm.add(bar);
    // the pawl, reaching toward the shaft
    const pawl = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.022), mat('steel'));
    if (axis === 'z') pawl.position.set(0, 0.001, -0.011);
    else {
      pawl.rotation.y = Math.PI / 2;
      pawl.position.set(-0.011 * armDir, 0.001, 0);
    }
    arm.add(pawl);
    body.add(arm);
    const field = new FieldLines(0.034, 0.0085, axis, 2);
    field.object.position.set(x, y, z);
    body.add(field.object);
    stage.tagPart(coil, 'selector', () => ({ magnet: label, ...sw.state() }));
    return { coil, arm, field, restArm: 0, label };
  };
  const vMag = magnet('vertical magnet', 0.03, 0.2, 0.012, 'z', 1);
  const rMag = magnet('rotary magnet', -0.036, 0.2, -0.012, 'x', 1);
  const zMag = magnet('release magnet', 0.032, 0.236, -0.03, 'x', -1);

  // the double dog, resting against the shaft's teeth (knocked out by the release magnet)
  const dog = new THREE.Group();
  dog.position.set(0.0125, teethY + 0.03, -0.004);
  const dogBar = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.004), mat('steel'));
  dog.add(dogBar);
  body.add(dog);

  // the off-normal springs: a pile of three blades beside the shaft; the shaft's lug bends the moving one
  const onSprings = new THREE.Group();
  onSprings.position.set(-0.022, 0.06, -0.035);
  const blades: THREE.Mesh[] = [];
  for (let k = 0; k < 3; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.0015, 0.04, 0.006), mat('nickel'));
    b.position.set(k * 0.004, 0.02, 0);
    onSprings.add(b);
    blades.push(b);
  }
  const pile = block(0.016, 0.008, 0.012, 'bakelite');
  pile.position.set(0.004, -0.004, 0);
  onSprings.add(pile);
  body.add(onSprings);

  // labels
  const labels: ReturnType<Stage['label']>[] = [];
  const anchor = (x: number, y: number, z: number) => {
    const a = new THREE.Object3D();
    a.position.set(x, y, z);
    body.add(a);
    return a;
  };
  if (o.labels !== false) {
    labels.push(stage.label(anchor(0.06, 0.205, 0.03), 'vertical magnet', { inside: true, className: 'b3-tag' }));
    labels.push(stage.label(anchor(-0.075, 0.205, -0.012), 'rotary magnet', { inside: true, className: 'b3-tag' }));
    labels.push(stage.label(anchor(0.07, 0.25, -0.03), 'release magnet', { inside: true, className: 'b3-tag' }));
    labels.push(stage.label(anchor(-0.05, 0.075, -0.035), 'off-normal springs', { inside: true, className: 'b3-tag' }));
    labels.push(stage.label(anchor(0.075, bankY0 + pitch * 4, 0.02), `the bank: ${levels} levels × ${contacts} contacts`, { inside: true, className: 'b3-tag' }));
    labels.push(stage.label(anchor(0.022, teethY + 0.06, 0.012), 'shaft: ring teeth (up), upright teeth (round)', { inside: true, className: 'b3-tag' }));
  }
  const terminal = anchor(0, topY + 0.004, -0.055);
  const readoutAnchor = anchor(0, topY + 0.025 + (o.readoutLift ?? 0), 0);
  const readout = o.readout !== false ? stage.label(readoutAnchor, '', { className: 'b3-readout' }) : null;
  if (readout) labels.push(readout);
  stage.tagPart(g, 'selector', () => sw.state());

  let inside = false;
  let lastKey = '';
  const touchPos = new THREE.Vector3();
  return {
    partId: 'selector',
    object: g,
    terminal,
    bankPosition(level, contact, target = new THREE.Vector3()) {
      const a = angleOf(contact);
      target.set(shaftX + Math.cos(a) * (bankR + 0.012), bankY0 + (level - 1) * pitch, shaftZ + Math.sin(a) * (bankR + 0.012));
      return body.localToWorld(target);
    },
    update() {
      const lv = sw.vertical.ratchet.wheel.at();
      const ps = sw.rotary.ratchet.wheel.at();
      shaft.position.y = lv * pitch;
      shaft.rotation.y = -angleOf(ps);
      const va = sw.vertical.magnet.armature.at();
      const ra = sw.rotary.magnet.armature.at();
      const za = sw.release.magnet.armature.at();
      vMag.arm.rotation.x = -0.22 * va;
      rMag.arm.rotation.z = 0.22 * ra;
      zMag.arm.rotation.z = -0.22 * za;
      dog.rotation.z = 0.35 * za;
      vMag.field.set(sw.vertical.magnet.strength());
      rMag.field.set(sw.rotary.magnet.strength());
      zMag.field.set(sw.release.magnet.strength());
      // the off-normal springs: the moving blade bends over to the next
      blades[1].rotation.z = sw.verticalOffNormal.operated ? -0.12 : 0;
      const w = sw.wipers();
      touch.visible = !!w;
      if (w) {
        const a = angleOf(w.contact);
        touchPos.set(shaftX + Math.cos(a) * bankR, bankY0 + (w.level - 1) * pitch, shaftZ + Math.sin(a) * bankR);
        touch.position.copy(touchPos);
      }
      const key = `${sw.level}|${sw.position}|${sw.restoring}`;
      if (readout && key !== lastKey) {
        lastKey = key;
        const st = sw.restoring ? 'going home' : sw.level === 0 ? 'at normal' : `level ${sw.level} · ${sw.position === 0 ? 'wipers out' : sw.position > sw.contacts ? '11th step' : `contact ${sw.position}`}`;
        readout.set(o.title ? `${o.title}: ${st}` : st);
      }
    },
    step() {},
    setInside(on) {
      inside = on;
      vMag.field.setInside(on);
      rMag.field.setInside(on);
      zMag.field.setInside(on);
      void inside;
    },
    state: () => sw.state(),
    dispose() {
      contactMat.dispose();
      touchMat.dispose();
      vMag.field.dispose();
      rMag.field.dispose();
      zMag.field.dispose();
      for (const l of labels) l.dispose();
    },
  };
}
