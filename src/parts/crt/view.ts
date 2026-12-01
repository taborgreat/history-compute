/**
 * The CRT's look: a glass tube (face, funnel, neck, the electron gun in the
 * neck) with what its beam has drawn glowing on the face, from a CrtFace.
 *
 *  - housing 'panel': the face seen through a round bezel in a rack panel (a
 *    monitor); the panel is a casing, so Inside shows the tube behind it.
 *  - housing 'tube': the bare tube on a cradle (a storage tube). With
 *    `pickupPlate`, the metal gauze over the face that reads the charge (it
 *    hid the face, which is why the Manchester machines had a monitor tube).
 *
 * Inside: the electron gun and the beam, drawn to the spot it is writing.
 * The tube's face looks toward +z; its axis runs back along −z.
 *
 * Points mode is painted fast enough for thousands of spots a frame: each
 * spot is a small pre-drawn picture (one for each step between the phosphor's
 * afterglow and its flash colour, made once per view) stamped with the spot's
 * brightness, adding light as a phosphor does. Spots under 1.5 canvas pixels
 * are summed into the canvas's pixels instead (a dot and its four neighbours).
 *
 *   buildCrtView(stage, face, {
 *     phosphor: 'P7',      // 'P1' | 'P4' | 'P7' | 'P14' | 'P31' (phosphor.ts), or the first look's 'green' | 'blue' | 'white'
 *     spotSize: 0.005,     // the spot's bright core, radius in face units (default about 0.026: 1.2% of the face's width)
 *     glowSize: 2.7,       // how far its soft glow spreads, × spotSize
 *     flashUs: 200,        // how long a struck spot shows the flash colour (time to 10%; default the phosphor's own)
 *   });
 *
 * Face units (the CrtFace's −1..1, y up) on this face: uvToFace(uv) for a
 * pointer's uv, faceToCanvas(x, y) in the canvas, faceToWorld(x, y) and
 * worldToFace(point) in the world, faceNormal() its outward normal.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { mat } from '../materials';
import { CRT_FACE_UNIT, type CrtFace } from './model';
import { flashWeight, isPhosphorId, PHOSPHORS, type PhosphorId, type PhosphorSpec, type Rgb } from './phosphor';

/** The first look's phosphors (E1's and E2's monitors); the registered ones are in phosphor.ts. */
export type Phosphor = 'green' | 'blue' | 'white';
/** A view's phosphor: the first look's, or a registered one with its flash and afterglow (P7, P14 …). */
export type CrtPhosphor = Phosphor | PhosphorId;

const PHOSPHOR: Record<Phosphor, { core: string; glow: string; bg: string; dim: string }> = {
  green: { core: '#9dffb8', glow: 'rgba(60,255,120,0.28)', bg: '#04100a', dim: 'rgba(80,200,120,0.10)' },
  blue: { core: '#cfe6ff', glow: 'rgba(110,170,255,0.30)', bg: '#03060f', dim: 'rgba(120,160,230,0.10)' },
  white: { core: '#f4f6ff', glow: 'rgba(220,230,255,0.25)', bg: '#06070a', dim: 'rgba(200,200,220,0.08)' },
};

interface Look {
  core: string;
  glow: string;
  bg: string;
  dim: string;
  /** The faint glow of the whole face. */
  haze: string;
  /** A registered phosphor (flash and afterglow), or null for the first look. */
  preset: PhosphorSpec | null;
}

