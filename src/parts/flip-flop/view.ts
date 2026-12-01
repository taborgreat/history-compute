/**
 * The flip-flop's look, and its Inside view: a small steel chassis carrying the
 * two triodes (one 6SN7 bottle, or two separate tubes as in 1918), the two
 * plate resistors at the back, the two coupling resistors crossed between them
 * (each plate to the other tube's grid: the X that makes it hold), and in
 * front a neon lamp for each tube, lit while that tube conducts, with the
 * input terminals SET, TRIGGER and RESET.
 *
 * Inside: the electrons in the conducting tube; the current from B+ through
 * each plate resistor, and through the crossed resistors into the grids. A
 * change-over is drawn across its microsecond (watch it at 1/1000000×).
 *
 * About 12 cm wide at scale 1. buildCounterView lays flip-flops in a row, most
 * significant on the left, as binary is written.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import { buildTubeView, type TubeView } from '../tube/view';
import { bindingPost, block, WireRun, type V3 } from '../wire/view';
import type { BinaryCounter, FlipFlop } from './model';

defineMaterial('ff-chassis', { color: 0x8e9296, metalness: 0.6, roughness: 0.42 });
defineMaterial('ff-resistor', { color: 0x6b4a32, metalness: 0, roughness: 0.6 });
defineMaterial('ff-neon-off', { color: 0x9a8a7a, metalness: 0, roughness: 0.3, transparent: true, opacity: 0.7 });

export interface FlipFlopViewOptions {
  name?: string;
  scale?: number;
  /** One twin-triode bottle (default, as ENIAC's 6SN7s) or two separate tubes (as Eccles and Jordan's of 1918). */
  twin?: boolean;
  /** Inside labels. */
  labels?: boolean;
  /** Captions under the neon lamps (default '0' and '1'). */
  neonLabels?: [string, string];
  /** Show the input terminals in front (default true). */
  terminals?: boolean;
}

export interface FlipFlopView extends PartView {
  readonly tubes: TubeView[];
  /** Input terminals' tops (in the view's space): set (A's grid), trigger, reset (B's grid). */
  readonly inputs: { set: THREE.Object3D; trigger: THREE.Object3D; reset: THREE.Object3D };
  /** The neon lamps' objects (A side, B side). */
  readonly neons: [THREE.Object3D, THREE.Object3D];
  step(dt: number): void;
}

const W = 0.12;
const D = 0.075;
const H = 0.02;

/** A carbon resistor lying between two points on the chassis top, with colour bands. */
function resistor(from: THREE.Vector3, to: THREE.Vector3, bands: number[]): THREE.Group {
  const g = new THREE.Group();
  const len = from.distanceTo(to);
  const bodyLen = Math.min(0.018, len * 0.55);
  const dir = to.clone().sub(from).normalize();
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.0004, 0.0004, len, 5), mat('copper'));
  lead.position.copy(mid);
  lead.quaternion.copy(q);
  const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, bodyLen, 10), mat('ff-resistor'));
  bodyM.position.copy(mid);
  bodyM.quaternion.copy(q);
  bodyM.castShadow = true;
  g.add(lead, bodyM);
  bands.forEach((c, i) => {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.00235, 0.00235, 0.0012, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
    band.position.copy(mid).add(dir.clone().multiplyScalar(-bodyLen / 2 + 0.003 + i * 0.0026));
    band.quaternion.copy(q);
    g.add(band);
  });
  return g;
}

const BANDS_20K = [0xd02020, 0x111111, 0xff8c00]; // red black orange
const BANDS_100K = [0x8b4513, 0x111111, 0xffd700]; // brown black yellow

