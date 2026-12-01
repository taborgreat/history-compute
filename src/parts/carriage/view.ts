/**
 * The carriage's look (platen, paper, ribbon, bell, rails) and the typebar
 * basket's. No station logic: they pose from the models every frame.
 *
 * buildCarriageView: the group's origin is the PRINTING POINT's place on the
 * platen's axis: x along the platen, the carriage sliding along x so the
 * column being typed stands over the origin. The sheet is drawn rising behind
 * the platen with the newest line at its foot, where you can read it (on an
 * upstrike machine the line being typed is really under the platen).
 *
 * buildTypebarsView: the group's origin is the centre of the basket at the
 * pivots' height; the printing point is straight above it.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import type { Carriage } from './model';
import type { TypebarBasket } from './typebars';

export interface CarriageViewOptions {
  name?: string;
  /** Where the type meets the platen: from below (an upstrike typewriter) or from the front (a front-strike machine). */
  strikeFrom?: 'below' | 'front';
  platenRadius?: number;
  /** Lines of the page shown above the platen. */
  visibleLines?: number;
  /** CSS font family for the type. */
  font?: string;
  /** Ink colour. */
  ink?: string;
  /** Draw the ribbon and its spools. */
  ribbon?: boolean;
  /** Draw the bell (when the carriage has one). */
  bell?: boolean;
  /** Pixels per metre on the page canvas. */
  pxPerMetre?: number;
}

export interface CarriageView extends PartView {
  /** The sliding carriage (platen, paper, ends). */
  readonly carriageObject: THREE.Object3D;
  readonly platen: THREE.Object3D;
  /** The page's mesh (for labels and camera views). */
  readonly pageObject: THREE.Object3D;
  /** Where column c of the paper is in the carriage's own frame, m. */
  columnX(c: number): number;
  /** Redraw the page now (after a new sheet). */
  redraw(): void;
}

