/**
 * The Morse register's look (after Vail 1845): a brass clockwork frame on a
 * walnut base; a paper strip drawn from a large reel, between the frame's
 * plates, under a grooved steel roller and out over a reading board. Under the
 * strip, the pen lever's three steel points; its other arm carries the iron
 * armature over two upright coils. Current pulls the armature down, the points
 * come up and emboss the strip. The weight that drives the clockwork hangs at
 * the back; a fly with two vanes governs the speed.
 *
 * Inside: the near plate turns see-through to show the gear train and the fly
 * turning as the paper runs; the field around the coils; the current through
 * them. About 30 cm long at scale 1.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import { FieldLines } from '../relay/view';
import { block, bindingPost, pillar, WireRun } from '../wire/view';
import type { Register } from './model';

export interface RegisterViewOptions {
  name?: string;
  /** Length of strip shown on the reading board, m. */
  stripShown?: number;
  color?: THREE.ColorRepresentation;
  iRef?: number;
}

export interface RegisterView extends PartView {
  readonly posts: { a: THREE.Object3D; b: THREE.Object3D };
  /** The far end of the reading board (where the clerk reads), in the register's space. */
  readonly readingPoint: THREE.Object3D;
  step(dt: number): void;
}

const LEVER_REST = 0;
const LEVER_PULLED = 0.055;

