/**
 * The line printer's look: an IBM 1403 cabinet with its print unit under a
 * lifting cover, fanfold paper coming up through the tractors, past the print
 * line and out over the top into the stacker behind. Inside (the cover goes
 * see-through): the type chain running round its track, and the bank of
 * hammers behind the paper, each lighting the instant it fires.
 *
 * Built at full size (about 1.3 m wide); `scale` shrinks it (1/5.7 stands it
 * beside the people figurines). The group's origin is the middle of its
 * footprint on the floor or table, front toward +z.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { LinePrinter } from './model';

defineMaterial('lp-cabinet', { color: 0x8e979d, metalness: 0.15, roughness: 0.55 });
defineMaterial('lp-top', { color: 0xd5d6d0, metalness: 0.1, roughness: 0.5 });
defineMaterial('lp-trim', { color: 0x2f3438, metalness: 0.3, roughness: 0.5 });
defineMaterial('lp-chain', { color: 0x8a8f94, metalness: 0.9, roughness: 0.3 });
defineMaterial('lp-hammer', { color: 0x5a5f64, metalness: 0.8, roughness: 0.4 });
defineMaterial('lp-fanfold', { color: 0xf2f1ea, metalness: 0, roughness: 0.95 });

export interface LinePrinterView extends PartView {
  /** The printed sheet's canvas surface (redrawn as lines come out). */
  readonly sheet: THREE.Mesh;
}

const W = 1.3; // cabinet width, m
const H = 1.12; // to the top of the cabinet
const D = 0.72;
const PRINT_Y = 0.98; // the print line's height
const PRINT_Z = 0.12; // and how far forward of centre

