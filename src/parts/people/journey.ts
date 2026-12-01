/**
 * A carry over distance (PersonDirector.journey): a small parchment strip map
 * lying on the table, rolled at both ends like a scroll, with the two places
 * named at the ends, the distance and the way of carrying across the top, a
 * carrier moving along the route by sim time, a readout ("Day 2 of 4 · resting
 * · 1 d 6 h to go"), and a little day-and-night dial behind it.
 *
 * Cheap per frame at any speed: the map is drawn once; each frame only moves
 * the carrier, tints the map for the time of day, turns the dial and (when the
 * words change) updates one label.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { CarrierMode, JourneyView } from '../../contracts/view';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { mat } from '../materials';
import { smoothstep } from './pose';
import { hashString } from './rig';
import { defaultStartHour, journeyClock, journeyHour, kmText, MODE_TEXT, roughDuration, type JourneyPhase } from './schedule';
import { buildCarrier, type Carrier, type CarrierEnv } from './tokens';

export interface JourneyOptions {
  from: string;
  to: string;
  km: number;
  by: CarrierMode;
  departsAt: Time;
  arrivesAt: Time;
  position?: [number, number, number];
}

export interface JourneyEnv extends CarrierEnv {
  stage: Stage;
  sim: Sim;
  forgetJourney(j: Journey): void;
}

/** Size of the strip on the table, metres. */
export const MAP_W = 0.52;
export const MAP_D = 0.15;
const PPM = 2200;

const NIGHT = new THREE.Color(0.42, 0.47, 0.7);
const DUSK = new THREE.Color(1.0, 0.8, 0.62);
const WHITE = new THREE.Color(1, 1, 1);
const tmpColor = new THREE.Color();

export class Journey implements JourneyView {
  readonly group = new THREE.Group();
  private readonly surface: CanvasSurface;
  private readonly route: Route;
  private readonly carrier: Carrier;
  private readonly readout: ReturnType<Stage['label']>;
  private readonly disc: THREE.Mesh;
  private lastText = '';
  private lastPhase: JourneyPhase | '' = '';
  private disposed = false;

  constructor(
    private readonly env: JourneyEnv,
    private readonly o: JourneyOptions,
  ) {
    const k = env.kit;
    const [x, y, z] = o.position ?? [0, 0, 0.45];
    this.group.position.set(x, y, z);
    this.group.name = `journey:${o.from}→${o.to}`;
    const seed = hashString(`${o.from}→${o.to}:${o.by}`);
    this.route = new Route(seed, o.by);

    // the map
    this.surface = env.stage.surface({ width: MAP_W, height: MAP_D, pxPerMetre: PPM, name: 'journey-map' });
    this.surface.mesh.rotation.x = -Math.PI / 2;
    this.surface.mesh.position.y = 0.0012;
    drawMap(this.surface.ctx, this.surface.canvas.width, this.surface.canvas.height, o, this.route, seed);
    this.surface.update();
    this.group.add(this.surface.mesh);

    // rolled ends, like a scroll
    const roll = k.geo('mapRoll', () => new THREE.CylinderGeometry(0.0085, 0.0085, MAP_D + 0.006, 18).rotateX(Math.PI / 2));
    const knob = k.geo('mapKnob', () => new THREE.SphereGeometry(0.0058, 12, 8));
    const rollMat = k.color('#d4bc8e', { roughness: 0.9 });
    for (const sx of [-1, 1]) {
      const r = mesh(this.group, roll, rollMat, sx * (MAP_W / 2 + 0.005), 0.0085, 0);
      r.receiveShadow = true;
      for (const sz of [-1, 1]) mesh(this.group, knob, mat('walnut'), sx * (MAP_W / 2 + 0.005), 0.0085, sz * (MAP_D / 2 + 0.006));
    }

    // the sky dial: sun by day, moon by night, turning once a day
    const dial = new THREE.Group();
    dial.position.set(MAP_W / 2 - 0.05, 0, -MAP_D / 2 - 0.02);
    this.group.add(dial);
    mesh(dial, k.geo('dialBase', () => new THREE.BoxGeometry(0.074, 0.034, 0.016)), mat('walnut'), 0, 0.017, 0);
    const discMat = k.mat('dialDisc', () => new THREE.MeshBasicMaterial({ map: k.tex('dialTex', dialTexture), toneMapped: false }));
    this.disc = mesh(dial, k.geo('dialDisc', () => new THREE.CircleGeometry(0.03, 40)), discMat, 0, 0.034, 0);
    this.disc.castShadow = false;
    mesh(dial, k.geo('dialArch', () => new THREE.TorusGeometry(0.0312, 0.0022, 8, 28, Math.PI)), mat('brass'), 0, 0.034, 0);

    // the carrier
    this.carrier = buildCarrier(env, o.by);
    this.group.add(this.carrier.object);

    this.readout = env.stage.label(this.group, '', { offset: [-0.03, 0.026, -MAP_D / 2 - 0.004], className: 'journey-readout' });
    env.stage.root.add(this.group);
    this.update(env.sim.now, 0, 0);
  }

