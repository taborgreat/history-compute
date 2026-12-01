/**
 * The gear parts' look, and their Inside view. Reusable pieces, no station
 * logic: a station lays them out (a Pascaline's row of drums under windows, a
 * reckoner's carriage, a Difference Engine's columns) and poses them from the
 * model every frame.
 *
 *  digitDrum      a drum with the digits round its rim (and the complements in a second band)
 *  carryWheel     a disc with one pin per digit: the pins that lift a sautoir
 *  sautoir        Pascal's weighted carry lever, pivoted at one end
 *  steppedDrum    Leibniz's drum: nine teeth of graded lengths, and its sliding counting gear
 *  pentagon       Leibniz's carry indicator
 *  WheelsView     a whole DigitWheels: drums in a row, the carry mechanism between them,
 *                 and in the Inside lens a spark that runs from wheel to wheel as each carry passes;
 *                 or (layout 'column') a Difference Engine column, figures read at the front
 *
 * Sizes are metres, real size. Drums turn about their own axis (z by default)
 * and show digit d at the top (+y).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import { SteppedDrum, type CarryEvent, type DigitWheels } from './model';

defineMaterial('gear-brass', { color: 0xc9a24a, metalness: 0.85, roughness: 0.36 });
defineMaterial('gear-steel', { color: 0x9da3aa, metalness: 0.9, roughness: 0.32 });
defineMaterial('gear-weight', { color: 0x4a4038, metalness: 0.7, roughness: 0.5 });

const TAU = Math.PI * 2;

/** A canvas texture with the digits 0…radix−1 round a drum; with `complement`, a second band (the back half) shows radix−1−d. */
export function digitTexture(radix: number, opts: { complement?: boolean; ink?: string; ground?: string; complementInk?: string } = {}): THREE.CanvasTexture {
  const cell = 96;
  const c = document.createElement('canvas');
  c.width = cell * radix;
  c.height = opts.complement ? cell * 2 : cell;
  const g = c.getContext('2d')!;
  g.fillStyle = opts.ground ?? '#efe6cf';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const font = (n: number) => `600 ${radix > 10 && n > 9 ? Math.round(cell * 0.5) : Math.round(cell * 0.72)}px Georgia, "Times New Roman", serif`;
  for (let d = 0; d < radix; d++) {
    // u = 0 is the top of the drum: digit d sits at u = d / radix
    const x = (d / radix) * c.width;
    const draw = (text: string, y: number, color: string, n: number) => {
      g.fillStyle = color;
      g.font = font(n);
      for (const dx of [0, c.width, -c.width]) g.fillText(text, x + dx, y);
    };
    if (opts.complement) {
      draw(String(radix - 1 - d), cell * 0.5, opts.complementInk ?? '#8a2a1e', radix - 1 - d);
      draw(String(d), cell * 1.5, opts.ink ?? '#1d1a16', d);
      g.fillStyle = 'rgba(60,40,20,0.35)';
      g.fillRect(0, cell - 2, c.width, 4);
    } else draw(String(d), cell * 0.5, opts.ink ?? '#1d1a16', d);
  }
  // fine lines between the digits
  g.strokeStyle = 'rgba(60,40,20,0.25)';
  g.lineWidth = 2;
  for (let d = 0; d < radix; d++) {
    const x = ((d + 0.5) / radix) * c.width;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A drum with digits round its rim, its axis along z; rotate it with `drumAngle`. */
export function digitDrum(o: { radius: number; length: number; radix: number; complement?: boolean; texture?: THREE.Texture }): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(o.radius, o.radius, o.length, Math.max(24, o.radix * 3), 1, false);
  geo.rotateX(-Math.PI / 2); // axis along z; u = 0 at the top, the first band (canvas top) at the back
  const tex = o.texture ?? digitTexture(o.radix, { complement: o.complement });
  const side = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.05, roughness: 0.6 });
  const mesh = new THREE.Mesh(geo, [side, mat('gear-brass'), mat('gear-brass')]);
  mesh.castShadow = true;
  return mesh;
}

