/**
 * The carrier on a journey map: a small model of whoever (or whatever) carries
 * the message, about 5 cm tall, moving along the route. People are real figures
 * (the same rig, very small), so a walker walks, a runner runs, and both sleep
 * at night; animals and vehicles are a handful of primitives each.
 */
import * as THREE from 'three';
import type { CarrierMode } from '../../contracts/view';
import { mat } from '../materials';
import type { Act } from './actions';
import type { Figure, FigureOptions } from './figure';
import { DIM } from './pose';
import type { Kit } from './rig';
import type { JourneyPhase } from './schedule';

export interface CarrierEnv {
  kit: Kit;
  /** A figure updated by the director but not placed on the stage (the carrier holds it). */
  figure(opts: FigureOptions): Figure;
}

export interface Carrier {
  readonly object: THREE.Group;
  update(phase: JourneyPhase, animT: number, animDt: number): void;
  dispose(): void;
}

/** People on the map are this scale (about 5 cm tall). */
const FIG = 0.17;
const TAU = Math.PI * 2;

export function buildCarrier(env: CarrierEnv, by: CarrierMode): Carrier {
  switch (by) {
    case 'foot':
      return walker(env, 'messenger', 0.222);
    case 'runner':
      return walker(env, 'runner', 0.62);
    case 'messenger-boy':
      return walker(env, 'messenger boy', 0.27);
    case 'donkey':
      return donkey(env);
    case 'horse':
      return rider(env, false);
    case 'relay-riders':
      return rider(env, true);
    case 'coach':
      return coach(env);
    case 'ship':
      return ship(env);
    case 'train':
      return train(env);
  }
}

/** What a person on the map does in each phase of the journey. */
function personAct(phase: JourneyPhase, moving: Act): Act {
  return phase === 'moving' ? moving : phase === 'resting' ? 'sleep' : phase === 'arrived' ? 'hand-over' : 'idle';
}

function walker(env: CarrierEnv, role: string, speed: number): Carrier {
  const object = new THREE.Group();
  const f = env.figure({ name: '', role, scale: FIG, label: false });
  f.setInPlaceSpeed(speed);
  object.add(f.object);
  return {
    object,
    update: (phase) => f.act(personAct(phase, 'walk')),
    dispose: () => f.dispose(),
  };
}

// --- four legs ------------------------------------------------------------------------------------

interface Quad {
  group: THREE.Group;
  /** Bobs and pitches with the gait; riders and loads go here. */
  body: THREE.Group;
  saddleY: number;
  update(gait: number, moving: boolean, gallop: boolean, t: number): void;
}

function quadruped(kit: Kit, o: { len: number; height: number; color: string; dark: string; ears: number; key: string }): Quad {
  const { len, height: h } = o;
  const coat = kit.color(o.color, { roughness: 0.85 });
  const dark = kit.color(o.dark, { roughness: 0.8 });
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const legLen = h * 0.6;
  const bodyR = h * 0.25;
  const bodyY = legLen + bodyR * 0.62;
  add(body, kit.geo(`${o.key}:body`, () => new THREE.CapsuleGeometry(bodyR, len * 0.52, 4, 10).rotateX(Math.PI / 2)), coat, 0, bodyY, 0);
  const legs: THREE.Group[] = [];
  for (const [x, z] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const leg = new THREE.Group();
    leg.position.set(x * bodyR * 0.5, legLen + bodyR * 0.1, z * len * 0.3);
    body.add(leg);
    add(leg, kit.geo(`${o.key}:leg`, () => new THREE.CylinderGeometry(h * 0.062, h * 0.045, legLen, 6).translate(0, -legLen / 2, 0)), coat);
    add(leg, kit.geo(`${o.key}:hoof`, () => new THREE.CylinderGeometry(h * 0.055, h * 0.06, h * 0.07, 6).translate(0, -legLen + h * 0.035, 0)), dark);
    legs.push(leg);
  }
  const neck = new THREE.Group();
  const neckBase = 0.62;
  neck.position.set(0, bodyY + bodyR * 0.35, len * 0.36);
  neck.rotation.x = neckBase;
  body.add(neck);
  add(neck, kit.geo(`${o.key}:neck`, () => new THREE.CapsuleGeometry(bodyR * 0.52, h * 0.32, 3, 8).translate(0, h * 0.24, 0)), coat);
  const head = new THREE.Group();
  head.position.set(0, h * 0.46, 0);
  head.rotation.x = 1.6;
  neck.add(head);
  add(head, kit.geo(`${o.key}:head`, () => new THREE.CapsuleGeometry(bodyR * 0.42, h * 0.26, 3, 8).translate(0, h * 0.17, 0)), coat);
  for (const x of [-1, 1]) {
    const ear = add(head, kit.geo(`${o.key}:ear`, () => new THREE.ConeGeometry(h * 0.035, h * o.ears, 5).translate(0, h * o.ears * 0.5, 0)), coat, x * bodyR * 0.22, -h * 0.02, -bodyR * 0.3);
    ear.rotation.set(-1.75, 0, x * 0.25);
  }
  const tail = new THREE.Group();
  tail.position.set(0, bodyY + bodyR * 0.4, -len * 0.42);
  tail.rotation.x = -2.6;
  body.add(tail);
  add(tail, kit.geo(`${o.key}:tail`, () => new THREE.CylinderGeometry(h * 0.02, h * 0.045, h * 0.42, 5).translate(0, h * 0.21, 0)), dark);

  const walkOff = [0.25, 0.75, 0, 0.5]; // front-left, front-right, hind-left, hind-right
  const gallopOff = [0.45, 0.55, 0, 0.1];
  return {
    group,
    body,
    saddleY: bodyY + bodyR * 0.95,
    update(gait, moving, gallop, t) {
      if (moving) {
        const off = gallop ? gallopOff : walkOff;
        const amp = gallop ? 0.75 : 0.4;
        for (let i = 0; i < 4; i++) legs[i].rotation.x = amp * Math.sin(TAU * (gait + off[i]));
        body.position.y = gallop ? h * 0.08 * Math.max(0, Math.sin(TAU * gait)) : h * 0.025 * Math.abs(Math.sin(TAU * 2 * gait));
        body.rotation.x = gallop ? 0.09 * Math.sin(TAU * gait + 1) : 0;
        neck.rotation.x = neckBase + (gallop ? 0.12 * Math.sin(TAU * gait) : 0.06 * Math.sin(TAU * 2 * gait));
        tail.rotation.z = 0.1 * Math.sin(TAU * gait);
      } else {
        for (const l of legs) l.rotation.x = 0;
        body.position.y = 0;
        body.rotation.x = 0;
        neck.rotation.x = neckBase + 0.05 * Math.sin(t * 0.9);
        tail.rotation.z = 0.25 * Math.sin(t * 1.4);
      }
    },
  };
}