  update(now: Time, animT: number, animDt: number): void {
    if (this.disposed) return;
    const o = this.o;
    // the time of day at departure: from the sim clock if it has one
    const startHour = this.env.sim.timeOfDay(o.departsAt) ?? defaultStartHour(o.by);
    const c = journeyClock(now, o.departsAt, o.arrivesAt, o.by, startHour);
    const p = this.route.at(c.progress);
    const obj = this.carrier.object;
    obj.position.set(p.x, 0.0012, p.z);
    obj.rotation.y = p.yaw;
    this.carrier.update(c.phase, animT, animDt);

    // time of day: tint the map, turn the dial
    const hour = journeyHour(now, o.departsAt, startHour);
    const sun = Math.sin((Math.PI * 2 * (hour - 6)) / 24);
    const day = smoothstep(-0.22, 0.18, sun);
    const dusk = Math.exp(-((sun / 0.22) ** 2));
    tmpColor.copy(NIGHT).lerp(WHITE, day).lerp(DUSK, 0.45 * dusk * day + 0.2 * dusk);
    (this.surface.mesh.material as THREE.MeshStandardMaterial).color.copy(tmpColor);
    this.disc.rotation.z = ((12 - hour) / 24) * Math.PI * 2;

    const text = this.describe(c, now);
    if (text !== this.lastText) {
      this.lastText = text;
      this.readout.set(text);
    }
    if (c.phase !== this.lastPhase) {
      this.lastPhase = c.phase;
      this.readout.el.classList.toggle('resting', c.phase === 'resting');
      this.readout.el.classList.toggle('arrived', c.phase === 'arrived');
    }
  }

  private describe(c: ReturnType<typeof journeyClock>, now: Time): string {
    const o = this.o;
    if (c.phase === 'waiting') return `Leaves ${o.from} in ${roughDuration(o.departsAt - now)}`;
    if (c.phase === 'arrived') return `At ${o.to} after ${roughDuration(o.arrivesAt - o.departsAt)}`;
    const left = `${roughDuration(c.remaining)} to go`;
    if (c.days > 1) return `Day ${c.day} of ${c.days} · ${c.resting ? 'resting for the night · ' : ''}${left}`;
    return `${roughDuration(c.elapsed)} gone · ${left}`;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.carrier.dispose();
    this.readout.dispose();
    this.group.removeFromParent();
    const m = this.surface.mesh;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    this.surface.texture.dispose();
    this.env.forgetJourney(this);
  }
}

// --- the route ----------------------------------------------------------------------------------

/** The path on the strip from one place to the other (strip-local metres), walked at even speed. */
class Route {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  private readonly cum: Float32Array;
  private readonly out = { x: 0, z: 0, yaw: 0 };
  static readonly N = 96;

