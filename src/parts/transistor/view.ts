/**
 * The transistor's look, and its Inside view.
 *
 *  - buildTransistorCan: a small metal can on three leads (the TO-18 case of a
 *    switching transistor of about 1960, 5.8 mm across at scale 1). Inside, the
 *    can goes see-through: the chip on its header with two fine bond wires.
 *  - buildTransistorSection: the planar n-p-n transistor cut open, as large as
 *    you like: the n-type collector, the p-type base diffused into it, the n+
 *    emitter diffused into the base, the oxide over all of it with windows for
 *    the aluminium contacts. Electrons (blue) pour from the emitter across the
 *    thin base into the collector, as many as the collector current says; the
 *    base current (amber) comes in at the base contact, a few for many.
 *  - buildDipChip: an integrated circuit in its 14-pin plastic package (the
 *    SN7400N: 19.3 × 6.35 mm, pins 2.54 mm apart). Inside, the plastic goes
 *    see-through and shows the die on its lead frame, bond wires to the pins.
 *  - buildPointContactTransistor: a model of Bardeen and Brattain's first
 *    transistor (December 1947): a slab of germanium on a metal base, a plastic
 *    wedge wrapped in gold foil slit at its point, pressed down by a spring.
 *  - drawTtlDie / drawTtlGate: 2D drawings (for a canvas surface) of a quad
 *    NAND die with its four gates, and of one TTL NAND gate with its live
 *    voltages: the zoom from the chip down to a gate.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { Transistor } from './model';

defineMaterial('tr-can', { color: 0xc7c9cc, metalness: 0.95, roughness: 0.22 });
defineMaterial('tr-header', { color: 0xb08d4a, metalness: 0.85, roughness: 0.35 });
defineMaterial('tr-lead', { color: 0xd8c8a0, metalness: 0.9, roughness: 0.3 });
defineMaterial('tr-gold', { color: 0xe2b33c, metalness: 1, roughness: 0.25 });
defineMaterial('tr-aluminium', { color: 0xd9dde2, metalness: 0.9, roughness: 0.35 });
defineMaterial('tr-oxide', { color: 0x9fd8c8, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.45 });
defineMaterial('tr-n', { color: 0x3c6fb0, metalness: 0.2, roughness: 0.55 });
defineMaterial('tr-n-plus', { color: 0x1f3f7a, metalness: 0.2, roughness: 0.5 });
defineMaterial('tr-p', { color: 0xb0505a, metalness: 0.2, roughness: 0.55 });
defineMaterial('tr-epoxy', { color: 0x161618, metalness: 0.15, roughness: 0.55 });
defineMaterial('tr-germanium', { color: 0x6c6f76, metalness: 0.7, roughness: 0.35 });
defineMaterial('tr-polystyrene', { color: 0xe8ecf0, metalness: 0, roughness: 0.2, transparent: true, opacity: 0.75 });

const tmpM = new THREE.Matrix4();
const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3(1, 1, 1);

function frac(x: number): number {
  return x - Math.floor(x);
}

// --- the can ---------------------------------------------------------------------------------------------

export interface TransistorCanOptions {
  name?: string;
  /** 1 = real size (a TO-18 can 5.8 mm across). */
  scale?: number;
  /** Lead length below the rim, m at scale 1 (default 12 mm). */
  leads?: number;
}