function rider(env: CarrierEnv, relay: boolean): Carrier {
  const object = new THREE.Group();
  const horse = quadruped(env.kit, { len: 0.058, height: 0.045, color: relay ? '#4a3221' : '#7a5232', dark: '#211810', ears: 0.11, key: 'horse' });
  object.add(horse.group);
  const f = env.figure({ name: '', role: relay ? 'courier' : 'rider', scale: FIG, label: false });
  f.object.position.set(0, horse.saddleY - DIM.seatY * FIG, -0.004);
  f.setInPlaceSpeed(relay ? 0.62 : 0.222);
  f.act('ride');
  horse.body.add(f.object);
  let gait = 0;
  return {
    object,
    update(phase, t, dt) {
      const moving = phase === 'moving';
      if (moving) gait += dt * (relay ? 2.1 : 1.1);
      horse.update(gait, moving, relay, t);
    },
    dispose: () => f.dispose(),
  };
}

function donkey(env: CarrierEnv): Carrier {
  const k = env.kit;
  const object = new THREE.Group();
  const d = quadruped(k, { len: 0.044, height: 0.034, color: '#8a7d6e', dark: '#3f362f', ears: 0.26, key: 'donkey' });
  object.add(d.group);
  // panniers
  for (const x of [-1, 1]) add(d.body, k.geo('pannier', () => new THREE.BoxGeometry(0.009, 0.012, 0.018)), k.color('#9c7a4a', { roughness: 0.95 }), x * 0.012, 0.026, -0.002);
  add(d.body, k.geo('pack', () => new THREE.BoxGeometry(0.02, 0.006, 0.016)), k.color('#b49a6c', { roughness: 0.95 }), 0, 0.0335, -0.002);
  // the driver walks ahead, leading it
  const f = env.figure({ name: '', role: 'driver', scale: FIG, label: false });
  f.object.position.set(-0.012, 0, 0.042);
  object.add(f.object);
  let gait = 0;
  return {
    object,
    update(phase, t, dt) {
      const moving = phase === 'moving';
      if (moving) gait += dt * 1.25;
      d.update(gait, moving, false, t);
      f.act(personAct(phase, 'walk'));
    },
    dispose: () => f.dispose(),
  };
}

