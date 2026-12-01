/**
 * A register of flip-flops, drawn: a row of plug-in units on a steel base,
 * one unit a digit, the most significant on the left as binary is written.
 * Each unit carries its pair of triodes in one glass bottle (heaters glowing
 * while the power is on) and, on its front, the neon lamp across the 1 tube's
 * plate resistor: lit while that tube conducts, that is while the digit holds
 * 1 (the flip-flop part's lamp, as D5 draws it). The digits' numbers are
 * printed along the front edge.
 *
 * Inside: the clear line along the back of the units and each digit's set
 * line flash as they are pulsed. `open: { digit }` stands that digit's
 * flip-flop in front, solved as two triodes, drawn by buildFlipFlopView (its
 * electrons, its currents). The whole register is tagged 'flip-flop' (the
 * carried part), with the station's own card if it gives one.
 *
 *   const v = buildRegisterView(stage, reg, { card: { name, rule }, open: { digit: 0, scale: 0.5, at: [0, 0, 0.07] } });
 *   v.update() each frame;  v.step(dt) for the Inside flows;  v.setInside(on)
 *
 * About 1.2 cm a digit, 4.5 cm tall at scale 1.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import { WireRun, type V3 } from '../wire/view';
import type { FlipFlopRegister } from './register';
import { buildFlipFlopView, type FlipFlopView } from './view';

export interface RegisterViewOptions {
  name?: string;
  /** Centre to centre of the units, m (default 0.012). */
  pitch?: number;
  /** The digits' numbers along the front (default true). */
  numbers?: boolean;
  /** The station's own card for the register (default: the library's flip-flop card). */
  card?: { name: string; rule: string };
  /** Stand one digit's flip-flop in front, drawn by buildFlipFlopView (the digit must be solved: reg.circuit(digit)). */
  open?: { digit: number; scale?: number; at?: V3 };
}

export interface RegisterView extends PartView {
  /** Each digit's neon lamp (digit i at index i). */
  readonly lamps: THREE.Object3D[];
  /** The opened digit's view, if any. */
  readonly opened: FlipFlopView | null;
  /** Width of the row of units, m. */
  readonly width: number;
  step(dt: number): void;
}

const UNIT_H = 0.03;
const UNIT_D = 0.026;
const BASE_H = 0.006;

