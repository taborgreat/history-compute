/**
 * A3's instruments in 3D: one office's ticker under its glass dome, and the
 * central office's keyboard transmitter. Real sizes (a ticker stood about
 * 30 cm high under its dome). Built from the shared parts: the ratchet, the
 * type wheel and tape, and the relay's field lines for the magnets.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { FLOW, defineMaterial, mat } from '../../parts/materials';
import { buildRatchetView, type RatchetView } from '../../parts/ratchet/view';
import { FieldLines } from '../../parts/relay/view';
import { buildTapeView, buildTypeWheelView, type TapeView, type TypeWheelView } from '../../parts/typewheel/view';
import { block } from '../../parts/wire/view';
import type { Ticker } from './ticker';
import type { Transmitter } from './transmitter';
import { FIGURES, LETTERS, type WheelId } from './wheels';

defineMaterial('a3-ivory', { color: 0xf2ead8, metalness: 0, roughness: 0.45 });
defineMaterial('a3-felt', { color: 0x3b2a3a, metalness: 0, roughness: 1 });

export interface TickerView {
  readonly object: THREE.Group;
  /** Where the wires enter (binding posts on the base), in world space after placement. */
  readonly posts: { L: THREE.Object3D; F: THREE.Object3D; P: THREE.Object3D };
  readonly tape: TapeView;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

/** A coil standing on end, with its iron core. */
function coil(r: number, h: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), mat('copper-coil'));
  body.position.y = h / 2;
  body.castShadow = true;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15, r * 1.15, h * 0.08, 18), mat('bakelite'));
  cap.position.y = h;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, h * 0.12, 10), mat('iron'));
  core.position.y = h + h * 0.06;
  g.add(body, cap, core);
  return g;
}

