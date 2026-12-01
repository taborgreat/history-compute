/**
 * The type wheel's look: a brass wheel with its characters cut round the rim,
 * reversed as type is so that they print the right way round; the character at
 * the printing point faces down toward the paper. And the printed tape: a
 * narrow strip that slides on one space after each impression.
 *
 * The wheel turns about its local x axis; place the group so its printing
 * point (local −y) is over the paper. Sizes in metres.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { mat } from '../materials';
import type { PrintedTape, TypeWheel } from './model';

export interface TypeWheelViewOptions {
  radius?: number;
  width?: number;
  /** The wheel's position in characters (continuous: 2.5 is half way from 2 to 3), read every frame. */
  angle: () => number;
  /** Turn the other way (a wheel mirrored on the other side of a shaft). */
  reverse?: boolean;
  name?: string;
  /** Show the character at the printing point as a label in Inside. */
  labels?: boolean;
}

export interface TypeWheelView extends PartView {
  /** The point where the type meets the paper, in the view's own space. */
  readonly printingPoint: THREE.Object3D;
}

export function buildTypeWheelView(stage: Stage, wheel: TypeWheel, o: TypeWheelViewOptions): TypeWheelView {
  const R = o.radius ?? 0.012;
  const W = o.width ?? 0.005;
  const n = wheel.size;
  const g = new THREE.Group();
  g.name = o.name ?? 'typewheel';
  const turn = new THREE.Group();
  g.add(turn);
  // the rim: one cell per character, cut in reverse
  const cellPx = 64;
  const canvas = document.createElement('canvas');
  canvas.width = n * cellPx;
  canvas.height = cellPx;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#b48d3e';
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < n; i++) {
    const ch = wheel.chars[i];
    c.save();
    c.translate((i + 0.5) * cellPx, cellPx / 2);
    c.scale(-1, 1); // type is cut back to front
    c.fillStyle = '#2a2116';
    c.font = `bold ${ch.length > 1 ? 30 : 44}px Georgia, 'Times New Roman', serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (ch) c.fillText(ch, 0, 2);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.fillRect(i * cellPx, 0, 1, cellPx);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = stage.renderer?.capabilities.getMaxAnisotropy() ?? 1;
  const rimMat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.4 });
  // a cylinder about y, tipped so its axis is x
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R, R, W, 48, 1, true), rimMat);
  const faceGeo = new THREE.CircleGeometry(R, 32);
  const face1 = new THREE.Mesh(faceGeo, mat('brass-dark'));
  face1.rotation.x = -Math.PI / 2;
  face1.position.y = W / 2;
  const face2 = new THREE.Mesh(faceGeo, mat('brass-dark'));
  face2.rotation.x = Math.PI / 2;
  face2.position.y = -W / 2;
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.12, R * 0.12, W * 2.4, 10), mat('steel'));
  const wheelBody = new THREE.Group();
  wheelBody.add(rim, face1, face2, axle);
  rim.castShadow = true;
  wheelBody.rotation.z = Math.PI / 2; // axis along x
  turn.add(wheelBody);
  const printingPoint = new THREE.Object3D();
  printingPoint.position.set(0, -R, 0);
  g.add(printingPoint);
  const charLabel = o.labels ? stage.label(printingPoint, '', { inside: true, offset: [0, -0.008, 0.01], className: 'typewheel-char' }) : null;
  stage.tagPart(g, 'typewheel', () => ({ characters: n, 'at the printing point': wheel.charAt(Math.round(o.angle())) || 'blank' }));
  const sign = o.reverse ? -1 : 1;
  return {
    partId: 'typewheel',
    object: g,
    printingPoint,
    update() {
      const a = o.angle();
      // cell i is centred at u = (i + 0.5)/n round the cylinder; bring it to face down (−y)
      wheelBody.rotation.set(0, 0, Math.PI / 2);
      wheelBody.rotateY(sign * (-((a + 0.5) / n) * Math.PI * 2 + Math.PI));
      if (charLabel) charLabel.set(wheel.charAt(Math.round(a)) || '(blank)');
    },
    setInside() {},
    state: () => ({ characters: n, 'at the printing point': wheel.charAt(Math.round(o.angle())) || 'blank' }),
    dispose() {
      tex.dispose();
      rimMat.dispose();
      charLabel?.dispose();
    },
  };
}

export interface TapeViewOptions {
  /** Length of tape shown, m. */
  length?: number;
  /** Width of the tape, m (stock ticker tape was about three-quarters of an inch). */
  width?: number;
  /** One character space, m. */
  pitch?: number;
  name?: string;
}

export interface TapeView extends PartView {
  /** Where the tape meets the printing point (its start), in the view's own space. */
  readonly head: THREE.Object3D;
}

/** The printed tape as a strip lying flat, running out along +x from the printing point. */
export function buildTapeView(stage: Stage, tape: PrintedTape, o: TapeViewOptions = {}): TapeView {
  const L = o.length ?? 0.3;
  const Wt = o.width ?? 0.019;
  const pitch = o.pitch ?? 0.0042;
  const g = new THREE.Group();
  g.name = o.name ?? 'tape';
  const surf = stage.surface({ width: L, height: Wt, pxPerMetre: 4200, name: 'tape-strip' });
  surf.mesh.rotation.x = -Math.PI / 2;
  surf.mesh.position.set(L / 2, 0, 0);
  g.add(surf.mesh);
  const head = new THREE.Object3D();
  g.add(head);
  stage.tagPart(g, 'typewheel', () => tape.state());
  const ctx = surf.ctx;
  const cw = surf.canvas.width;
  const chh = surf.canvas.height;
  const pxPerCell = (pitch / L) * cw;
  let lastFed = -1;
  let lastMarks = -1;
  const draw = () => {
    const fed = tape.fed.at();
    if (Math.abs(fed - lastFed) < 1e-4 && tape.marks.length === lastMarks) return;
    lastFed = fed;
    lastMarks = tape.marks.length;
    ctx.fillStyle = '#ece3c6';
    ctx.fillRect(0, 0, cw, chh);
    ctx.fillStyle = '#2b2118';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const trackH = chh / Math.max(1, tape.tracks);
    ctx.font = `bold ${Math.round(trackH * 0.72)}px Georgia, 'Times New Roman', serif`;
    // the newest impression is at the head (x = one cell in); older ones further along
    for (let i = tape.marks.length - 1; i >= 0; i--) {
      const m = tape.marks[i];
      const x = (fed - m.cell + 0.5) * pxPerCell;
      if (x > cw + pxPerCell) break;
      if (x < -pxPerCell) continue;
      ctx.fillText(m.ch, x, (m.track + 0.5) * trackH);
    }
    surf.update();
  };
  draw();
  return {
    partId: 'typewheel',
    object: g,
    head,
    update: draw,
    setInside() {},
    state: () => tape.state(),
    dispose() {},
  };
}
