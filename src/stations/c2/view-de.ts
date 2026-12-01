/**
 * A Difference Engine on the bench: columns of figure wheels on vertical axes
 * (units at the bottom, the table column at the left), the crank, and in the
 * Inside lens the warning levers, the carriage helices and every carry as a
 * spark running up a column.
 *
 * The figure wheels are the gear part's digit drums (parts/gear/view: digitDrum,
 * digitTexture, drumAngle, spark), stood on end so each turns about a vertical
 * axis and shows its figure at the front, as Babbage's do. (The gear part's
 * buildWheelsView now has a `layout: 'column'` and DigitWheels a `give` and
 * `restore`; this bench keeps its own drawing, its warning levers and helices,
 * and the giving stroke engine.ts plans, whose column keeps its value.)
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { FLOW, mat } from '../../parts/materials';
import { digitDrum, digitTexture, drumAngle, spark } from '../../parts/gear/view';
import type { CarryEvent } from '../../parts/gear';
import type { DifferenceEngine } from './engine';

export interface DEViewOptions {
  /** Figure wheel radius and thickness, vertical pitch, column spacing (metres). */
  radius: number;
  thick: number;
  pitch: number;
  spacing: number;
  /** Object name for the version glow ('de1', 'de2'). */
  name: string;
  /** Show the crank on top (No. 1's piece) or at the right (No. 2). */
  crank: 'top' | 'right';
}