/** The angle (about z) that brings position `pos` (in steps) of a radix-r drum to the top. */
export function drumAngle(pos: number, radix: number): number {
  return (pos / radix) * TAU;
}

/** A thin disc with one pin per digit, pointing along +z. */
export function carryWheel(o: { radius: number; pins: number; thick?: number; material?: string }): THREE.Group {
  const g = new THREE.Group();
  const t = o.thick ?? 0.002;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(o.radius, o.radius, t, 32).rotateX(Math.PI / 2), mat(o.material ?? 'gear-brass'));
  disc.castShadow = true;
  g.add(disc);
  const pinGeo = new THREE.CylinderGeometry(o.radius * 0.07, o.radius * 0.07, t * 3, 8).rotateX(Math.PI / 2);
  for (let k = 0; k < o.pins; k++) {
    const a = (k / o.pins) * TAU;
    const pin = new THREE.Mesh(pinGeo, mat('gear-steel'));
    pin.position.set(Math.sin(a) * o.radius * 0.82, Math.cos(a) * o.radius * 0.82, t * 1.5);
    g.add(pin);
  }
  return g;
}

/**
 * Pascal's sautoir: a lever pivoted at the origin (on the next wheel's axle),
 * its arm along +x to `length`, a weight on it and a pawl at its tip. Rotate
 * `pivot.rotation.z` to lift it.
 */
export function sautoir(o: { length: number; material?: string }): { pivot: THREE.Group; arm: THREE.Mesh; weight: THREE.Mesh; pawl: THREE.Mesh } {
  const pivot = new THREE.Group();
  const L = o.length;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(L, L * 0.09, 0.0018), mat(o.material ?? 'gear-steel'));
  arm.position.x = L / 2;
  arm.castShadow = true;
  const weight = new THREE.Mesh(new THREE.BoxGeometry(L * 0.3, L * 0.22, 0.004), mat('gear-weight'));
  weight.position.set(L * 0.55, -L * 0.08, 0);
  weight.castShadow = true;
  const pawl = new THREE.Mesh(new THREE.BoxGeometry(L * 0.08, L * 0.22, 0.0022), mat('gear-steel'));
  pawl.position.set(L * 0.02, L * 0.12, 0);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.07, L * 0.07, 0.004, 12).rotateX(Math.PI / 2), mat('gear-brass'));
  pivot.add(arm, weight, pawl, hub);
  return { pivot, arm, weight, pawl };
}

/** Leibniz's stepped drum, its axis along z: a core and nine teeth of graded lengths on the first half of its round. */
export function steppedDrum(o: { radius: number; length: number }): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.CylinderGeometry(o.radius, o.radius, o.length, 24).rotateX(Math.PI / 2), mat('gear-brass'));
  core.castShadow = true;
  g.add(core);
  for (let k = 1; k <= 9; k++) {
    const len = SteppedDrum.toothLength(k) * o.length * 0.95;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(o.radius * 0.28, o.radius * 0.36, len), mat('gear-steel'));
    const a = SteppedDrum.toothAngle(k) * TAU;
    // teeth start at the front end (+z) and reach back by their length
    tooth.position.set(Math.sin(a) * o.radius * 1.12, Math.cos(a) * o.radius * 1.12, o.length / 2 - len / 2);
    tooth.rotation.z = -a;
    tooth.castShadow = true;
    g.add(tooth);
  }
  return g;
}

/** A small spur gear (the counting gear), its axis along z. */
export function spurGear(o: { radius: number; teeth: number; thick: number; material?: string }): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(o.radius * 0.86, o.radius * 0.86, o.thick, 20).rotateX(Math.PI / 2), mat(o.material ?? 'gear-brass')));
  const toothGeo = new THREE.BoxGeometry(o.radius * 0.22, o.radius * 0.3, o.thick);
  for (let k = 0; k < o.teeth; k++) {
    const a = (k / o.teeth) * TAU;
    const t = new THREE.Mesh(toothGeo, mat(o.material ?? 'gear-brass'));
    t.position.set(Math.sin(a) * o.radius * 0.93, Math.cos(a) * o.radius * 0.93, 0);
    t.rotation.z = -a;
    g.add(t);
  }
  return g;
}