export function buildLinePrinterView(stage: Stage, printer: LinePrinter, o: { scale?: number; name?: string; paperLines?: number } = {}): LinePrinterView {
  const scale = o.scale ?? 1;
  const g = new THREE.Group();
  g.name = o.name ?? 'line-printer';
  const body = new THREE.Group();
  body.scale.setScalar(scale);
  g.add(body);

  // ---- the cabinet ----------------------------------------------------------------------------------
  const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.86, D), mat('lp-cabinet'));
  base.position.y = 0.43;
  base.castShadow = base.receiveShadow = true;
  body.add(base);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W - 0.04, 0.05, D - 0.04), mat('lp-trim'));
  plinth.position.y = 0.025;
  body.add(plinth);
  // the print unit's housing and its lifting cover (see-through Inside)
  const housing = new THREE.Mesh(new THREE.BoxGeometry(W, 0.1, D), mat('lp-cabinet'));
  housing.position.y = 0.91;
  housing.userData.casing = true;
  body.add(housing);
  const cover = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, 0.16, D * 0.62), mat('lp-top'));
  cover.position.set(0, 1.04, 0.1);
  cover.castShadow = true;
  cover.userData.casing = true;
  body.add(cover);
  const window_ = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.01, 0.12), new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.55 }));
  window_.position.set(0, 1.125, 0.22);
  window_.userData.casing = true;
  body.add(window_);
  // control panel strip on the front
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.03), mat('lp-trim'));
  panel.position.set(-0.38, 0.8, D / 2 + 0.01);
  body.add(panel);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb347, emissiveIntensity: 0.8 });
  for (let i = 0; i < 4; i++) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 12), i === 0 ? lampMat : mat('lp-top'));
    k.rotation.x = Math.PI / 2;
    k.position.set(-0.5 + i * 0.075, 0.8, D / 2 + 0.03);
    body.add(k);
  }
  // the forms box under the front: fresh fanfold paper
  const fresh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.3), mat('lp-fanfold'));
  fresh.position.set(0.05, 0.3, 0.02);
  fresh.userData.casing = false;
  body.add(fresh);

  // ---- inside: the chain on its track, and the hammer bank -------------------------------------------------------
  const inside = new THREE.Group();
  inside.position.set(0, PRINT_Y, PRINT_Z);
  body.add(inside);
  const spec = printer.spec;
  const lineWidth = spec.positions * 0.1 * 0.0254; // 132 positions, 10 to the inch: 0.335 m
  const loopLen = spec.slugs * spec.slugPitch * 0.0254; // 0.917 m
  const straight = Math.max(lineWidth + 0.08, loopLen / 2 - 0.12);
  const radius = Math.max(0.02, (loopLen - 2 * straight) / (2 * Math.PI));
  const track = new THREE.Mesh(new THREE.BoxGeometry(straight + 2 * radius + 0.03, 0.012, 2 * radius + 0.03), mat('lp-trim'));
  track.position.set(0, -0.012, -0.02 - radius);
  inside.add(track);
  const slugGeo = new THREE.BoxGeometry(spec.slugPitch * 0.0254 * 0.85, 0.016, 0.006);
  const slugs = new THREE.InstancedMesh(slugGeo, mat('lp-chain'), spec.slugs);
  slugs.frustumCulled = false;
  inside.add(slugs);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  /** A point a distance s along the racetrack (front straight first, running right to left). */
  const along = (s: number): [number, number, number] => {
    const L = 2 * straight + 2 * Math.PI * radius;
    let d = ((s % L) + L) % L;
    const zc = -0.02 - radius;
    if (d < straight) return [straight / 2 - d, zc + radius, Math.PI];
    d -= straight;
    if (d < Math.PI * radius) {
      const a = d / radius;
      return [-straight / 2 - Math.sin(a) * radius, zc + Math.cos(a) * radius, Math.PI + a];
    }
    d -= Math.PI * radius;
    if (d < straight) return [-straight / 2 + d, zc - radius, 0];
    d -= straight;
    const a = d / radius;
    return [straight / 2 + Math.sin(a) * radius, zc - Math.cos(a) * radius, a];
  };
  const hammerGeo = new THREE.BoxGeometry(0.0022, 0.02, 0.03);
  const hammers = new THREE.InstancedMesh(hammerGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.6, roughness: 0.4 }), spec.positions);
  hammers.frustumCulled = false;
  const idle = new THREE.Color(0x5a5f64);
  const lit = new THREE.Color(FLOW.mark);
  for (let c = 0; c < spec.positions; c++) hammers.setColorAt(c, idle);
  inside.add(hammers);
  const hammerX = (c: number) => -lineWidth / 2 + (c + 0.5) * 0.00254;
  // the ribbon and the paper at the print line
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(lineWidth + 0.06, 0.03, 0.002), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.8 }));
  ribbon.position.set(0, 0, 0.012);
  inside.add(ribbon);
  inside.visible = false;

  // ---- the paper: up through the print line and out over the top -----------------------------------------------
  const paperLines = o.paperLines ?? 40;
  const sheetW = 0.38;
  const sheetH = 0.42;
  const sheet = stage.surface({ width: sheetW, height: sheetH, pxPerMetre: 2400, name: `${g.name}-paper` });
  sheet.mesh.position.set(0, PRINT_Y + 0.17 + sheetH / 2 - 0.08, PRINT_Z - 0.06);
  sheet.mesh.rotation.x = -0.32;
  sheet.mesh.castShadow = true;
  (sheet.mesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  body.add(sheet.mesh);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(sheetW, 0.3), mat('lp-fanfold'));
  back.position.set(0, PRINT_Y + 0.2, -D / 2 + 0.06);
  back.rotation.x = 0.5;
  body.add(back);
  // the stacker behind, where the printed forms fold down
  const stack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.3), mat('lp-fanfold'));
  stack.position.set(0, 0, -D / 2 - 0.2);
  stack.castShadow = true;
  body.add(stack);
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 0.36), mat('lp-trim'));
  tray.position.set(0, 0.01, -D / 2 - 0.2);
  body.add(tray);

  stage.tagPart(g, 'line-printer', () => ({
    printer: spec.name,
    'lines printed': printer.count,
    pages: printer.pages.length,
    'lines a minute': spec.linesPerMinute,
    waiting: printer.queued,
    'printing now': printer.current ? printer.current.text.slice(0, 40) : '—',
  }));

  // ---- drawing the paper ------------------------------------------------------------------------------------
  let drawnKey = '';
  const drawPaper = () => {
    const key = `${printer.count}:${printer.pages.length}`;
    if (key === drawnKey) return;
    drawnKey = key;
    const { ctx, canvas } = sheet;
    const Wp = canvas.width;
    const Hp = canvas.height;
    ctx.fillStyle = '#f4f3ec';
    ctx.fillRect(0, 0, Wp, Hp);
    // green bars every three lines, and the sprocket margins
    const lh = Hp / paperLines;
    ctx.fillStyle = 'rgba(150, 200, 160, 0.35)';
    for (let i = 0; i < paperLines; i += 6) ctx.fillRect(Wp * 0.06, i * lh, Wp * 0.88, lh * 3);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < paperLines * 2; i++) {
      ctx.beginPath();
      ctx.arc(Wp * 0.03, (i + 0.5) * (lh / 2) * 1, Wp * 0.008, 0, Math.PI * 2);
      ctx.arc(Wp * 0.97, (i + 0.5) * (lh / 2) * 1, Wp * 0.008, 0, Math.PI * 2);
      ctx.fill();
    }
    // the latest lines, the newest at the bottom (nearest the print line)
    const all: string[] = [];
    for (const p of printer.pages) {
      if (all.length && p.length) all.push('\f');
      all.push(...p);
    }
    const shown = all.slice(-paperLines);
    const cw = (Wp * 0.88) / spec.positions;
    ctx.font = `${Math.max(6, Math.floor(lh * 0.82))}px "Courier New", Courier, monospace`;
    ctx.textBaseline = 'middle';
    shown.forEach((l, i) => {
      const y = (paperLines - shown.length + i + 0.5) * lh;
      if (l === '\f') {
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(Wp, y);
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      ctx.fillStyle = '#20201c';
      for (let c = 0; c < l.length; c++) if (l[c] !== ' ') ctx.fillText(l[c], Wp * 0.06 + c * cw, y);
    });
    sheet.update();
  };
  drawPaper();

  let inMode = false;
  return {
    partId: 'line-printer',
    object: g,
    sheet: sheet.mesh,
    update() {
      drawPaper();
      const pages = printer.pages.length + (printer.count ? 0 : -1);
      const h = Math.min(0.45, 0.004 + pages * 0.0012);
      stack.scale.y = h;
      stack.position.y = 0.02 + h / 2;
      if (!inMode) return;
      // the chain runs whether or not a line is printing
      const t = printer.sim.now;
      const shift = printer.chainAt(t) * spec.slugPitch * 0.0254;
      for (let k = 0; k < spec.slugs; k++) {
        const [x, z, a] = along(k * spec.slugPitch * 0.0254 + shift);
        pos.set(x, 0, z);
        q.setFromAxisAngle(up, a);
        m4.compose(pos, q, one);
        slugs.setMatrixAt(k, m4);
      }
      slugs.instanceMatrix.needsUpdate = true;
      const cur = printer.current;
      for (let c = 0; c < spec.positions; c++) {
        const ft = cur ? cur.fires[c] : -1;
        const firing = ft >= 0 && t >= ft && t < ft + 4000;
        pos.set(hammerX(c), 0, firing ? 0.022 : 0.032);
        m4.compose(pos, q.identity(), one);
        hammers.setMatrixAt(c, m4);
        hammers.setColorAt(c, firing ? lit : ft >= 0 && t > ft ? new THREE.Color(0x9aa0a6) : idle);
      }
      hammers.instanceMatrix.needsUpdate = true;
      if (hammers.instanceColor) hammers.instanceColor.needsUpdate = true;
    },
    setInside(on) {
      inMode = on;
      inside.visible = on;
    },
    state: () => ({ lines: printer.count, pages: printer.pages.length }),
    dispose() {
      slugGeo.dispose();
      hammerGeo.dispose();
      (hammers.material as THREE.Material).dispose();
      lampMat.dispose();
    },
  };
}