export function buildRegisterView(stage: Stage, reg: FlipFlopRegister, o: RegisterViewOptions = {}): RegisterView {
  const g = new THREE.Group();
  g.name = o.name ?? 'register';
  const n = reg.bits;
  const pitch = o.pitch ?? 0.012;
  const width = n * pitch;
  const xOf = (digit: number) => (n - 1 - digit - (n - 1) / 2) * pitch; // digit 0 on the right
  // the steel base, and a back plate carrying the clear line
  const base = new THREE.Mesh(new THREE.BoxGeometry(width + 0.012, BASE_H, UNIT_D + 0.012), mat('ff-chassis'));
  base.position.y = BASE_H / 2;
  base.castShadow = base.receiveShadow = true;
  const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.012, UNIT_H * 0.7, 0.003), mat('ff-chassis'));
  back.position.set(0, BASE_H + (UNIT_H * 0.7) / 2, -UNIT_D / 2 - 0.004);
  back.castShadow = true;
  g.add(base, back);
  // the units: a chassis, the bottle on top, the neon lamp in front
  const unitGeo = new THREE.BoxGeometry(pitch * 0.82, UNIT_H, UNIT_D);
  const bottleGeo = new THREE.CylinderGeometry(pitch * 0.3, pitch * 0.3, 0.016, 14);
  const plateGeo = new THREE.BoxGeometry(pitch * 0.32, 0.008, pitch * 0.12);
  const heaterGeo = new THREE.SphereGeometry(pitch * 0.07, 8, 6);
  const lampGeo = new THREE.SphereGeometry(pitch * 0.2, 12, 8);
  const holderGeo = new THREE.CylinderGeometry(pitch * 0.24, pitch * 0.26, 0.003, 12);
  const litMat = new THREE.MeshStandardMaterial({ color: 0xff7a3a, emissive: 0xff5a1f, emissiveIntensity: 2.6, roughness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x4d443e, emissive: 0x000000, roughness: 0.35 });
  const heaterMat = new THREE.MeshStandardMaterial({ color: 0x3a2a20, emissive: 0xff6a20, emissiveIntensity: 1.2, roughness: 0.6 });
  const lamps: THREE.Mesh[] = [];
  for (let d = 0; d < n; d++) {
    const u = new THREE.Group();
    u.name = `${g.name} digit ${d}`;
    u.position.set(xOf(d), BASE_H, 0);
    const box = new THREE.Mesh(unitGeo, mat('ff-chassis'));
    box.position.y = UNIT_H / 2;
    box.castShadow = true;
    const bottle = new THREE.Mesh(bottleGeo, mat('glass'));
    bottle.position.set(0, UNIT_H + 0.008, -0.004);
    const plate = new THREE.Mesh(plateGeo, mat('iron-dark'));
    plate.position.set(0, UNIT_H + 0.008, -0.004);
    const heater = new THREE.Mesh(heaterGeo, heaterMat);
    heater.position.set(0, UNIT_H + 0.003, -0.004);
    const holder = new THREE.Mesh(holderGeo, mat('bakelite'));
    holder.rotation.x = Math.PI / 2;
    holder.position.set(0, UNIT_H * 0.62, UNIT_D / 2 + 0.0015);
    const lamp = new THREE.Mesh(lampGeo, darkMat);
    lamp.position.set(0, UNIT_H * 0.62, UNIT_D / 2 + 0.003);
    lamp.scale.z = 0.7;
    u.add(box, plate, bottle, heater, holder, lamp);
    g.add(u);
    lamps.push(lamp);
  }
  // the digits' numbers along the front edge of the base
  let strip: ReturnType<Stage['surface']> | null = null;
  if (o.numbers !== false) {
    strip = stage.surface({ width, height: 0.006, pxPerMetre: 5000, name: `${g.name} digits` });
    const c = strip.ctx;
    c.fillStyle = '#c9ccd0';
    c.fillRect(0, 0, strip.canvas.width, strip.canvas.height);
    c.fillStyle = '#1d2024';
    c.font = `bold ${Math.round(strip.canvas.height * 0.78)}px Arial, Helvetica, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const cell = strip.canvas.width / n;
    for (let d = 0; d < n; d++) c.fillText(String(d), (n - 1 - d + 0.5) * cell, strip.canvas.height * 0.55);
    strip.update();
    strip.mesh.rotation.x = -Math.PI / 2;
    strip.mesh.position.set(0, BASE_H + 0.0003, UNIT_D / 2 + 0.0035);
    g.add(strip.mesh);
  }
  // Inside: the clear line behind the units, each digit's set line from the front
  const sim = reg.sim;
  const flashUs = Math.max(1, reg.times.pulseWidth * 4);
  const runs: WireRun[] = [];
  const yClear = BASE_H + UNIT_H * 0.55;
  runs.push(
    new WireRun({
      points: [
        [width / 2 + 0.006, yClear, -UNIT_D / 2 - 0.0015],
        [-width / 2 - 0.004, yClear, -UNIT_D / 2 - 0.0015],
      ],
      current: () => (reg.lastClear !== null && sim.now - reg.lastClear < flashUs ? 1 : 0),
      iRef: 1,
      material: 'copper',
      radius: 0.0006,
      color: FLOW.space,
      spacing: 0.006,
    }),
  );
  for (let d = 0; d < n; d++) {
    runs.push(
      new WireRun({
        points: [
          [xOf(d), BASE_H + 0.001, UNIT_D / 2 + 0.008],
          [xOf(d), BASE_H + 0.001, UNIT_D / 2 + 0.002],
          [xOf(d), BASE_H + UNIT_H * 0.3, UNIT_D / 2 + 0.0005],
        ],
        current: () => (reg.lastSet !== null && sim.now - reg.lastSet.t < flashUs && reg.lastSet.digits.includes(d) ? 1 : 0),
        iRef: 1,
        material: null,
        radius: 0.0005,
        color: FLOW.mark,
        spacing: 0.003,
      }),
    );
  }
  for (const r of runs) g.add(r.object);
  // one digit opened in front: its flip-flop solved as two triodes
  let opened: FlipFlopView | null = null;
  if (o.open) {
    const ff = reg.circuit(o.open.digit);
    if (!ff)
      throw new Error(
        `buildRegisterView: digit ${o.open.digit} of ${reg.name} is worked by its rule; open it with FlipFlopRegister({ opened: [${o.open.digit}] })`,
      );
    opened = buildFlipFlopView(stage, ff, {
      name: `${g.name} digit ${o.open.digit} opened`,
      scale: o.open.scale ?? 0.5,
      terminals: false,
      labels: false,
      neonLabels: ['0', '1'],
    });
    opened.object.position.set(...(o.open.at ?? [xOf(o.open.digit), 0, UNIT_D / 2 + 0.05]));
    g.add(opened.object);
  }
  const card = o.card;
  stage.tagPart(g, 'flip-flop', () => reg.state(), card);
  return {
    partId: 'flip-flop',
    object: g,
    lamps,
    opened,
    width,
    update() {
      const on = reg.powered;
      heaterMat.emissiveIntensity = on ? 1.2 : 0;
      for (let d = 0; d < n; d++) {
        const lit = on && reg.digits[d].neon(1);
        const m = lit ? litMat : darkMat;
        if (lamps[d].material !== m) lamps[d].material = m;
      }
      opened?.update();
    },
    step(dt) {
      for (const r of runs) r.update(dt);
      opened?.step(dt);
    },
    setInside(on) {
      for (const r of runs) r.setInside(on);
      opened?.setInside(on);
    },
    state: () => reg.state(),
    dispose() {
      for (const r of runs) r.dispose();
      opened?.dispose();
      unitGeo.dispose();
      bottleGeo.dispose();
      plateGeo.dispose();
      heaterGeo.dispose();
      lampGeo.dispose();
      holderGeo.dispose();
      litMat.dispose();
      darkMat.dispose();
      heaterMat.dispose();
    },
  };
}
