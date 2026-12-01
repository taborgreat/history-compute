/**
 * Baudot's keyboard on the bench: a walnut box with five wooden keys topped
 * with ivory, two to the left of a black dummy key and three to the right
 * (from the left: V IV · I II III), the send/receive switch on the dummy, and
 * the time-tapper at the back that beats the cadence. About 26 cm wide.
 * Keys pivot at the back; the front end goes down when pressed.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { mat } from '../../parts/materials';
import { block } from '../../parts/wire/view';
import { KEY_NAMES } from './common';
import type { BaudotKeyboard } from './keyboard';

/** x of each key (index 0 = key I), from the left: V IV · I II III. */
const KEY_X = [0.004, 0.034, 0.064, -0.064, -0.094];
const KEY_LEN = 0.115;
const BASE_H = 0.032;
const PIVOT_Z = -0.05;
const TILT = 0.085;

export interface KeyboardView {
  readonly object: THREE.Group;
  /** The five keys (index 0 = key I), for pointer handlers. */
  readonly keys: THREE.Object3D[];
  /** A point above the keys, for labels and hands. */
  readonly top: THREE.Object3D;
  update(): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildKeyboardView(stage: Stage, kb: BaudotKeyboard, o: { name: string; color: string; labels?: string[] }): KeyboardView {
  const g = new THREE.Group();
  g.name = o.name;
  const base = block(0.26, BASE_H, 0.17, 'walnut');
  g.add(base);
  const rest = block(0.26, 0.012, 0.04, 'mahogany');
  rest.position.set(0, BASE_H, 0.065);
  g.add(rest);
  // the contact plates under the keys' ends: at rest the back (negative) plate, pressed the front (positive)
  const plates = new THREE.Group();
  for (const [z, m] of [
    [PIVOT_Z - 0.012, 'brass-dark'],
    [PIVOT_Z - 0.026, 'brass'],
  ] as const) {
    const p = block(0.2, 0.012, 0.006, m);
    p.position.set(-0.015, BASE_H, z);
    plates.add(p);
  }
  g.add(plates);

  const keys: THREE.Object3D[] = [];
  const pivots: THREE.Group[] = [];
  const lamps: THREE.MeshStandardMaterial[] = [];
  KEY_X.forEach((x, u) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, BASE_H + 0.008, PIVOT_Z);
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, KEY_LEN), mat('wood'));
    key.position.set(0, 0, KEY_LEN / 2);
    key.castShadow = true;
    const ivory = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.003, KEY_LEN * 0.62), mat('bone'));
    ivory.position.set(0, 0.0085, KEY_LEN * 0.66);
    key.add(ivory);
    // in the Inside lens a key glows while it is down (sending a positive current)
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(o.color), emissiveIntensity: 0, roughness: 0.4 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.012), lampMat);
    lamp.position.set(0, 0.009, 0.008);
    key.add(lamp);
    lamps.push(lampMat);
    key.name = `${o.name} key ${KEY_NAMES[u]}`;
    pivot.add(key);
    g.add(pivot);
    keys.push(key);
    pivots.push(pivot);
  });
  // the dummy key with the send/receive switch
  const dummy = block(0.03, 0.016, KEY_LEN, 'enamel-black');
  dummy.position.set(-0.03, BASE_H, PIVOT_Z + KEY_LEN / 2);
  g.add(dummy);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 12), mat('bone'));
  knob.position.set(-0.03, BASE_H + 0.02, PIVOT_Z + 0.075);
  g.add(knob);

  // the time-tapper: a magnet and a hammer that strikes once a turn
  const tapper = new THREE.Group();
  tapper.position.set(0.1, BASE_H, -0.06);
  const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.026, 14), mat('copper-coil'));
  coil.position.y = 0.013;
  const anvil = new THREE.Mesh(new THREE.TorusGeometry(0.008, 0.0025, 6, 14, Math.PI), mat('steel'));
  anvil.position.set(-0.022, 0.03, 0);
  const hammerArm = new THREE.Group();
  hammerArm.position.set(0.004, 0.032, 0);
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.004, 0.006), mat('iron'));
  hammer.position.x = -0.013;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), mat('brass'));
  head.position.x = -0.026;
  hammerArm.add(hammer, head);
  tapper.add(coil, anvil, hammerArm);
  tapper.name = `${o.name} time-tapper`;
  g.add(tapper);

  const top = new THREE.Object3D();
  top.position.set(-0.015, BASE_H + 0.04, 0.02);
  g.add(top);

  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels) {
    KEY_X.forEach((x, u) => {
      const at = new THREE.Object3D();
      at.position.set(x, BASE_H + 0.02, PIVOT_Z + KEY_LEN + 0.012);
      g.add(at);
      const l = stage.label(at, o.labels![u], { className: 'a4-keycap', offset: [0, 0, 0] });
      // set single properties: the label renderer owns position and transform
      l.el.style.fontSize = '9.5px';
      l.el.style.padding = '0 4px';
      labels.push(l);
    });
  }
  stage.tagPart(g, 'Baudot keyboard', () => kb.state());

  let inside = false;
  return {
    object: g,
    keys,
    top,
    update() {
      for (let u = 0; u < KEY_X.length; u++) {
        pivots[u].rotation.x = TILT * kb.travel[u].at();
        lamps[u].emissiveIntensity = inside && kb.isDown(u) ? 1.6 : 0;
      }
      const since = kb.lastBeat === null ? Infinity : kb.sim.now - kb.lastBeat;
      const k = since < 30_000 ? 1 - since / 30_000 : 0;
      hammerArm.rotation.z = -0.5 * k;
    },
    setInside(on) {
      inside = on;
    },
    dispose() {
      for (const l of lamps) l.dispose();
      for (const l of labels) l.dispose();
    },
  };
}