function coach(env: CarrierEnv): Carrier {
  const k = env.kit;
  const object = new THREE.Group();
  const horse = quadruped(k, { len: 0.05, height: 0.039, color: '#5e3f27', dark: '#1d150e', ears: 0.11, key: 'coachHorse' });
  horse.group.position.z = 0.045;
  object.add(horse.group);
  const maroon = k.color('#5d1c1a', { roughness: 0.5 });
  const black = k.color('#18161a', { roughness: 0.45 });
  const red = k.color('#a3301f', { roughness: 0.55 });
  const box = new THREE.Group();
  box.position.z = -0.012;
  object.add(box);
  add(box, k.geo('coachBody', () => new THREE.BoxGeometry(0.026, 0.022, 0.038)), maroon, 0, 0.026, 0);
  add(box, k.geo('coachBoot', () => new THREE.BoxGeometry(0.0262, 0.007, 0.0384)), black, 0, 0.0175, 0);
  add(box, k.geo('coachWindows', () => new THREE.BoxGeometry(0.0264, 0.0075, 0.026)), k.color('#2b3338', { roughness: 0.2, metalness: 0.3 }), 0, 0.031, -0.002);
  add(box, k.geo('coachRoof', () => new THREE.BoxGeometry(0.028, 0.0025, 0.041)), black, 0, 0.0382, 0);
  add(box, k.geo('coachLuggage', () => new THREE.BoxGeometry(0.018, 0.005, 0.016)), k.color('#6b5236', { roughness: 0.9 }), 0, 0.042, -0.008);
  const wheels: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ])
    wheels.push(add(box, k.geo('coachWheel', () => new THREE.CylinderGeometry(0.0095, 0.0095, 0.0022, 14).rotateZ(Math.PI / 2)), red, x * 0.0148, 0.0095, z * 0.0135));
  for (const x of [-1, 1]) {
    const shaft = add(object, k.geo('shaft', () => new THREE.CylinderGeometry(0.0008, 0.0008, 0.036, 5).rotateX(Math.PI / 2)), mat('wood'), x * 0.0085, 0.019, 0.025);
    shaft.rotation.x = -0.12;
  }
  let gait = 0;
  return {
    object,
    update(phase, t, dt) {
      const moving = phase === 'moving';
      if (moving) {
        gait += dt * 1.6;
        for (const w of wheels) w.rotation.x += dt * 6;
      }
      horse.update(gait, moving, false, t);
    },
    dispose() {},
  };
}

function ship(env: CarrierEnv): Carrier {
  const k = env.kit;
  const object = new THREE.Group();
  const boat = new THREE.Group();
  object.add(boat);
  const hull = k.geo('hull', () => hullGeometry(0.07, 0.022, 0.011, false));
  const deck = k.geo('deck', () => hullGeometry(0.07, 0.022, 0.011, true));
  add(boat, hull, k.color('#2e2620', { roughness: 0.7, side: THREE.DoubleSide }));
  add(boat, deck, mat('wood'));
  add(boat, k.geo('mast', () => new THREE.CylinderGeometry(0.0011, 0.0015, 0.064, 6)), mat('walnut'), 0, 0.043, 0.004);
  // the yard and square sail, braced round so the sail shows from the side
  const rig = new THREE.Group();
  rig.position.set(0, 0, 0.004);
  rig.rotation.y = 0.65;
  boat.add(rig);
  add(rig, k.geo('yard', () => new THREE.CylinderGeometry(0.0008, 0.0008, 0.038, 5).rotateZ(Math.PI / 2)), mat('walnut'), 0, 0.06, 0.0015);
  add(
    rig,
    k.geo('sail', () => new THREE.CylinderGeometry(0.06, 0.06, 0.032, 10, 1, true, -0.31, 0.62)),
    k.color('#ece2c8', { roughness: 0.9, side: THREE.DoubleSide }),
    0,
    0.043,
    0.0045 - 0.06,
  );
  add(boat, k.geo('pennant', () => new THREE.ConeGeometry(0.0025, 0.012, 3).rotateZ(Math.PI / 2)), k.color('#a3301f'), -0.006, 0.073, 0.004);
  return {
    object,
    update(_phase, t) {
      boat.rotation.z = 0.05 * Math.sin(t * 1.3);
      boat.rotation.x = 0.025 * Math.sin(t * 0.9 + 1);
      boat.position.y = 0.001 * Math.sin(t * 1.7);
    },
    dispose() {},
  };
}