export function buildRegisterView(stage: Stage, reg: Register, o: RegisterViewOptions = {}): RegisterView {
  const g = new THREE.Group();
  g.name = o.name ?? 'register';
  const B = 0.016;
  g.add(block(0.3, B, 0.17, 'walnut'));
  const yPaper = B + 0.078;
  const pivot = new THREE.Vector3(0.045, B + 0.052, 0);
  const pointsX = 0.112;

  // the frame: two brass plates; the near one is a casing (see-through in the Inside lens)
  const plates: THREE.Mesh[] = [];
  for (const z of [-0.05, 0.05]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.13, 0.004), mat('brass'));
    p.position.set(-0.005, B + 0.068, z);
    p.castShadow = true;
    if (z > 0) p.userData.casing = true;
    plates.push(p);
    g.add(p);
  }
  for (const [x, y] of [
    [-0.12, B + 0.012],
    [0.11, B + 0.012],
    [-0.12, B + 0.124],
    [0.11, B + 0.124],
  ]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.1, 8), mat('brass-dark'));
    rod.rotation.x = Math.PI / 2;
    rod.position.set(x, y, 0);
    g.add(rod);
  }
  // the gear train (axles along z), turning with the paper
  const gears: { mesh: THREE.Object3D; ratio: number }[] = [];
  const gear = (x: number, y: number, r: number, ratio: number) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, 0);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.004, 28), mat('brass'));
    disc.rotation.x = Math.PI / 2;
    const teeth = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0016, 4, 28), mat('brass-dark'));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(r * 1.6, 0.003, 0.005), mat('brass-dark'));
    spoke.position.z = 0.003;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.1, 8), mat('steel'));
    axle.rotation.x = Math.PI / 2;
    grp.add(disc, teeth, spoke, axle);
    g.add(grp);
    gears.push({ mesh: grp, ratio });
  };
  gear(-0.085, B + 0.05, 0.032, -1); // the drum, driven by the weight
  gear(-0.035, B + 0.088, 0.02, 1.6);
  gear(-0.07, B + 0.108, 0.012, -2.7);
  // the fly: two vanes on a fast upright spindle above the train
  const fly = new THREE.Group();
  fly.position.set(-0.035, B + 0.142, 0);
  for (const s of [-1, 1]) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.0015), mat('steel'));
    vane.position.x = s * 0.016;
    fly.add(vane);
  }
  const flyAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.03, 6), mat('steel'));
  fly.add(flyAxle);
  g.add(fly);

  // the coils and the pen lever
  for (const z of [-0.013, 0.013]) {
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.034, 20), mat('copper-coil'));
    coil.position.set(0, B + 0.019, z);
    coil.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.003, 20), mat('bakelite'));
    cap.position.set(0, B + 0.037, z);
    g.add(coil, cap);
  }
  const lever = new THREE.Group();
  lever.position.copy(pivot);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.005, 0.007), mat('brass'));
  bar.position.x = 0.018;
  const armature = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.044), mat('iron'));
  armature.position.set(-0.045, -0.007, 0);
  const pen = new THREE.Group();
  pen.position.set(pointsX - pivot.x, yPaper - pivot.y - 0.006, 0);
  for (const z of [-0.005, 0, 0.005]) {
    const pt = new THREE.Mesh(new THREE.ConeGeometry(0.0016, 0.006, 8), mat('steel'));
    pt.position.set(0, 0.002, z);
    pen.add(pt);
  }
  const penPost = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.006), mat('brass'));
  penPost.position.set(pointsX - pivot.x, (yPaper - pivot.y - 0.006) / 2 - 0.002, 0);
  bar.castShadow = armature.castShadow = true;
  lever.add(bar, armature, pen, penPost);
  g.add(lever);
  const leverPivot = block(0.01, pivot.y - B, 0.012, 'brass-dark');
  leverPivot.position.set(pivot.x, (pivot.y - B) / 2 + B, 0);
  g.add(leverPivot);
  // the grooved steel roller over the points, and the feed rollers that draw the strip
  const roller = (x: number, y: number, r: number, m: string) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 20), mat(m));
    c.rotation.x = Math.PI / 2;
    c.position.set(x, y, 0);
    c.castShadow = true;
    g.add(c);
    return c;
  };
  const grooved = roller(pointsX, yPaper + 0.0085, 0.008, 'steel');
  const feedTop = roller(0.14, yPaper + 0.007, 0.006, 'brass');
  const feedBottom = roller(0.14, yPaper - 0.007, 0.006, 'brass');

  // the paper reel behind, and the strip into the frame
  const reel = new THREE.Group();
  reel.position.set(-0.2, 0.14, -0.04);
  const coilR = 0.1;
  const paperCoil = new THREE.Mesh(new THREE.CylinderGeometry(coilR, coilR, reg.stripWidth, 40), mat('paper-tape'));
  paperCoil.rotation.x = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 16), mat('wood'));
  hub.rotation.x = Math.PI / 2;
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.004, coilR * 1.6, reg.stripWidth + 0.002), mat('paper'));
  reel.add(paperCoil, hub, mark);
  g.add(reel);
  const stand = new THREE.Group();
  stand.position.set(-0.2, 0, -0.04);
  for (const z of [-0.03, 0.03]) {
    const leg = block(0.012, 0.14, 0.008, 'walnut');
    leg.position.set(0, 0.07, z);
    stand.add(leg);
  }
  stand.add(block(0.07, 0.01, 0.08, 'walnut'));
  g.add(stand);
  // the strip from the top of the reel down into the frame: a plane whose length runs along the strip
  // and whose width lies across it, horizontal
  const feedIn = new THREE.Vector3(-0.13, yPaper, 0);
  const fromReel = new THREE.Vector3(-0.2, 0.14 + coilR, -0.04);
  const along = feedIn.clone().sub(fromReel);
  const lead = new THREE.Mesh(new THREE.BoxGeometry(along.length(), 0.0004, reg.stripWidth), mat('paper-tape'));
  const xAxis = along.clone().normalize();
  const zAcross = new THREE.Vector3(0, 0, 1).projectOnPlane(xAxis).normalize();
  const yUp = new THREE.Vector3().crossVectors(zAcross, xAxis);
  lead.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yUp, zAcross));
  lead.position.copy(fromReel).add(feedIn).multiplyScalar(0.5);
  g.add(lead);
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(0.27, reg.stripWidth), mat('paper-tape'));
  inside.rotation.x = -Math.PI / 2;
  inside.position.set(0.005, yPaper, 0);
  g.add(inside);

  // the reading board, with the embossed strip on it
  const shown = o.stripShown ?? 0.46;
  const boardX0 = 0.15;
  const board = new THREE.Group();
  board.add(block(shown + 0.02, 0.008, 0.06, 'walnut'));
  for (const x of [-shown / 2 + 0.02, shown / 2 - 0.02]) {
    const leg = block(0.012, yPaper - 0.012, 0.04, 'walnut');
    leg.position.set(x, -(yPaper - 0.012), 0);
    board.add(leg);
  }
  board.position.set(boardX0 + shown / 2, yPaper - 0.009, 0);
  g.add(board);
  const strip: CanvasSurface = stage.surface({ width: shown, height: reg.stripWidth, pxPerMetre: 1700, name: 'register-strip' });
  strip.mesh.rotation.x = -Math.PI / 2;
  strip.mesh.position.set(boardX0 + shown / 2, yPaper + 0.0006, 0);
  g.add(strip.mesh);
  const readingPoint = new THREE.Object3D();
  readingPoint.position.set(boardX0 + 0.1, yPaper, 0);
  g.add(readingPoint);

  // the weight on its cord, at the back
  const gallows = new THREE.Group();
  gallows.position.set(-0.085, 0, -0.075);
  const gPost = pillar(0.2, 0.004, 'brass-dark');
  gallows.add(gPost);
  g.add(gallows);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 1, 5), mat('cloth'));
  const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 16), mat('brass-dark'));
  weight.castShadow = true;
  g.add(cord, weight);

  // two binding posts at the back edge, behind the far plate (where the wires come in)
  const post = (x: number) => {
    const p = bindingPost();
    p.position.set(x, B, -0.072);
    g.add(p);
    const top = new THREE.Object3D();
    top.position.set(x, B + 0.016, -0.072);
    g.add(top);
    return top;
  };
  const posts = { a: post(-0.03), b: post(0.03) };

  const field = new FieldLines(0.036, 0.011, 'y', 2);
  field.object.position.set(0, B + 0.019, 0);
  g.add(field.object);
  const run = new WireRun({
    points: [
      [-0.03, B + 0.016, -0.072],
      [-0.03, B + 0.003, -0.072],
      [0, B + 0.003, -0.013],
      [0, B + 0.037, -0.013],
      [0, B + 0.037, 0.013],
      [0, B + 0.003, 0.013],
      [0.03, B + 0.003, -0.072],
      [0.03, B + 0.016, -0.072],
    ],
    current: () => reg.coil.current,
    iRef: o.iRef ?? 0.15,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.012,
    radius: 0.0007,
  });
  g.add(run.object);

  stage.tagPart(g, 'register', () => reg.state());
  let drawnAt = -1;
  let drawnMarks = -1;
  const draw = () => {
    const p = reg.paperAt();
    const last = reg.marks[reg.marks.length - 1];
    const sig = reg.marks.length * 1e6 + (last && last.to === null ? 1 : 0);
    if (p === drawnAt && sig === drawnMarks) return;
    drawnAt = p;
    drawnMarks = sig;
    const { ctx, canvas } = strip;
    const W = canvas.width;
    const H = canvas.height;
    const pxm = W / shown;
    ctx.fillStyle = '#ece2c2';
    ctx.fillRect(0, 0, W, H);
    // faint fibres, fixed to the paper so they move with it
    ctx.strokeStyle = 'rgba(120,100,60,0.08)';
    ctx.lineWidth = 1;
    for (let k = Math.floor((p - shown) / 0.01); k <= p / 0.01; k++) {
      const x = (p - k * 0.01) * pxm;
      ctx.beginPath();
      ctx.moveTo(x, H * (0.15 + ((k * 37) % 7) / 10));
      ctx.lineTo(x + 6, H * (0.2 + ((k * 13) % 6) / 10));
      ctx.stroke();
    }
    // the embossed marks: three raised lines each (three steel points)
    for (let i = reg.marks.length - 1; i >= 0; i--) {
      const m = reg.marks[i];
      const end = m.to ?? p;
      const x0 = (p - end) * pxm;
      const x1 = (p - m.from) * pxm;
      if (x0 > W) break;
      for (const zf of [0.36, 0.5, 0.64]) {
        const y = H * zf;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(70,50,25,0.85)';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(x0, y + 1);
        ctx.lineTo(Math.max(x0 + 0.5, x1), y + 1);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,250,235,0.95)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x0, y - 0.6);
        ctx.lineTo(Math.max(x0 + 0.5, x1), y - 0.6);
        ctx.stroke();
      }
    }
    strip.update();
  };

  return {
    partId: 'register',
    object: g,
    posts,
    readingPoint,
    update() {
      const a = LEVER_REST + (LEVER_PULLED - LEVER_REST) * reg.lever.at();
      lever.rotation.z = a;
      const p = reg.paperAt();
      // the rollers turn with the paper; the train turns slower, the fly much faster
      grooved.rotation.y = -p / 0.008;
      feedTop.rotation.y = -p / 0.006;
      feedBottom.rotation.y = p / 0.006;
      reel.rotation.z = p / coilR;
      for (const gr of gears) gr.mesh.rotation.z = (p / 0.03) * gr.ratio;
      fly.rotation.y = (p / 0.002) % (Math.PI * 2);
      // the weight sinks as the clockwork runs (and is wound up again when it reaches the bottom)
      const drop = (p * 0.08) % 0.12;
      const wy = 0.17 - drop;
      weight.position.set(-0.085, wy, -0.075);
      cord.position.set(-0.085, (0.2 + wy + 0.025) / 2, -0.075);
      cord.scale.y = Math.max(0.001, 0.2 - (wy + 0.025));
      field.set(reg.magnet.strength());
      draw();
    },
    step: (dt) => run.update(dt),
    setInside(on) {
      field.setInside(on);
      run.setInside(on);
    },
    state: () => reg.state(),
    dispose() {
      field.dispose();
      run.dispose();
    },
  };
}
