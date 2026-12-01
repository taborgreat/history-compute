/**
 * The distributor's look, and its Inside view: an ebonite faceplate standing
 * upright on the clockwork that drives it, with concentric brass rings. A
 * divided ring's segments are the contacts (keys, magnets, the correcting
 * currents); a continuous ring goes to the line. A brush arm turns over them
 * counter-clockwise (as Baudot's did, seen from the front) carrying a pair of
 * brushes joined together, so each segment in turn is joined to the line.
 * Below, the governor spins at several times the brushes' speed; on a
 * corrected distributor the correcting magnet sits beside it with the paper
 * vane that flicks each time it works (Hodge and D'Rozario, ch. VII).
 *
 * Inside: every contact glows in the colour the station gives it while the
 * brush is on it (or whenever the station says), so the sweep and the sectors
 * read at a glance. About 30 cm tall at scale 1. No station logic here.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import { bindingPost, block } from '../wire/view';
import type { Distributor } from './model';

defineMaterial('distributor-ebonite', { color: 0x1b1816, metalness: 0.1, roughness: 0.32 });
defineMaterial('distributor-iron', { color: 0x3a3d40, metalness: 0.65, roughness: 0.5 });

export interface DistributorArc {
  /** Start and end, in turns from the top (0 = 12 o'clock), in the direction the brush turns. */
  from: number;
  to: number;
  /** Its colour in the Inside lens (the role it plays: a sector, a correcting current). */
  color?: THREE.ColorRepresentation;
}

export interface DistributorRing {
  /** Mean radius and width, m. */
  radius: number;
  width: number;
  /** The contacts of a divided ring; leave out for a continuous ring. */
  arcs?: DistributorArc[];
  /** A label in the Inside lens ('keys', 'to the line'). */
  label?: string;
}

export interface DistributorViewOptions {
  /** Object name, for the version glow and tours ('distributor'). */
  name?: string;
  /** Shown above it in the Inside lens ('Paris distributor'). */
  title?: string;
  /** Faceplate radius, m (default 0.13). */
  plateRadius?: number;
  rings: DistributorRing[];
  /** Radii the brushes ride on (default: every ring's radius). */
  brushes?: number[];
  /**
   * How lit contact `arc` of ring `ring` is now, and in what colour; null for
   * dark. Read every frame in the Inside lens. Default: lit while the brush is on it.
   */
  glow?: (ring: number, arc: number, lit: boolean) => { color: THREE.ColorRepresentation; level: number } | null;
  /** A correcting magnet with its paper vane beside the governor. */
  corrector?: boolean;
  /** Governor turns per brush turn (Hodge and D'Rozario: 7). */
  governorRatio?: number;
}

export interface DistributorView extends PartView {
  /** The line's binding post on the base. */
  readonly terminal: THREE.Object3D;
  /** The faceplate's centre, in the view's own space. */
  readonly plateCenter: THREE.Vector3;
  /** The brush arm (for labels and camera targets). */
  readonly arm: THREE.Object3D;
}

const BASE_W = 0.3;
const BASE_H = 0.15;
const BASE_D = 0.22;

/** turns from the top, counter-clockwise, to a RingGeometry theta (from +x, counter-clockwise) */
const theta = (turns: number) => Math.PI / 2 + turns * Math.PI * 2;

