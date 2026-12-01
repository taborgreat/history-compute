/**
 * The early memories' looks and Inside views. No station logic: they pose
 * from the models every frame.
 *
 *  - buildDelayLineView: a steel tube of mercury with a quartz crystal in a
 *    brass block at each end and the re-timing amplifier; Inside, the tube is
 *    see-through and every pulse of sound is a bright ring moving down it.
 *  - buildDrumView: a drum on its bearings with a row of heads; Inside, the
 *    bench's track shows each patch's magnetization (red one way, blue the
 *    other), and the head the word is read under lights.
 *  - buildCoreView: a stack of core planes on their frames; Inside, each core
 *    of the top plane shows its state, and the X, Y, inhibit and sense wires
 *    light with their currents.
 *
 * Williams tubes use the CRT part (src/parts/crt/view.ts) with housing 'tube'.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { Time } from '../../core/time';
import { FLOW, mat } from '../materials';
import type { CoreStack } from './core';
import type { MagneticDrum } from './drum';

const ONE = new THREE.Color(0xffb347);
const ZERO = new THREE.Color(0x3d4a5c);

// --- the mercury delay line ---------------------------------------------------------------------------

/** What the tube's view needs: the pulses and where each one is. */
export interface DelayLineSource {
  readonly slots: number;
  readonly spec: { slotsPerWord: number };
  pulse(k: number, t?: Time): boolean;
  positionOf(k: number, t?: Time): number;
}

export interface DelayLineViewOptions {
  name?: string;
  /** Length of the tube as drawn, m (the EDSAC tank is 1.63 m). */
  lengthM?: number;
  /** Outer radius, m (EDSAC: 1 inch across). */
  radiusM?: number;
  /** The word to pick out in amber (the one being waited for), or null. */
  wanted?: () => number | null;
  partId?: string;
  /** Draw the amplifier and the return wire (one tank alone); off for a battery of tanks. */
  amplifier?: boolean;
}

export interface DelayLineView extends PartView {
  /** The ends of the tube (local x of the input and output crystals). */
  readonly ends: { input: THREE.Object3D; output: THREE.Object3D };
  setSource(s: DelayLineSource | null): void;
}

export function buildDelayLineView(stage: Stage, source: DelayLineSource | null, o: DelayLineViewOptions = {}): DelayLineView {
  const L = o.lengthM ?? 1.63;
  const r = o.radiusM ?? 0.0127;
  const g = new THREE.Group();
  g.name = o.name ?? 'delay-line';
  // the tube lies along x; the input crystal at −x, the output at +x
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 24, 1, true), mat('steel'));
  tube.rotation.z = Math.PI / 2;
  tube.position.y = r;
  tube.userData.casing = true;
  tube.castShadow = true;
  g.add(tube);
  const mercuryMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.15, transparent: true, opacity: 0.28, depthWrite: false });
  const mercury = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, L * 0.995, 16), mercuryMat);
  mercury.rotation.z = Math.PI / 2;
  mercury.position.y = r;
  mercury.visible = false;
  g.add(mercury);
  const block = (x: number, label: string) => {
    const b = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(r * 3.2, r * 3.4, r * 3.4), mat('brass-dark'));
    m.position.y = r * 1.4;
    m.castShadow = true;
    b.add(m);
    const crystal = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.75, r * 0.25, 20), new THREE.MeshStandardMaterial({ color: 0xe8f2ff, roughness: 0.1, transparent: true, opacity: 0.85 }));
    crystal.rotation.z = Math.PI / 2;
    crystal.position.set(Math.sign(x) * -r * 1.7, r, 0);
    b.add(crystal);
    b.position.x = x;
    b.name = label;
    g.add(b);
    return b;
  };
  const input = block(-L / 2 - r * 1.6, 'input crystal');
  const output = block(L / 2 + r * 1.6, 'output crystal');
  let amp: THREE.Mesh | null = null;
  if (o.amplifier !== false) {
    amp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.07), mat('enamel-grey'));
    amp.position.set(L / 2 + 0.06, 0.04, 0.09);
    amp.castShadow = true;
    g.add(amp);
    const ret = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, L + 0.1, 6), mat('rubber'));
    ret.rotation.z = Math.PI / 2;
    ret.position.set(0, 0.006, 0.06);
    g.add(ret);
  }
  // the pulses: rings of sound in the mercury
  const MAX = 640;
  const ringGeo = new THREE.TorusGeometry(r * 0.7, r * 0.2, 6, 18);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.95 });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, MAX);
  rings.count = 0;
  rings.visible = false;
  rings.frustumCulled = false;
  g.add(rings);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const s1 = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const col = new THREE.Color();
  let src = source;
  let inside = false;
  stage.tagPart(g, o.partId ?? 'mercury-delay-line', () =>
    src
      ? {
          'pulse places': src.slots,
          'one trip': `${((L / 1450) * 1000).toFixed(2)} ms`,
          'pulses in the tube': Array.from({ length: src.slots }, (_, k) => src!.pulse(k)).filter(Boolean).length,
        }
      : {},
  );
  const update = () => {
    if (!inside || !src) {
      rings.visible = false;
      return;
    }
    rings.visible = true;
    const wanted = o.wanted?.() ?? null;
    const spw = src.spec.slotsPerWord;
    let n = 0;
    for (let k = 0; k < src.slots && n < MAX; k++) {
      if (!src.pulse(k)) continue;
      const u = src.positionOf(k);
      pos.set(-L / 2 + u * L, r, 0);
      m4.compose(pos, q, s1);
      rings.setMatrixAt(n, m4);
      const w = Math.floor(k / spw);
      rings.setColorAt(n, col.set(wanted !== null && w === wanted ? 0xffc861 : FLOW.signal));
      n++;
    }
    rings.count = n;
    rings.instanceMatrix.needsUpdate = true;
    if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
  };
  return {
    partId: o.partId ?? 'mercury-delay-line',
    object: g,
    ends: { input, output },
    setSource(s) {
      src = s;
    },
    update,
    setInside(on) {
      inside = on;
      mercury.visible = on;
      update();
    },
    dispose() {
      ringGeo.dispose();
      ringMat.dispose();
      mercuryMat.dispose();
      rings.dispose();
    },
  };
}