/** Leibniz's pentagonal carry disc, its axis along x (it turns to stand an edge up above the lid). */
export function pentagon(radius: number, thick = 0.003): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thick, 5).rotateZ(Math.PI / 2), mat('gear-steel'));
  m.castShadow = true;
  return m;
}

/** A glowing bead for the Inside lens. Not shared: you own its material. */
export function spark(radius = 0.0035, color: THREE.ColorRepresentation = FLOW.signal): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.95 }));
  m.renderOrder = 5;
  return m;
}

// --- a whole row of wheels ----------------------------------------------------------------

export interface WheelsViewOptions {
  /** Object name for the version glow. */
  name?: string;
  /**
   * 'row' (default): drums side by side along x, units at the right, each
   * turning about z with its figure at the top (a Pascaline, a reckoner).
   * 'column': drums stacked on one vertical axis, units at the bottom, each
   * figure read at the front (+z), as on Babbage's Difference Engines.
   */
  layout?: 'row' | 'column';
  /** Distance between wheel centres: along x in a row; up the axis in a column. */
  pitch: number;
  /** Drum radius and length (along its axis: z in a row, y in a column). */
  radius: number;
  length: number;
  /** Show the complement band (the back half of each drum). */
  complement?: boolean;
  /** Draw the carry mechanism between the wheels (sautoirs, pentagons, warning levers; in a column only the warning levers). Default true. */
  mechanism?: boolean;
  /** Where along z the carry parts sit (default just in front of the drums). */
  carryZ?: number;
  /** Raise the pentagons by this much when a carry is pending ('single'). */
  pentagonRise?: number;
  /** Height of the pentagons' axis above the drums' (default radius × 1.6), and where along z (default a little behind the drums' middle). */
  pentagonY?: number;
  pentagonZ?: number;
  /** Inside labels. */
  labels?: boolean;
  title?: string;
}

export interface WheelsView extends PartView {
  /** Wheel i's centre, in the view's own space. */
  centre(i: number): THREE.Vector3;
  readonly drums: THREE.Mesh[];
  readonly pentagons: THREE.Mesh[];
  /** Frame step for the sparks and flashes (wall seconds). */
  step(dt: number): void;
}

interface Flight {
  ev: CarryEvent;
  mesh: THREE.Mesh;
  /** Wall time left to show it once it has landed. */
  linger: number;
}

/**
 * A DigitWheels as a row of drums along x (units at the right, at +x), each
 * turning about z, with the model's carry mechanism between neighbours; or,
 * with `layout: 'column'`, as a column of drums on one vertical axis (units at
 * the bottom), each read at the front, with Babbage's warning levers beside
 * it. In the Inside lens every carry is a bead that runs from one wheel to the
 * next over the carry's real time, and the receiving drum flashes. A giving
 * column's wheels (`give`, `restore`) are seen turning back and forward.
 */
