/**
 * The counting board's look: a wooden board with lines cut across it, labelled
 * I X C M down the left (V L D in the spaces), and brass counters (jetons) on
 * the lines and in the spaces. Counters fly between their spot and the heap at
 * the side as the hand moves them, on the sim clock. Inside: each line and
 * space shows what a counter there is worth, and the board's value.
 *
 * The bead frame's look: a wooden frame with one rod per place, a bar across,
 * one bead above it and four below; beads at the bar count.
 *
 * Real size at scale 1: the board about 42 × 30 cm, counters 26 mm across.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { Time } from '../../core/time';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import { spotLabel, spotValue, type BeadFrame, type BeadMove, type BoardMove, type CountingBoard, type Spot } from './model';

defineMaterial('jeton-brass', { color: 0xd2a94e, metalness: 0.85, roughness: 0.35 });
defineMaterial('bead-boxwood', { color: 0xc89a5c, metalness: 0, roughness: 0.55 });

export interface MoveAnim<M> {
  move: M;
  t0: Time;
  t1: Time;
}

export interface CountingBoardViewOptions {
  name?: string;
  /** Board size, m. */
  width?: number;
  depth?: number;
  /** The move under way, if any, for counters in flight. */
  anim?: () => MoveAnim<BoardMove> | null;
  /** Sim time now. */
  now: () => Time;
  /** Show the Roman labels (default true). */
  labels?: boolean;
}

export interface CountingBoardView extends PartView {
  /** Where a spot is on the board (board space), for the hand. */
  spotPosition(place: number, spot: Spot, index: number): THREE.Vector3;
  /** The heap of spare counters (board space). */
  readonly heap: THREE.Vector3;
  /** The spot under a point on the board's top (board space), for clicks. */
  spotAt(local: THREE.Vector3): { place: number; spot: Spot } | null;
  /** The board's top surface, for interaction. */
  readonly top: THREE.Object3D;
}

/** A jeton: about 26 mm across. */
const R = 0.013;
const H = 0.0032;
const PITCH = 0.03;
const MAX = 96;