export function buildTickerView(stage: Stage, t: Ticker, name: string): TickerView {
  const g = new THREE.Group();
  g.name = name;
  // the plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.108, 0.028, 40), mat('walnut'));
  plinth.position.y = 0.014;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);
  const deck = block(0.15, 0.006, 0.1, 'brass-dark');
  deck.position.y = 0.028;
  g.add(deck);
  // the frame: two side plates carrying the wheels' shafts (running front to back, across the tape)
  const plateMat = 'brass';
  for (const x of [-0.05, 0.05]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.11, 0.075), mat(plateMat));
    p.position.set(x, 0.034 + 0.055, 0);
    p.castShadow = true;
    p.userData.casing = true;
    g.add(p);
  }
  const top = block(0.105, 0.005, 0.075, plateMat);
  top.position.y = 0.144;
  top.userData.casing = true;
  g.add(top);

  // the type wheels, side by side across the tape: letters behind (the upper edge of the tape), figures in front
  const wheelY = 0.103;
  const R = 0.017;
  const wheels: { w: WheelId; view: TypeWheelView; ratchet: RatchetView; field: FieldLines; arm: THREE.Group }[] = [];
  for (const [w, z] of [
    ['L', -0.006],
    ['F', 0.006],
  ] as [WheelId, number][]) {
    const tw = buildTypeWheelView(stage, w === 'L' ? LETTERS : FIGURES, { radius: R, width: 0.0095, angle: () => t.ratchets[w].wheel.at(), name: `${w === 'L' ? 'letter' : 'figure'}-wheel`, labels: true });
    tw.object.position.set(0, wheelY, z);
    tw.object.rotation.y = Math.PI / 2; // axis across the tape
    g.add(tw.object);
    // the ratchet on the same shaft, outside the frame plate
    const rv = buildRatchetView(stage, t.ratchets[w], { radius: 0.0135, thickness: 0.0035, lever: () => t.magnets[w].armature.at(), name: `${w === 'L' ? 'letter' : 'figure'}-ratchet`, labels: w === 'L', direction: -1 });
    rv.object.position.set(0, wheelY, w === 'L' ? -0.047 : 0.047);
    g.add(rv.object);
    // the shaft
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.05, 8).rotateX(Math.PI / 2), mat('steel'));
    shaft.position.set(0, wheelY, w === 'L' ? -0.026 : 0.026);
    g.add(shaft);
    // the type magnet beside it, its armature carrying the pawl
    const mag = coil(0.009, 0.034);
    mag.position.set(-0.03, 0.031, w === 'L' ? -0.05 : 0.05);
    g.add(mag);
    const arm = new THREE.Group();
    arm.position.set(-0.03, 0.072, w === 'L' ? -0.05 : 0.05);
    const armBar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.008), mat('iron'));
    armBar.position.x = 0.012;
    arm.add(armBar);
    g.add(arm);
    const field = new FieldLines(0.034, 0.009, 'y', 2);
    field.object.position.set(-0.03, 0.031 + 0.017, w === 'L' ? -0.05 : 0.05);
    g.add(field.object);
    wheels.push({ w, view: tw, ratchet: rv, field, arm });
    stage.tagPart(mag, 'relay', () => ({ magnet: `${w === 'L' ? 'letter' : 'figure'} wheel magnet`, ...(stateOf(t.magnets[w]) as Record<string, string>) }));
  }

  // the print magnet under the platen lever
  const pmag = coil(0.011, 0.03);
  pmag.position.set(0.022, 0.031, 0);
  g.add(pmag);
  const pfield = new FieldLines(0.03, 0.011, 'y', 2);
  pfield.object.position.set(0.022, 0.046, 0);
  g.add(pfield.object);
  stage.tagPart(pmag, 'relay', () => ({ magnet: 'print magnet', ...(stateOf(t.magnets.P) as Record<string, string>) }));
  const lever = new THREE.Group();
  lever.position.set(0.045, 0.07, 0);
  const leverBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 0.012), mat('iron-dark'));
  leverBar.position.x = -0.03;
  lever.add(leverBar);
  const platen = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 12).rotateX(Math.PI / 2), mat('rubber'));
  platen.position.set(-0.045, 0.0105, 0);
  lever.add(platen);
  g.add(lever);

  // the paper roll on the left, and the tape running out to the right under the wheels
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 24).rotateX(Math.PI / 2), mat('paper-tape'));
  roll.position.set(-0.078, 0.07, 0);
  roll.castShadow = true;
  g.add(roll);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8).rotateX(Math.PI / 2), mat('brass-dark'));
  spindle.position.copy(roll.position);
  g.add(spindle);
  const feedIn = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.0006, 0.019), mat('paper-tape'));
  feedIn.position.set(-0.045, 0.084, 0);
  feedIn.rotation.z = -0.25;
  g.add(feedIn);
  const tape = buildTapeView(stage, t.tape, { length: 0.26, width: 0.019, pitch: 0.0042, name: 'ticker-tape' });
  tape.object.position.set(0.0, 0.0845, 0);
  g.add(tape.object);
  // inking rollers resting on each wheel
  for (const z of [-0.006, 0.006]) {
    const ink = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.009, 10).rotateX(Math.PI / 2), mat('a3-felt'));
    ink.position.set(-0.02, wheelY + 0.013, z);
    g.add(ink);
  }

  // the glass dome over it all
  const domeMat = mat('glass');
  const dome = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.15, 40, 1, true), domeMat);
  wall.position.y = 0.028 + 0.075;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.095, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  cap.position.y = 0.028 + 0.15;
  wall.renderOrder = cap.renderOrder = 2;
  dome.add(wall, cap);
  dome.userData.casing = true;
  g.add(dome);

  // binding posts for the three wires, on the plinth's back edge
  const posts = {} as TickerView['posts'];
  (['L', 'F', 'P'] as const).forEach((w, i) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.004, 0.012, 10), mat('brass'));
    post.position.set(-0.03 + i * 0.03, 0.034, -0.085);
    g.add(post);
    const top = new THREE.Object3D();
    top.position.set(-0.03 + i * 0.03, 0.04, -0.085);
    g.add(top);
    posts[w] = top;
  });
  stage.tagPart(g, 'typewheel', () => t.state());

  let inside = false;
  return {
    object: g,
    posts,
    tape,
    update() {
      for (const x of wheels) {
        x.view.update();
        x.ratchet.update();
        x.arm.rotation.z = -0.25 * t.magnets[x.w].armature.at();
        x.field.set(t.magnets[x.w].strength());
      }
      lever.rotation.z = 0.06 * t.magnets.P.armature.at();
      pfield.set(t.magnets.P.strength());
      tape.update();
      // the roll turns a little with every space fed
      roll.rotation.z = -t.tape.fed.at() * 0.19;
    },
    setInside(on) {
      inside = on;
      for (const x of wheels) x.field.setInside(on);
      pfield.setInside(on);
      void inside;
    },
    dispose() {
      for (const x of wheels) {
        x.view.dispose();
        x.ratchet.dispose();
        x.field.dispose();
      }
      pfield.dispose();
      tape.dispose();
    },
  };
}

function stateOf(m: { kind: string; side: string; flying: boolean; pullIn: number; drive(): number }): Record<string, string> {
  return {
    armature: m.flying ? 'moving' : m.side === 'front' ? 'pulled' : 'at rest',
    'coil current': `${(Math.abs(m.drive()) * 1000).toFixed(0)} mA`,
    'pulls at': `${(m.pullIn * 1000).toFixed(0)} mA`,
  };
}

// --- the transmitter ------------------------------------------------------------------------------

export interface TransmitterView {
  readonly object: THREE.Group;
  /** Each key, with the character it sends, for clicking. */
  readonly keys: { mesh: THREE.Object3D; ch: string }[];
  readonly posts: { L: THREE.Object3D; F: THREE.Object3D; P: THREE.Object3D };
  update(): void;
  dispose(): void;
}

