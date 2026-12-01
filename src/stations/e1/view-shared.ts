/**
 * Pieces E1's three benches share: panel controls (toggle switches, push keys,
 * lamps), a scale model of a machine's racks of valves, a teleprinter with its
 * printed sheet, and the speed watcher that tells the model how much detail to
 * trace.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { Sim } from '../../core/sim';
import { glowMaterial, mat } from '../../parts/materials';
import { detailFor, type E1Common } from './common';

export type V3 = [number, number, number];

/** A toggle switch: a lever on a bakelite base, up for on. */
export function toggleSwitch(name: string): { group: THREE.Group; set(on: boolean): void; lever: THREE.Object3D } {
  const g = new THREE.Group();
  g.name = name;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.006, 0.016), mat('bakelite'));
  base.position.y = 0.003;
  g.add(base);
  const pivot = new THREE.Group();
  pivot.position.y = 0.006;
  const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0022, 0.018, 8), mat('nickel'));
  lever.position.y = 0.009;
  lever.castShadow = true;
  pivot.add(lever);
  g.add(pivot);
  return {
    group: g,
    lever: pivot,
    set(on) {
      pivot.rotation.x = on ? -0.45 : 0.45;
    },
  };
}

/** A push key or button: a cap that goes down when pressed. */
export function pushKey(name: string, color = 'bakelite', r = 0.006): { group: THREE.Group; set(down: boolean): void; cap: THREE.Mesh } {
  const g = new THREE.Group();
  g.name = name;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.003, 18), mat('nickel'));
  ring.position.y = 0.0015;
  g.add(ring);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.008, 18), mat(color));
  cap.position.y = 0.007;
  cap.castShadow = true;
  g.add(cap);
  return {
    group: g,
    cap,
    set(down) {
      cap.position.y = down ? 0.0045 : 0.007;
    },
  };
}

/** A small indicator lamp (a neon, a beat light). */
export function lamp(name: string, color: number, r = 0.004): { group: THREE.Group; set(on: boolean, level?: number): void } {
  const g = new THREE.Group();
  g.name = name;
  const m = glowMaterial(color, 0);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m);
  bulb.position.y = r;
  g.add(bulb);
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.2, r * 1.2, r * 0.8, 12), mat('brass-dark'));
  holder.position.y = r * 0.4 - r * 0.6;
  g.add(holder);
  return {
    group: g,
    set(on, level = 1) {
      m.emissiveIntensity = on ? 2.2 * level : 0;
      m.color.setHex(on ? color : 0x3a3530);
    },
  };
}

/** A scale model of racks of valves: `racks` cabinets in a row along x, centred on the group's origin. */
export function rackModel(o: { racks: number; width: number; height: number; depth: number; name: string; valvesPerShelf?: number; shelves?: number }): THREE.Group {
  const g = new THREE.Group();
  g.name = o.name;
  const w = o.width / o.racks;
  const shelves = o.shelves ?? 4;
  const per = o.valvesPerShelf ?? 7;
  const frameMat = mat('iron-dark');
  const valveGeo = new THREE.CylinderGeometry(w * 0.035, w * 0.035, o.height * 0.06, 8);
  const glass = new THREE.MeshStandardMaterial({ color: 0xc9d4d8, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.6, emissive: new THREE.Color(0xff8a3a), emissiveIntensity: 0.25 });
  const valves = new THREE.InstancedMesh(valveGeo, glass, o.racks * shelves * per);
  let n = 0;
  const m4 = new THREE.Matrix4();
  for (let r = 0; r < o.racks; r++) {
    const x0 = -o.width / 2 + r * w;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(w * 0.06, o.height, o.depth), frameMat);
      post.position.set(x0 + w / 2 + (s * w) / 2 - s * w * 0.03, o.height / 2, 0);
      post.castShadow = true;
      g.add(post);
    }
    for (let k = 0; k < shelves; k++) {
      const y = o.height * (0.12 + (k * 0.8) / shelves);
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, o.height * 0.012, o.depth * 0.9), mat('enamel-grey'));
      shelf.position.set(x0 + w / 2, y, 0);
      g.add(shelf);
      for (let v = 0; v < per; v++) {
        m4.makeTranslation(x0 + w * (0.12 + (0.76 * v) / Math.max(1, per - 1)), y + o.height * 0.036, 0);
        valves.setMatrixAt(n++, m4);
      }
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, o.height * 0.03, o.depth), frameMat);
    top.position.set(x0 + w / 2, o.height, 0);
    g.add(top);
  }
  valves.count = n;
  g.add(valves);
  return g;
}

/** A teleprinter (a Creed page printer, roughly): a body, a platen, and a sheet showing the text printed. */
export function teleprinterModel(stage: Stage, name: string): { group: THREE.Group; setText(text: string): void; strike(on: boolean): void } {
  const g = new THREE.Group();
  g.name = name;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.32), mat('enamel-grey'));
  body.position.y = 0.07;
  body.castShadow = true;
  body.userData.casing = true;
  g.add(body);
  const keys = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.12), mat('enamel-black'));
  keys.position.set(0, 0.15, 0.1);
  keys.rotation.x = 0.25;
  g.add(keys);
  const platen = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 20), mat('rubber'));
  platen.rotation.z = Math.PI / 2;
  platen.position.set(0, 0.17, -0.07);
  g.add(platen);
  const sheet = stage.surface({ width: 0.3, height: 0.22, pxPerMetre: 2600, name: `${name}-sheet` });
  sheet.mesh.position.set(0, 0.29, -0.09);
  sheet.mesh.rotation.x = -0.18;
  g.add(sheet.mesh);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), mat('steel'));
  head.position.set(0, 0.19, -0.04);
  g.add(head);
  let shown = '\u0000';
  return {
    group: g,
    setText(text) {
      if (text === shown) return;
      shown = text;
      const { ctx, canvas } = sheet;
      ctx.fillStyle = '#f2ecdc';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#1d1a16';
      const fs = Math.round(canvas.height / 16);
      ctx.font = `${fs}px "Courier New", Courier, monospace`;
      const lines = text.split('\n');
      const visible = lines.slice(-14);
      visible.forEach((l, i) => ctx.fillText(l.slice(0, 40), fs * 0.6, fs * (1.3 + i * 1.05)));
      sheet.update();
      const last = visible[visible.length - 1] ?? '';
      head.position.x = -0.13 + Math.min(40, last.length) * 0.0066;
    },
    strike(on) {
      head.position.z = on ? -0.05 : -0.04;
    },
  };
}

/** Watches how fast the clock runs (sim µs per wall second) and sets the model's trace detail to suit. */
export function detailWatcher(sim: Sim, model: E1Common): (dt: number) => number {
  let last = sim.now;
  let rate = 0;
  return (dt: number) => {
    const adv = sim.now - last;
    last = sim.now;
    if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
    const d = detailFor(rate);
    if (d !== model.detail) model.setDetail(d);
    return rate;
  };
}

/** A small HTML label fixed to a point on the bench. */
export function tagAt(stage: Stage, parent: THREE.Object3D, text: string, at: V3, opts: { inside?: boolean; className?: string } = {}): { set(t: string): void; el: HTMLElement } {
  const o = new THREE.Object3D();
  o.position.set(...at);
  parent.add(o);
  const l = stage.label(o, text, { offset: [0, 0, 0], inside: opts.inside, className: opts.className ?? 'e1-tag' });
  return { set: l.set, el: l.el };
}