export function buildCarriageView(stage: Stage, carriage: Carriage, o: CarriageViewOptions = {}): CarriageView {
  const sp = carriage.spec;
  const pitch = sp.pitchMm / 1000;
  const lineH = sp.lineMm / 1000;
  const W = sp.paperWidthMm / 1000;
  const R = o.platenRadius ?? 0.017;
  const Lp = W + 0.05;
  const visible = o.visibleLines ?? 14;
  const strikeFrom = o.strikeFrom ?? 'below';
  const xMargin = -W / 2 + sp.marginMm / 1000 + pitch / 2;
  const columnX = (c: number) => xMargin + c * pitch;

  const group = new THREE.Group();
  group.name = o.name ?? 'carriage';
  const slide = new THREE.Group();
  slide.name = 'carriage (sliding)';
  group.add(slide);

  // the platen: a hard-rubber roller, with knobs at the ends
  const platen = new THREE.Group();
  platen.name = 'platen';
  const roller = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Lp, 32), mat('rubber'));
  roller.rotation.z = Math.PI / 2;
  roller.castShadow = true;
  platen.add(roller);
  // a few marks so the roller's turn can be seen
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Lp * 0.98, 0.0006, 0.0012), mat('iron'));
    const a = (k / 6) * Math.PI * 2;
    m.position.set(0, Math.sin(a) * R * 1.001, Math.cos(a) * R * 1.001);
    m.rotation.x = -a;
    platen.add(m);
  }
  for (const s of [-1, 1]) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.9, R * 0.9, 0.014, 24), mat('nickel'));
    knob.rotation.z = Math.PI / 2;
    knob.position.x = s * (Lp / 2 + 0.012);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 10), mat('steel'));
    axle.rotation.z = Math.PI / 2;
    axle.position.x = s * (Lp / 2 + 0.004);
    platen.add(knob, axle);
  }
  slide.add(platen);

  // the carriage's end plates and the bar joining them
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.004, R * 3.2, R * 3.2), mat('enamel-black'));
    plate.position.set(s * (Lp / 2 + 0.024), R * 0.2, -R * 0.2);
    slide.add(plate);
  }
  const tie = new THREE.Mesh(new THREE.BoxGeometry(Lp + 0.05, 0.004, 0.006), mat('enamel-black'));
  tie.position.set(0, R * 1.5, -R * 1.6);
  slide.add(tie);

  // paper wrapped round the platen, and the sheet rising behind it
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.012, R * 1.012, W, 32, 1, true, Math.PI * 0.5, Math.PI * 1.25), mat('paper'));
  wrap.rotation.z = Math.PI / 2;
  slide.add(wrap);
  const pageH = visible * lineH + 0.012;
  const ppm = o.pxPerMetre ?? 8000;
  const sheet: CanvasSurface = stage.surface({ width: W, height: pageH, pxPerMetre: ppm, name: 'page' });
  const tilt = 0.32; // the sheet leans back from upright
  sheet.mesh.position.set(0, R + (pageH / 2) * Math.cos(tilt), -R * 0.55 - (pageH / 2) * Math.sin(tilt));
  sheet.mesh.rotation.x = -tilt;
  sheet.mesh.castShadow = false;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, pageH), mat('paper'));
  back.rotation.y = Math.PI;
  sheet.mesh.add(back);
  slide.add(sheet.mesh);

  const font = o.font ?? '"Courier New", Courier, monospace';
  const ink = o.ink ?? '#1a1712';
  const pxPitch = pitch * ppm;
  const pxLine = lineH * ppm;
  let drawnKey = '';
  const draw = () => {
    const feed = carriage.feed.at();
    const n = carriage.strikes.length;
    const key = `${n}|${carriage.sheet}|${feed.toFixed(3)}`;
    if (key === drawnKey) return;
    drawnKey = key;
    const g = sheet.ctx;
    const cw = sheet.canvas.width;
    const ch = sheet.canvas.height;
    g.fillStyle = '#f3ecd9';
    g.fillRect(0, 0, cw, ch);
    // faint edge shading so the sheet reads as paper
    const grad = g.createLinearGradient(0, ch, 0, ch - pxLine * 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.10)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, ch - pxLine * 2, cw, pxLine * 2);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `bold ${Math.round(pxPitch * 1.25)}px ${font}`;
    const bottom = ch - 0.006 * ppm; // the foot of the newest line
    for (const s of carriage.strikesOn(carriage.sheet)) {
      const linesUp = feed - s.line; // lines above the printing line
      const y = bottom - linesUp * pxLine;
      if (y < -pxLine || y > ch + pxLine) continue;
      const x = (columnX(s.column) + W / 2) * ppm;
      g.fillText(s.ch, x, y);
    }
    sheet.update();
  };

  // the ribbon: a strip under (or in front of) the printing point between two spools
  const ribbonGroup = new THREE.Group();
  ribbonGroup.name = 'ribbon';
  if (o.ribbon !== false) {
    const rw = 0.016;
    const span = W * 0.55;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(span, 0.0006, rw), new THREE.MeshStandardMaterial({ color: 0x3a1f2a, roughness: 0.8 }));
    if (strikeFrom === 'below') strip.position.set(0, -R - 0.0035, 0);
    else {
      strip.rotation.x = Math.PI / 2;
      strip.position.set(0, 0, R + 0.0035);
    }
    ribbonGroup.add(strip);
    for (const s of [-1, 1]) {
      const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 20), mat('brass-dark'));
      spool.position.set(s * (span / 2 + 0.016), strikeFrom === 'below' ? -R - 0.012 : -R * 0.2, strikeFrom === 'below' ? 0 : R + 0.012);
      ribbonGroup.add(spool);
    }
  }
  group.add(ribbonGroup);

  // the bell, fixed to the frame at the right
  let bellObj: THREE.Object3D | null = null;
  let bellAt = -Infinity;
  if (o.bell !== false && sp.bellAt !== null) {
    const b = new THREE.Group();
    b.name = 'bell';
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.011, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat('brass'));
    dome.castShadow = true;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.012, 8), mat('steel'));
    post.position.y = -0.006;
    b.add(dome, post);
    b.position.set(Lp / 2 + 0.05, R * 0.6, -R * 1.8);
    group.add(b);
    bellObj = b;
  }
  const offBell = carriage.events.on((e) => {
    if (e.kind === 'bell') bellAt = e.t;
  });

  // the rail it slides on (fixed)
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, Lp * 1.9, 12), mat('steel'));
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, -R * 0.4, -R * 2.2);
  group.add(rail);

  stage.tagPart(slide, carriage.partId, () => carriage.state());
  if (bellObj) stage.tagPart(bellObj, carriage.partId, () => carriage.state());
  draw();

  let inside = false;
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 10, 8), new THREE.MeshBasicMaterial({ color: FLOW.signal, toneMapped: false }));
  marker.position.set(0, strikeFrom === 'below' ? -R : 0, strikeFrom === 'below' ? 0 : R);
  marker.visible = false;
  group.add(marker);

  return {
    partId: carriage.partId,
    object: group,
    carriageObject: slide,
    platen,
    pageObject: sheet.mesh,
    columnX,
    redraw: () => {
      drawnKey = '';
      draw();
    },
    update() {
      const pos = carriage.position();
      if (sp.moving === 'paper') slide.position.x = -columnX(pos);
      platen.rotation.x = -(carriage.feed.at() * lineH) / R;
      draw();
      if (bellObj) {
        // the bell rocks for 0.3 s of sim time after it is struck
        const since = carriage.now - bellAt;
        bellObj.rotation.z = since >= 0 && since < 300_000 ? Math.sin(since / 9000) * (1 - since / 300_000) * 0.25 : 0;
      }
      marker.visible = inside;
    },
    setInside(on) {
      inside = on;
    },
    state: () => carriage.state(),
    dispose() {
      offBell();
      marker.geometry.dispose();
      (marker.material as THREE.Material).dispose();
    },
  };
}

