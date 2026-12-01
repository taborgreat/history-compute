/**
 * The press shop's look: the type case on its stand, the composing stick with
 * the sorts standing in it (their faces backwards), the forme in its chase,
 * and the hand press with its cheeks, head, screw, bar, platen, carriage,
 * tympan and frisket, and the beater's ink balls. Every moving part is posed
 * from the model's Motions on the sim clock.
 *
 * Sizes are real (metres) times `scale`: a hand press is about 2 m tall, so at
 * scale 0.22 it stands 44 cm on the bench. Inside: the platen's footprint over
 * the half of the forme it prints, and the screw's thread.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import type { ComposingStick, Forme, HandPress, TypeCase } from './model';
import { CASE_LETTERS, lineText } from './model';

defineMaterial('type-metal', { color: 0x8d9196, metalness: 0.75, roughness: 0.42 });
defineMaterial('press-oak', { color: 0x7a5530, metalness: 0, roughness: 0.75 });
defineMaterial('ink-ball', { color: 0x3a2a1c, metalness: 0, roughness: 0.85 });
defineMaterial('sheet-paper', { color: 0xf4efe0, metalness: 0, roughness: 0.95 });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function cyl(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 16): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  c.position.set(x, y, z);
  c.castShadow = true;
  return c;
}

/** Draw a line of type faces, as they read on the metal: backwards, every letter mirrored. */
export function drawFaces(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, ink = '#1b1a18'): void {
  c.save();
  c.translate(x + w, y);
  c.scale(-1, 1);
  c.fillStyle = ink;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = `${Math.round(h * 0.78)}px Georgia, 'Times New Roman', serif`;
  c.fillText(text, 0, h / 2, w);
  c.restore();
}

// --- the type case ------------------------------------------------------------------------------------

export interface TypeCaseView extends PartView {
  /** The letter of the box under a point on the case's face (uv), or null. */
  letterAt(uv: THREE.Vector2): string | null;
  /** Where a letter's box is (case space), for the compositor's hand. */
  boxPosition(ch: string): THREE.Vector3;
  readonly face: THREE.Mesh;
}