  constructor(seed: number, by: CarrierMode) {
    const N = Route.N;
    this.xs = new Float32Array(N + 1);
    this.zs = new Float32Array(N + 1);
    this.cum = new Float32Array(N + 1);
    const x0 = -MAP_W / 2 + 0.058;
    const x1 = MAP_W / 2 - 0.058;
    const zc = 0.006;
    const amp = by === 'train' ? 0.012 : by === 'ship' ? 0.018 : 0.022;
    const sgn = seed & 1 ? 1 : -1;
    const ph = ((seed >>> 3) % 628) / 100;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const env = Math.sin(Math.PI * u);
      this.xs[i] = x0 + (x1 - x0) * u;
      this.zs[i] = zc + amp * env * (0.7 * sgn * env + 0.45 * Math.sin(3 * Math.PI * u + ph));
      if (i) this.cum[i] = this.cum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.zs[i] - this.zs[i - 1]);
    }
  }

  /** The point a fraction `u` of the way along (by distance), with the direction of travel. */
  at(u: number): { x: number; z: number; yaw: number } {
    const N = Route.N;
    const L = this.cum[N] * Math.min(1, Math.max(0, u));
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= L) lo = mid;
      else hi = mid;
    }
    const seg = this.cum[hi] - this.cum[lo] || 1;
    const f = (L - this.cum[lo]) / seg;
    const dx = this.xs[hi] - this.xs[lo];
    const dz = this.zs[hi] - this.zs[lo];
    this.out.x = this.xs[lo] + dx * f;
    this.out.z = this.zs[lo] + dz * f;
    this.out.yaw = Math.atan2(dx, dz);
    return this.out;
  }
}

// --- drawing the map (once) ------------------------------------------------------------------

const INK = 'rgba(70,44,22,';
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

