/**
 * The tube's look, and its Inside view: a glass tube on an octal base, its
 * electrodes inside. A single triode (6J5) or a twin triode (6SN7: two
 * sections side by side in one bottle).
 *
 * Inside each section: the cathode sleeve down the middle, glowing as it
 * heats; the grid, a fine helix of wire close around it on two side rods; the
 * plate, a flattened metal box around them (its front is cut away in the
 * Inside lens). The electrons boil off the hot cathode and fly out to the
 * plate, as many as the plate current says; when the grid is made negative
 * they are turned back short of it and hang round the cathode in a cloud.
 *
 * Real size at scale 1 (a GT tube about 7 cm tall). `cutaway: true` leaves the
 * front of the plate off in the Use lens too (the opened tube on a stand).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { Triode } from './model';

defineMaterial('tube-plate', { color: 0x4a4c50, metalness: 0.7, roughness: 0.55 });
defineMaterial('tube-mica', { color: 0xe8e2d0, metalness: 0, roughness: 0.6, transparent: true, opacity: 0.55 });
defineMaterial('tube-getter', { color: 0x9aa0a8, metalness: 1, roughness: 0.15 });
defineMaterial('tube-glass', { color: 0xf4f8ff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.22, physical: true });
defineMaterial('tube-base', { color: 0x1c1816, metalness: 0.05, roughness: 0.45 });

export interface TubeViewOptions {
  /** Object name, for glows ('tube'). */
  name?: string;
  /** 1 = real size. */
  scale?: number;
  /** Leave the plate's front off in the Use lens too, so the electrons always show. */
  cutaway?: boolean;
  /** Inside labels naming the cathode, grid and plate. */
  labels?: boolean;
  /** The plate current that makes a full stream of electrons, A (default the data sheet's). */
  iRef?: number;
  /** Electron dots per section (default 70). */
  electrons?: number;
}

export interface TubeView extends PartView {
  /** The top of the glass (for a label or a lead), in the view's space. */
  readonly top: THREE.Object3D;
  /** Animation step for the electrons (seconds). */
  step(dt: number): void;
}

const H_BASE = 0.012;
const H_GLASS = 0.058;
const R_GLASS = 0.0158;

interface Section {
  tube: Triode;
  cathodeMat: THREE.MeshStandardMaterial;
  front: THREE.Object3D;
  dots: THREE.InstancedMesh;
  dotMat: THREE.MeshBasicMaterial;
  /** Half-width and half-depth of the plate box; the cathode and grid radii. */
  pw: number;
  pd: number;
  rc: number;
  rg: number;
  y0: number;
  y1: number;
  x: number;
  // per dot: angle, height, phase 0..1, pass threshold
  phi: Float32Array;
  hy: Float32Array;
  ph: Float32Array;
  gate: Float32Array;
}

const tmpM = new THREE.Matrix4();
const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();