export interface TypebarsViewOptions {
  name?: string;
  /** Bar cross-section, m. */
  barWidth?: number;
  /** Show the ring the bars hang from. */
  ring?: boolean;
}

export interface TypebarsView extends PartView {
  /** Set the sim time the view poses at (call before update each frame). */
  readonly bars: THREE.Object3D[];
}

export function buildTypebarsView(stage: Stage, basket: TypebarBasket, o: TypebarsViewOptions = {}): TypebarsView {
  const g = basket.spec.geometry;
  const group = new THREE.Group();
  group.name = o.name ?? 'typebars';
  const L = basket.barLength;
  const bw = o.barWidth ?? 0.0022;
  const barMat = mat('steel');
  const flyMat = new THREE.MeshStandardMaterial({ color: 0xa9adb3, metalness: 0.6, roughness: 0.3, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0 });
  const jamMat = new THREE.MeshStandardMaterial({ color: 0xa9adb3, metalness: 0.6, roughness: 0.3, emissive: new THREE.Color(FLOW.error), emissiveIntensity: 0.9 });
  const barGeo = new THREE.BoxGeometry(bw, bw * 1.6, L);
  barGeo.translate(0, 0, L / 2);
  const headGeo = new THREE.BoxGeometry(bw * 1.8, bw * 2.6, 0.006);
  headGeo.translate(0, 0, L);
  const arms: { arm: THREE.Group; bar: THREE.Mesh; head: THREE.Mesh; i: number }[] = [];
  basket.bars.forEach((b, i) => {
    const holder = new THREE.Group();
    holder.position.set(...b.pivot);
    holder.rotation.y = b.theta + Math.PI;
    const arm = new THREE.Group();
    const bar = new THREE.Mesh(barGeo, barMat);
    const head = new THREE.Mesh(headGeo, mat('iron-dark'));
    bar.castShadow = true;
    arm.add(bar, head);
    holder.add(arm);
    group.add(holder);
    arms.push({ arm, bar, head, i });
  });
  if (o.ring !== false) {
    const ring =
      g.kind === 'ring'
        ? new THREE.Mesh(new THREE.TorusGeometry(g.radius, 0.004, 8, 64), mat('brass-dark'))
        : new THREE.Mesh(new THREE.TorusGeometry(g.radius, 0.004, 8, 32, (g.arcDeg * Math.PI) / 180 + 0.2), mat('brass-dark'));
    ring.rotation.x = Math.PI / 2;
    if (g.kind === 'segment') ring.rotation.z = -Math.PI / 2 - ((g.arcDeg * Math.PI) / 180 + 0.2) / 2;
    group.add(ring);
  }
  stage.tagPart(group, basket.partId, () => ({
    bars: basket.bars.length,
    'in the air': basket.inFlight().map((b) => b.char).join(' ') || 'none',
    tangled: basket.jam ? `${basket.jam.a.char} and ${basket.jam.b.char}` : 'no',
    tangles: basket.tangles,
    swings: basket.swings,
  }));
  let inside = false;
  return {
    partId: basket.partId,
    object: group,
    bars: arms.map((a) => a.arm),
    update() {
      for (const a of arms) {
        const b = basket.bars[a.i];
        a.arm.rotation.x = -basket.angleAt(b);
        const st = basket.state(b);
        const want = st === 'tangled' ? jamMat : inside && st !== 'rest' ? flyMat : barMat;
        if (a.bar.material !== want) a.bar.material = want;
      }
      flyMat.emissiveIntensity = inside ? 0.8 : 0;
    },
    setInside(on) {
      inside = on;
    },
    state: () => ({ tangles: basket.tangles }),
    dispose() {
      flyMat.dispose();
      jamMat.dispose();
    },
  };
}