export function buildDistributorView(stage: Stage, d: Distributor, o: DistributorViewOptions): DistributorView {
  const g = new THREE.Group();
  g.name = o.name ?? 'distributor';
  const R = o.plateRadius ?? 0.13;

  // ---- the clockwork case -------------------------------------------------------------------
  const base = block(BASE_W, BASE_H, BASE_D, 'distributor-iron');
  base.userData.casing = true;
  g.add(base);
  const plinth = block(BASE_W + 0.02, 0.012, BASE_D + 0.02, 'walnut');
  g.add(plinth);
  // the gear train seen through the case in the Inside lens
  const train = new THREE.Group();
  for (const [x, y, r] of [
    [-0.06, 0.07, 0.04],
    [0.02, 0.09, 0.03],
    [0.08, 0.06, 0.022],
  ] as const) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.006, 28), mat('brass'));
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(x, y, 0.02);
    train.add(wheel);
  }
  train.visible = false;
  g.add(train);

  // ---- the faceplate on its bracket ------------------------------------------------------------
  const cy = BASE_H + R + 0.012;
  const plateZ = 0.03;
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, cy - BASE_H, 0.03), mat('distributor-iron'));
  bracket.position.set(0, BASE_H + (cy - BASE_H) / 2, plateZ - 0.03);
  bracket.castShadow = true;
  g.add(bracket);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.014, 64), mat('distributor-ebonite'));
  plate.rotation.x = Math.PI / 2;
  plate.position.set(0, cy, plateZ);
  plate.castShadow = true;
  g.add(plate);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0035, 8, 64), mat('brass-dark'));
  rim.position.set(0, cy, plateZ + 0.006);
  g.add(rim);
  const face = plateZ + 0.0075;

  // ---- the rings ------------------------------------------------------------------------------
  type ArcMesh = { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; ring: number; arc: number; from: number; to: number };
  const arcs: ArcMesh[] = [];
  const brass = mat('brass');
  o.rings.forEach((ring, ri) => {
    const r0 = ring.radius - ring.width / 2;
    const r1 = ring.radius + ring.width / 2;
    if (!ring.arcs) {
      const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 96, 1), brass);
      m.position.set(0, cy, face + 0.0006);
      g.add(m);
      return;
    }
    // a thin strip of ebonite shows between contacts
    const gap = Math.min(0.0025 / (Math.PI * 2 * ring.radius), 0.15 / Math.max(1, ring.arcs.length));
    ring.arcs.forEach((a, ai) => {
      const from = a.from + gap / 2;
      const to = a.to - gap / 2;
      if (to <= from) return;
      const material = brass.clone();
      material.name = ''; // owned, not the library's
      const geo = new THREE.RingGeometry(r0, r1, Math.max(4, Math.round((to - from) * 160)), 1, theta(from), (to - from) * Math.PI * 2);
      const m = new THREE.Mesh(geo, material);
      m.position.set(0, cy, face + 0.0008);
      g.add(m);
      arcs.push({ mesh: m, material, ring: ri, arc: ai, from: a.from, to: a.to });
    });
  });

  // ---- the brush arm ----------------------------------------------------------------------------
  const radii = o.brushes ?? o.rings.map((r) => r.radius);
  const rMax = Math.max(...radii, R * 0.5);
  const arm = new THREE.Group();
  arm.position.set(0, cy, face + 0.006);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, rMax + 0.012, 0.004), mat('brass'));
  bar.position.y = (rMax + 0.012) / 2 - 0.006;
  bar.castShadow = true;
  const counter = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 0.006), mat('brass-dark'));
  counter.position.y = -0.028;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 20), mat('nickel'));
  hub.rotation.x = Math.PI / 2;
  arm.add(bar, counter, hub);
  for (const r of radii) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.004, 0.006), mat('copper'));
    tip.position.set(0, r, -0.0035);
    arm.add(tip);
  }
  g.add(arm);
  // the brush's contact point glows in the Inside lens
  const sparkMat = new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.9, toneMapped: false });
  const sparks = radii.map((r) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 10, 8), sparkMat);
    s.position.set(0, r, 0.001);
    s.visible = false;
    arm.add(s);
    return s;
  });

  // ---- the governor: a spinning weight on springs, beside the case ---------------------------------
  const governor = new THREE.Group();
  governor.position.set(BASE_W / 2 + 0.018, BASE_H * 0.62, 0);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 8), mat('steel'));
  axle.rotation.z = Math.PI / 2;
  governor.add(axle);
  const flyer = new THREE.Group();
  for (const s of [1, -1]) {
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.004), mat('steel'));
    rod.position.set(0.006, (s * 0.05) / 2, 0);
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.014), mat('brass'));
    weight.position.set(0.006, s * 0.034, 0);
    flyer.add(rod, weight);
  }
  governor.add(flyer);
  g.add(governor);

  // ---- the correcting magnet and its paper vane ---------------------------------------------------------
  let vane: THREE.Object3D | null = null;
  let corrArm: THREE.Object3D | null = null;
  if (o.corrector) {
    const c = new THREE.Group();
    c.name = 'corrector';
    c.position.set(-BASE_W / 2 + 0.05, BASE_H, BASE_D / 2 - 0.05);
    for (const x of [-0.012, 0.012]) {
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 16), mat('copper-coil'));
      coil.position.set(x, 0.017, 0);
      coil.castShadow = true;
      c.add(coil);
    }
    corrArm = new THREE.Group();
    corrArm.position.set(0, 0.036, 0);
    const armature = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.004, 0.012), mat('iron'));
    corrArm.add(armature);
    c.add(corrArm);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.04, 6), mat('steel'));
    post.position.set(0.026, 0.02, 0);
    c.add(post);
    vane = new THREE.Group();
    vane.position.set(0.026, 0.04, 0);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.014), new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.95, side: THREE.DoubleSide }));
    paper.position.set(0.013, 0.004, 0);
    vane.add(paper);
    c.add(vane);
    g.add(c);
  }

  // ---- the line terminal ------------------------------------------------------------------------------
  const post = bindingPost();
  post.position.set(-BASE_W / 2 + 0.03, BASE_H, -BASE_D / 2 + 0.03);
  g.add(post);
  const terminal = new THREE.Object3D();
  terminal.position.set(-BASE_W / 2 + 0.03, BASE_H + 0.016, -BASE_D / 2 + 0.03);
  g.add(terminal);

  // ---- labels and the Inside card ---------------------------------------------------------------------
  const labels: ReturnType<Stage['label']>[] = [];
  const top = new THREE.Object3D();
  top.position.set(0, cy + R + 0.03, plateZ);
  g.add(top);
  if (o.title) labels.push(stage.label(top, o.title, { inside: true }));
  o.rings.forEach((ring) => {
    if (!ring.label) return;
    const at = new THREE.Object3D();
    at.position.set(-ring.radius * 0.72, cy - ring.radius * 0.72, face + 0.004);
    g.add(at);
    labels.push(stage.label(at, ring.label, { inside: true, offset: [-0.02, -0.01, 0], className: 'dist-ring-label' }));
  });
  const stateFn = () => d.state();
  stage.tagPart(g, 'distributor', stateFn);

  let inside = false;
  const ratio = o.governorRatio ?? 7;
  const plateCenter = new THREE.Vector3(0, cy, face);
  return {
    partId: 'distributor',
    object: g,
    terminal,
    plateCenter,
    arm,
    update() {
      const now = d.sim.now;
      const a = d.angle(now);
      arm.rotation.z = a * Math.PI * 2;
      flyer.rotation.x = a * Math.PI * 2 * ratio;
      const frac = a - Math.floor(a);
      for (const am of arcs) {
        const lit = frac >= am.from && frac < am.to;
        const gl = inside ? (o.glow ? o.glow(am.ring, am.arc, lit) : lit ? { color: FLOW.signal, level: 1 } : null) : null;
        if (gl && gl.level > 0.01) {
          am.material.emissive.set(gl.color);
          am.material.emissiveIntensity = 0.25 + 1.2 * Math.min(1, gl.level);
        } else am.material.emissiveIntensity = 0;
      }
      for (const s of sparks) s.visible = inside;
      if (vane && corrArm) {
        const since = d.lastRetard === null ? Infinity : now - d.lastRetard;
        // the armature snaps down and the vane swings for a moment each time the corrector works
        const k = since < 40_000 ? 1 - since / 40_000 : 0;
        corrArm.rotation.z = -0.12 * k;
        vane.rotation.y = 1.1 * k;
      }
    },
    setInside(on) {
      inside = on;
      train.visible = on;
      if (!on) for (const am of arcs) am.material.emissiveIntensity = 0;
    },
    state: stateFn,
    dispose() {
      for (const am of arcs) am.material.dispose();
      sparkMat.dispose();
      for (const l of labels) l.dispose();
    },
  };
}