/** A tube: one triode, or the two sections of a twin triode in one bottle. */
export function buildTubeView(stage: Stage, tubes: Triode | Triode[], o: TubeViewOptions = {}): TubeView {
  const list = Array.isArray(tubes) ? tubes : [tubes];
  const twin = list.length > 1;
  const g = new THREE.Group();
  g.name = o.name ?? 'tube';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);

  // the octal base with its pins and key
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R_GLASS * 1.02, R_GLASS * 1.06, H_BASE, 24), mat('tube-base'));
  base.position.y = H_BASE / 2;
  base.castShadow = true;
  body.add(base);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 0.004, 6), mat('nickel'));
    pin.position.set(Math.cos(a) * 0.0085, -0.0015, Math.sin(a) * 0.0085);
    body.add(pin);
  }
  // the glass: a straight tube with a domed top (a GT envelope)
  const glass = new THREE.Group();
  glass.userData.casing = true;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R_GLASS, R_GLASS, H_GLASS, 28, 1, true), mat('tube-glass'));
  wall.position.y = H_BASE + H_GLASS / 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R_GLASS, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat('tube-glass'));
  dome.position.y = H_BASE + H_GLASS;
  dome.scale.y = 0.55;
  glass.add(wall, dome);
  body.add(glass);
  // the getter's silvering at the top
  const getter = new THREE.Mesh(new THREE.CylinderGeometry(R_GLASS * 0.98, R_GLASS * 0.98, 0.004, 24, 1, true), mat('tube-getter'));
  getter.position.y = H_BASE + H_GLASS - 0.004;
  getter.userData.casing = true;
  body.add(getter);
  const top = new THREE.Object3D();
  top.position.y = H_BASE + H_GLASS + R_GLASS * 0.6;
  body.add(top);

  // the electrodes of each section
  const y0 = H_BASE + 0.013;
  const y1 = H_BASE + H_GLASS - 0.012;
  const hMid = (y0 + y1) / 2;
  const hLen = y1 - y0;
  const sections: Section[] = [];
  const labels: ReturnType<Stage['label']>[] = [];
  const nDots = o.electrons ?? 70;
  list.forEach((tube, s) => {
    const x = twin ? (s === 0 ? -0.0068 : 0.0068) : 0;
    const pw = twin ? 0.0052 : 0.0075; // plate half-width (x)
    const pd = twin ? 0.0042 : 0.0055; // plate half-depth (z)
    const rc = 0.0011;
    const rg = twin ? 0.0027 : 0.0034;
    const sec = new THREE.Group();
    sec.position.x = x;
    body.add(sec);
    // cathode sleeve, glowing with heat (its own material: it changes colour)
    const cathodeMat = new THREE.MeshStandardMaterial({ color: 0xb8b4aa, metalness: 0.4, roughness: 0.6, emissive: new THREE.Color(0xff6a1a), emissiveIntensity: 0 });
    const cathode = new THREE.Mesh(new THREE.CylinderGeometry(rc, rc, hLen + 0.004, 10), cathodeMat);
    cathode.position.y = hMid;
    sec.add(cathode);
    // grid: a helix on two side rods
    const turns = 14;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= turns * 16; i++) {
      const u = i / (turns * 16);
      const a = u * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * rg, y0 + 0.001 + u * (hLen - 0.002), Math.sin(a) * rg * 0.85));
    }
    const helix = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, 0.00018, 4, false), mat('nickel'));
    sec.add(helix);
    for (const sx of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.00035, 0.00035, hLen + 0.006, 5), mat('copper'));
      rod.position.set(sx * rg, hMid, 0);
      sec.add(rod);
    }
    // the plate: a flattened box, its front (toward +z) a separate piece to cut away
    const plateH = hLen;
    const sheet = 0.0005;
    const backSheet = new THREE.Mesh(new THREE.BoxGeometry(pw * 2, plateH, sheet), mat('tube-plate'));
    backSheet.position.set(0, hMid, -pd);
    const sides = [-1, 1].map((sx) => {
      const sd = new THREE.Mesh(new THREE.BoxGeometry(sheet, plateH, pd * 2), mat('tube-plate'));
      sd.position.set(sx * pw, hMid, 0);
      return sd;
    });
    const frontSheet = new THREE.Mesh(new THREE.BoxGeometry(pw * 2, plateH, sheet), mat('tube-plate'));
    frontSheet.position.set(0, hMid, pd);
    backSheet.castShadow = frontSheet.castShadow = true;
    sec.add(backSheet, ...sides, frontSheet);
    // mica spacers above and below
    for (const y of [y0 - 0.002, y1 + 0.002]) {
      const mica = new THREE.Mesh(new THREE.BoxGeometry(pw * 2 + 0.004, 0.0006, pd * 2 + 0.005), mat('tube-mica'));
      mica.position.y = y;
      sec.add(mica);
    }
    // the electrons
    const dotMat = new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.00042, 6, 4), dotMat, nDots);
    dots.frustumCulled = false;
    dots.renderOrder = 6;
    dots.visible = false;
    sec.add(dots);
    const phi = new Float32Array(nDots);
    const hy = new Float32Array(nDots);
    const ph = new Float32Array(nDots);
    const gate = new Float32Array(nDots);
    for (let i = 0; i < nDots; i++) {
      // fixed pseudo-random layout (no Math.random in a view that must look the same each time)
      const r1 = frac(Math.sin(i * 12.9898 + s * 78.233) * 43758.5453);
      const r2 = frac(Math.sin(i * 39.3468 + s * 11.135) * 24634.6345);
      const r3 = frac(Math.sin(i * 73.156 + s * 52.235) * 18329.1717);
      phi[i] = r1 * Math.PI * 2;
      hy[i] = y0 + 0.002 + r2 * (hLen - 0.004);
      ph[i] = r3;
      gate[i] = frac(r1 * 7.31 + r3 * 3.17);
    }
    sections.push({ tube, cathodeMat, front: frontSheet, dots, dotMat, pw, pd, rc, rg, y0, y1, x, phi, hy, ph, gate });
    if (o.labels) {
      const lab = (obj: THREE.Object3D, text: string, off: [number, number, number]) => labels.push(stage.label(obj, text, { inside: true, offset: off, className: 'tube-tag' }));
      if (s === 0 || !twin) {
        lab(cathode, 'cathode', [-0.002, hLen / 2 + 0.006, 0]);
        lab(helix, 'grid', [-rg - 0.006, (y0 + y1) / 2 - 0.004, 0]);
        lab(backSheet, 'plate', [pw + 0.008, 0.008, 0]);
      }
    }
  });

  let inside = false;
  const applyCut = () => {
    for (const s of sections) s.front.visible = !(inside || o.cutaway);
    for (const s of sections) s.dots.visible = inside || !!o.cutaway;
  };
  applyCut();

  const stateFn = () => {
    if (list.length === 1) return list[0].state();
    const out: Record<string, string | number | boolean> = { tube: `${list[0].spec.id} twin triode` };
    list.forEach((t, i) => {
      const st = t.state();
      out[`section ${i + 1}`] = `${st.now}; plate ${st.plate}, grid ${st.grid}, ${st['plate current']}`;
    });
    out.heater = list[0].heater ? `${list[0].spec.heaterVolts} V × ${(list[0].spec.heaterAmps * list.length).toFixed(1)} A = ${(list[0].heaterWatts * list.length).toFixed(1)} W` : 'off';
    return out;
  };
  stage.tagPart(g, 'tube', stateFn);

  const iRef = o.iRef ?? list[0].spec.rated.plateAmps;
  return {
    partId: 'tube',
    object: g,
    top,
    update() {
      for (const s of sections) {
        const T = s.tube.temperature();
        s.cathodeMat.emissiveIntensity = Math.max(0, (T - 0.25) / 0.75) * 1.6;
        s.cathodeMat.color.setHex(T > 0.5 ? 0xd8b08a : 0xb8b4aa);
      }
    },
    step(dt) {
      if (!(inside || o.cutaway)) return;
      for (const s of sections) {
        const e = s.tube.emission();
        if (e < 0.03) {
          s.dots.visible = false;
          continue;
        }
        s.dots.visible = true;
        const ia = s.tube.plateCurrent;
        const pass = Math.min(1, ia / iRef);
        const speed = 0.9; // phase a second, a picture of the motion (real electrons cross in nanoseconds)
        const shown = Math.max(6, Math.round(s.phi.length * Math.min(1, e)));
        const sc = 1;
        tmpS.set(sc, sc, sc);
        for (let i = 0; i < s.phi.length; i++) {
          if (i >= shown) {
            tmpP.set(0, -1, 0);
            tmpM.compose(tmpP, tmpQ, tmpS.set(0.0001, 0.0001, 0.0001));
            s.dots.setMatrixAt(i, tmpM);
            tmpS.set(sc, sc, sc);
            continue;
          }
          const through = s.gate[i] < pass;
          s.ph[i] = (s.ph[i] + dt * speed * (through ? 1 : 0.45)) % 1;
          const c = Math.cos(s.phi[i]);
          const sn = Math.sin(s.phi[i]);
          // distance to the plate box along this direction
          const rp = Math.min(s.pw / Math.max(1e-6, Math.abs(c)), s.pd / Math.max(1e-6, Math.abs(sn)));
          let r: number;
          if (through) r = s.rc + (rp - s.rc) * s.ph[i];
          else {
            // turned back: out toward the grid and back to the cathode
            const u = s.ph[i] < 0.5 ? s.ph[i] * 2 : (1 - s.ph[i]) * 2;
            r = s.rc + (s.rg * 0.85 - s.rc) * u;
          }
          tmpP.set(c * r, s.hy[i], sn * r);
          tmpM.compose(tmpP, tmpQ, tmpS);
          s.dots.setMatrixAt(i, tmpM);
        }
        s.dots.instanceMatrix.needsUpdate = true;
        s.dotMat.opacity = 0.55 + 0.4 * Math.min(1, e);
      }
    },
    setInside(on) {
      inside = on;
      applyCut();
    },
    state: stateFn,
    dispose() {
      for (const s of sections) {
        s.cathodeMat.dispose();
        s.dotMat.dispose();
      }
      for (const l of labels) l.dispose();
    },
  };
}

function frac(x: number): number {
  return x - Math.floor(x);
}