export function buildCountingBoardView(stage: Stage, board: CountingBoard, o: CountingBoardViewOptions): CountingBoardView {
  const W = o.width ?? 0.42;
  const D = o.depth ?? 0.3;
  const T = 0.018;
  const g = new THREE.Group();
  g.name = o.name ?? 'counting-board';
  const places = board.places;

  // the board
  const base = new THREE.Mesh(new THREE.BoxGeometry(W, T, D), mat('walnut'));
  base.position.y = T / 2;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);
  const surf = stage.surface({ width: W - 0.012, height: D - 0.012, pxPerMetre: 2400, name: 'counting-board-top' });
  surf.mesh.rotation.x = -Math.PI / 2;
  surf.mesh.position.y = T + 0.0004;
  g.add(surf.mesh);

  // lines run across (x); the units line is nearest the front (+z), higher places go back
  const margin = 0.03;
  const zLine = (p: number) => D / 2 - margin - 0.012 - (p * (D - 2 * margin - 0.024)) / Math.max(1, places - 0.5);
  const zSpace = (p: number) => zLine(p) - (zLine(0) - zLine(1)) / 2;
  const x0 = -W / 2 + 0.07;

  let showValues = false;
  const drawTop = () => {
    const c = surf.ctx;
    const cw = surf.canvas.width;
    const ch = surf.canvas.height;
    const px = (x: number) => ((x + (W - 0.012) / 2) / (W - 0.012)) * cw;
    const pz = (z: number) => ((z + (D - 0.012) / 2) / (D - 0.012)) * ch;
    c.fillStyle = '#8a6440';
    c.fillRect(0, 0, cw, ch);
    // grain
    for (let i = 0; i < 90; i++) {
      c.strokeStyle = `rgba(50,30,14,${0.04 + ((i * 7) % 9) / 140})`;
      c.lineWidth = 1 + (i % 3);
      const y = (i * 37) % ch;
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= cw; x += 40) c.lineTo(x, y + Math.sin((x + i * 31) / 70) * 4);
      c.stroke();
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let p = 0; p < places; p++) {
      const y = pz(zLine(p));
      c.strokeStyle = 'rgba(28,16,6,0.85)';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(px(-W / 2 + 0.05), y);
      c.lineTo(px(W / 2 - 0.02), y);
      c.stroke();
      c.strokeStyle = 'rgba(255,230,190,0.18)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(px(-W / 2 + 0.05), y + 4);
      c.lineTo(px(W / 2 - 0.02), y + 4);
      c.stroke();
      if (o.labels !== false) {
        c.fillStyle = '#f3e2bd';
        c.font = `bold ${Math.round(ch * 0.055)}px Georgia, serif`;
        c.fillText(spotLabel(p, 'line'), px(-W / 2 + 0.028), y);
        if (showValues) {
          c.fillStyle = '#9fe6a3';
          c.font = `bold ${Math.round(ch * 0.042)}px ui-monospace, Consolas, monospace`;
          c.textAlign = 'right';
          c.fillText(`×${spotValue(p, 'line').toLocaleString('en')}`, px(W / 2 - 0.022), y);
          if (p < places - 1) c.fillText(`×${spotValue(p, 'space').toLocaleString('en')}`, px(W / 2 - 0.022), pz(zSpace(p)));
          c.textAlign = 'center';
        }
        if (p < places - 1) {
          c.fillStyle = 'rgba(243,226,189,0.7)';
          c.font = `${Math.round(ch * 0.045)}px Georgia, serif`;
          c.fillText(spotLabel(p, 'space'), px(-W / 2 + 0.028), pz(zSpace(p)));
        }
      }
    }
    surf.update();
  };
  drawTop();

  // counters: one instanced mesh for those lying still, a few meshes for those in flight
  const geo = new THREE.CylinderGeometry(R, R, H, 24);
  const still = new THREE.InstancedMesh(geo, mat('jeton-brass'), MAX);
  still.castShadow = true;
  still.receiveShadow = true;
  still.count = 0;
  // the counters move about the board: never cull them on a stale bounding sphere
  still.frustumCulled = false;
  g.add(still);
  const flyMat = mat('jeton-brass');
  const glowFly = glowMaterial(FLOW.signal, 0.6);
  const flying: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(geo, flyMat);
    m.castShadow = true;
    m.visible = false;
    g.add(m);
    flying.push(m);
  }
  // a little heap of spare counters on the table beside the board
  const heap = new THREE.Vector3(W / 2 + 0.045, 3 * H, D / 2 - 0.06);
  const heapMesh = new THREE.InstancedMesh(geo, mat('jeton-brass'), 14);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.39;
    const r = 0.004 + 0.012 * Math.sqrt(i / 14);
    const hm = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.12 * Math.sin(i), 0, 0.1 * Math.cos(i * 1.7)));
    hm.setPosition(heap.x + Math.cos(a) * r, H / 2 + Math.floor(i / 5) * H * 0.95, heap.z + Math.sin(a) * r);
    heapMesh.setMatrixAt(i, hm);
  }
  heapMesh.castShadow = true;
  heapMesh.frustumCulled = false;
  g.add(heapMesh);

  const spotPosition = (place: number, spot: Spot, index: number): THREE.Vector3 => {
    const z = spot === 'line' ? zLine(place) : zSpace(place);
    const x = x0 + (spot === 'space' ? 0.012 : 0) + index * PITCH;
    return new THREE.Vector3(Math.min(x, W / 2 - 0.02), T + H / 2 + 0.0004, z);
  };

  const sumAnchor = new THREE.Object3D();
  sumAnchor.position.set(0, T, -D / 2 - 0.005);
  g.add(sumAnchor);
  const sumLabel = stage.label(sumAnchor, '', { inside: true, offset: [0, 0.03, 0] });

  const m4 = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  let inside = false;
  let lastKey = '';

  const update = () => {
    const now = o.now();
    const anim = o.anim?.() ?? null;
    const active = anim && now >= anim.t0 && now < anim.t1 ? anim : null;
    // counts lying still: the board's, less those being taken up right now
    const lines = [...board.lines];
    const spaces = [...board.spaces];
    const takes: { from: THREE.Vector3 }[] = [];
    const puts: { to: THREE.Vector3 }[] = [];
    if (active) {
      for (const c of active.move.changes) {
        const arr = c.spot === 'line' ? lines : spaces;
        if (c.delta < 0) {
          const n = Math.min(arr[c.place], -c.delta);
          for (let i = 0; i < n; i++) takes.push({ from: spotPosition(c.place, c.spot, arr[c.place] - 1 - i) });
          arr[c.place] -= n;
        }
      }
      for (const c of active.move.changes) {
        if (c.delta > 0) {
          const arr = c.spot === 'line' ? lines : spaces;
          for (let i = 0; i < c.delta; i++) puts.push({ to: spotPosition(c.place, c.spot, arr[c.place] + i) });
        }
      }
    }
    const key = `${lines.join(',')}|${spaces.join(',')}`;
    if (key !== lastKey) {
      lastKey = key;
      let n = 0;
      for (let p = 0; p < places; p++) {
        for (const [spot, arr] of [
          ['line', lines],
          ['space', spaces],
        ] as const)
          for (let i = 0; i < arr[p] && n < MAX; i++) {
            tmp.copy(spotPosition(p, spot, i));
            m4.makeRotationY(((p * 7 + i * 3) % 5) * 0.4);
            m4.setPosition(tmp);
            still.setMatrixAt(n++, m4);
          }
      }
      still.count = n;
      still.instanceMatrix.needsUpdate = true;
      sumLabel.set(`${board.value().toLocaleString('en')}${board.reduced ? '' : ' (not yet reduced)'}`);
    }
    // in flight: take-ups in the first part of the move, put-downs after them
    for (const f of flying) f.visible = false;
    if (active) {
      const u = (now - active.t0) / (active.t1 - active.t0);
      const split = takes.length && puts.length ? 0.5 : takes.length ? 1 : 0;
      let k = 0;
      const fly = (from: THREE.Vector3, to: THREE.Vector3, v: number) => {
        if (k >= flying.length) return;
        const m = flying[k++];
        m.visible = true;
        m.material = inside ? glowFly : flyMat;
        const w = Math.max(0, Math.min(1, v));
        m.position.lerpVectors(from, to, w);
        m.position.y += Math.sin(Math.PI * w) * 0.05;
      };
      if (u < split) takes.forEach((t, i) => fly(t.from, heap, u / split - i * 0.06));
      else puts.forEach((t, i) => fly(heap, t.to, (u - split) / (1 - split || 1) - i * 0.08));
    }
  };

  stage.tagPart(g, 'counting-board', () => ({
    value: board.value(),
    counters: board.count,
    reduced: board.reduced ? 'yes' : 'no: five on a line, or two in a space',
    carries: board.carries,
    lying: board.describe(),
  }));

  return {
    partId: 'counting-board',
    object: g,
    top: surf.mesh,
    heap,
    spotPosition,
    spotAt(local) {
      let best: { place: number; spot: Spot; d: number } | null = null;
      for (let p = 0; p < places; p++) {
        for (const spot of ['line', 'space'] as const) {
          if (spot === 'space' && p === places - 1) continue;
          const z = spot === 'line' ? zLine(p) : zSpace(p);
          const d = Math.abs(local.z - z);
          if (!best || d < best.d) best = { place: p, spot, d };
        }
      }
      return best && best.d < (zLine(0) - zLine(1)) / 3 ? { place: best.place, spot: best.spot } : null;
    },
    update,
    setInside(on) {
      inside = on;
      if (showValues !== on) {
        showValues = on;
        drawTop();
      }
    },
    state: () => ({ value: board.value(), counters: board.count, reduced: board.reduced }),
    dispose() {
      sumLabel.dispose();
      glowFly.dispose();
      geo.dispose();
    },
  };
}