function drawMap(g: CanvasRenderingContext2D, cw: number, ch: number, o: JourneyOptions, route: Route, seed: number): void {
  const rnd = mulberry(seed);
  const px = (x: number) => ((x + MAP_W / 2) / MAP_W) * cw;
  const py = (z: number) => ((z + MAP_D / 2) / MAP_D) * ch;
  const pts = Array.from(route.xs, (x, i) => [px(x), py(route.zs[i])] as const);
  const routeY = (x: number) => {
    const i = Math.max(0, Math.min(pts.length - 1, Math.round(((x - pts[0][0]) / (pts[pts.length - 1][0] - pts[0][0])) * (pts.length - 1))));
    return pts[i][1];
  };

  // parchment
  g.fillStyle = '#e6d2a1';
  g.fillRect(0, 0, cw, ch);
  for (let i = 0; i < 170; i++) {
    const x = rnd() * cw;
    const y = rnd() * ch;
    const r = 10 + rnd() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.03 + rnd() * 0.06;
    gr.addColorStop(0, rnd() < 0.5 ? `rgba(160,118,64,${a})` : `rgba(250,238,205,${a * 1.4})`);
    gr.addColorStop(1, 'rgba(160,118,64,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(120,80,36,0.38)');
    gr.addColorStop(1, 'rgba(120,80,36,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, cw, ch);
  };
  edge(0, 0, 0, 34);
  edge(0, ch, 0, ch - 34);
  edge(0, 0, 40, 0);
  edge(cw, 0, cw - 40, 0);
  g.strokeStyle = INK + '0.6)';
  g.lineWidth = 3;
  g.strokeRect(14, 14, cw - 28, ch - 28);
  g.lineWidth = 1;
  g.strokeRect(21, 21, cw - 42, ch - 42);

  const [ax, ay] = pts[0];
  const [bx, by] = pts[pts.length - 1];
  // keep doodles off the route, the two places, their names and the title
  const onLabels = (x: number, y: number) => (y > ch - 86 && (x < cw * 0.42 || x > cw * 0.58)) || (y < 74 && Math.abs(x - cw / 2) < 240);
  const clearOfRoute = (x: number, y: number, m: number) =>
    Math.abs(y - routeY(x)) > m && Math.hypot(x - ax, y - ay) > 70 && Math.hypot(x - bx, y - by) > 70 && !onLabels(x, y);

  // ground: sea between two coasts, a town's streets, or open country
  if (o.by === 'ship') {
    g.fillStyle = 'rgba(96,140,150,0.34)';
    g.beginPath();
    g.moveTo(ax + 40, 24);
    for (let y = 24; y <= ch - 24; y += 12) g.lineTo(ax + 40 + 14 * Math.sin(y / 23 + seed), y);
    g.lineTo(bx - 40 + 14 * Math.sin((ch - 24) / 19), ch - 24);
    for (let y = ch - 24; y >= 24; y -= 12) g.lineTo(bx - 40 + 14 * Math.sin(y / 19 + seed), y);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(48,88,98,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const x = ax + 70 + rnd() * (bx - ax - 140);
      const y = 40 + rnd() * (ch - 80);
      if (!clearOfRoute(x, y, 18)) continue;
      g.beginPath();
      g.moveTo(x - 9, y);
      g.quadraticCurveTo(x - 4.5, y - 5, x, y);
      g.quadraticCurveTo(x + 4.5, y + 5, x + 9, y);
      g.stroke();
    }
  } else if (o.by === 'messenger-boy') {
    g.strokeStyle = INK + '0.45)';
    g.fillStyle = 'rgba(170,128,80,0.22)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 70; i++) {
      const w = 26 + rnd() * 34;
      const h = 18 + rnd() * 26;
      const x = 40 + rnd() * (cw - 80 - w);
      const y = 30 + rnd() * (ch - 60 - h);
      if (!clearOfRoute(x + w / 2, y + h / 2, 30 + h / 2) || !clearOfRoute(x, y, 26) || !clearOfRoute(x + w, y + h, 26)) continue;
      g.fillRect(x, y, w, h);
      g.strokeRect(x, y, w, h);
    }
  } else {
    // a river crossing the way, hills and trees
    if (rnd() < 0.75) {
      const rx = ax + (0.3 + rnd() * 0.4) * (bx - ax);
      g.strokeStyle = 'rgba(70,118,138,0.6)';
      g.lineWidth = 5;
      g.beginPath();
      for (let y = 22; y <= ch - 22; y += 6) {
        const x = rx + 16 * Math.sin(y / 27 + seed) + 8 * Math.sin(y / 11);
        if (y === 22) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.lineWidth = 2;
    for (let i = 0; i < 90; i++) {
      const x = 40 + rnd() * (cw - 80);
      const y = 34 + rnd() * (ch - 68);
      if (!clearOfRoute(x, y, 30)) continue;
      g.strokeStyle = INK + '0.5)';
      if (rnd() < 0.55) {
        // a hill
        const w = 12 + rnd() * 14;
        g.beginPath();
        g.moveTo(x - w, y + 4);
        g.quadraticCurveTo(x, y - w * 0.9, x + w, y + 4);
        g.stroke();
      } else {
        // a tree
        g.beginPath();
        g.moveTo(x, y + 8);
        g.lineTo(x, y + 1);
        g.stroke();
        g.fillStyle = 'rgba(92,110,60,0.45)';
        g.beginPath();
        g.arc(x, y - 3, 6, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
  }

  // the way
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const path = () => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  };
  if (o.by === 'train') {
    g.strokeStyle = INK + '0.85)';
    g.lineWidth = 2;
    for (let i = 1; i < pts.length; i += 1) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const nx = -(y1 - y0);
      const ny = x1 - x0;
      const l = Math.hypot(nx, ny) || 1;
      g.beginPath();
      g.moveTo((x0 + x1) / 2 + (nx / l) * 7, (y0 + y1) / 2 + (ny / l) * 7);
      g.lineTo((x0 + x1) / 2 - (nx / l) * 7, (y0 + y1) / 2 - (ny / l) * 7);
      g.stroke();
    }
    g.lineWidth = 3;
    path();
    g.stroke();
  } else if (o.by === 'horse' || o.by === 'coach' || o.by === 'relay-riders') {
    g.strokeStyle = INK + '0.7)';
    g.lineWidth = 12;
    path();
    g.stroke();
    g.strokeStyle = '#dcc48e';
    g.lineWidth = 8;
    path();
    g.stroke();
    if (o.by === 'relay-riders') {
      // stations where fresh horses waited
      g.fillStyle = INK + '0.85)';
      for (let i = 1; i < 8; i++) {
        const [x, y] = pts[Math.round((i / 8) * (pts.length - 1))];
        g.fillRect(x - 5, y - 18, 10, 9);
      }
    }
  } else if (o.by === 'ship') {
    g.strokeStyle = INK + '0.75)';
    g.lineWidth = 3;
    g.setLineDash([2, 10]);
    path();
    g.stroke();
    g.setLineDash([]);
  } else {
    g.strokeStyle = INK + '0.75)';
    g.lineWidth = 3.5;
    g.setLineDash([12, 9]);
    path();
    g.stroke();
    g.setLineDash([]);
  }

  // the two places
  for (const [x, y] of [pts[0], pts[pts.length - 1]]) {
    g.fillStyle = INK + '0.9)';
    g.strokeStyle = INK + '0.9)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 13, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
    for (const dx of [-9, 0, 9]) g.fillRect(x + dx - 3, y - 24, 6, 8);
  }
  const nameSize = (s: string) => {
    let size = 46;
    g.font = `600 ${size}px ${SERIF}`;
    while (g.measureText(s).width > cw * 0.4 && size > 24) g.font = `600 ${(size -= 2)}px ${SERIF}`;
  };
  g.fillStyle = INK + '0.95)';
  g.textBaseline = 'alphabetic';
  nameSize(o.from);
  g.textAlign = 'left';
  g.fillText(o.from, 32, ch - 34);
  nameSize(o.to);
  g.textAlign = 'right';
  g.fillText(o.to, cw - 32, ch - 34);

  // the title in a small cartouche, so rivers and roads pass behind it
  const title = `${kmText(o.km)} ${MODE_TEXT[o.by]}`;
  g.font = `italic 30px ${SERIF}`;
  const tw = g.measureText(title).width + 36;
  g.fillStyle = '#ead8aa';
  g.strokeStyle = INK + '0.55)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(cw / 2 - tw / 2, 28, tw, 40, 8);
  g.fill();
  g.stroke();
  g.textAlign = 'center';
  g.fillStyle = INK + '0.9)';
  g.fillText(title, cw / 2, 57);
}

/** The day-and-night disc: sun at the top, moon and stars at the bottom. */
function dialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  const day = g.createLinearGradient(0, -124, 0, 0);
  day.addColorStop(0, '#7fb2dc');
  day.addColorStop(1, '#e6eef0');
  g.fillStyle = day;
  g.beginPath();
  g.arc(0, 0, 126, Math.PI, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1c2546';
  g.beginPath();
  g.arc(0, 0, 126, 0, Math.PI);
  g.fill();
  // the sun
  g.fillStyle = '#f3b93c';
  g.strokeStyle = '#f3b93c';
  g.lineWidth = 5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * 30, -78 + Math.sin(a) * 30);
    g.lineTo(Math.cos(a) * 40, -78 + Math.sin(a) * 40);
    g.stroke();
  }
  g.beginPath();
  g.arc(0, -78, 23, 0, Math.PI * 2);
  g.fill();
  // the moon and stars
  g.fillStyle = '#ece6cf';
  g.beginPath();
  g.arc(0, 80, 22, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1c2546';
  g.beginPath();
  g.arc(10, 74, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8e2c8';
  const rnd = mulberry(5);
  for (let i = 0; i < 26; i++) {
    const a = Math.PI * (0.06 + rnd() * 0.88);
    const r = 30 + rnd() * 90;
    g.beginPath();
    g.arc(Math.cos(a) * r, Math.sin(a) * r, 1.2 + rnd() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
