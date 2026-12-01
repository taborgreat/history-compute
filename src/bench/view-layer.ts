/**
 * A layer of a Bench view: part views and the hookup wires between them,
 * built, stepped, switched to Inside and thrown away together (a whole
 * circuit rebuilt when a setting changes). Born in A2's view.
 *
 *   const layer = new Layer(stage, 'the line');
 *   const relay = layer.part(buildRelayView(stage, r), [0.2, 0, 0]);
 *   layer.wire([keyPost, relay.object], { current: () => line.current });
 *   layer.benchWire(postA, postB, { firstAxis: 'z' });          // along the table, one corner
 *   const label = stage.label(obj, 'Relay');  layer.own(() => label.dispose());   // anything else to undo
 *   // every frame: layer.update(dt); on a mode change: layer.setInside(on); to rebuild: layer.dispose()
 */
import * as THREE from 'three';
import type { PartView } from '../contracts/part';
import { WireRun, type V3, type WireRunOptions } from '../parts/wire/view';
import { disposeTree, type Stage } from './stage';

type Steppable = PartView & { step?(dt: number): void };

/** Part views and wires that are built, stepped, switched and thrown away together. */
export class Layer {
  readonly group = new THREE.Group();
  private parts: Steppable[] = [];
  private wires: WireRun[] = [];
  private disposers: (() => void)[] = [];
  private inside = false;

  constructor(
    readonly stage: Stage,
    name: string,
  ) {
    this.group.name = name;
    stage.root.add(this.group);
  }

  /** Add a part view at a place on the bench (rotated about y). */
  part<T extends Steppable>(p: T, at: V3, rotY = 0): T {
    p.object.position.set(...at);
    p.object.rotation.y = rotY;
    this.group.add(p.object);
    p.setInside(this.inside);
    this.parts.push(p);
    this.group.updateMatrixWorld(true);
    return p;
  }

  /** A hookup wire through points (Object3Ds are read in world space). */
  wire(points: (THREE.Object3D | V3)[], o: Omit<WireRunOptions, 'points'>): WireRun {
    this.group.updateMatrixWorld(true);
    const pts = points.map((p) => (p instanceof THREE.Object3D ? (p.getWorldPosition(new THREE.Vector3()).toArray() as V3) : p));
    const w = new WireRun({ radius: 0.0016, ...o, points: pts });
    w.setInside(this.inside);
    this.group.add(w.object);
    this.wires.push(w);
    return w;
  }

  /** A wire laid along the table from one post to another, turning one corner (x first, or z first). */
  benchWire(a: THREE.Object3D | V3, b: THREE.Object3D | V3, o: Omit<WireRunOptions, 'points'> & { firstAxis?: 'x' | 'z'; y?: number }): WireRun {
    this.group.updateMatrixWorld(true);
    const p = (q: THREE.Object3D | V3) => (q instanceof THREE.Object3D ? q.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(...q));
    const A = p(a);
    const B = p(b);
    const y = o.y ?? 0.0025;
    const corner = o.firstAxis === 'z' ? [A.x, y, B.z] : [B.x, y, A.z];
    return this.wire(
      [
        [A.x, A.y, A.z],
        [A.x, y, A.z],
        corner as V3,
        [B.x, y, B.z],
        [B.x, B.y, B.z],
      ],
      o,
    );
  }

  /** Something to undo when the layer goes (a label, an interaction). */
  own(dispose: () => void): void {
    this.disposers.push(dispose);
  }

  add(obj: THREE.Object3D): void {
    this.group.add(obj);
  }

  update(dt: number): void {
    for (const p of this.parts) {
      p.update();
      p.step?.(dt);
    }
    for (const w of this.wires) w.update(dt);
  }

  setInside(on: boolean): void {
    this.inside = on;
    for (const p of this.parts) p.setInside(on);
    for (const w of this.wires) w.setInside(on);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    for (const p of this.parts) p.dispose();
    for (const w of this.wires) w.dispose();
    this.group.traverse((o) => {
      for (const c of o.children) if ((c as { isCSS2DObject?: boolean }).isCSS2DObject) (c as unknown as { element: HTMLElement }).element.remove();
    });
    this.group.parent?.remove(this.group);
    disposeTree(this.group);
    this.parts = [];
    this.wires = [];
    this.disposers = [];
  }
}