export function buildFlipFlopView(stage: Stage, ff: FlipFlop, o: FlipFlopViewOptions = {}): FlipFlopView {
  const g = new THREE.Group();
  g.name = o.name ?? 'flip-flop';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const chassis = block(W, H, D, 'ff-chassis');
  body.add(chassis);
  const twin = o.twin ?? true;
  const tubes: TubeView[] = [];
  const tz = -0.008;
  if (twin) {
    const tv = buildTubeView(stage, [ff.tubes[0], ff.tubes[1]], { name: `${g.name} tubes`, electrons: 50 });
    tv.object.position.set(0, H, tz);
    body.add(tv.object);
    tubes.push(tv);
  } else {
    for (const [i, x] of [
      [0, -0.026],
      [1, 0.026],
    ] as [0 | 1, number][]) {
      const tv = buildTubeView(stage, ff.tubes[i], { name: `${g.name} tube ${i ? 'B' : 'A'}`, electrons: 45 });
      tv.object.position.set(x, H, tz);
      body.add(tv.object);
      tubes.push(tv);
    }
  }
  // points on the chassis top: the plate and grid pins of each tube, the B+ strip at the back
  const y = H + 0.0015;
  const px = (i: 0 | 1) => (twin ? (i ? 0.011 : -0.011) : i ? 0.026 + 0.012 : -0.026 - 0.012);
  const plate = (i: 0 | 1) => new THREE.Vector3(px(i), y, tz - 0.014);
  const grid = (i: 0 | 1) => new THREE.Vector3(px(i), y, tz + 0.014);
  const bplus = (i: 0 | 1) => new THREE.Vector3(i ? 0.05 : -0.05, y, -0.031);
  // B+ strip at the back
  const strip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.0015, 0.004), mat('brass'));
  strip.position.set(0, y, -0.031);
  body.add(strip);
  // plate loads (20 kΩ) and the crossed coupling resistors (100 kΩ)
  for (const i of [0, 1] as const) {
    body.add(resistor(bplus(i), plate(i), BANDS_20K));
    const other = (1 - i) as 0 | 1;
    const a = plate(i).clone().setY(y + (i ? 0.004 : 0.008));
    const b = grid(other).clone().setY(y + (i ? 0.004 : 0.008));
    body.add(resistor(a, b, BANDS_100K));
  }
  // the neon lamps in front
  const neonMats: THREE.MeshStandardMaterial[] = [];
  const neons = ([0, 1] as const).map((i) => {
    const n = new THREE.Group();
    n.name = `${g.name} neon ${i ? 'B' : 'A'}`;
    n.position.set(i ? 0.03 : -0.03, H, 0.026);
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.004, 0.004, 12), mat('bakelite'));
    holder.position.y = 0.002;
    const m = glowMaterial(0xff5a1f, 0);
    m.color.setHex(0x8a7466);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 14, 10), m);
    bulb.position.y = 0.0068;
    bulb.scale.y = 1.35;
    n.add(holder, bulb);
    body.add(n);
    neonMats.push(m);
    return n;
  }) as [THREE.Group, THREE.Group];
  const lights = neons.map((n) => {
    const l = new THREE.PointLight(0xff5a1f, 0, 0.12, 2);
    l.position.set(0, 0.008, 0);
    n.add(l);
    return l;
  });
  const capt = o.neonLabels ?? ['0', '1'];
  const labels: ReturnType<Stage['label']>[] = [];
  neons.forEach((n, i) => labels.push(stage.label(n, capt[i], { offset: [0, 0.019, 0], className: 'ff-neon-tag' })));
  // input terminals
  const term = (x: number, name: string) => {
    const t = bindingPost(0.01, 0.0028);
    t.position.set(x, H, D / 2 - 0.006);
    body.add(t);
    const top = new THREE.Object3D();
    top.position.set(x, H + 0.01, D / 2 - 0.006);
    top.name = name;
    body.add(top);
    return top;
  };
  const show = o.terminals !== false;
  const inputs = show ? { set: term(-0.05, 'set'), trigger: term(0, 'trigger'), reset: term(0.05, 'reset') } : { set: new THREE.Object3D(), trigger: new THREE.Object3D(), reset: new THREE.Object3D() };
  if (show && o.labels !== false) {
    labels.push(stage.label(inputs.set, 'set', { offset: [0, 0.008, 0.006], className: 'ff-term-tag' }));
    labels.push(stage.label(inputs.trigger, 'trigger', { offset: [0, 0.008, 0.006], className: 'ff-term-tag' }));
    labels.push(stage.label(inputs.reset, 'reset', { offset: [0, 0.008, 0.006], className: 'ff-term-tag' }));
  }
  // Inside: the currents
  const runs: WireRun[] = [];
  const route = (pts: THREE.Vector3[], current: () => number, iRef: number, color: THREE.ColorRepresentation) => {
    const r = new WireRun({ points: pts.map((p) => [p.x, p.y + 0.0045, p.z] as V3), current, iRef, material: null, color, spacing: 0.007, radius: 0.0005 });
    body.add(r.object);
    runs.push(r);
  };
  const c = ff.circuit;
  for (const i of [0, 1] as const) {
    route([bplus(i), plate(i)], () => (ff.supplies.volts.plus - ff.plateVolts(i)) / 20_000, 0.008, FLOW.current);
    const other = (1 - i) as 0 | 1;
    route(
      [plate(i).clone().setY(y + (i ? 0.004 : 0.008)), grid(other).clone().setY(y + (i ? 0.004 : 0.008))],
      () => (ff.plateVolts(i) - c.voltage(ff.grids[other])) / 100_000,
      0.002,
      FLOW.signal,
    );
  }
  stage.tagPart(g, 'flip-flop', () => ff.state());
  let inside = false;
  return {
    partId: 'flip-flop',
    object: g,
    tubes,
    inputs,
    neons,
    update() {
      for (const t of tubes) t.update();
      // across a change-over, blend from the old tube to the new over its microsecond
      const sim = ff.sim;
      const since = ff.lastChange === null ? Infinity : sim.now - ff.lastChange;
      const p = Math.min(1, since / ff.times.flipTime);
      const side = ff.conductingSide;
      for (const i of [0, 1] as const) {
        const lit = ff.neon(i) ? (i === side ? p : 1) : i !== side && p < 1 ? 1 - p : 0;
        neonMats[i].emissiveIntensity = lit * 2.6;
        neonMats[i].color.setHex(lit > 0.05 ? 0xff7a3a : 0x8a7466);
        lights[i].intensity = lit * 0.025;
      }
    },
    step(dt) {
      for (const t of tubes) t.step(dt);
      for (const r of runs) r.update(dt);
    },
    setInside(on) {
      inside = on;
      for (const t of tubes) t.setInside(on);
      for (const r of runs) r.setInside(on);
      void inside;
    },
    state: () => ff.state(),
    dispose() {
      for (const t of tubes) t.dispose();
      for (const r of runs) r.dispose();
      for (const m of neonMats) m.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

export interface CounterView extends PartView {
  readonly stages: FlipFlopView[];
  /** The count input's terminal (at the right, into the 1s stage). */
  readonly input: THREE.Object3D;
  step(dt: number): void;
}

/** A row of flip-flops, the 1s on the right; the carry from each into the next drawn between them. */
export function buildCounterView(stage: Stage, counter: BinaryCounter, o: { name?: string; scale?: number; gap?: number; labels?: boolean } = {}): CounterView {
  const g = new THREE.Group();
  g.name = o.name ?? 'counter';
  const n = counter.stages.length;
  const pitch = W + (o.gap ?? 0.02);
  const s = o.scale ?? 1;
  const stages = counter.stages.map((ff, i) => {
    const v = buildFlipFlopView(stage, ff, { name: `${g.name}-stage-${i}`, terminals: false, neonLabels: ['0', `${1 << i}s`] });
    v.object.scale.setScalar(s);
    v.object.position.set(((n - 1) / 2 - i) * pitch * s, 0, 0);
    g.add(v.object);
    return v;
  });
  // the carry: from each stage's A plate (it falls as the stage goes 1 → 0) to the next stage on its left
  const runs: WireRun[] = [];
  const flash = new Map<number, number>();
  counter.stages.forEach((ff, i) => {
    ff.fell.on(() => flash.set(i, ff.sim.now));
    if (i === n - 1) return;
    const x0 = ((n - 1) / 2 - i) * pitch * s - (W / 2) * s;
    const x1 = ((n - 1) / 2 - i - 1) * pitch * s + (W / 2) * s;
    const yy = H * s + 0.002;
    const pts: V3[] = [
      [x0 + 0.004 * s, yy, -0.02 * s],
      [(x0 + x1) / 2, yy + 0.01 * s, -0.02 * s],
      [x1 - 0.004 * s, yy, -0.02 * s],
    ];
    const r = new WireRun({
      points: pts,
      current: () => {
        const t = flash.get(i);
        // a carry is an edge: drawn moving for 2 µs of simulated time after it passes
        return t !== undefined && ff.sim.now - t < 2 ? 1 : 0;
      },
      iRef: 1,
      material: 'copper',
      radius: 0.0006 * s,
      color: FLOW.mark,
      spacing: 0.006 * s,
      smooth: true,
    });
    g.add(r.object);
    runs.push(r);
  });
  const input = new THREE.Object3D();
  input.position.set(((n - 1) / 2) * pitch * s + (W / 2 + 0.006) * s, H * s, 0);
  g.add(input);
  stage.tagPart(g, 'binary-counter', () => counter.state());
  return {
    partId: 'binary-counter',
    object: g,
    stages,
    input,
    update() {
      for (const v of stages) v.update();
    },
    step(dt) {
      for (const v of stages) v.step(dt);
      for (const r of runs) r.update(dt);
    },
    setInside(on) {
      for (const v of stages) v.setInside(on);
      for (const r of runs) r.setInside(on);
    },
    state: () => counter.state(),
    dispose() {
      for (const v of stages) v.dispose();
      for (const r of runs) r.dispose();
    },
  };
}