// --- the drum ---------------------------------------------------------------------------------------------

export interface DrumViewOptions {
  name?: string;
  /** Head lit (a word being read under it). */
  reading?: () => boolean;
  wanted?: () => number | null;
}

export interface DrumView extends PartView {
  readonly drumMesh: THREE.Object3D;
}

export function buildDrumView(stage: Stage, drum: MagneticDrum, o: DrumViewOptions = {}): DrumView {
  const R = drum.spec.diameterM / 2;
  const Lg = drum.spec.lengthM;
  const g = new THREE.Group();
  g.name = o.name ?? 'drum';
  // the drum turns about x
  const spin = new THREE.Group();
  spin.position.y = R + 0.03;
  g.add(spin);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Lg, 48), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.55, metalness: 0.3 }));
  body.rotation.z = Math.PI / 2;
  body.castShadow = true;
  spin.add(body);
  // a stripe so the turning shows
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(Lg * 1.002, 0.004, 0.006), mat('brass'));
  stripe.position.set(0, R, 0);
  spin.add(stripe);
  // the bench's track: a band of patches, shown Inside
  const cells = drum.spec.cellsPerTrack;
  const canvas = document.createElement('canvas');
  canvas.width = cells;
  canvas.height = 8;
  const cg = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  const bandMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.004, R * 1.004, 0.012, 96, 1, true), bandMat);
  band.rotation.z = Math.PI / 2;
  const trackX = Lg * 0.18;
  band.position.x = trackX;
  band.visible = false;
  spin.add(band);
  // shafts and bearings
  for (const s of [-1, 1]) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.12, R * 0.12, 0.06, 16), mat('steel'));
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(s * (Lg / 2 + 0.03), R + 0.03, 0);
    g.add(shaft);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.025, R + 0.05, R * 0.9), mat('iron-dark'));
    stand.position.set(s * (Lg / 2 + 0.05), (R + 0.05) / 2, 0);
    stand.castShadow = true;
    g.add(stand);
  }
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.09, 24), mat('enamel-green'));
  motor.rotation.z = Math.PI / 2;
  motor.position.set(Lg / 2 + 0.12, R * 0.55 + 0.005, 0);
  motor.castShadow = true;
  g.add(motor);
  // a row of heads over the top
  const heads: THREE.Mesh[] = [];
  const nHeads = 16;
  const headMat = mat('iron');
  const hot = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 1.2 });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(Lg, 0.012, 0.02), mat('brass-dark'));
  bar.position.set(0, R * 2 + 0.03 + 0.022, -R * 0.05);
  g.add(bar);
  for (let i = 0; i < nHeads; i++) {
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.016, 0.012), headMat);
    const x = -Lg / 2 + (i + 0.5) * (Lg / nHeads);
    hd.position.set(x, R * 2 + 0.03 + 0.008, 0);
    heads.push(hd);
    g.add(hd);
  }
  // the head over the bench's track
  const benchHead = heads.reduce((best, h) => (Math.abs(h.position.x - trackX) < Math.abs(best.position.x - trackX) ? h : best), heads[0]);
  let inside = false;
  let drawn = -1;
  const drawTrack = () => {
    if (drawn === drum.track.version) return;
    drawn = drum.track.version;
    const wanted = o.wanted?.() ?? null;
    for (let i = 0; i < cells; i++) {
      const v = drum.track.cells[i];
      const inWord = wanted !== null && Math.floor(i / drum.bits) === wanted;
      cg.fillStyle = v > 0 ? (inWord ? '#ffd27a' : '#e0504a') : inWord ? '#7a6a3a' : '#3a6ad0';
      cg.fillRect(i, 0, 1, 8);
    }
    tex.needsUpdate = true;
  };
  stage.tagPart(g, 'magnetic-drum', () => ({
    'revolutions a minute': Math.round(drum.rpm),
    'one turn': `${drum.spec.revolutionUs / 1000} ms`,
    'cell under the head': drum.cellUnderHead(),
    'word under the head': Math.floor(drum.cellUnderHead() / drum.bits),
  }));
  stage.tagPart(band, 'magnetic-recording', () => ({ 'cells on this track': cells, 'under the head': drum.track.bit(drum.cellUnderHead()) ? 'magnetized one way: 1' : 'the other way: 0' }));
  let lastWanted: number | null = null;
  return {
    partId: 'magnetic-drum',
    object: g,
    drumMesh: spin,
    update() {
      // cell under the head (at the top) is the cell at angle 0: turn the drum so it is there
      spin.rotation.x = -drum.angle() * Math.PI * 2;
      const wanted = o.wanted?.() ?? null;
      if (wanted !== lastWanted) {
        lastWanted = wanted;
        drawn = -1;
      }
      if (inside) drawTrack();
      benchHead.material = (o.reading?.() ?? false) ? hot : headMat;
    },
    setInside(on) {
      inside = on;
      band.visible = on;
      if (on) drawTrack();
    },
    dispose() {
      tex.dispose();
      bandMat.dispose();
      hot.dispose();
    },
  };
}