export interface DEView {
  readonly object: THREE.Group;
  readonly crank: THREE.Group;
  /** The crank handle's knob, in world space (for a hand on it). */
  handleWorld(): THREE.Vector3;
  /** A wheel's centre in the view's own space. */
  wheelCentre(col: number, place: number): THREE.Vector3;
  readonly width: number;
  readonly height: number;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

interface Flight {
  ev: CarryEvent;
  col: number;
  mesh: THREE.Mesh;
  linger: number;
}

export function buildDEView(stage: Stage, de: DifferenceEngine, o: DEViewOptions): DEView {
  const g = new THREE.Group();
  g.name = o.name;
  const cols = de.design.columns;
  const digits = de.design.digits;
  const sim = de.sim;
  const width = (cols - 1) * o.spacing;
  const baseY = 0.06;
  const height = baseY + digits * o.pitch + 0.05;
  const colX = (j: number) => -width / 2 + j * o.spacing;
  const wheelY = (i: number) => baseY + 0.02 + i * o.pitch + o.pitch / 2;

  // ---- the frame: base, top plate, pillars ----
  const frame = new THREE.Group();
  frame.name = 'frame';
  g.add(frame);
  const plate = (y: number, t: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(width + o.spacing * 0.9, t, o.radius * 4.6), mat('brass-dark'));
    m.position.y = y;
    m.castShadow = true;
    m.receiveShadow = true;
    frame.add(m);
    return m;
  };
  plate(baseY / 2, baseY);
  const top = plate(height - 0.01, 0.02);
  top.userData.casing = true;
  for (const x of [-width / 2 - o.spacing * 0.42, width / 2 + o.spacing * 0.42])
    for (const z of [-o.radius * 2, o.radius * 2]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, height - baseY, 10), mat('steel'));
      p.position.set(x, (height + baseY) / 2, z);
      p.castShadow = true;
      frame.add(p);
    }

  // ---- the columns: figure wheels stood on a vertical axis ----
  const tex = digitTexture(10);
  const sideMat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.15, roughness: 0.5 });
  const drums: THREE.Mesh[][] = [];
  const colGroups: THREE.Group[] = [];
  for (let j = 0; j < cols; j++) {
    const cg = new THREE.Group();
    cg.name = j === 0 ? 'table column' : `difference ${j}`;
    cg.position.x = colX(j);
    g.add(cg);
    colGroups.push(cg);
    const axis = new THREE.Mesh(new THREE.CylinderGeometry(o.radius * 0.12, o.radius * 0.12, height - baseY, 8), mat('steel'));
    axis.position.y = (height + baseY) / 2;
    cg.add(axis);
    const row: THREE.Mesh[] = [];
    for (let i = 0; i < digits; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.x = Math.PI / 2; // the drum's axis stands up; its figure faces the front
      pivot.position.y = wheelY(i);
      const d = digitDrum({ radius: o.radius, length: o.thick, radix: 10, texture: tex });
      (d.material as THREE.Material[])[0] = sideMat;
      d.castShadow = true;
      pivot.add(d);
      cg.add(pivot);
      row.push(d);
    }
    drums.push(row);
    stage.tagPart(cg, 'gear', () => ({ ...de.columns[j].state(), reads: de.value(j).toString() }));
  }

  // ---- the warning levers and the carriage helices (Inside) ----
  const warnMat = mat('steel');
  const warnLit = new THREE.MeshBasicMaterial({ color: FLOW.signal, toneMapped: false });
  const warnings: THREE.Mesh[][] = [];
  const helices: (THREE.Group | null)[] = [];
  const carriage = new THREE.Group();
  carriage.name = 'carriage';
  g.add(carriage);
  for (let j = 0; j < cols; j++) {
    const ws: THREE.Mesh[] = [];
    if (j < cols - 1) {
      for (let i = 0; i < digits - 1; i++) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(o.radius * 0.5, 0.0016, 0.0025), warnMat);
        w.position.set(colX(j) + o.radius * 1.15, wheelY(i) + o.pitch / 2, o.radius * 0.55);
        carriage.add(w);
        ws.push(w);
      }
      // the carriage axis beside the column: carry arms set in a helix, one at every place
      const hx = new THREE.Group();
      hx.position.set(colX(j) + o.radius * 1.55, 0, -o.radius * 0.6);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(o.radius * 0.1, o.radius * 0.1, height - baseY, 6), mat('steel'));
      shaft.position.y = (height + baseY) / 2;
      hx.add(shaft);
      for (let i = 0; i < digits; i++) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(o.radius * 0.55, 0.0015, 0.0022), mat('brass'));
        arm.position.y = wheelY(i);
        arm.rotation.y = (i / digits) * Math.PI * 2;
        arm.geometry.translate(o.radius * 0.27, 0, 0);
        hx.add(arm);
      }
      carriage.add(hx);
      helices.push(hx);
    } else helices.push(null);
    warnings.push(ws);
  }
  stage.tagPart(carriage, 'warned-carriage', () => {
    const cs = de.carryStats();
    return { 'warnings set': de.columns.reduce((n, c) => n + c.pending().length, 0), 'carries made': cs.carries, 'longest ripple': cs.longest };
  }, {
    name: 'Carriage of tens',
    rule: 'As a figure wheel passes from 9 to 0 while it is being added to, a nib on it trips a warning lever: a carry is owed to the wheel above. In the next turn of the crank the carriage axis turns once; its carry arms are set in a helix, so they pass the places one after another from the units up, and wherever a warning is set the wheel above is turned on one. A carry that turns a 9 to 0 trips that wheel’s warning just before the next arm comes by, so a run of nines is carried in one sweep (successive carriage).',
  });

  // ---- the crank ----
  const crank = new THREE.Group();
  crank.name = 'crank';
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.016), mat('iron'));
  crankArm.position.x = 0.045;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 10), mat('walnut'));
  knob.position.set(0.085, 0.025, 0);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 12), mat('iron'));
  crank.add(crankArm, knob, hub);
  crank.traverse((m) => ((m as THREE.Mesh).castShadow = true));
  const crankPivot = new THREE.Group();
  crankPivot.add(crank);
  if (o.crank === 'top') {
    crankPivot.position.set(colX(0) + o.spacing * 0.5, height + 0.015, 0);
  } else {
    // No. 2: the crank at the right end, turning in the vertical plane across the machine
    const camStack = new THREE.Mesh(new THREE.BoxGeometry(o.spacing * 1.2, height * 0.9, o.radius * 3.6), mat('iron-dark'));
    camStack.position.set(width / 2 + o.spacing * 1.3, height * 0.45, 0);
    camStack.castShadow = true;
    camStack.name = 'cam stack';
    g.add(camStack);
    stage.tagPart(camStack, 'cam-stack', () => ({ 'turn of the cycle': `${de.phase + 1} of 4`, turns: de.turns }), { name: 'Cam stack', rule: 'Fourteen pairs of conjugate cams, turned by the crank through bevel gears, lift, turn and slide the columns, sectors and carriage axes in their order: four turns of the crank for every result (Swade 2005).' });
    crankPivot.position.set(width / 2 + o.spacing * 2.05, height * 0.55, 0);
    crankPivot.rotation.z = Math.PI / 2;
  }
  g.add(crankPivot);

  // ---- carries in flight (Inside): a spark from one wheel up to the next ----
  const flights: Flight[] = [];
  const offs = de.columns.map((c, j) =>
    c.carried.on((ev) => {
      if (ev.to < 0) return;
      const m = spark(o.radius * 0.22, FLOW.signal);
      m.visible = false;
      g.add(m);
      flights.push({ ev, col: j, mesh: m, linger: 0.35 });
    }),
  );

  let inside = false;
  const tmp = new THREE.Vector3();
  return {
    object: g,
    crank: crankPivot,
    width,
    height,
    handleWorld: () => knob.getWorldPosition(tmp.clone()),
    wheelCentre: (j, i) => new THREE.Vector3(colX(j), wheelY(i), 0),
    update(dt) {
      const now = sim.now;
      for (let j = 0; j < cols; j++) {
        const giving = de.giving.get(j);
        de.columns[j].wheels.forEach((w, i) => {
          let off = 0;
          if (giving) {
            // a giving wheel turns back to zero a tooth at a time, then is restored in the next turn
            const d = giving.digits[i] ?? 0;
            if (now < giving.restoreFrom) off = -Math.min(d, Math.max(0, (now - giving.t0) / giving.tooth));
            else off = -d * Math.max(0, 1 - (now - giving.restoreFrom) / Math.max(1, giving.restoreTo - giving.restoreFrom));
          }
          drums[j][i].rotation.z = drumAngle(w.pos.at(now) + off, 10);
        });
        warnings[j].forEach((w, i) => {
          const pending = de.columns[j].carriers[i]?.pending ?? false;
          w.rotation.z = pending ? 0.55 : 0;
          w.material = pending && inside ? warnLit : warnMat;
        });
        const hx = helices[j];
        const at = de.carriageAt[j];
        if (hx) hx.rotation.y = at === null ? 0 : -Math.min(1, Math.max(0, (now - at) / de.turnUs)) * Math.PI * 2;
      }
      crank.rotation.y = 0;
      crankPivot.rotation.y = o.crank === 'top' ? -de.crank.at() * Math.PI * 2 : 0;
      if (o.crank === 'right') crank.rotation.y = -de.crank.at() * Math.PI * 2;
      for (let k = flights.length - 1; k >= 0; k--) {
        const f = flights[k];
        const { from, to, t0, t1 } = f.ev;
        const u = Math.max(0, Math.min(1, (now - t0) / Math.max(1, t1 - t0)));
        const y = wheelY(from) + (wheelY(to) - wheelY(from)) * u;
        f.mesh.position.set(colX(f.col) + o.radius * 0.95, y, o.radius * 0.9);
        f.mesh.visible = inside && now >= t0;
        if (now >= t1) {
          f.linger -= dt;
          (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, f.linger / 0.35);
          if (f.linger <= 0) {
            g.remove(f.mesh);
            f.mesh.geometry.dispose();
            (f.mesh.material as THREE.Material).dispose();
            flights.splice(k, 1);
          }
        }
      }
    },
    setInside(on) {
      inside = on;
    },
    dispose() {
      for (const off of offs) off();
      tex.dispose();
      sideMat.dispose();
      warnLit.dispose();
    },
  };
}