export function buildWheelsView(stage: Stage, wheels: DigitWheels, o: WheelsViewOptions): WheelsView {
  if (o.layout === 'column') return buildColumnView(stage, wheels, o);
  const g = new THREE.Group();
  g.name = o.name ?? 'wheels';
  const n = wheels.count;
  const sim = wheels.sim;
  const x = (i: number) => ((n - 1) / 2 - i) * o.pitch;
  const cz = o.carryZ ?? o.length / 2 + 0.004;
  const textures = new Map<number, THREE.CanvasTexture>();
  const tex = (r: number) => {
    let t = textures.get(r);
    if (!t) textures.set(r, (t = digitTexture(r, { complement: o.complement })));
    return t;
  };

  const drums: THREE.Mesh[] = [];
  const carryWheels: THREE.Group[] = [];
  const flashMats: THREE.MeshStandardMaterial[] = [];
  wheels.wheels.forEach((w, i) => {
    const d = digitDrum({ radius: o.radius, length: o.length, radix: w.radix, complement: o.complement, texture: tex(w.radix) });
    d.position.set(x(i), 0, 0);
    flashMats.push(flashable(d));
    g.add(d);
    drums.push(d);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(o.radius * 0.12, o.radius * 0.12, o.length + 0.02, 8).rotateX(Math.PI / 2), mat('gear-steel'));
    shaft.position.set(x(i), 0, 0.004);
    g.add(shaft);
    if (wheels.mechanism === 'sautoir' && o.mechanism !== false) {
      const cw = carryWheel({ radius: o.radius * 1.15, pins: w.radix });
      cw.position.set(x(i), 0, cz - 0.003);
      g.add(cw);
      carryWheels.push(cw);
    }
  });

  // the carry mechanism between the wheels
  const levers: ReturnType<typeof sautoir>[] = [];
  const pentagons: THREE.Mesh[] = [];
  const warnings: THREE.Mesh[] = [];
  const leverMats: THREE.MeshStandardMaterial[] = [];
  const REST = -0.12;
  const UP = 0.42;
  if (o.mechanism !== false) {
    for (let i = 0; i < n - 1; i++) {
      if (wheels.mechanism === 'sautoir') {
        const s = sautoir({ length: o.pitch * 0.92 });
        const armMat = mat('gear-steel').clone();
        armMat.emissive = new THREE.Color(FLOW.signal);
        armMat.emissiveIntensity = 0;
        s.arm.material = armMat;
        leverMats.push(armMat);
        // pivoted on the next wheel's axle (to the left), reaching right over this wheel's pins
        s.pivot.position.set(x(i + 1), o.radius * 0.35, cz + 0.003);
        g.add(s.pivot);
        levers.push(s);
      } else if (wheels.mechanism === 'single') {
        const p = pentagon(o.radius * 0.55, 0.003);
        p.position.set(x(i) - o.pitch * 0.5, o.pentagonY ?? o.radius * 1.6, o.pentagonZ ?? -o.length * 0.15);
        g.add(p);
        pentagons.push(p);
      } else if (wheels.mechanism === 'warned') {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.0025, o.radius * 0.9, 0.0025), mat('gear-steel'));
        w.position.set(x(i) - o.pitch * 0.5, o.radius * 1.3, cz);
        g.add(w);
        warnings.push(w);
      }
    }
  }

  // Inside: carries in flight, a bead hopping over from one drum to the next
  const centre = (i: number) => new THREE.Vector3(x(i), 0, 0);
  const beads = new CarryBeads(g, wheels, o.radius * 0.28, flashMats, (mesh, from, to, u) => {
    const a = centre(from);
    const b = centre(to);
    mesh.position.set(a.x + (b.x - a.x) * u, o.radius * (1.25 + 0.6 * Math.sin(Math.PI * u)), cz + 0.006);
  });

  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels !== false && n > 1) {
    const anchor = new THREE.Object3D();
    anchor.position.set(x(n - 1), o.radius * 2.6, 0);
    g.add(anchor);
    const what = wheels.mechanism === 'sautoir' ? 'sautoirs: weighted carry levers' : wheels.mechanism === 'single' ? 'pentagons: carries left for the hand' : wheels.mechanism === 'warned' ? 'warnings, carried in a sweep' : 'no carry';
    labels.push(stage.label(anchor, o.title ? `${o.title} · ${what}` : what, { inside: true, offset: [0, 0, 0] }));
  }
  const stateFn = () => wheels.state();
  stage.tagPart(g, 'gear', stateFn);

  let inside = false;

  return {
    partId: 'gear',
    object: g,
    drums,
    pentagons,
    centre,
    update() {
      const now = sim.now;
      wheels.wheels.forEach((w, i) => {
        const a = drumAngle(w.pos.at(now), w.radix);
        drums[i].rotation.z = a;
        if (carryWheels[i]) carryWheels[i].rotation.z = a;
      });
      levers.forEach((s, i) => {
        const lift = wheels.sautoirLift(i, now);
        s.pivot.rotation.z = REST + (UP - REST) * lift;
        leverMats[i].emissiveIntensity = inside && wheels.sautoirFalling(i, now) ? 1.4 : inside ? 0.12 * lift : 0;
      });
      const rise = o.pentagonRise ?? o.radius * 0.7;
      pentagons.forEach((p, i) => {
        const c = wheels.carriers[i];
        const target = c?.pending ? rise : 0;
        p.position.y += ((o.pentagonY ?? o.radius * 1.6) + target - p.position.y) * 0.35;
        p.rotation.x = c?.pending ? Math.PI / 5 : 0;
      });
      warnings.forEach((w, i) => {
        w.rotation.z = wheels.carriers[i]?.pending ? 0.6 : 0;
      });
    },
    step(dt) {
      beads.step(dt, sim.now, inside);
    },
    setInside(on) {
      inside = on;
      if (!on) for (const m of flashMats) m.emissiveIntensity = 0;
    },
    state: () => stateFn() as Record<string, string | number | boolean>,
    dispose() {
      beads.dispose();
      for (const l of labels) l.dispose();
      for (const t of textures.values()) t.dispose();
      for (const m of leverMats) m.dispose();
    },
  };
}