/** A dial showing where the transmitter's count says a wheel stands. */
function dial(stage: Stage, chars: readonly string[], radius: number): { group: THREE.Group; pointer: THREE.Group; dispose(): void } {
  const g = new THREE.Group();
  const s = stage.surface({ width: radius * 2, height: radius * 2, pxPerMetre: 6000, name: 'dial-face' });
  const c = s.ctx;
  const W = s.canvas.width;
  c.fillStyle = '#efe6cf';
  c.beginPath();
  c.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#6b5530';
  c.lineWidth = W * 0.02;
  c.stroke();
  c.fillStyle = '#2b2118';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `bold ${Math.round(W * 0.065)}px Georgia, serif`;
  chars.forEach((ch, i) => {
    const a = (i / chars.length) * Math.PI * 2 - Math.PI / 2;
    c.fillText(ch || '–', W / 2 + Math.cos(a) * W * 0.4, W / 2 + Math.sin(a) * W * 0.4);
  });
  s.update();
  s.mesh.rotation.x = -Math.PI / 2;
  g.add(s.mesh);
  const pointer = new THREE.Group();
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.002, radius * 0.72), mat('enamel-black'));
  needle.position.z = -radius * 0.36;
  pointer.add(needle);
  pointer.position.y = 0.002;
  g.add(pointer);
  return { group: g, pointer, dispose: () => {} };
}

export function buildTransmitterView(stage: Stage, tx: Transmitter): TransmitterView {
  const g = new THREE.Group();
  g.name = 'transmitter';
  const W = 0.42;
  const caseBox = block(W, 0.045, 0.2, 'walnut');
  g.add(caseBox);
  const keys: TransmitterView['keys'] = [];
  const keyRow = (chars: readonly string[], z: number, y: number, depth: number) => {
    const n = chars.length;
    const pitch = Math.min(0.0135, (W - 0.03) / n);
    chars.forEach((ch, i) => {
      const k = new THREE.Mesh(new THREE.BoxGeometry(pitch * 0.86, 0.008, depth), mat(ch === '' ? 'enamel-black' : 'a3-ivory'));
      k.position.set(-((n - 1) * pitch) / 2 + i * pitch, y, z);
      k.castShadow = true;
      k.name = `key-${ch || 'blank'}`;
      g.add(k);
      keys.push({ mesh: k, ch: ch === '' ? ' ' : ch });
    });
    // the characters painted on a strip above the keys
    const s = stage.surface({ width: n * pitch, height: 0.012, pxPerMetre: 9000, name: 'key-labels' });
    const c = s.ctx;
    c.fillStyle = '#3b2a1c';
    c.fillRect(0, 0, s.canvas.width, s.canvas.height);
    c.fillStyle = '#efe1bf';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `bold ${Math.round(s.canvas.height * 0.7)}px Georgia, serif`;
    chars.forEach((ch, i) => c.fillText(ch || '–', ((i + 0.5) / n) * s.canvas.width, s.canvas.height / 2));
    s.update();
    s.mesh.rotation.x = -Math.PI / 2;
    s.mesh.position.set(0, 0.0452, z - depth / 2 - 0.008);
    g.add(s.mesh);
  };
  keyRow(LETTERS.chars, 0.03, 0.049, 0.04);
  keyRow(FIGURES.chars, 0.082, 0.049, 0.03);
  // the two dials (where the count says each wheel stands) and the print key, at the back
  const dl = dial(stage, LETTERS.chars, 0.045);
  dl.group.position.set(-0.1, 0.046, -0.05);
  const df = dial(stage, FIGURES.chars, 0.04);
  df.group.position.set(0.04, 0.046, -0.05);
  g.add(dl.group, df.group);
  const pkBase = block(0.05, 0.008, 0.03, 'walnut');
  pkBase.position.set(0.16, 0.045, -0.05);
  const pkLever = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.005, 0.008), mat('brass'));
  pkLever.position.set(0.16, 0.057, -0.05);
  pkLever.name = 'print-key';
  g.add(pkBase, pkLever);
  const posts = {} as TransmitterView['posts'];
  (['L', 'F', 'P'] as const).forEach((w, i) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0045, 0.014, 10), mat('brass'));
    post.position.set(-0.03 + i * 0.03, 0.052, -0.09);
    g.add(post);
    const top = new THREE.Object3D();
    top.position.set(-0.03 + i * 0.03, 0.059, -0.09);
    g.add(top);
    posts[w] = top;
  });
  const down = new Set<THREE.Object3D>();
  return {
    object: g,
    keys,
    posts,
    update() {
      dl.pointer.rotation.y = -(tx.l / LETTERS.size) * Math.PI * 2;
      df.pointer.rotation.y = -(tx.f / FIGURES.size) * Math.PI * 2;
      // the key of the character going out stays down
      const job = tx.current;
      const ch = job && job.kind === 'print' ? job.p.ch : null;
      for (const k of keys) {
        const want = ch !== null && k.ch === ch;
        if (want && !down.has(k.mesh)) {
          k.mesh.position.y -= 0.003;
          down.add(k.mesh);
        } else if (!want && down.has(k.mesh)) {
          k.mesh.position.y += 0.003;
          down.delete(k.mesh);
        }
      }
      pkLever.rotation.z = tx.contacts.P.closed ? -0.08 : 0;
    },
    dispose() {
      dl.dispose();
      df.dispose();
    },
  };
}

export { FLOW };