/** A transistor in its metal can, on three leads (emitter, base, collector). */
export function buildTransistorCan(stage: Stage, t: Transistor | null, o: TransistorCanOptions = {}): PartView {
  const g = new THREE.Group();
  g.name = o.name ?? 'transistor';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const leadLen = o.leads ?? 0.012;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0029, 0.0029, 0.0006, 24), mat('tr-can'));
  rim.position.y = leadLen + 0.0003;
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.0009, 0.0006, 0.0008), mat('tr-can'));
  tab.position.set(0.0031, leadLen + 0.0003, 0);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.0048, 24), mat('tr-can'));
  cap.position.y = leadLen + 0.0006 + 0.0024;
  cap.castShadow = true;
  cap.userData.casing = true;
  const header = new THREE.Mesh(new THREE.CylinderGeometry(0.0023, 0.0023, 0.0004, 20), mat('tr-header'));
  header.position.y = leadLen + 0.0008;
  body.add(rim, tab, cap, header);
  // the die on the header, two bond wires
  const die = new THREE.Mesh(new THREE.BoxGeometry(0.0009, 0.00025, 0.0009), mat('silicon'));
  die.position.y = leadLen + 0.0011;
  body.add(die);
  const wire = (x: number) => {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0.0002 * Math.sign(x), leadLen + 0.00125, 0), new THREE.Vector3(x * 0.6, leadLen + 0.0018, 0), new THREE.Vector3(x, leadLen + 0.001, 0.0005)]);
    body.add(new THREE.Mesh(new THREE.TubeGeometry(c, 8, 0.00004, 4), mat('tr-gold')));
  };
  wire(-0.0013);
  wire(0.0013);
  // three leads in a triangle: emitter, base, collector
  const lead = (x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.00023, 0.00023, leadLen, 6), mat('tr-lead'));
    m.position.set(x, leadLen / 2, z);
    body.add(m);
  };
  lead(-0.00127, 0.0007);
  lead(0, -0.0012);
  lead(0.00127, 0.0007);
  stage.tagPart(g, 'transistor', t ? () => t.state() : undefined);
  return {
    partId: 'transistor',
    object: g,
    update() {},
    setInside() {},
    state: t ? () => t.state() : undefined,
    dispose() {},
  };
}

// --- the transistor cut open -------------------------------------------------------------------------------------

export interface TransistorSectionOptions {
  name?: string;
  /** Width of the slab, m (default 0.16). */
  width?: number;
  /** Labels naming the emitter, base and collector (shown in both lenses). */
  labels?: boolean;
  /** Electron dots (default 90). */
  electrons?: number;
  /** The collector current that makes a full stream of electrons, A (default 5 mA). */
  iRef?: number;
}

export interface TransistorSectionView extends PartView {
  /** Animation step for the electrons (seconds of wall time). */
  step(dt: number): void;
  /** Where the leads leave the contacts, in the view's space (for drawing wires to them). */
  readonly contacts: { emitter: THREE.Object3D; base: THREE.Object3D; collector: THREE.Object3D };
}