/** Give a drum its own side material (sharing the digit map) that can glow; returns it. */
function flashable(d: THREE.Mesh): THREE.MeshStandardMaterial {
  const side = (d.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
  side.emissive = new THREE.Color(FLOW.signal);
  side.emissiveIntensity = 0;
  return side;
}

/**
 * The Inside view of a DigitWheels' carries: each carry a bead that travels
 * from one drum to the next over the carry's real time (`place` puts it on its
 * path, u from 0 to 1), then fades while the receiving drum flashes.
 */
class CarryBeads {
  private readonly flights: Flight[] = [];
  private readonly flashes: { i: number; until: number }[] = [];
  private readonly off: () => void;

  constructor(
    private readonly g: THREE.Group,
    wheels: DigitWheels,
    radius: number,
    private readonly flashMats: THREE.MeshStandardMaterial[],
    private readonly place: (mesh: THREE.Mesh, from: number, to: number, u: number) => void,
  ) {
    this.off = wheels.carried.on((ev) => {
      if (ev.to < 0) return;
      const m = spark(radius, ev.how === 'hand' ? FLOW.mark : FLOW.signal);
      m.visible = false;
      g.add(m);
      this.flights.push({ ev, mesh: m, linger: 0.45 });
    });
  }

  step(dt: number, now: number, inside: boolean): void {
    const { flights, flashes } = this;
    for (let k = flights.length - 1; k >= 0; k--) {
      const f = flights[k];
      const { from, to, t0, t1 } = f.ev;
      const span = Math.max(1, t1 - t0);
      const u = Math.max(0, Math.min(1, (now - t0) / span));
      this.place(f.mesh, from, to, u);
      f.mesh.visible = inside && now >= t0;
      if (now >= t1) {
        if (f.linger === 0.45 && inside) flashes.push({ i: to, until: performance.now() + 450 });
        f.linger -= dt;
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, f.linger / 0.45);
        if (f.linger <= 0) {
          this.g.remove(f.mesh);
          f.mesh.geometry.dispose();
          (f.mesh.material as THREE.Material).dispose();
          flights.splice(k, 1);
        }
      }
    }
    const wall = performance.now();
    for (let k = flashes.length - 1; k >= 0; k--) {
      const fl = flashes[k];
      const left = (fl.until - wall) / 450;
      if (this.flashMats[fl.i]) this.flashMats[fl.i].emissiveIntensity = Math.max(0, left) * 0.8;
      if (left <= 0) flashes.splice(k, 1);
    }
  }

  dispose(): void {
    this.off();
  }
}