/** A simple hull, pointed at the bow (+z), with a flat transom; or just its deck. */
function hullGeometry(len: number, beam: number, depth: number, deckOnly: boolean): THREE.BufferGeometry {
  const N = 10;
  const ring: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    ring.push([-len / 2 + u * len, (beam / 2) * Math.sqrt(Math.max(0, 1 - ((u - 0.42) / 0.58) ** 2))]);
  }
  const v: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
  const keel = 0.35;
  for (let i = 0; i < N; i++) {
    const [z0, w0] = ring[i];
    const [z1, w1] = ring[i + 1];
    if (deckOnly) {
      quad([-w0, depth, z0], [-w1, depth, z1], [w1, depth, z1], [w0, depth, z0]);
      continue;
    }
    for (const s of [-1, 1]) quad([s * w0, depth, z0], [s * w1, depth, z1], [s * w1 * keel, 0, z1], [s * w0 * keel, 0, z0]);
    quad([-w0 * keel, 0, z0], [w0 * keel, 0, z0], [w1 * keel, 0, z1], [-w1 * keel, 0, z1]);
  }
  if (!deckOnly) {
    const [z, w] = ring[0];
    quad([-w, depth, z], [w, depth, z], [w * keel, 0, z], [-w * keel, 0, z]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  if (deckOnly) g.translate(0, 0.0004, 0);
  return g;
}

function train(env: CarrierEnv): Carrier {
  const k = env.kit;
  const outer = new THREE.Group();
  const object = new THREE.Group();
  object.scale.setScalar(0.8);
  outer.add(object);
  const green = k.color('#24402f', { roughness: 0.45, metalness: 0.2 });
  const black = k.color('#151515', { roughness: 0.5, metalness: 0.2 });
  const red = k.color('#7a2a20', { roughness: 0.5 });
  const maroon = k.color('#5d1c1a', { roughness: 0.5 });
  add(object, k.geo('boiler', () => new THREE.CylinderGeometry(0.0085, 0.0085, 0.034, 14).rotateX(Math.PI / 2)), green, 0, 0.0195, 0.012);
  add(object, k.geo('smokebox', () => new THREE.CylinderGeometry(0.0088, 0.0088, 0.006, 14).rotateX(Math.PI / 2)), black, 0, 0.0195, 0.031);
  add(object, k.geo('chimney', () => new THREE.CylinderGeometry(0.0046, 0.003, 0.012, 10)), black, 0, 0.032, 0.03);
  add(object, k.geo('dome', () => new THREE.SphereGeometry(0.0045, 10, 6, 0, TAU, 0, Math.PI / 2)), mat('brass'), 0, 0.027, 0.012);
  add(object, k.geo('cab', () => new THREE.BoxGeometry(0.02, 0.022, 0.014)), green, 0, 0.023, -0.011);
  add(object, k.geo('cabRoof', () => new THREE.BoxGeometry(0.023, 0.002, 0.017)), black, 0, 0.035, -0.011);
  add(object, k.geo('frame', () => new THREE.BoxGeometry(0.016, 0.004, 0.11)), black, 0, 0.009, -0.025);
  add(object, k.geo('buffer', () => new THREE.BoxGeometry(0.021, 0.004, 0.002)), red, 0, 0.009, 0.034);
  add(object, k.geo('tender', () => new THREE.BoxGeometry(0.019, 0.013, 0.02)), green, 0, 0.0165, -0.031);
  add(object, k.geo('coal', () => new THREE.BoxGeometry(0.016, 0.003, 0.016)), black, 0, 0.0235, -0.031);
  add(object, k.geo('carriage', () => new THREE.BoxGeometry(0.021, 0.018, 0.034)), maroon, 0, 0.02, -0.062);
  add(object, k.geo('carriageWindows', () => new THREE.BoxGeometry(0.0212, 0.006, 0.028)), k.color('#2b3338', { roughness: 0.2, metalness: 0.3 }), 0, 0.023, -0.062);
  add(object, k.geo('carriageRoof', () => new THREE.BoxGeometry(0.023, 0.0025, 0.036)), black, 0, 0.03, -0.062);
  const wheels: THREE.Mesh[] = [];
  const wheel = k.geo('trainWheel', () => new THREE.CylinderGeometry(0.0058, 0.0058, 0.0022, 12).rotateZ(Math.PI / 2));
  for (const z of [0.024, 0.01, -0.005, -0.026, -0.037, -0.052, -0.072])
    for (const x of [-1, 1]) wheels.push(add(object, wheel, red, x * 0.0092, 0.0058, z));
  // smoke
  const puffTex = k.tex('puff', puffTexture);
  const puffs = [0, 1, 2, 3].map(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#e9e4da', transparent: true, depthWrite: false }));
    object.add(s);
    return s;
  });
  return {
    object: outer,
    update(phase, t, dt) {
      const moving = phase === 'moving';
      if (moving) for (const w of wheels) w.rotation.x += dt * 9;
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i];
        const u = (((t * (moving ? 1.1 : 0.45) + i / puffs.length) % 1) + 1) % 1;
        p.position.set(0.002 * Math.sin(i * 2.1), 0.04 + 0.03 * u, 0.03 - (moving ? 0.045 : 0.004) * u);
        p.scale.setScalar(0.007 + 0.016 * u);
        p.material.opacity = 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.15));
      }
    },
    dispose() {
      for (const p of puffs) p.material.dispose();
    },
  };
}

function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