// --- the core stack -------------------------------------------------------------------------------------

export interface CoreViewOptions {
  name?: string;
  /** Distance between cores, m (Whirlwind: about 7.5 mm). */
  pitchM?: number;
  /** Space between planes, m. */
  planeGapM?: number;
}

export interface CoreView extends PartView {
  /** The top plane's centre, for a camera view. */
  readonly top: THREE.Object3D;
}

export function buildCoreView(stage: Stage, core: CoreStack, o: CoreViewOptions = {}): CoreView {
  const { x: NX, y: NY, planes: NP } = core.spec;
  const pitch = o.pitchM ?? 0.0075;
  const gap = o.planeGapM ?? 0.009;
  const W = NX * pitch;
  const D = NY * pitch;
  const g = new THREE.Group();
  g.name = o.name ?? 'core-stack';
  const coreR = pitch * 0.17;
  const geo = new THREE.TorusGeometry(coreR, coreR * 0.42, 6, 14);
  const ferrite = mat('ferrite');
  // every plane's cores, one instanced mesh; the top plane gets state colours Inside
  const all = new THREE.InstancedMesh(geo, ferrite, NX * NY * NP);
  const topPlane = NP - 1;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const posOf = (p: number, i: number, j: number) => new THREE.Vector3(-W / 2 + (i + 0.5) * pitch, 0.02 + p * gap, -D / 2 + (j + 0.5) * pitch);
  let n = 0;
  for (let p = 0; p < NP; p++)
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        // cores lean at 45°, alternately, as they were strung
        e.set(Math.PI / 2, 0, ((i + j) % 2 ? 1 : -1) * Math.PI / 4);
        q.setFromEuler(e);
        m4.compose(posOf(p, i, j), q, new THREE.Vector3(1, 1, 1));
        all.setMatrixAt(n++, m4);
      }
  all.castShadow = true;
  g.add(all);
  // the top plane's cores again, coloured by state (Inside)
  const stateMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.2, emissive: 0x000000 });
  const top = new THREE.InstancedMesh(geo, stateMat, NX * NY);
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      e.set(Math.PI / 2, 0, ((i + j) % 2 ? 1 : -1) * Math.PI / 4);
      q.setFromEuler(e);
      m4.compose(posOf(topPlane, i, j).add(new THREE.Vector3(0, 0.0004, 0)), q, new THREE.Vector3(1.08, 1.08, 1.08));
      top.setMatrixAt(j * NX + i, m4);
      top.setColorAt(j * NX + i, ZERO);
    }
  top.visible = false;
  g.add(top);
  // frames
  for (let p = 0; p < NP; p++) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(W + 0.012, 0.0025, D + 0.012), mat(p === topPlane ? 'card' : 'bakelite'));
    f.position.y = 0.02 + p * gap - 0.002;
    const hole = new THREE.Mesh(new THREE.BoxGeometry(W, 0.003, D), mat('enamel-black'));
    hole.position.y = f.position.y + 0.0002;
    g.add(f);
    if (p !== topPlane) g.add(hole);
  }
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.02 + NP * gap, 8), mat('brass'));
    post.position.set(sx * (W / 2 + 0.004), (0.02 + NP * gap) / 2, sz * (D / 2 + 0.004));
    g.add(post);
  }
  // the top plane's wires: X wires run along z (one per column i), Y wires along x (one per row j)
  const yTop = 0.02 + topPlane * gap;
  const wireMat = (c: number) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
  const quiet = wireMat(0x6a5a40);
  const readM = wireMat(0x6fd3ff);
  const writeM = wireMat(0xffb347);
  const inhM = wireMat(0xff5a5a);
  const senseM = wireMat(0x7ee081);
  const xWires: THREE.Mesh[] = [];
  const yWires: THREE.Mesh[] = [];
  for (let i = 0; i < NX; i++) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0003, 0.0003, D + 0.01, 4), quiet);
    w.rotation.x = Math.PI / 2;
    w.position.set(-W / 2 + (i + 0.5) * pitch, yTop + 0.0004, 0);
    xWires.push(w);
    g.add(w);
  }
  for (let j = 0; j < NY; j++) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0003, 0.0003, W + 0.01, 4), quiet);
    w.rotation.z = Math.PI / 2;
    w.position.set(0, yTop + 0.0006, -D / 2 + (j + 0.5) * pitch);
    yWires.push(w);
    g.add(w);
  }
  // inhibit (one loop round the plane) and sense (the diagonal)
  const inhibit = new THREE.Mesh(new THREE.TorusGeometry(W * 0.5 + 0.002, 0.0004, 4, 4), quiet);
  inhibit.rotation.set(Math.PI / 2, 0, Math.PI / 4);
  inhibit.scale.set(1.41, 1.41, 1);
  inhibit.position.y = yTop + 0.0008;
  g.add(inhibit);
  const sense = new THREE.Mesh(new THREE.CylinderGeometry(0.0004, 0.0004, Math.hypot(W, D), 4), quiet);
  sense.rotation.set(Math.PI / 2, 0, Math.atan2(W, D));
  sense.position.y = yTop + 0.001;
  g.add(sense);
  const wiresGroup = [...xWires, ...yWires, inhibit, sense];
  for (const w of wiresGroup) w.visible = false;
  const topObj = new THREE.Object3D();
  topObj.position.set(0, yTop, 0);
  g.add(topObj);
  stage.tagPart(g, 'core-plane', () => {
    const c = core.cycle;
    return {
      planes: NP,
      'cores a plane': `${NX} × ${NY}`,
      cycle: c ? `${c.op} word ${c.addr} (X ${c.x}, Y ${c.y}): ${core.phaseAt()}` : 'idle',
      'memory register': core.register,
    };
  });
  let inside = false;
  const col = new THREE.Color();
  const update = () => {
    if (!inside) return;
    const c = core.cycle;
    const ph = core.phaseAt();
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const v = core.core(topPlane, i, j);
        col.copy(v ? ONE : ZERO);
        if (c && (c.x === i || c.y === j) && (ph === 'read' || ph === 'sense' || ph === 'write')) col.lerp(new THREE.Color(0xffffff), c.x === i && c.y === j ? 0.15 : 0.25);
        top.setColorAt(j * NX + i, col);
      }
    if (top.instanceColor) top.instanceColor.needsUpdate = true;
    xWires.forEach((w, i) => {
      const cur = core.lineCurrent('x', i);
      w.material = cur < 0 ? readM : cur > 0 ? writeM : quiet;
    });
    yWires.forEach((w, j) => {
      const cur = core.lineCurrent('y', j);
      w.material = cur < 0 ? readM : cur > 0 ? writeM : quiet;
    });
    inhibit.material = core.inhibit(topPlane) ? inhM : quiet;
    sense.material = c && ph === 'sense' && core.sensed(topPlane) ? senseM : quiet;
  };
  return {
    partId: 'core-plane',
    object: g,
    top: topObj,
    update,
    setInside(on) {
      inside = on;
      top.visible = on;
      for (const w of wiresGroup) w.visible = on;
      update();
    },
    dispose() {
      geo.dispose();
      stateMat.dispose();
      for (const m of [quiet, readM, writeM, inhM, senseM]) m.dispose();
      all.dispose();
      top.dispose();
    },
  };
}