/** buildWheelsView with `layout: 'column'`: drums up one vertical axis, units at the bottom, figures read at the front. */
function buildColumnView(stage: Stage, wheels: DigitWheels, o: WheelsViewOptions): WheelsView {
  const g = new THREE.Group();
  g.name = o.name ?? 'wheels';
  const n = wheels.count;
  const sim = wheels.sim;
  const y = (i: number) => i * o.pitch;
  const textures = new Map<number, THREE.CanvasTexture>();
  const tex = (r: number) => {
    let t = textures.get(r);
    if (!t) textures.set(r, (t = digitTexture(r, { complement: o.complement })));
    return t;
  };

  const drums: THREE.Mesh[] = [];
  const flashMats: THREE.MeshStandardMaterial[] = [];
  wheels.wheels.forEach((w, i) => {
    // the drum's own axis (z) stood up; the top of its rim, where a figure is read in a row, faces the front
    const pivot = new THREE.Group();
    pivot.rotation.x = Math.PI / 2;
    pivot.position.y = y(i);
    const d = digitDrum({ radius: o.radius, length: o.length, radix: w.radix, complement: o.complement, texture: tex(w.radix) });
    flashMats.push(flashable(d));
    pivot.add(d);
    g.add(pivot);
    drums.push(d);
  });
  // the one axis through the column
  const axis = new THREE.Mesh(new THREE.CylinderGeometry(o.radius * 0.12, o.radius * 0.12, (n - 1) * o.pitch + o.length + 0.02, 8), mat('gear-steel'));
  axis.position.y = ((n - 1) * o.pitch) / 2;
  g.add(axis);

  // Babbage's warning levers beside the column, one between each wheel and the next; tripped, a lever tilts (and glows Inside)
  const warnings: THREE.Mesh[] = [];
  const warnLit = new THREE.MeshBasicMaterial({ color: FLOW.signal, toneMapped: false });
  if (o.mechanism !== false && wheels.mechanism === 'warned') {
    for (let i = 0; i < n - 1; i++) {
      const lever = new THREE.Mesh(new THREE.BoxGeometry(o.radius * 0.5, 0.0016, 0.0025), mat('gear-steel'));
      lever.position.set(o.radius * 1.15, y(i) + o.pitch / 2, o.radius * 0.55);
      g.add(lever);
      warnings.push(lever);
    }
  }

  const centre = (i: number) => new THREE.Vector3(0, y(i), 0);
  // Inside: a carry is a bead running up the front of the column to the wheel above
  const beads = new CarryBeads(g, wheels, o.radius * 0.28, flashMats, (mesh, from, to, u) => {
    mesh.position.set(o.radius * 0.95, y(from) + (y(to) - y(from)) * u, o.radius * 0.9);
  });

  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels !== false && n > 1) {
    const anchor = new THREE.Object3D();
    anchor.position.set(0, y(n - 1) + o.pitch, 0);
    g.add(anchor);
    const what = wheels.mechanism === 'warned' ? 'warnings, carried in a sweep' : wheels.mechanism === 'none' ? 'no carry' : 'a column of figure wheels';
    labels.push(stage.label(anchor, o.title ? `${o.title} · ${what}` : what, { inside: true, offset: [0, 0, 0] }));
  }
  const stateFn = () => wheels.state();
  stage.tagPart(g, 'gear', stateFn);

  let inside = false;
  return {
    partId: 'gear',
    object: g,
    drums,
    pentagons: [],
    centre,
    update() {
      const now = sim.now;
      wheels.wheels.forEach((w, i) => (drums[i].rotation.z = drumAngle(w.pos.at(now), w.radix)));
      warnings.forEach((lever, i) => {
        const pending = wheels.carriers[i]?.pending ?? false;
        lever.rotation.z = pending ? 0.55 : 0;
        lever.material = pending && inside ? warnLit : mat('gear-steel');
      });
    },
    step(dt) {
      beads.step(dt, sim.now, inside);
    },
    setInside(on) {
      inside = on;
      if (!on) for (const m of flashMats) m.emissiveIntensity = 0;
    },
    state: () => stateFn() as Record<string, string | number | boolean>,
    dispose() {
      beads.dispose();
      for (const l of labels) l.dispose();
      for (const t of textures.values()) t.dispose();
      warnLit.dispose();
    },
  };
}