const WHITE: Rgb = [255, 255, 255];
const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const cssRgb = (c: Rgb, alpha = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;

function lookFor(p: CrtPhosphor): Look {
  if (isPhosphorId(p)) {
    const s = PHOSPHORS[p];
    return { core: cssRgb(mixRgb(s.afterglow, WHITE, 0.45)), glow: cssRgb(s.afterglow, 0.28), bg: s.screen, dim: cssRgb(s.afterglow, 0.1), haze: s.haze, preset: s };
  }
  return { ...PHOSPHOR[p], haze: 'rgba(40,90,60,0.18)', preset: null };
}

export interface CrtViewOptions {
  name?: string;
  /** Face diameter, m (a 6-inch tube: 0.152). */
  diameterM?: number;
  housing?: 'panel' | 'tube';
  /** The first look's 'green' (default), 'blue' or 'white', or a registered phosphor: 'P1', 'P4', 'P7', 'P14', 'P31'. */
  phosphor?: CrtPhosphor;
  /** The pick-up plate over a Williams storage tube's face. */
  pickupPlate?: boolean;
  /** Size of the raster, as a fraction of the face diameter (it fits inside the round face). */
  rasterFraction?: number;
  /** Panel size (housing 'panel'), m. */
  panel?: { width: number; height: number };
  pxPerMetre?: number;
  /** The part id to tag it with (default 'crt'). */
  partId?: string;
  /** Points mode: the radius of a spot's bright core, in face units (default 0.012 / CRT_FACE_UNIT: 1.2% of the face's width). */
  spotSize?: number;
  /** Points mode: how far a spot's soft glow reaches, as a multiple of `spotSize` (default 2.5; 2.7 with a registered phosphor). */
  glowSize?: number;
  /**
   * Points mode, a two-colour phosphor: how long a spot shows the flash
   * colour after the beam strikes it, µs to 10% (default: the phosphor's
   * own; a longer one lets the eye catch the beam writing at real speed).
   */
  flashUs?: number;
}

export interface CrtView extends PartView {
  readonly face: CanvasSurface;
  /** Redraw the face now (update() does it every frame). */
  draw(): void;
  /** Canvas pixel → raster row (for clicking a line), or null. */
  rowAt(px: { x: number; y: number }): number | null;
  /** Face units (−1..1, y up) of a uv on the face's mesh (a StageEvent's `uv`). */
  uvToFace(uv: { x: number; y: number }): { x: number; y: number };
  /** Canvas pixels of a face point. */
  faceToCanvas(x: number, y: number): { x: number; y: number };
  /** The world position of a face point, on the face's surface (a light pen's aim, a label). */
  faceToWorld(x: number, y: number, target?: THREE.Vector3): THREE.Vector3;
  /** Face units of a world point on (or near) the face, such as where a pointer's ray meets its plane. */
  worldToFace(p: THREE.Vector3): { x: number; y: number };
  /** The face's outward normal, world. */
  faceNormal(target?: THREE.Vector3): THREE.Vector3;
}

export function buildCrtView(stage: Stage, face: CrtFace, o: CrtViewOptions = {}): CrtView {
  const D = o.diameterM ?? 0.152;
  const R = D / 2;
  const ph = lookFor(o.phosphor ?? 'green');
  const g = new THREE.Group();
  g.name = o.name ?? 'crt';

  // --- the tube --------------------------------------------------------------------------------
  const tube = new THREE.Group();
  tube.name = 'crt-tube';
  const glass = mat('crt-glass');
  const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(R, R, D * 0.05, 48), glass);
  faceDisc.rotation.x = Math.PI / 2;
  faceDisc.position.z = -D * 0.025;
  const funnelLen = D * 0.95;
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.98, R * 0.24, funnelLen, 48, 1, true), mat('glass'));
  funnel.rotation.x = -Math.PI / 2;
  funnel.position.z = -D * 0.05 - funnelLen / 2;
  const neckLen = D * 1.1;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.24, R * 0.24, neckLen, 24, 1, true), mat('glass'));
  neck.rotation.x = -Math.PI / 2;
  neck.position.z = -D * 0.05 - funnelLen - neckLen / 2;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.26, R * 0.26, D * 0.12, 24), mat('bakelite'));
  base.rotation.x = -Math.PI / 2;
  base.position.z = neck.position.z - neckLen / 2 - D * 0.06;
  tube.add(faceDisc, funnel, neck, base);
  // the electron gun in the neck (seen Inside)
  const gun = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const el = new THREE.Mesh(new THREE.CylinderGeometry(R * (0.12 - i * 0.012), R * (0.12 - i * 0.012), D * 0.08, 16), mat(i % 2 ? 'nickel' : 'iron'));
    el.rotation.x = Math.PI / 2;
    el.position.z = neck.position.z - neckLen * 0.3 + i * D * 0.11;
    gun.add(el);
  }
  // deflection plates
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(R * 0.3, 0.002, D * 0.12), mat('nickel'));
    plate.position.set(0, s * R * 0.12, neck.position.z + neckLen * 0.35);
    gun.add(plate);
    const plate2 = new THREE.Mesh(new THREE.BoxGeometry(0.002, R * 0.3, D * 0.12), mat('nickel'));
    plate2.position.set(s * R * 0.12, 0, neck.position.z + neckLen * 0.45);
    gun.add(plate2);
  }
  gun.visible = false;
  tube.add(gun);
  g.add(tube);

  // the beam: a thin bright line from the gun to the spot (Inside)
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x9dffb8, transparent: true, opacity: 0.55, toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 1, 6), beamMat);
  beam.visible = false;
  g.add(beam);
  const gunTip = new THREE.Vector3(0, 0, neck.position.z + neckLen * 0.2);

  // --- the face: a canvas -------------------------------------------------------------------------
  const ppm = o.pxPerMetre ?? Math.round(560 / D);
  const surf = stage.surface({ width: D, height: D, pxPerMetre: ppm, emissive: true, name: `${g.name}-face` });
  surf.mesh.position.z = 0.0012;
  // a round face: mask the square canvas with a circle
  const circle = new THREE.Mesh(new THREE.RingGeometry(R * 0.995, R * 1.5, 64), new THREE.MeshBasicMaterial({ color: 0x0a0c0b }));
  circle.position.z = 0.0016;
  g.add(surf.mesh, circle);

  // --- housing -----------------------------------------------------------------------------------
  const casings: THREE.Object3D[] = [];
  if ((o.housing ?? 'panel') === 'panel') {
    const pw = o.panel?.width ?? D * 1.5;
    const phh = o.panel?.height ?? D * 1.5;
    const shape = new THREE.Shape();
    shape.moveTo(-pw / 2, -phh / 2);
    shape.lineTo(pw / 2, -phh / 2);
    shape.lineTo(pw / 2, phh / 2);
    shape.lineTo(-pw / 2, phh / 2);
    shape.lineTo(-pw / 2, -phh / 2);
    const hole = new THREE.Path();
    hole.absarc(0, 0, R * 1.02, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const panel = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false }), mat('enamel-grey'));
    panel.position.z = 0.002;
    panel.castShadow = true;
    g.add(panel);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(R * 1.03, D * 0.025, 10, 64), mat('enamel-black'));
    bezel.position.z = 0.007;
    g.add(bezel);
    // the box behind the panel, around the tube: see-through Inside
    const depth = D * 0.05 + funnelLen + neckLen + D * 0.15;
    const box = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.96, phh * 0.96, depth), mat('enamel-grey'));
    box.position.z = -depth / 2;
    box.userData.casing = true;
    g.add(box);
    casings.push(box);
  } else {
    // a cradle under the bare tube
    for (const z of [-D * 0.4, -D * 1.6]) {
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(D * 0.7, D * 0.06, D * 0.12), mat('walnut'));
      saddle.position.set(0, -R - D * 0.03, z);
      g.add(saddle);
    }
    if (o.pickupPlate) {
      // the pick-up plate: a fine metal gauze on the face, wired to the amplifier
      const plate = new THREE.Mesh(
        new THREE.CircleGeometry(R * 0.96, 48),
        new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.8, roughness: 0.35, transparent: true, opacity: 0.38 }),
      );
      plate.position.z = 0.003;
      plate.name = 'pickup-plate';
      plate.userData.casing = true;
      g.add(plate);
      casings.push(plate);
      const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, D * 0.6, 6), mat('copper'));
      lead.position.set(R * 0.9, -R * 0.6, 0.004);
      lead.rotation.z = 0.6;
      g.add(lead);
    }
  }

  // --- drawing ------------------------------------------------------------------------------------
  const ctx = surf.ctx;
  const W = surf.canvas.width;
  const H = surf.canvas.height;
  const frac = o.rasterFraction ?? 0.66;
  let inside = false;
  let lastSpot: { x: number; y: number } | null = null;

  const rasterBox = () => {
    const r = face.raster!;
    const side = W * frac;
    const extra = (r.splitAfter?.length ?? 0) * 0.6;
    const cw = side / (r.cols + extra);
    const ch = (W * frac) / r.rows;
    const x0 = (W - cw * (r.cols + extra)) / 2;
    const y0 = (H - ch * r.rows) / 2;
    return { cw, ch, x0, y0, extra };
  };

  const colX = (c: number, cw: number, x0: number, split: number[] | undefined) => {
    let gaps = 0;
    if (split) for (const s of split) if (c > s) gaps++;
    return x0 + (c + gaps * 0.6) * cw;
  };

  const background = () => {
    ctx.fillStyle = ph.bg;
    ctx.fillRect(0, 0, W, H);
    // the faint glow of the whole phosphor
    const grd = ctx.createRadialGradient(W / 2, H / 2, W * 0.05, W / 2, H / 2, W / 2);
    grd.addColorStop(0, ph.haze);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
  };

  const draw = () => {
    // points with a registered phosphor keep the unlit face outside the tiles they light (see paintLight)
    const summing = face.mode === 'points' && !face.dark && ph.preset !== null;
    if (!summing || !clean) background();
    if (!summing) clean = false;
    lastSpot = null;
    if (face.dark) {
      surf.update();
      return;
    }
    if (face.mode === 'raster' && face.raster) drawRaster();
    else if (face.mode === 'points') drawPoints();
    surf.update();
  };

  const drawRaster = () => {
    const r = face.raster!;
    const { cw, ch, x0, y0 } = rasterBox();
    const bright = r.bright?.() ?? null;
    const beamAt = r.beam?.() ?? null;
    const dotR = Math.max(1.2, Math.min(cw, ch) * 0.16);
    const dashW = cw * 0.72;
    const marks = r.marks?.() ?? [];
    for (const m of marks) {
      const y = y0 + (m.row + 0.5) * ch;
      ctx.fillStyle = m.color;
      ctx.globalAlpha = 0.18;
      ctx.fillRect(x0 - cw * 0.4, y - ch * 0.45, colX(r.cols - 1, cw, x0, r.splitAfter) + cw * 1.4 - x0, ch * 0.9);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(x0 - cw * 1.4, y - ch * 0.35);
      ctx.lineTo(x0 - cw * 0.6, y);
      ctx.lineTo(x0 - cw * 1.4, y + ch * 0.35);
      ctx.fill();
    }
    for (let row = 0; row < r.rows; row++) {
      const lvl = Math.max(0, Math.min(1, r.level?.(row) ?? 1));
      if (lvl <= 0.01) continue;
      const isBright = row === bright;
      const y = y0 + (row + 0.5) * ch;
      const a = (isBright ? 1 : 0.62) * lvl;
      for (let c = 0; c < r.cols; c++) {
        const x = colX(c, cw, x0, r.splitAfter) + cw * 0.18;
        const one = r.bit(row, c);
        // glow
        ctx.fillStyle = ph.glow;
        ctx.globalAlpha = a;
        if (one) roundRect(ctx, x - dotR * 1.6, y - dotR * 1.6, dashW + dotR * 3.2, dotR * 3.2, dotR * 1.6);
        else {
          ctx.beginPath();
          ctx.arc(x, y, dotR * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        // core
        ctx.fillStyle = ph.core;
        ctx.globalAlpha = a;
        if (one) roundRect(ctx, x - dotR, y - dotR, dashW, dotR * 2, dotR);
        else {
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    if (beamAt) {
      const col = beamAt.col ?? r.cols - 1;
      const x = colX(Math.min(col, r.cols - 1), cw, x0, r.splitAfter) + cw * 0.5;
      const y = y0 + (beamAt.row + 0.5) * ch;
      lastSpot = { x, y };
      if (inside) {
        ctx.strokeStyle = beamAt.action ? 'rgba(255,200,90,0.7)' : 'rgba(160,255,190,0.45)';
        ctx.lineWidth = Math.max(1, ch * 0.08);
        ctx.strokeRect(x0 - cw * 0.3, y - ch * 0.5, colX(r.cols - 1, cw, x0, r.splitAfter) + cw * 1.3 - x0, ch);
        const halo = ctx.createRadialGradient(x, y, 0, x, y, cw * 1.4);
        halo.addColorStop(0, beamAt.action ? 'rgba(255,220,140,0.95)' : 'rgba(210,255,220,0.9)');
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(x - cw * 1.5, y - cw * 1.5, cw * 3, cw * 3);
      }
    }
  };

  // --- points ------------------------------------------------------------------------------------------------
  // A registered phosphor's spots are summed into the face's pixels: each spot is a small picture made once
  // (at each pixel round the strike, how much of the phosphor's colour and how much of a white-hot core)
  // added where the beam struck, and only the 32-pixel tiles lit this frame or the last are coloured and put
  // back on the canvas. No drawing call per spot: the cost is the spots' area and the lit tiles, whatever
  // the browser's canvas does. Spots under 1.5 pixels are a dot and a little of it in the four dots round
  // it, their brightness capped before colouring, so a line of them keeps the phosphor's hue. The first
  // look (no registered phosphor) stamps one pre-drawn soft spot for each point.
  /** Canvas pixels per face unit. */
  const unit = W * CRT_FACE_UNIT;
  const corePx = (o.spotSize ?? 0.012 / CRT_FACE_UNIT) * unit;
  const preset = ph.preset;
  const flash10 = o.flashUs ?? preset?.flash10 ?? 0;
  const twoColour = !!preset && flash10 > 0 && preset.flash.some((v, i) => v !== preset.afterglow[i]);
  const tiny = !!preset && corePx < 1.5;

  // the spots glowing now, newest first (kept between frames: no garbage per spot)
  let cap = 0;
  let xs = new Float32Array(0);
  let ys = new Float32Array(0);
  let bs = new Float32Array(0);
  let ages = new Float64Array(0);
  const collect = (): number => {
    let n = 0;
    face.forEachGlowing((x, y, b, age) => {
      if (n === cap) {
        cap = Math.max(1024, cap * 2);
        const grow = <T extends Float32Array | Float64Array>(a: T, make: (len: number) => T): T => {
          const b2 = make(cap);
          b2.set(a);
          return b2;
        };
        xs = grow(xs, (l) => new Float32Array(l));
        ys = grow(ys, (l) => new Float32Array(l));
        bs = grow(bs, (l) => new Float32Array(l));
        ages = grow(ages, (l) => new Float64Array(l));
      }
      xs[n] = W / 2 + x * unit;
      ys[n] = H / 2 - y * unit;
      bs[n] = b;
      ages[n] = age;
      n++;
    });
    return n;
  };

  // the first look: one soft spot, its core colour to its glow colour, laid on with the newest on top
  let sprite: HTMLCanvasElement | null = null;
  let spriteHalf = 0;
  const paintSprites = (n: number) => {
    if (!sprite) {
      const rr = corePx * (o.glowSize ?? 2.5);
      spriteHalf = Math.ceil(rr) + 1;
      sprite = spriteCanvas(spriteHalf);
      const sg = sprite.getContext('2d')!;
      const grd = sg.createRadialGradient(spriteHalf, spriteHalf, 0, spriteHalf, spriteHalf, rr);
      grd.addColorStop(0, ph.core);
      grd.addColorStop(0.35, ph.glow);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      sg.fillStyle = grd;
      sg.fillRect(0, 0, spriteHalf * 2, spriteHalf * 2);
    }
    for (let i = n - 1; i >= 0; i--) {
      const b = Math.min(1, bs[i]);
      if (b < 0.004) continue;
      ctx.globalAlpha = b;
      ctx.drawImage(sprite, xs[i] - spriteHalf, ys[i] - spriteHalf);
    }
    ctx.globalAlpha = 1;
  };

  // a registered phosphor: the spot's picture, as two weights a pixel (colour, white)
  const glowPx = corePx * (o.glowSize ?? 2.7);
  const kHalf = tiny ? 1 : Math.ceil(glowPx);
  const kSide = kHalf * 2 + 1;
  const kColour = new Float32Array(kSide * kSide);
  const kWhite = new Float32Array(kSide * kSide);
  if (tiny) {
    kColour[kHalf * kSide + kHalf] = 1;
    for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) kColour[(kHalf + j) * kSide + kHalf + i] = 0.35;
  } else {
    // a beam's spot: a white-hot middle and a solid core in the phosphor's colour, then a faint glow out to
    // glowSize that fades only at its edge (light scattered in the glass): [radius / glow, white, opacity]
    const k = Math.min(0.7, corePx / glowPx);
    const stops: [number, number, number][] = [
      [0, 0.55, 1],
      [k * 0.5, 0.3, 1],
      [k * 0.9, 0, 0.95],
      [k * 1.2, 0, 0.3],
      [0.85, 0, 0.2],
      [1, 0, 0],
    ];
    for (let j = 0; j < kSide; j++)
      for (let i = 0; i < kSide; i++) {
        const d = Math.hypot(i - kHalf, j - kHalf) / glowPx;
        let w = 0;
        let a = 0;
        for (let s = 0; s < stops.length - 1; s++) {
          const [d0, w0, a0] = stops[s];
          const [d1, w1, a1] = stops[s + 1];
          if (d < d0 || d > d1) continue;
          const t = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
          w = w0 + (w1 - w0) * t;
          a = a0 + (a1 - a0) * t;
          break;
        }
        kColour[j * kSide + i] = (1 - w) * a;
        kWhite[j * kSide + i] = w * a;
      }
  }

  const TILE = 32;
  const TX = Math.ceil(W / TILE);
  const TY = Math.ceil(H / TILE);
  /** Per tile: 1 lit this frame, 2 lit the frame before. */
  const tiles = new Uint8Array(TX * TY);
  /** The face unlit (its screen colour and haze), read back once; the picture put on the canvas. */
  let unlit: Uint8ClampedArray | null = null;
  let img: ImageData | null = null;
  /** Light summed this frame: r, g, b a pixel (or, tiny spots, brightness and the flash's share of it). */
  let light: Float32Array | null = null;
  /** Points mode with a registered phosphor: outside the tiles lit last frame, the canvas shows the face unlit. */
  let clean = false;

  const paintLight = (n: number) => {
    const p = preset!;
    if (!unlit || !img || !light) {
      unlit = ctx.getImageData(0, 0, W, H).data.slice();
      img = ctx.createImageData(W, H);
      img.data.set(unlit);
      light = new Float32Array(W * H * (tiny ? 2 : 3));
    }
    const L = light;
    const after = p.afterglow;
    const fl = p.flash;
    for (let s = 0; s < n; s++) {
      const b = Math.min(1, bs[s]);
      if (b < 0.004) continue;
      const x0 = Math.round(xs[s]) - kHalf;
      const y0 = Math.round(ys[s]) - kHalf;
      const i0 = Math.max(0, -x0);
      const i1 = Math.min(kSide, W - x0);
      const j0 = Math.max(0, -y0);
      const j1 = Math.min(kSide, H - y0);
      if (i0 >= i1 || j0 >= j1) continue;
      const f = twoColour ? flashWeight(p, ages[s], flash10) : 0;
      if (tiny) {
        const bf = b * f;
        for (let j = j0; j < j1; j++)
          for (let i = i0; i < i1; i++) {
            const kc = kColour[j * kSide + i];
            if (kc === 0) continue;
            const q = ((y0 + j) * W + x0 + i) * 2;
            L[q] += b * kc;
            L[q + 1] += bf * kc;
          }
      } else {
        const cr = (after[0] + (fl[0] - after[0]) * f) * b;
        const cg = (after[1] + (fl[1] - after[1]) * f) * b;
        const cb = (after[2] + (fl[2] - after[2]) * f) * b;
        const wb = 255 * b;
        for (let j = j0; j < j1; j++) {
          let q = ((y0 + j) * W + x0 + i0) * 3;
          let kq = j * kSide + i0;
          for (let i = i0; i < i1; i++, q += 3, kq++) {
            const kc = kColour[kq];
            const kw = kWhite[kq] * wb;
            L[q] += cr * kc + kw;
            L[q + 1] += cg * kc + kw;
            L[q + 2] += cb * kc + kw;
          }
        }
      }
      const tx1 = Math.floor((x0 + i1 - 1) / TILE);
      const ty1 = Math.floor((y0 + j1 - 1) / TILE);
      for (let ty = Math.floor((y0 + j0) / TILE); ty <= ty1; ty++) for (let tx = Math.floor((x0 + i0) / TILE); tx <= tx1; tx++) tiles[ty * TX + tx] |= 1;
    }
    // colour the tiles lit now, put the unlit face back in those lit last time; on a canvas that isn't clean, every tile
    if (!clean) for (let t = 0; t < tiles.length; t++) tiles[t] |= 2;
    const out = img.data;
    for (let ty = 0; ty < TY; ty++) {
      let first = -1;
      let last = -1;
      for (let tx = 0; tx < TX; tx++) {
        const t = ty * TX + tx;
        const flags = tiles[t];
        if (!flags) continue;
        if (first < 0) first = tx;
        last = tx;
        const xa = tx * TILE;
        const xb = Math.min(W, xa + TILE);
        const yb = Math.min(H, (ty + 1) * TILE);
        for (let y = ty * TILE; y < yb; y++) {
          for (let x = xa; x < xb; x++) {
            const c = y * W + x;
            const o4 = c * 4;
            if (!(flags & 1)) {
              out[o4] = unlit[o4];
              out[o4 + 1] = unlit[o4 + 1];
              out[o4 + 2] = unlit[o4 + 2];
              continue;
            }
            if (tiny) {
              const v = L[c * 2];
              if (v <= 0) {
                out[o4] = unlit[o4];
                out[o4 + 1] = unlit[o4 + 1];
                out[o4 + 2] = unlit[o4 + 2];
                continue;
              }
              const a = v < 1 ? v : 1;
              const fr = Math.min(1, L[c * 2 + 1] / v);
              out[o4] = unlit[o4] + a * (after[0] + (fl[0] - after[0]) * fr);
              out[o4 + 1] = unlit[o4 + 1] + a * (after[1] + (fl[1] - after[1]) * fr);
              out[o4 + 2] = unlit[o4 + 2] + a * (after[2] + (fl[2] - after[2]) * fr);
              L[c * 2] = 0;
              L[c * 2 + 1] = 0;
            } else {
              const q = c * 3;
              out[o4] = unlit[o4] + L[q];
              out[o4 + 1] = unlit[o4 + 1] + L[q + 1];
              out[o4 + 2] = unlit[o4 + 2] + L[q + 2];
              L[q] = 0;
              L[q + 1] = 0;
              L[q + 2] = 0;
            }
          }
        }
        tiles[t] = flags & 1 ? 2 : 0;
      }
      // one strip a row of tiles, from its first changed tile to its last
      if (first >= 0) ctx.putImageData(img, 0, 0, first * TILE, ty * TILE, Math.min(W, (last + 1) * TILE) - first * TILE, Math.min(H, (ty + 1) * TILE) - ty * TILE);
    }
    clean = true;
  };

  const drawPoints = () => {
    const n = collect();
    if (preset) paintLight(n);
    else paintSprites(n);
    if (n) lastSpot = { x: xs[0], y: ys[0] };
  };

  const placeBeam = () => {
    if (!inside || !lastSpot) {
      beam.visible = false;
      return;
    }
    const spot = new THREE.Vector3((lastSpot.x / W - 0.5) * D, (0.5 - lastSpot.y / H) * D, 0);
    const dir = spot.clone().sub(gunTip);
    const len = dir.length();
    beam.visible = true;
    beam.scale.set(1, len, 1);
    beam.position.copy(gunTip).addScaledVector(dir, 0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  };

  stage.tagPart(g, o.partId ?? 'crt');
  draw();

  // points mode redraws only when something it shows has moved on
  let drawnKey = '';
  const local = new THREE.Vector3();
  const faceMetres = CRT_FACE_UNIT * D;
  const meshMatrix = () => {
    surf.mesh.updateWorldMatrix(true, false);
    return surf.mesh;
  };

  return {
    partId: o.partId ?? 'crt',
    object: g,
    face: surf,
    draw,
    update() {
      if (face.mode === 'points') {
        const key = `${face.sim.now}|${face.version}|${face.dark}|${inside}`;
        if (key !== drawnKey) {
          drawnKey = key;
          draw();
        }
      } else draw();
      placeBeam();
    },
    setInside(on) {
      inside = on;
      gun.visible = on;
      for (const c of casings) c.visible = true;
      draw();
      placeBeam();
    },
    rowAt(px) {
      if (face.mode !== 'raster' || !face.raster) return null;
      const { ch, y0 } = rasterBox();
      const row = Math.floor((px.y - y0) / ch);
      return row >= 0 && row < face.raster.rows ? row : null;
    },
    uvToFace: (uv) => ({ x: (uv.x - 0.5) / CRT_FACE_UNIT, y: (uv.y - 0.5) / CRT_FACE_UNIT }),
    faceToCanvas: (x, y) => ({ x: W / 2 + x * unit, y: H / 2 - y * unit }),
    faceToWorld: (x, y, target = new THREE.Vector3()) => meshMatrix().localToWorld(target.set(x * faceMetres, y * faceMetres, 0)),
    worldToFace(p) {
      const l = meshMatrix().worldToLocal(local.copy(p));
      return { x: l.x / faceMetres, y: l.y / faceMetres };
    },
    faceNormal: (target = new THREE.Vector3()) => target.set(0, 0, 1).transformDirection(meshMatrix().matrixWorld),
    dispose() {
      beamMat.dispose();
      sprite = null;
      unlit = null;
      img = null;
      light = null;
    },
  };
}

/** A square canvas for a pre-drawn spot, `half` pixels from its middle to each side. */
function spriteCanvas(half: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = half * 2;
  c.height = half * 2;
  return c;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.fill();
}