export function buildTypeCaseView(stage: Stage, typeCase: TypeCase, o: { scale?: number; name?: string } = {}): TypeCaseView {
  const s = o.scale ?? 1;
  const W = 0.8 * s;
  const D = 0.42 * s;
  const g = new THREE.Group();
  g.name = o.name ?? 'type-case';
  // the stand, and the case lying on it at a slope toward the compositor
  const H = 0.95 * s;
  for (const x of [-W / 2 + 0.02 * s, W / 2 - 0.02 * s]) {
    g.add(box(0.04 * s, H, 0.04 * s, mat('press-oak'), x, H / 2, -D / 2 + 0.03 * s));
    g.add(box(0.04 * s, H * 0.82, 0.04 * s, mat('press-oak'), x, (H * 0.82) / 2, D / 2 - 0.03 * s));
  }
  const tray = new THREE.Group();
  tray.position.set(0, H * 0.9, 0);
  tray.rotation.x = 0.32;
  g.add(tray);
  tray.add(box(W, 0.035 * s, D, mat('press-oak'), 0, -0.0175 * s, 0));
  const letters = Array.from(CASE_LETTERS);
  const cols = 16;
  const rows = Math.ceil(letters.length / cols);
  const face = stage.surface({ width: W * 0.96, height: D * 0.94, pxPerMetre: 1400 / s, name: 'type-case-face' });
  face.mesh.rotation.x = -Math.PI / 2;
  face.mesh.position.y = 0.0006;
  tray.add(face.mesh);
  const c = face.ctx;
  const cw = face.canvas.width;
  const ch = face.canvas.height;
  c.fillStyle = '#5c3d22';
  c.fillRect(0, 0, cw, ch);
  for (let i = 0; i < letters.length; i++) {
    const r = Math.floor(i / cols);
    const k = i % cols;
    const x = (k / cols) * cw;
    const y = (r / rows) * ch;
    const bw = cw / cols;
    const bh = ch / rows;
    // the sorts lying in the box: grey metal, with the letter written on the box's edge
    const grad = c.createLinearGradient(x, y, x, y + bh);
    grad.addColorStop(0, '#9da3a8');
    grad.addColorStop(1, '#6d7276');
    c.fillStyle = grad;
    c.fillRect(x + bw * 0.08, y + bh * 0.1, bw * 0.84, bh * 0.8);
    for (let n = 0; n < 6; n++) {
      c.fillStyle = 'rgba(40,40,44,0.35)';
      c.fillRect(x + bw * (0.14 + 0.12 * n), y + bh * 0.16, bw * 0.05, bh * 0.68);
    }
    c.fillStyle = '#f4e6c4';
    c.font = `bold ${Math.round(bh * 0.42)}px Georgia, serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(letters[i], x + bw / 2, y + bh / 2);
    c.strokeStyle = '#2e1d0f';
    c.lineWidth = Math.max(2, bw * 0.06);
    c.strokeRect(x, y, bw, bh);
  }
  face.update();
  stage.tagPart(g, 'type-sort', () => ({ 'sorts out of the case': typeCase.sortsOut, 'letters in the case': letters.length }));
  const boxPosition = (chr: string) => {
    const i = Math.max(0, letters.indexOf(chr));
    const r = Math.floor(i / cols);
    const k = i % cols;
    const local = new THREE.Vector3(-W * 0.48 + ((k + 0.5) / cols) * W * 0.96, 0.01 * s, -D * 0.47 + ((r + 0.5) / rows) * D * 0.94);
    tray.updateMatrix();
    return local.applyMatrix4(tray.matrix);
  };
  return {
    partId: 'type-sort',
    object: g,
    face: face.mesh,
    letterAt(uv) {
      const k = Math.floor(uv.x * cols);
      const r = Math.floor((1 - uv.y) * rows);
      return letters[r * cols + k] ?? null;
    },
    boxPosition,
    update() {},
    setInside() {},
    dispose() {},
  };
}

// --- the composing stick ------------------------------------------------------------------------------------

export interface StickViewOptions {
  scale?: number;
  name?: string;
  /** The body of the type (one em), m at full size. */
  em?: number;
}

/** Type height, m (0.918 in, the later Anglo-American standard; Gutenberg’s is not known). */
export const TYPE_HIGH = 0.0233;

export function buildComposingStickView(stage: Stage, stick: () => ComposingStick, o: StickViewOptions = {}): PartView {
  const s = o.scale ?? 1;
  const em = (o.em ?? 0.005) * s;
  const g = new THREE.Group();
  g.name = o.name ?? 'composing-stick';
  const measure = stick().measure * em;
  const L = measure + 0.03 * s;
  const B = em * 4 + 0.008 * s;
  // the bed, the back flange, the head and the knee set to the measure
  g.add(box(L, 0.003 * s, B, mat('steel'), L / 2 - 0.015 * s, 0.0015 * s, 0));
  g.add(box(L, TYPE_HIGH * 0.7 * s, 0.003 * s, mat('steel'), L / 2 - 0.015 * s, (TYPE_HIGH * 0.35) * s, -B / 2));
  g.add(box(0.004 * s, TYPE_HIGH * 0.7 * s, B, mat('steel'), -0.013 * s, (TYPE_HIGH * 0.35) * s, 0));
  g.add(box(0.006 * s, TYPE_HIGH * 0.7 * s, B, mat('brass'), measure + 0.003 * s, (TYPE_HIGH * 0.35) * s, 0));
  // the sorts: one instanced block each, and their faces drawn on one strip above them
  const MAX = 80;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const sorts = new THREE.InstancedMesh(geo, mat('type-metal'), MAX);
  sorts.count = 0;
  sorts.castShadow = true;
  sorts.frustumCulled = false;
  g.add(sorts);
  const faces = stage.surface({ width: measure, height: em, pxPerMetre: Math.max(4000, 24 / em), name: 'stick-faces' });
  faces.mesh.rotation.x = -Math.PI / 2;
  // just above the sorts' faces (they stand on the stick's bed, 3 mm up)
  faces.mesh.position.set(measure / 2, TYPE_HIGH * s + 0.003 * s + 0.0004 * s, -B / 2 + 0.003 * s + em / 2);
  (faces.mesh.material as THREE.MeshStandardMaterial).transparent = true;
  g.add(faces.mesh);
  const m4 = new THREE.Matrix4();
  let rev = -1;
  const update = () => {
    const st = stick();
    if (st.revision === rev) return;
    rev = st.revision;
    let x = 0;
    let n = 0;
    for (const sort of st.line.sorts) {
      const w = sort.width * em;
      if (n < MAX) {
        // a space is a lower blank: it does not print
        const hgt = sort.ch === '' ? TYPE_HIGH * 0.8 * s : TYPE_HIGH * s;
        m4.makeScale(Math.max(w - 0.0002 * s, 0.0004), hgt, em);
        m4.setPosition(x + w / 2, hgt / 2 + 0.003 * s, -B / 2 + 0.003 * s + em / 2);
        sorts.setMatrixAt(n++, m4);
      }
      x += w;
    }
    sorts.count = n;
    sorts.instanceMatrix.needsUpdate = true;
    const c = faces.ctx;
    c.clearRect(0, 0, faces.canvas.width, faces.canvas.height);
    // the faces, backwards; the stick's left end is the line's start
    const px = faces.canvas.width / measure;
    x = 0;
    for (const sort of st.line.sorts) {
      const w = sort.width * em;
      if (sort.ch) drawFaces(c, sort.ch, x * px, 0, w * px, faces.canvas.height);
      x += w;
    }
    faces.update();
  };
  stage.tagPart(g, 'composing-stick', () => {
    const st = stick();
    return { 'line so far': lineText(st.line) || '(empty)', 'width (ems)': +st.width.toFixed(2), 'measure (ems)': st.measure };
  });
  return {
    partId: 'composing-stick',
    object: g,
    update,
    setInside() {},
    dispose() {
      geo.dispose();
    },
  };
}

// --- the forme ---------------------------------------------------------------------------------------------------

export interface FormeView extends PartView {
  readonly faces: CanvasSurface;
  /** How much ink is on the type, 0–1 (a dark sheen). */
  setInk(v: number): void;
  /** Inside: the half of the forme under the platen (0 near, 1 far), or null. */
  setHalf(h: 0 | 1 | null): void;
}

/** The forme: the page's type locked in an iron chase. Its faces are drawn from the forme's lines, backwards. */
export function buildFormeView(stage: Stage, forme: () => Forme | null, o: { scale?: number; name?: string; em?: number; lines?: number } = {}): FormeView {
  const s = o.scale ?? 1;
  const em = (o.em ?? 0.005) * s;
  const g = new THREE.Group();
  g.name = o.name ?? 'forme';
  const measureEms = forme()?.measure ?? 26;
  const W = measureEms * em;
  const maxLines = o.lines ?? 14;
  const D = maxLines * em * 1.2;
  const chase = new THREE.Group();
  const iron = mat('iron-dark');
  const t = 0.012 * s;
  chase.add(box(W + 2 * t + 0.02 * s, TYPE_HIGH * 0.8 * s, t, iron, 0, (TYPE_HIGH * 0.4) * s, -D / 2 - t / 2 - 0.01 * s));
  chase.add(box(W + 2 * t + 0.02 * s, TYPE_HIGH * 0.8 * s, t, iron, 0, (TYPE_HIGH * 0.4) * s, D / 2 + t / 2 + 0.01 * s));
  chase.add(box(t, TYPE_HIGH * 0.8 * s, D + 0.02 * s, iron, -W / 2 - t / 2 - 0.01 * s, (TYPE_HIGH * 0.4) * s, 0));
  chase.add(box(t, TYPE_HIGH * 0.8 * s, D + 0.02 * s, iron, W / 2 + t / 2 + 0.01 * s, (TYPE_HIGH * 0.4) * s, 0));
  g.add(chase);
  const quoins: THREE.Mesh[] = [];
  for (const z of [-D / 4, D / 4]) {
    const q = box(0.008 * s, TYPE_HIGH * 0.7 * s, 0.03 * s, mat('wood'), W / 2 + 0.005 * s, (TYPE_HIGH * 0.35) * s, z);
    quoins.push(q);
    g.add(q);
  }
  const block = box(W, TYPE_HIGH * s, D, mat('type-metal'), 0, (TYPE_HIGH * s) / 2, 0);
  g.add(block);
  const faces = stage.surface({ width: W, height: D, pxPerMetre: Math.max(3000, 600 / W), name: 'forme-faces' });
  faces.mesh.rotation.x = -Math.PI / 2;
  faces.mesh.position.y = TYPE_HIGH * s + 0.0004 * s;
  g.add(faces.mesh);
  const inkCoat = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0x050505, transparent: true, opacity: 0, roughness: 0.3 }));
  inkCoat.rotation.x = -Math.PI / 2;
  inkCoat.position.y = TYPE_HIGH * s + 0.0008 * s;
  g.add(inkCoat);
  const half = new THREE.Mesh(new THREE.PlaneGeometry(W, D / 2), glowMaterial(FLOW.signal, 0.35));
  (half.material as THREE.MeshStandardMaterial).transparent = true;
  (half.material as THREE.MeshStandardMaterial).opacity = 0.25;
  half.rotation.x = -Math.PI / 2;
  half.position.y = TYPE_HIGH * s + 0.0012 * s;
  half.visible = false;
  g.add(half);
  let rev = -1;
  let ink = 0;
  let halfOn: 0 | 1 | null = null;
  let inside = false;
  const update = () => {
    const f = forme();
    const r = f ? f.revision * 1000 + f.lines.length : -2;
    if (r !== rev) {
      rev = r;
      const c = faces.ctx;
      const cw = faces.canvas.width;
      const chh = faces.canvas.height;
      c.fillStyle = '#7f8489';
      c.fillRect(0, 0, cw, chh);
      const lines = f ? f.text() : [];
      const lh = chh / maxLines / 1.2;
      lines.slice(0, maxLines).forEach((txt, i) => {
        // the page's first line is at the far side of the forme; each reads backwards
        drawFaces(c, txt, 0, i * lh * 1.2 + lh * 0.1, cw, lh, '#1d1c1a');
      });
      faces.update();
      block.visible = !!f && lines.length > 0;
      faces.mesh.visible = block.visible;
      for (const q of quoins) q.visible = !!f?.locked;
    }
    ;(inkCoat.material as THREE.MeshStandardMaterial).opacity = Math.min(0.55, ink * 0.55);
    half.visible = inside && halfOn !== null;
    if (halfOn !== null) half.position.z = halfOn === 0 ? D / 4 : -D / 4;
  };
  stage.tagPart(g, 'forme', () => {
    const f = forme();
    return { lines: f?.lines.length ?? 0, locked: f?.locked ? 'yes' : 'no', 'reads (printed)': f?.text()[0] ?? '' };
  });
  return {
    partId: 'forme',
    object: g,
    faces,
    update,
    setInside(on) {
      inside = on;
    },
    state: () => ({ lines: forme()?.lines.length ?? 0 }),
    setInk(v) {
      ink = v;
    },
    setHalf(v) {
      halfOn = v;
    },
    dispose() {
      inkCoat.geometry.dispose();
      (inkCoat.material as THREE.Material).dispose();
      half.geometry.dispose();
      (half.material as THREE.Material).dispose();
    },
  };
}

// --- the hand press ---------------------------------------------------------------------------------------------

export interface PressViewOptions {
  scale?: number;
  name?: string;
  /** The forme's em at full size, m. */
  em?: number;
}

export interface PressView extends PartView {
  /** Where the puller stands to pull the bar, and the bar's handle (press space). */
  readonly bar: THREE.Object3D;
  readonly sheet: CanvasSurface;
  /** World positions the people work at. */
  spots(): { puller: THREE.Vector3; beater: THREE.Vector3; formeOut: THREE.Vector3 };
  readonly formeView: FormeView;
}

export function buildHandPressView(stage: Stage, press: HandPress, o: PressViewOptions = {}): PressView {
  const s = o.scale ?? 0.22;
  const g = new THREE.Group();
  g.name = o.name ?? 'printing-press';
  const oak = mat('press-oak');
  // the frame: two cheeks on feet, the head, the winter
  const CH = 1.95 * s;
  const gap = 0.78 * s;
  for (const x of [-gap / 2 - 0.08 * s, gap / 2 + 0.08 * s]) {
    g.add(box(0.16 * s, CH, 0.16 * s, oak, x, CH / 2, 0));
    g.add(box(0.2 * s, 0.1 * s, 0.9 * s, oak, x, 0.05 * s, 0));
  }
  g.add(box(gap + 0.32 * s, 0.26 * s, 0.2 * s, oak, 0, 1.52 * s, 0)); // the head
  g.add(box(gap + 0.32 * s, 0.16 * s, 0.2 * s, oak, 0, 0.72 * s, 0)); // the winter
  g.add(box(gap + 0.32 * s, 0.08 * s, 0.14 * s, oak, 0, CH - 0.04 * s, 0)); // the cap
  // the screw through the head, the spindle, and the bar
  const spindle = new THREE.Group();
  spindle.position.set(0, 1.2 * s, 0);
  g.add(spindle);
  spindle.add(cyl(0.035 * s, 0.5 * s, mat('brass'), 0, 0.15 * s, 0, 20));
  const thread = new THREE.Mesh(new THREE.TorusKnotGeometry(0.04 * s, 0.005 * s, 80, 6, 1, 9), mat('brass-dark'));
  thread.scale.set(1, 3.2, 1);
  thread.position.y = 0.3 * s;
  thread.visible = false;
  spindle.add(thread);
  const bar = new THREE.Group();
  bar.name = 'press-bar';
  spindle.add(bar);
  const barRod = cyl(0.014 * s, 0.75 * s, mat('iron'), 0, 0, 0, 10);
  barRod.rotation.z = Math.PI / 2;
  barRod.position.x = 0.375 * s;
  bar.add(barRod, cyl(0.022 * s, 0.14 * s, mat('wood'), 0.75 * s, 0, 0, 10));
  // the platen, hanging from the screw; it covers half the forme
  const platenY = 0.98 * s;
  const platen = box(0.42 * s, 0.06 * s, 0.3 * s, oak, 0, platenY, 0);
  g.add(platen, box(0.02 * s, 0.22 * s, 0.02 * s, mat('iron'), 0, platenY + 0.13 * s, 0));
  // the carriage rails (the ribs) running front to back at bed height
  const RAIL_Y = 0.82 * s;
  for (const x of [-0.2 * s, 0.2 * s]) g.add(box(0.04 * s, 0.04 * s, 1.9 * s, oak, x, RAIL_Y, 0.45 * s));
  g.add(box(0.5 * s, 0.05 * s, 0.05 * s, oak, 0, RAIL_Y - 0.25 * s, 1.35 * s), box(0.05 * s, 0.5 * s, 0.05 * s, oak, -0.2 * s, RAIL_Y - 0.25 * s, 1.35 * s), box(0.05 * s, 0.5 * s, 0.05 * s, oak, 0.2 * s, RAIL_Y - 0.25 * s, 1.35 * s));
  // the rounce, the handle that winds the carriage in and out
  const rounce = new THREE.Group();
  rounce.position.set(0.25 * s, RAIL_Y, 0.55 * s);
  rounce.add(cyl(0.012 * s, 0.1 * s, mat('iron'), 0.05 * s, 0, 0, 8).rotateZ(Math.PI / 2));
  const crank = box(0.015 * s, 0.16 * s, 0.015 * s, mat('iron'), 0.1 * s, 0.08 * s, 0);
  rounce.add(crank);
  g.add(rounce);
  // the carriage: the coffin with the forme, the tympan and frisket hinged at its front
  const carriage = new THREE.Group();
  g.add(carriage);
  const coffinW = 0.5 * s;
  const coffinD = 0.62 * s;
  carriage.add(box(coffinW, 0.05 * s, coffinD, oak, 0, RAIL_Y + 0.045 * s, 0));
  const em = (o.em ?? 0.005) * s;
  const formeView = buildFormeView(stage, () => press.forme, { scale: s, em: o.em ?? 0.005, name: 'forme-on-press' });
  formeView.object.position.set(0, RAIL_Y + 0.07 * s, 0);
  carriage.add(formeView.object);
  void em;
  const tympan = new THREE.Group();
  tympan.position.set(0, RAIL_Y + 0.07 * s + TYPE_HIGH * s + 0.004 * s, coffinD / 2);
  carriage.add(tympan);
  const tW = coffinW * 0.92;
  const tD = coffinD * 0.92;
  const frameMat = mat('iron');
  tympan.add(box(tW, 0.008 * s, 0.012 * s, frameMat, 0, 0, -tD), box(0.012 * s, 0.008 * s, tD, frameMat, -tW / 2, 0, -tD / 2), box(0.012 * s, 0.008 * s, tD, frameMat, tW / 2, 0, -tD / 2));
  const parchment = new THREE.Mesh(new THREE.PlaneGeometry(tW, tD), mat('parchment'));
  parchment.rotation.x = -Math.PI / 2;
  parchment.position.set(0, 0.002 * s, -tD / 2);
  tympan.add(parchment);
  const sheet = stage.surface({ width: tW * 0.86, height: tD * 0.86, pxPerMetre: Math.max(1200, 420 / (tW * 0.86)), name: 'sheet-on-tympan' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.position.set(0, 0.004 * s, -tD / 2);
  tympan.add(sheet.mesh);
  // the frisket: a light frame folded over the sheet
  const frisket = new THREE.Group();
  frisket.position.set(0, 0, -tD);
  tympan.add(frisket);
  frisket.add(box(tW, 0.004 * s, 0.01 * s, frameMat, 0, 0.006 * s, 0));
  // the ink balls, held by the beater
  const balls = new THREE.Group();
  for (const x of [-0.09 * s, 0.09 * s]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat('ink-ball'));
    ball.rotation.x = Math.PI;
    ball.position.set(x, 0, 0);
    const handle = cyl(0.012 * s, 0.16 * s, mat('wood'), x, 0.08 * s, 0, 8);
    balls.add(ball, handle);
  }
  g.add(balls);
  // the ink block where the balls rest and take up ink
  const ballRest = new THREE.Vector3(-0.55 * s, 0.62 * s, 1.15 * s);
  g.add(box(0.36 * s, 0.6 * s, 0.24 * s, oak, -0.55 * s, 0.3 * s, 1.15 * s), box(0.32 * s, 0.01 * s, 0.2 * s, mat('ink'), -0.55 * s, 0.605 * s, 1.15 * s));
  stage.tagPart(g, 'printing-press', () => press.state() as unknown as Record<string, unknown>);

  let inside = false;
  const update = () => {
    formeView.update();
    // the carriage: 0 out in front, 0.5 the near half under the platen, 1 the far half
    const c = press.carriage.at();
    carriage.position.z = (1 - c) * 0.95 * s - 0.08 * s * c;
    rounce.rotation.x = -c * Math.PI * 3;
    // the bar swings toward the puller; the screw turns and the platen comes down a little
    const b = press.bar.at();
    bar.rotation.y = -0.15 - b * 1.1;
    spindle.rotation.y = 0;
    platen.position.y = platenY - b * 0.012 * s;
    // tympan: 0 folded down over the forme, 1 standing open
    const ty = press.tympan.at();
    tympan.rotation.x = ty * 1.25;
    frisket.rotation.x = ty * 0.6;
    const hasSheet = !!press.sheet;
    sheet.mesh.visible = hasSheet || ty > 0.95;
    // the ink balls: at rest on the ink block, brought down onto the forme to beat it
    const ib = press.balls.at();
    const fp = new THREE.Vector3();
    formeView.object.getWorldPosition(fp);
    g.worldToLocal(fp);
    const over = new THREE.Vector3(fp.x, fp.y + TYPE_HIGH * s + 0.004 * s, fp.z);
    balls.position.lerpVectors(ballRest, over, Math.min(1, ib * 1.15));
    if (ib > 0.05 && ib < 0.95) balls.position.y += Math.sin(ib * Math.PI) * 0.06 * s;
    formeView.setInk(press.ink);
    formeView.setHalf(c > 0.3 ? (c > 0.75 ? 1 : 0) : null);
    thread.visible = inside;
  };
  return {
    partId: 'printing-press',
    object: g,
    bar,
    sheet,
    formeView,
    spots() {
      const w = (v: THREE.Vector3) => g.localToWorld(v.clone());
      return {
        puller: w(new THREE.Vector3(0.6 * s, 0, 0.55 * s)),
        beater: w(new THREE.Vector3(-0.55 * s, 0, 0.95 * s)),
        formeOut: w(new THREE.Vector3(0, RAIL_Y, 0.95 * s)),
      };
    },
    update,
    setInside(on) {
      inside = on;
      formeView.setInside(on);
    },
    state: () => press.state() as unknown as Record<string, string | number | boolean>,
    dispose() {
      formeView.dispose();
    },
  };
}
