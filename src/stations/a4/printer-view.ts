/**
 * Baudot's receiver on the bench: an iron case with the five receiving
 * electromagnets under a glass cover (each armature drops when its unit was
 * marking), the typewheel turning in step with the distributor, the printing
 * arm, a roll of paper strip, and the printed strip laid out in front of it,
 * newest letter at the right. About 22 cm wide.
 *
 * Inside: the magnets glow while set this turn, and letters printed from the
 * wrong units (the distributors out of step) are marked in red on the strip.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, mat } from '../../parts/materials';
import { block } from '../../parts/wire/view';
import { UNITS } from './common';
import type { BaudotReceiver } from './receiver';

defineMaterial('baudot-iron', { color: 0x3a3d40, metalness: 0.65, roughness: 0.5 });

const W = 0.22;
const H = 0.09;
const D = 0.15;
const STRIP_W = 0.2;
const STRIP_D = 0.016;

export interface PrinterView {
  readonly object: THREE.Group;
  readonly strip: CanvasSurface;
  update(turnAngle: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildPrinterView(stage: Stage, rx: BaudotReceiver, o: { name: string; color: string; title?: string }): PrinterView {
  const g = new THREE.Group();
  g.name = o.name;
  const base = block(W, H, D, 'baudot-iron');
  g.add(base);
  const deck = block(W - 0.02, 0.006, D - 0.02, 'brass-dark');
  deck.position.y = H;
  g.add(deck);

  // the five receiving magnets, and their armatures
  const coilMats: THREE.MeshStandardMaterial[] = [];
  const arms: THREE.Group[] = [];
  for (let u = 0; u < UNITS; u++) {
    const x = -0.075 + u * 0.026;
    const m = new THREE.MeshStandardMaterial({ color: 0xb5562c, metalness: 0.7, roughness: 0.45, emissive: new THREE.Color(o.color), emissiveIntensity: 0 });
    coilMats.push(m);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.028, 14), m);
    coil.position.set(x, H + 0.02, -0.03);
    coil.castShadow = true;
    g.add(coil);
    const arm = new THREE.Group();
    arm.position.set(x, H + 0.036, -0.045);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.003, 0.03), mat('iron'));
    bar.position.z = 0.015;
    arm.add(bar);
    g.add(arm);
    arms.push(arm);
  }
  const cover = block(0.15, 0.05, 0.06, 'glass');
  cover.position.set(-0.023, H + 0.006, -0.03);
  cover.userData.casing = true;
  g.add(cover);

  // the typewheel and the printing arm
  const wheel = new THREE.Group();
  wheel.position.set(0.075, H + 0.03, 0.035);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 32), mat('brass'));
  disc.rotation.z = Math.PI / 2;
  wheel.add(disc);
  for (let i = 0; i < 8; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.003, 0.004), mat('ink'));
    const a = (i / 8) * Math.PI * 2;
    rib.position.set(0, Math.cos(a) * 0.024, Math.sin(a) * 0.024);
    rib.rotation.x = a;
    wheel.add(rib);
  }
  g.add(wheel);
  const hammer = new THREE.Group();
  hammer.position.set(0.075, H + 0.004, 0.06);
  const hm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.004, 0.03), mat('steel'));
  hm.position.z = -0.012;
  hammer.add(hm);
  g.add(hammer);
  // the roll of paper strip
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.018, 24), mat('paper'));
  roll.rotation.x = Math.PI / 2;
  roll.position.set(-0.085, H + 0.03, 0.045);
  g.add(roll);

  // the printed strip, laid out in front
  const strip = stage.surface({ width: STRIP_W, height: STRIP_D, pxPerMetre: 5000, name: `${o.name} strip` });
  strip.mesh.rotation.x = -Math.PI / 2;
  strip.mesh.position.set(0, 0.0012, D / 2 + 0.018);
  g.add(strip.mesh);

  const top = new THREE.Object3D();
  top.position.set(0, H + 0.08, 0);
  g.add(top);
  const label = o.title ? stage.label(top, o.title, { inside: true }) : null;
  stage.tagPart(g, 'Baudot printer', () => rx.state());

  let inside = false;
  let drawn = -1;
  let drawnInside = false;
  const draw = () => {
    const c = strip.ctx;
    const { width, height } = strip.canvas;
    c.fillStyle = '#efe6cf';
    c.fillRect(0, 0, width, height);
    c.strokeStyle = 'rgba(120,100,60,0.35)';
    c.lineWidth = 2;
    c.strokeRect(1, 1, width - 2, height - 2);
    const tape = rx.tape;
    const cw = height * 0.62;
    const n = Math.floor((width - 16) / cw);
    const show = tape.slice(-n);
    c.font = `bold ${Math.round(height * 0.72)}px ui-monospace, Consolas, monospace`;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    let x = width - 10 - cw / 2 - (n - show.length) * 0;
    for (let i = show.length - 1; i >= 0; i--) {
      const p = show[i];
      c.fillStyle = inside && !p.ok ? '#c62828' : '#1d1a16';
      if (p.ch.trim()) c.fillText(p.ch, x, height * 0.54);
      x -= cw;
    }
    strip.update();
  };
  draw();

  return {
    object: g,
    strip,
    update(turnAngle) {
      const now = rx.sim.now;
      wheel.rotation.x = -turnAngle * Math.PI * 2;
      for (let u = 0; u < UNITS; u++) {
        const at = rx.magnetAt[u];
        const recent = at !== null && now - at < 200_000;
        arms[u].rotation.x = recent ? 0.18 : 0;
        coilMats[u].emissiveIntensity = inside && recent ? 1.2 : 0;
      }
      const sincePrint = rx.lastPrint === null ? Infinity : now - rx.lastPrint;
      hammer.rotation.x = sincePrint < 25_000 ? -0.35 * (1 - sincePrint / 25_000) : 0;
      if (rx.prints !== drawn || inside !== drawnInside) {
        drawn = rx.prints;
        drawnInside = inside;
        draw();
      }
    },
    setInside(on) {
      inside = on;
    },
    dispose() {
      for (const m of coilMats) m.dispose();
      label?.dispose();
    },
  };
}
