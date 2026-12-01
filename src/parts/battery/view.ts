/**
 * The battery's look: glass jars in rows, each with a zinc cylinder and a
 * porous clay pot (with its platinum strip, for a Grove cell), every cell's
 * platinum joined to the next cell's zinc by a copper strap: cells in series.
 * The jars are Vail's "tumblers about three inches high"; a big battery is
 * packed into a tray at a smaller scale and labelled with its count.
 *
 * Inside: the current through the straps, from − to +.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { disposeTree } from '../../bench/stage';
import { FLOW, mat } from '../materials';
import { block, bindingPost, WireRun, type V3 } from '../wire/view';
import type { CellBattery } from './model';

export interface BatteryViewOptions {
  name?: string;
  /** Room on the table for the jars, m (x, z). Jars shrink to fit. */
  maxWidth?: number;
  maxDepth?: number;
  /** Jars across before starting a new row. */
  perRow?: number;
  /** Flow colour and reference current. */
  color?: THREE.ColorRepresentation;
  iRef?: number;
  /** The label ('Washington battery'); the cell count and volts are added. */
  title?: string;
  /** Show a label in the Use lens too (default: Inside only). */
  labelAlways?: boolean;
}

export interface BatteryView extends PartView {
  /** The + and − terminals' tops, in the battery's space (they move when the cells change). */
  readonly plus: THREE.Object3D;
  readonly minus: THREE.Object3D;
  /** Fires after the jars are rebuilt (a different number of cells). */
  onRebuilt?: () => void;
  step(dt: number): void;
}

const JAR_R = 0.027;
const JAR_H = 0.076;
const PITCH = 0.064;

export function buildBatteryView(stage: Stage, battery: CellBattery, o: BatteryViewOptions = {}): BatteryView {
  const g = new THREE.Group();
  g.name = o.name ?? 'battery';
  const jars = new THREE.Group();
  g.add(jars);
  const plus = new THREE.Object3D();
  const minus = new THREE.Object3D();
  g.add(plus, minus);
  let run: WireRun | null = null;
  let inside = false;
  let built = -1;
  const label = stage.label(g, '', { inside: !o.labelAlways, offset: [0, 0.11, 0], className: 'a2-tag' });
  const grove = battery.cell.id === 'grove';

  const build = () => {
    const n = battery.cells;
    built = n;
    run?.dispose();
    for (const c of [...jars.children]) {
      jars.remove(c);
      disposeTree(c);
    }
    const perRow = Math.max(1, o.perRow ?? Math.min(n, Math.ceil(Math.sqrt(n * 1.6))));
    const rows = Math.ceil(n / perRow);
    const w = perRow * PITCH;
    const d = rows * PITCH;
    const s = Math.min(1, (o.maxWidth ?? 0.4) / w, (o.maxDepth ?? 0.3) / d);
    jars.scale.setScalar(s);
    const tray = block(w + 0.02, 0.008, d + 0.02, 'wood');
    jars.add(tray);
    const path: V3[] = [];
    const jar = new THREE.CylinderGeometry(JAR_R, JAR_R * 0.96, JAR_H, 20, 1, true);
    const bottom = new THREE.CircleGeometry(JAR_R * 0.96, 20);
    const zinc = new THREE.CylinderGeometry(JAR_R * 0.78, JAR_R * 0.78, JAR_H * 0.8, 16, 1, true);
    const pot = new THREE.CylinderGeometry(JAR_R * 0.42, JAR_R * 0.42, JAR_H * 0.92, 14);
    const liquid = new THREE.CylinderGeometry(JAR_R * 0.95, JAR_R * 0.92, JAR_H * 0.7, 20);
    const strap = new THREE.BoxGeometry(1, 0.0025, 0.006);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow);
      const k = row % 2 === 0 ? i % perRow : perRow - 1 - (i % perRow); // snake, so straps stay short
      const x = -w / 2 + PITCH / 2 + k * PITCH;
      const z = -d / 2 + PITCH / 2 + row * PITCH;
      const c = new THREE.Group();
      c.position.set(x, 0.008, z);
      const glass = new THREE.Mesh(jar, mat('glass'));
      glass.position.y = JAR_H / 2;
      const base = new THREE.Mesh(bottom, mat('glass'));
      base.rotation.x = -Math.PI / 2;
      base.position.y = 0.001;
      const acid = new THREE.Mesh(liquid, mat('acid'));
      acid.position.y = JAR_H * 0.36;
      const zn = new THREE.Mesh(zinc, mat('zinc'));
      zn.position.y = JAR_H * 0.45;
      const pp = new THREE.Mesh(pot, mat('clay'));
      pp.position.y = JAR_H * 0.5;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.003, JAR_H * 0.35, 0.012), mat(grove ? 'nickel' : 'copper'));
      plate.position.y = JAR_H * 0.98;
      c.add(glass, base, acid, zn, pp, plate);
      jars.add(c);
      path.push([x, 0.008 + JAR_H + 0.006, z]);
    }
    // straps from each cell's + (platinum) to the next cell's − (zinc)
    for (let i = 0; i + 1 < n; i++) {
      const a = new THREE.Vector3(...path[i]);
      const b = new THREE.Vector3(...path[i + 1]);
      const m = new THREE.Mesh(strap, mat('copper'));
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.scale.x = a.distanceTo(b);
      m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      jars.add(m);
    }
    // the terminals: − at the first cell's zinc, + at the last cell's platinum
    const first = path[0] ?? [0, 0.09, 0];
    const last = path[path.length - 1] ?? [0, 0.09, 0];
    const termMinus = bindingPost(0.012, 0.004);
    termMinus.position.set(first[0] - PITCH * 0.42, 0.008, first[2]);
    const termPlus = bindingPost(0.012, 0.004);
    termPlus.position.set(last[0] + (Math.floor((n - 1) / perRow) % 2 === 0 ? PITCH * 0.42 : -PITCH * 0.42), 0.008, last[2]);
    jars.add(termMinus, termPlus);
    minus.position.copy(termMinus.position).multiplyScalar(s).setY((0.008 + 0.012) * s);
    plus.position.copy(termPlus.position).multiplyScalar(s).setY((0.008 + 0.012) * s);
    const flow: V3[] = [
      [termMinus.position.x, 0.02, termMinus.position.z],
      ...path,
      [termPlus.position.x, 0.02, termPlus.position.z],
    ];
    run = new WireRun({ points: flow, current: () => battery.current, iRef: o.iRef ?? 0.02, material: null, color: o.color ?? FLOW.current, spacing: 0.02 });
    run.setInside(inside);
    jars.add(run.object);
    label.set(`${o.title ? o.title + ': ' : ''}${n} ${battery.cell.name}${n === 1 ? '' : 's'}, ${battery.volts.toFixed(1)} V`);
    view.onRebuilt?.();
  };

  stage.tagPart(g, 'battery', () => battery.state());
  const view: BatteryView = {
    partId: 'battery',
    object: g,
    plus,
    minus,
    update() {
      if (battery.cells !== built) build();
    },
    step: (dt) => run?.update(dt),
    setInside(on) {
      inside = on;
      run?.setInside(on);
    },
    state: () => battery.state(),
    dispose() {
      run?.dispose();
      label.dispose();
    },
  };
  build();
  return view;
}