/** The planar n-p-n transistor cut open: collector, base, emitter, oxide and contacts, with the charge moving. */
export function buildTransistorSection(stage: Stage, t: Transistor, o: TransistorSectionOptions = {}): TransistorSectionView {
  const W = o.width ?? 0.16;
  const k = W / 0.16;
  const g = new THREE.Group();
  g.name = o.name ?? 'transistor-section';
  const D = 0.05 * k; // depth of the slab
  const Hc = 0.05 * k; // collector thickness
  const box = (w: number, h: number, d: number, m: string, x: number, y: number, z = 0) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
    return b;
  };
  // the collector: the n-type crystal, a gold back contact under it
  box(W, 0.004 * k, D, 'tr-gold', 0, 0.002 * k);
  box(W, Hc, D, 'tr-n', 0, 0.004 * k + Hc / 2);
  const top = 0.004 * k + Hc;
  // the base: p-type, diffused down into the top of the collector (drawn standing a hair proud so its colour shows)
  const bw = 0.1 * k;
  const bh = 0.018 * k;
  const bx = -0.015 * k;
  box(bw, bh, D * 1.002, 'tr-p', bx, top - bh / 2 + 0.0002);
  // the emitter: n+, diffused into the base
  const ew = 0.04 * k;
  const eh = 0.008 * k;
  const ex = bx - 0.018 * k;
  box(ew, eh, D * 1.004, 'tr-n-plus', ex, top - eh / 2 + 0.0004);
  // the oxide over the top, and the aluminium contacts through its windows
  const ox = box(W, 0.002 * k, D, 'tr-oxide', 0, top + 0.001 * k + 0.0004);
  ox.castShadow = false;
  const contact = (x: number, w: number, label: string) => {
    const c = box(w, 0.004 * k, D * 0.6, 'tr-aluminium', x, top + 0.003 * k + 0.0004);
    const lead = new THREE.Object3D();
    lead.position.set(x, top + 0.006 * k, 0);
    g.add(lead);
    c.name = label;
    return lead;
  };
  const eC = contact(ex, ew * 0.6, 'emitter contact');
  const bC = contact(bx + bw / 2 - 0.012 * k, 0.014 * k, 'base contact');
  const cC = contact(W / 2 - 0.014 * k, 0.016 * k, 'collector contact');
  // n+ under the collector's top contact, so it makes a good contact
  box(0.02 * k, 0.006 * k, D * 1.003, 'tr-n-plus', W / 2 - 0.014 * k, top - 0.003 * k + 0.0003);
  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels !== false) {
    labels.push(stage.label(eC, 'emitter (n+)', { offset: [0, 0.014 * k, 0], className: 'tr-tag' }));
    labels.push(stage.label(bC, 'base (p)', { offset: [0, 0.014 * k, 0], className: 'tr-tag' }));
    labels.push(stage.label(cC, 'collector (n)', { offset: [0, 0.014 * k, 0], className: 'tr-tag' }));
  }
  // the electrons: from the emitter, down through the base, spreading into the collector; and the base current
  const nE = o.electrons ?? 90;
  const eMat = new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
  const hMat = new THREE.MeshBasicMaterial({ color: FLOW.current, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
  const dotGeo = new THREE.SphereGeometry(0.0011 * k, 8, 6);
  const dots = new THREE.InstancedMesh(dotGeo, eMat, nE);
  dots.frustumCulled = false;
  dots.renderOrder = 6;
  g.add(dots);
  const nH = 12;
  const holes = new THREE.InstancedMesh(dotGeo, hMat, nH);
  holes.frustumCulled = false;
  holes.renderOrder = 6;
  g.add(holes);
  const zf = D / 2 + 0.0015 * k; // just in front of the cut face
  const ph = new Float32Array(nE);
  const xs = new Float32Array(nE);
  const spread = new Float32Array(nE);
  for (let i = 0; i < nE; i++) {
    ph[i] = frac(Math.sin(i * 12.9898) * 43758.5453);
    xs[i] = frac(Math.sin(i * 78.233) * 24634.6345) - 0.5;
    spread[i] = frac(Math.sin(i * 39.346) * 11135.27) - 0.5;
  }
  const hph = new Float32Array(nH).map((_, i) => i / nH);
  const iRef = o.iRef ?? 0.005;
  const yE = top - eh / 2; // emitter middle
  const yB = top - eh - (bh - eh) / 2; // across the base
  const yC = 0.004 * k + Hc * 0.25; // deep in the collector
  const stateFn = () => t.state();
  stage.tagPart(g, 'transistor', stateFn);
  return {
    partId: 'transistor',
    object: g,
    contacts: { emitter: eC, base: bC, collector: cC },
    update() {},
    step(dt) {
      const ic = Math.abs(t.ic);
      const ib = Math.abs(t.ib);
      const pass = Math.min(1, ic / iRef);
      const shown = Math.round(nE * pass);
      for (let i = 0; i < nE; i++) {
        if (i >= shown) {
          tmpM.compose(tmpP.set(0, -1, 0), tmpQ, tmpS.set(0.0001, 0.0001, 0.0001));
          dots.setMatrixAt(i, tmpM);
          continue;
        }
        ph[i] = (ph[i] + dt * 0.55) % 1;
        const u = ph[i];
        const x0 = ex + xs[i] * ew * 0.8;
        let x: number;
        let y: number;
        if (u < 0.35) {
          // across the emitter and the thin base
          const v = u / 0.35;
          x = x0;
          y = yE + (yB - yE) * v;
        } else {
          // swept down into the collector, spreading out toward the collector contact
          const v = (u - 0.35) / 0.65;
          x = x0 + spread[i] * 0.03 * k * v + v * v * (W / 2 - 0.014 * k - x0) * 0.25;
          y = yB + (yC - yB) * Math.min(1, v * 1.4);
          if (v > 0.7) {
            // up the far side to the collector contact
            const w2 = (v - 0.7) / 0.3;
            x = x + (W / 2 - 0.014 * k - x) * w2;
            y = yC + (top - yC) * w2;
          }
        }
        tmpM.compose(tmpP.set(x, y, zf), tmpQ, tmpS.set(1, 1, 1));
        dots.setMatrixAt(i, tmpM);
      }
      dots.instanceMatrix.needsUpdate = true;
      // the base current: a few holes coming in at the base contact (amber), as many as β fewer
      const hShown = ib > 1e-7 ? Math.max(1, Math.round(nH * Math.min(1, (ib * 40) / iRef))) : 0;
      for (let i = 0; i < nH; i++) {
        if (i >= hShown) {
          tmpM.compose(tmpP.set(0, -1, 0), tmpQ, tmpS.set(0.0001, 0.0001, 0.0001));
          holes.setMatrixAt(i, tmpM);
          continue;
        }
        hph[i] = (hph[i] + dt * 0.4) % 1;
        const u = hph[i];
        const x = bx + bw / 2 - 0.012 * k + (ex + ew / 2 - (bx + bw / 2 - 0.012 * k)) * u;
        const y = top - 0.002 * k - (bh - eh) * 0.6 * Math.sin(u * Math.PI);
        tmpM.compose(tmpP.set(x, y, zf), tmpQ, tmpS.set(0.8, 0.8, 0.8));
        holes.setMatrixAt(i, tmpM);
      }
      holes.instanceMatrix.needsUpdate = true;
    },
    setInside() {},
    state: stateFn,
    dispose() {
      eMat.dispose();
      hMat.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

// --- the chip in its package ---------------------------------------------------------------------------------------

export interface DipChipOptions {
  name?: string;
  /** Pins (even): 14 for the SN7400. */
  pins?: number;
  /** The type printed on top. */
  label?: string;
  /** 1 = real size. */
  scale?: number;
  /** State for the Inside card. */
  state?: () => Record<string, unknown>;
}

export interface DipChipView extends PartView {
  /** The die inside (for a label or a camera). */
  readonly die: THREE.Object3D;
}

/** An integrated circuit in its dual in-line plastic package. */
export function buildDipChip(stage: Stage, o: DipChipOptions = {}): DipChipView {
  const pins = o.pins ?? 14;
  const per = pins / 2;
  const pitch = 0.00254;
  const L = per * pitch + 0.0016; // 14 pins: 19.4 mm
  const Wd = 0.00635;
  const Hb = 0.0033;
  const lift = 0.0012; // the body stands on its pins' shoulders
  const g = new THREE.Group();
  g.name = o.name ?? 'chip';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const pkg = new THREE.Mesh(new THREE.BoxGeometry(L, Hb, Wd), mat('tr-epoxy'));
  pkg.position.y = lift + Hb / 2;
  pkg.castShadow = true;
  pkg.userData.casing = true;
  body.add(pkg);
  // the notch at pin 1's end
  const notch = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.0002, 16, 1, false, 0, Math.PI), mat('iron-dark'));
  notch.position.set(-L / 2 + 0.0001, lift + Hb + 0.0001, 0);
  notch.rotation.y = -Math.PI / 2;
  body.add(notch);
  // the printing on top
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 160;
  const cx = cv.getContext('2d')!;
  cx.fillStyle = '#161618';
  cx.fillRect(0, 0, cv.width, cv.height);
  cx.fillStyle = '#d8d4c8';
  cx.font = 'bold 64px "Helvetica Neue", Arial, sans-serif';
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  cx.fillText(o.label ?? 'SN7400N', cv.width / 2, cv.height / 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const printMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  const print = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.8, Wd * 0.5), printMat);
  print.rotation.x = -Math.PI / 2;
  print.position.y = lift + Hb + 0.00005;
  print.userData.casing = true;
  body.add(print);
  // the pins: out of the sides, bent down
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < per; i++) {
      const x = -L / 2 + 0.0008 + pitch / 2 + i * pitch;
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.0013, 0.00025, 0.0008), mat('tr-lead'));
      shoulder.position.set(x, lift + Hb * 0.45, s * (Wd / 2 + 0.0004));
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.0005, lift + Hb * 0.45, 0.00025), mat('tr-lead'));
      leg.position.set(x, (lift + Hb * 0.45) / 2, s * (Wd / 2 + 0.0008));
      body.add(shoulder, leg);
    }
  }
  // inside: the die on the lead frame, bond wires to the pins
  const die = new THREE.Mesh(new THREE.BoxGeometry(0.0016, 0.0003, 0.0016), mat('silicon'));
  die.position.y = lift + Hb / 2;
  body.add(die);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.0001, 0.0024), mat('tr-lead'));
  pad.position.y = lift + Hb / 2 - 0.0002;
  body.add(pad);
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < per; i++) {
      const x = -L / 2 + 0.0008 + pitch / 2 + i * pitch;
      const a = new THREE.Vector3((i - (per - 1) / 2) * 0.0002, lift + Hb / 2 + 0.00016, s * 0.0007);
      const b = new THREE.Vector3(x * 0.75, lift + Hb / 2 + 0.0003, s * (Wd / 2 - 0.0009));
      const c = new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.0005, 0)), b]);
      body.add(new THREE.Mesh(new THREE.TubeGeometry(c, 8, 0.000025, 3), mat('tr-gold')));
    }
  }
  stage.tagPart(g, 'integrated-circuit', o.state);
  return {
    partId: 'integrated-circuit',
    object: g,
    die,
    update() {},
    setInside() {},
    state: o.state as (() => Record<string, string | number | boolean>) | undefined,
    dispose() {
      tex.dispose();
      printMat.dispose();
    },
  };
}