// --- the bead frame -----------------------------------------------------------------------

export interface BeadFrameViewOptions {
  name?: string;
  /** Width across the rods, m. */
  width?: number;
  anim?: () => MoveAnim<BeadMove> | null;
  now: () => Time;
}

export function buildBeadFrameView(stage: Stage, frame: BeadFrame, o: BeadFrameViewOptions): PartView {
  const rods = frame.rods;
  const W = o.width ?? 0.3;
  const pitch = W / rods;
  const D = 0.2;
  const g = new THREE.Group();
  g.name = o.name ?? 'bead-frame';
  const wood = mat('walnut');
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = wood) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
    return b;
  };
  const Y = 0.016;
  box(W + 0.02, 0.012, 0.014, 0, Y, -D / 2);
  box(W + 0.02, 0.012, 0.014, 0, Y, D / 2);
  box(0.014, 0.012, D, -W / 2 - 0.007, Y, 0);
  box(0.014, 0.012, D, W / 2 + 0.007, Y, 0);
  const barZ = -D / 2 + 0.055;
  box(W, 0.008, 0.008, 0, Y + 0.002, barZ, mat('brass-dark'));
  const rodGeo = new THREE.CylinderGeometry(0.0015, 0.0015, D, 8).rotateX(Math.PI / 2);
  const beadGeo = new THREE.SphereGeometry(0.0085, 16, 10).scale(1, 0.75, 0.62);
  const beads: { up: THREE.Mesh[]; low: THREE.Mesh[] }[] = [];
  const xOf = (r: number) => W / 2 - pitch / 2 - r * pitch; // units on the right
  for (let r = 0; r < rods; r++) {
    const rod = new THREE.Mesh(rodGeo, mat('brass'));
    rod.position.set(xOf(r), Y, 0);
    g.add(rod);
    const up: THREE.Mesh[] = [];
    const low: THREE.Mesh[] = [];
    for (let i = 0; i < frame.upper; i++) {
      const b = new THREE.Mesh(beadGeo, mat('bead-boxwood'));
      b.castShadow = true;
      g.add(b);
      up.push(b);
    }
    for (let i = 0; i < frame.lower; i++) {
      const b = new THREE.Mesh(beadGeo, mat('bead-boxwood'));
      b.castShadow = true;
      g.add(b);
      low.push(b);
    }
    beads.push({ up, low });
  }
  const bz = 0.0125;
  const place = (r: number, ups: number, lows: number) => {
    const x = xOf(r);
    // upper beads: counted ones sit against the bar, the rest against the top
    beads[r].up.forEach((b, i) => {
      const counted = i >= frame.upper - ups;
      const z = counted ? barZ - 0.008 - (frame.upper - 1 - i) * bz : -D / 2 + 0.012 + i * bz;
      b.position.set(x, Y, z);
    });
    beads[r].low.forEach((b, i) => {
      const counted = i < lows;
      const z = counted ? barZ + 0.012 + i * bz : D / 2 - 0.012 - (frame.lower - 1 - i) * bz;
      b.position.set(x, Y, z);
    });
  };
  const update = () => {
    const now = o.now();
    const anim = o.anim?.() ?? null;
    for (let r = 0; r < rods; r++) {
      let ups: number = frame.ups[r];
      let lows: number = frame.lows[r];
      if (anim && anim.move.rod === r && now >= anim.t0 && now < anim.t1) {
        const u = (now - anim.t0) / (anim.t1 - anim.t0);
        ups = ups + anim.move.up * u;
        lows = lows + anim.move.low * u;
      }
      place(r, Math.round(ups), Math.round(lows));
    }
  };
  stage.tagPart(g, 'bead-frame', () => ({ value: frame.value(), carries: frame.carries, rods: frame.digits().slice().reverse().join(' ') }));
  update();
  return {
    partId: 'bead-frame',
    object: g,
    update,
    setInside() {},
    state: () => ({ value: frame.value(), carries: frame.carries }),
    dispose() {
      rodGeo.dispose();
      beadGeo.dispose();
    },
  };
}