// --- Bardeen and Brattain's first transistor (a model) ------------------------------------------------------------------

/** A model of the point-contact transistor of December 1947, about 4 cm tall at scale 1 (static). */
export function buildPointContactTransistor(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.name = 'point-contact-transistor';
  const s = new THREE.Group();
  s.scale.setScalar(scale);
  g.add(s);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.004, 24), mat('brass'));
  base.position.y = 0.002;
  s.add(base);
  const ge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.002, 0.008), mat('tr-germanium'));
  ge.position.y = 0.005;
  s.add(ge);
  // the plastic wedge, point down, gold foil on its two lower faces, slit at the point
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(-0.007, 0.012);
  shape.lineTo(0.007, 0.012);
  shape.lineTo(0, 0);
  const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false });
  wedgeGeo.translate(0, 0, -0.002);
  const wedge = new THREE.Mesh(wedgeGeo, mat('tr-polystyrene'));
  wedge.position.y = 0.006;
  s.add(wedge);
  for (const side of [-1, 1]) {
    const foil = new THREE.Mesh(new THREE.BoxGeometry(0.0002, 0.0135, 0.0041), mat('tr-gold'));
    foil.position.set(side * 0.0035, 0.006 + 0.006, 0);
    foil.rotation.z = side * Math.atan2(0.007, 0.012);
    s.add(foil);
  }
  // the spring pressing the wedge down, on a post
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.03, 10), mat('brass-dark'));
  post.position.set(0.009, 0.019, 0);
  s.add(post);
  const spring = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.009, 0.033, 0), new THREE.Vector3(0.004, 0.031, 0), new THREE.Vector3(0, 0.024, 0), new THREE.Vector3(0, 0.0185, 0)]), 16, 0.0004, 5),
    mat('steel'),
  );
  s.add(spring);
  // leads
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(side * 0.006, 0.016, 0.002), new THREE.Vector3(side * 0.011, 0.012, 0.006), new THREE.Vector3(side * 0.012, 0.004, 0.01)]), 10, 0.0003, 4),
      mat('copper'),
    );
    s.add(w);
  }
  return g;
}

// --- 2D: the die and one gate ------------------------------------------------------------------------------------------------

export interface DieGateLevels {
  inputs: boolean[];
  out: boolean;
  /** This gate is the one wired to the bench (drawn lit). */
  active?: boolean;
}

/**
 * A quad two-input NAND die, drawn (not to any measured scale): 14 bond pads
 * round the edge (pin 7 ground, pin 14 +5 V, as the SN7400's pin-out), four
 * gates each of four transistors, a diode and four resistors, the aluminium
 * wiring between them. Lit lines are high (1).
 */
export function drawTtlDie(ctx: CanvasRenderingContext2D, W: number, H: number, gates: DieGateLevels[]): void {
  ctx.save();
  ctx.fillStyle = '#5d6577';
  ctx.fillRect(0, 0, W, H);
  // a faint crystal texture
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 400; i++) ctx.fillRect(frac(Math.sin(i * 12.9) * 4375.5) * W, frac(Math.sin(i * 78.2) * 2463.6) * H, 2, 2);
  const m = W * 0.06;
  const pad = W * 0.055;
  // bond pads: 7 along the bottom (pins 1–7 left to right), 7 along the top (pins 14–8)
  const padX = (i: number) => m + pad / 2 + (i * (W - 2 * m - pad)) / 6;
  const pins: Record<number, { x: number; y: number }> = {};
  for (let i = 0; i < 7; i++) {
    pins[1 + i] = { x: padX(i), y: H - m - pad / 2 };
    pins[14 - i] = { x: padX(i), y: m + pad / 2 };
  }
  const high = (v: boolean) => (v ? '#ffd27a' : '#c9ccd2');
  const line = (pts: [number, number][], color: string, w = W * 0.009) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.stroke();
  };
  // power rails
  line([[pins[14].x, pins[14].y], [pins[14].x, H * 0.24], [W - m * 1.3, H * 0.24]], '#e07a5f', W * 0.012);
  line([[pins[7].x, pins[7].y], [pins[7].x, H * 0.76], [m * 1.3, H * 0.76]], '#9aa3ad', W * 0.012);
  // the SN7400 pin-out: gate 1: 1A 1B 1Y = 1 2 3; gate 2: 4 5 6; gate 3: 9 10 8; gate 4: 12 13 11
  const pinOut = [
    { a: 1, b: 2, y: 3 },
    { a: 4, b: 5, y: 6 },
    { a: 9, b: 10, y: 8 },
    { a: 12, b: 13, y: 11 },
  ];
  // gates 1 and 2 by pins 1–7 (the bottom edge), gates 4 and 3 by pins 14–8 (the top edge)
  const cw = W * 0.3;
  const ch = H * 0.36;
  const cellAt = [
    { x: W * 0.13, top: false },
    { x: W * 0.56, top: false },
    { x: W * 0.56, top: true },
    { x: W * 0.13, top: true },
  ];
  gates.slice(0, 4).forEach((gt, k) => {
    const p = pinOut[k];
    const top = cellAt[k].top;
    const cell = { x: cellAt[k].x, y: top ? H * 0.27 : H * 0.53 };
    // the cell: transistors (squares), the diode, resistors (meanders)
    ctx.fillStyle = gt.active ? 'rgba(255, 210, 122, 0.10)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(cell.x, cell.y, cw, ch * 0.55);
    const tr = (x: number, y: number, on: boolean) => {
      ctx.fillStyle = '#8a6d9e';
      ctx.fillRect(x, y, cw * 0.16, ch * 0.13);
      ctx.fillStyle = on ? '#6fd3ff' : '#3a3f4c';
      ctx.fillRect(x + cw * 0.04, y + ch * 0.035, cw * 0.08, ch * 0.06);
    };
    const res = (x: number, y: number) => {
      ctx.strokeStyle = '#b07a52';
      ctx.lineWidth = W * 0.005;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) ctx.lineTo(x + i * cw * 0.025, y + (i % 2 ? ch * 0.07 : 0));
      ctx.stroke();
    };
    const allIn = gt.inputs.every(Boolean);
    tr(cell.x + cw * 0.05, cell.y + ch * 0.06, !allIn); // Q1
    tr(cell.x + cw * 0.3, cell.y + ch * 0.06, allIn); // Q2
    tr(cell.x + cw * 0.55, cell.y + ch * 0.06, !allIn && gt.out); // Q3
    tr(cell.x + cw * 0.55, cell.y + ch * 0.3, allIn); // Q4
    ctx.fillStyle = '#7a8a5a';
    ctx.fillRect(cell.x + cw * 0.8, cell.y + ch * 0.08, cw * 0.1, ch * 0.08); // D1
    res(cell.x + cw * 0.05, cell.y + ch * 0.36);
    res(cell.x + cw * 0.3, cell.y + ch * 0.36);
    res(cell.x + cw * 0.05, cell.y + ch * 0.46);
    res(cell.x + cw * 0.78, cell.y + ch * 0.36);
    // wiring to the pads: the inputs and the output
    const pa = pins[p.a];
    const pb = pins[p.b];
    const py = pins[p.y];
    const yIn = top ? cell.y - ch * 0.02 : cell.y + ch * 0.58;
    line([[pa.x, pa.y], [pa.x, yIn], [cell.x + cw * 0.08, yIn], [cell.x + cw * 0.08, cell.y + ch * (top ? 0.06 : 0.19)]], high(gt.inputs[0]));
    line([[pb.x, pb.y], [pb.x, yIn + (top ? -ch * 0.05 : ch * 0.05)], [cell.x + cw * 0.16, yIn + (top ? -ch * 0.05 : ch * 0.05)], [cell.x + cw * 0.16, cell.y + ch * (top ? 0.06 : 0.19)]], high(gt.inputs[1]));
    line([[cell.x + cw * 0.9, cell.y + ch * 0.2], [cell.x + cw * 0.97, cell.y + ch * 0.2], [cell.x + cw * 0.97, top ? cell.y - ch * 0.1 : cell.y + ch * 0.7], [py.x, top ? cell.y - ch * 0.1 : cell.y + ch * 0.7], [py.x, py.y]], high(gt.out));
    ctx.fillStyle = gt.active ? '#ffd27a' : 'rgba(255,255,255,0.55)';
    ctx.font = `${Math.round(H * 0.035)}px sans-serif`;
    ctx.fillText(`gate ${k + 1}`, cell.x + cw * 0.3, cell.y + ch * 0.53);
  });
  // the pads, with their pin numbers
  for (let n = 1; n <= 14; n++) {
    const pp = pins[n];
    ctx.fillStyle = '#cfd3d8';
    ctx.fillRect(pp.x - pad / 2, pp.y - pad / 2, pad, pad);
    ctx.fillStyle = '#20232a';
    ctx.font = `${Math.round(pad * 0.5)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), pp.x, pp.y);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

/** The live state of one TTL NAND gate, for drawTtlGate. */
export interface TtlGateLevels {
  inputs: { volts: number; high: boolean }[];
  out: { volts: number; high: boolean };
  q1: boolean;
  q2: boolean;
  q3: boolean;
  q4: boolean;
  /** Node voltages to print: Q1 base, Q2 base, Q2 collector, Q2 emitter. */
  b1: number;
  b2: number;
  c2: number;
  e2: number;
  mW: number;
}

/** One TTL NAND gate's schematic with its live voltages: a transistor drawn bright is conducting. */
export function drawTtlGate(ctx: CanvasRenderingContext2D, W: number, H: number, s: TtlGateLevels): void {
  ctx.save();
  ctx.fillStyle = '#14161c';
  ctx.fillRect(0, 0, W, H);
  const u = W / 100;
  const v = H / 70;
  const wire = (pts: [number, number][], hot = false) => {
    ctx.strokeStyle = hot ? '#ffd27a' : '#aeb6c2';
    ctx.lineWidth = u * 0.45;
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * u, pts[0][1] * v);
    for (const p of pts.slice(1)) ctx.lineTo(p[0] * u, p[1] * v);
    ctx.stroke();
  };
  const text = (t: string, x: number, y: number, color = '#e8e2d4', size = 3.2, align: CanvasTextAlign = 'left') => {
    ctx.fillStyle = color;
    ctx.font = `${Math.round(size * u)}px sans-serif`;
    ctx.textAlign = align;
    ctx.fillText(t, x * u, y * v);
  };
  const resistor = (x: number, y0: number, y1: number, label: string) => {
    wire([[x, y0], [x, y0 + 2]]);
    ctx.strokeStyle = '#e0a060';
    ctx.lineWidth = u * 0.45;
    ctx.beginPath();
    const n = 6;
    for (let i = 0; i <= n; i++) ctx.lineTo((x + (i % 2 ? 1.2 : -1.2) * (i > 0 && i < n ? 1 : 0)) * u, (y0 + 2 + ((y1 - y0 - 4) * i) / n) * v);
    ctx.stroke();
    wire([[x, y1 - 2], [x, y1]]);
    text(label, x + 2, (y0 + y1) / 2 + 1, '#e0a060', 2.6);
  };
  // an n-p-n transistor: base from the left at (x, y), collector up, emitter down; on = bright
  const npn = (x: number, y: number, on: boolean, name: string, emitters = 1) => {
    ctx.strokeStyle = on ? '#6fd3ff' : '#6b7280';
    ctx.lineWidth = u * 0.6;
    ctx.beginPath();
    ctx.moveTo(x * u, (y - 3) * v);
    ctx.lineTo(x * u, (y + 3) * v);
    ctx.stroke();
    ctx.lineWidth = u * 0.45;
    ctx.beginPath();
    ctx.moveTo(x * u, (y - 1.5) * v);
    ctx.lineTo((x + 3) * u, (y - 4) * v);
    for (let k = 0; k < emitters; k++) {
      ctx.moveTo(x * u, (y + 1 + k * 1.2) * v);
      ctx.lineTo((x + 3) * u, (y + 4 + k * 1.2) * v);
    }
    ctx.stroke();
    if (on) {
      ctx.fillStyle = 'rgba(111, 211, 255, 0.15)';
      ctx.beginPath();
      ctx.arc((x + 1.5) * u, y * v, 5 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    text(name, x - 1, y - 5, on ? '#6fd3ff' : '#9aa3ad', 2.8, 'right');
  };
  const vcc = 8;
  const gnd = 64;
  wire([[6, vcc], [94, vcc]], true);
  text('+5 V', 2, vcc - 2, '#e07a5f', 3);
  wire([[6, gnd], [94, gnd]]);
  text('ground', 2, gnd + 4, '#9aa3ad', 3);
  // R1 and Q1 (multi-emitter, inputs from the left)
  resistor(22, vcc, 24, '4 kΩ');
  wire([[22, 24], [22, 30], [19, 30]], s.b1 > 1.4);
  npn(19, 33, s.q1, 'Q1', 2);
  wire([[22, 37], [26, 37]]);
  s.inputs.forEach((inp, i) => {
    const y = 37 + i * 1.2 + (i ? 1.6 : 0);
    wire([[22, y], [3, y]], inp.high);
    text(`${'AB'[i]} ${inp.volts.toFixed(1)} V`, 3, y + (i ? 3.6 : -1.4), inp.high ? '#ffd27a' : '#9aa3ad', 2.8);
  });
  // Q1's collector to Q2's base
  wire([[22, 30.5], [34, 30.5], [34, 33], [40, 33]], s.b2 > 1.0);
  // R2, Q2, R3
  resistor(43, vcc, 25, '1.6 kΩ');
  npn(40, 33, s.q2, 'Q2');
  wire([[43, 25], [43, 29]], s.c2 > 1.4);
  wire([[43, 37], [43, 44]], s.e2 > 0.5);
  resistor(43, 44, gnd, '1 kΩ');
  // R4, Q3, the diode, Q4, the output
  resistor(68, vcc, 20, '130 Ω');
  wire([[43, 27], [58, 27], [58, 25], [65, 25]], s.c2 > 1.4);
  npn(65, 25, s.q3, 'Q3');
  wire([[68, 20], [68, 22]]);
  wire([[68, 29], [68, 32]], s.q3);
  // the diode (a triangle pointing down)
  ctx.fillStyle = s.q3 ? '#ffd27a' : '#aeb6c2';
  ctx.beginPath();
  ctx.moveTo(66 * u, 32 * v);
  ctx.lineTo(70 * u, 32 * v);
  ctx.lineTo(68 * u, 35 * v);
  ctx.closePath();
  ctx.fill();
  wire([[66, 35], [70, 35]]);
  text('D1', 71, 34.5, '#9aa3ad', 2.6);
  wire([[68, 35], [68, 44]], s.out.high);
  wire([[43, 46], [58, 46], [58, 50], [65, 50]], s.e2 > 0.5);
  npn(65, 50, s.q4, 'Q4');
  wire([[68, 44], [68, 46]], s.out.high);
  wire([[68, 54], [68, gnd]]);
  wire([[68, 44], [92, 44]], s.out.high);
  text(`Y ${s.out.volts.toFixed(2)} V = ${s.out.high ? 1 : 0}`, 92, 41, s.out.high ? '#ffd27a' : '#9aa3ad', 3.2, 'right');
  text(`${s.mW.toFixed(1)} mW`, 92, 60, '#e8e2d4', 3, 'right');
  text('one NAND gate of the chip (SN7400)', 50, 4.5, '#e8e2d4', 3.2, 'center');
  ctx.restore();
}
