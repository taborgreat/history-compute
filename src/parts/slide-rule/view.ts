/**
 * The slide rule's look, and its Inside view. A boxwood rule lying along x:
 * the upper stock (K, A), the slide (B, CI, C) and the lower stock (D, L),
 * every graduation drawn from the model's own scale and graduation rules, a
 * glass cursor with a hairline. The slide and the cursor can be dragged
 * (the station passes the handlers to its model).
 *
 * Inside: the lengths themselves. A bar along D from its 1 to the slide's 1
 * is log a; a bar along C from there to the hairline is log b; together they
 * reach log ab, which is what the rule adds.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import { SCALES, SlideRule, type ScaleId } from './model';

defineMaterial('boxwood', { color: 0xe2c68c, metalness: 0, roughness: 0.55 });

export interface SlideRuleViewOptions {
  name?: string;
  /** Called while you drag the slide (its new offset, m) or the cursor (its new x, m). */
  onSlide?(offset: number): void;
  onCursor?(x: number): void;
}

export interface SlideRuleView extends PartView {
  readonly slideObj: THREE.Object3D;
  readonly cursorObj: THREE.Object3D;
}

const PPM = 8000;
const END = 0.022; // wood beyond each index
const BAND = 0.0125; // width of a stock strip
const SLIDE_W = 0.017;
const THICK = 0.007;

/** Which body a scale is printed on, top to bottom. */
const UPPER: ScaleId[] = ['K', 'A'];
const SLIDE: ScaleId[] = ['B', 'CI', 'C'];
const LOWER: ScaleId[] = ['D', 'L'];

export function buildSlideRuleView(stage: Stage, rule: SlideRule, o: SlideRuleViewOptions = {}): SlideRuleView {
  const L = rule.length;
  const g = new THREE.Group();
  g.name = o.name ?? 'slide-rule';
  const has = (s: ScaleId) => rule.scales.includes(s);
  const total = L + 2 * END;

  // ---- the bodies ----------------------------------------------------------------------------
  const face = (scales: ScaleId[], width: number, label: string) => {
    const w = Math.round(total * PPM);
    const h = Math.round(width * PPM);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#efe0b8';
    ctx.fillRect(0, 0, w, h);
    const present = scales.filter(has);
    // the first scale hangs from the top edge, the last stands on the bottom edge, any between in the middle
    present.forEach((s, k) => {
      const edge = present.length === 1 ? (scales === UPPER ? 'bottom' : 'top') : k === 0 ? 'top' : k === present.length - 1 ? 'bottom' : 'middle';
      drawScale(ctx, rule, s, { x0: END * PPM, h, edge });
    });
    ctx.fillStyle = 'rgba(70,50,20,0.55)';
    ctx.font = `italic ${Math.round(h * 0.18)}px Georgia, serif`;
    ctx.textAlign = 'left';
    if (label) ctx.fillText(label, 6, h * 0.55);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const body = (width: number, tex: THREE.Texture) => {
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0 });
    const side = mat('boxwood');
    const m = new THREE.Mesh(new THREE.BoxGeometry(total, THICK, width), [side, side, top, side, side, side]);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  const upperTex = face(UPPER, BAND, '');
  const slideTex = face(SLIDE, SLIDE_W, '');
  const lowerTex = face(LOWER, BAND, '');
  const upper = body(BAND, upperTex);
  upper.position.set(0, THICK / 2, -(SLIDE_W + BAND) / 2);
  const lower = body(BAND, lowerTex);
  lower.position.set(0, THICK / 2, (SLIDE_W + BAND) / 2);
  // a thin backing that holds the stocks together under the slide
  const back = new THREE.Mesh(new THREE.BoxGeometry(total, 0.0015, SLIDE_W + 2 * BAND), mat('boxwood'));
  back.position.y = 0.00075;
  g.add(upper, lower, back);

  const slide = new THREE.Group();
  slide.name = 'slide';
  const slideBody = body(SLIDE_W, slideTex);
  slideBody.scale.y = 0.85;
  slideBody.position.y = THICK * 0.425 + 0.0015;
  slide.add(slideBody);
  g.add(slide);

  // ---- the cursor ---------------------------------------------------------------------------
  const cursor = new THREE.Group();
  cursor.name = 'cursor';
  const span = SLIDE_W + 2 * BAND + 0.006;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.0012, span), mat('glass'));
  glass.position.y = THICK + 0.0012;
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.00028, 0.0003, span - 0.002), new THREE.MeshBasicMaterial({ color: 0xb01818 }));
  hair.position.y = THICK + 0.0019;
  const rail = (z: number) => {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.022, THICK + 0.003, 0.0025), mat('brass'));
    r.position.set(0, (THICK + 0.003) / 2, z);
    r.castShadow = true;
    return r;
  };
  cursor.add(glass, hair, rail(-span / 2), rail(span / 2));
  g.add(cursor);

  // ---- Inside: the two lengths that add -----------------------------------------------------------
  const barMat = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, toneMapped: false, depthWrite: false });
  const mA = barMat(FLOW.signal);
  const mB = barMat(FLOW.mark);
  const barA = new THREE.Mesh(new THREE.BoxGeometry(1, 0.0006, 0.0028), mA);
  const barB = new THREE.Mesh(new THREE.BoxGeometry(1, 0.0006, 0.0028), mB);
  barA.position.set(0, THICK + 0.0005, (SLIDE_W + BAND) / 2 - BAND * 0.32);
  barB.position.set(0, THICK + 0.0005, SLIDE_W * 0.3);
  barA.visible = barB.visible = false;
  barA.renderOrder = barB.renderOrder = 6;
  g.add(barA, barB);
  const tagA = new THREE.Object3D();
  const tagB = new THREE.Object3D();
  g.add(tagA, tagB);
  const la = stage.label(tagA, 'log a', { inside: true, offset: [0, 0.006, 0.012], className: 'rule-tag rule-tag-a' });
  const lb = stage.label(tagB, 'log b', { inside: true, offset: [0, 0.006, -0.02], className: 'rule-tag rule-tag-b' });

  // ---- dragging ---------------------------------------------------------------------------
  const local = (p: THREE.Vector3) => g.worldToLocal(p.clone()).x;
  let grab = 0;
  if (o.onSlide) {
    stage.interact(slide, {
      cursor: 'ew-resize',
      onDown: (e) => (grab = local(e.point) - rule.slide.at()),
      onDrag: (e) => e.planePoint && o.onSlide!(local(e.planePoint) - grab),
    });
  }
  if (o.onCursor) {
    stage.interact(cursor, {
      cursor: 'ew-resize',
      onDown: (e) => (grab = local(e.point) - (rule.cursor.at() - L / 2)),
      onDrag: (e) => e.planePoint && o.onCursor!(local(e.planePoint) - grab + L / 2),
    });
  }

  const stateFn = () => rule.state();
  stage.tagPart(g, 'slide-rule', stateFn);
  let inside = false;

  return {
    partId: 'slide-rule',
    object: g,
    slideObj: slide,
    cursorObj: cursor,
    update() {
      const s = rule.slide.at();
      const c = rule.cursor.at();
      slide.position.x = s;
      cursor.position.x = c - L / 2;
      if (!inside) return;
      // the slide's index that stands over D: its left 1, or its right 1 if the slide is pushed left
      const idx = s >= 0 ? s : s + L;
      const a0 = -L / 2;
      const a1 = -L / 2 + idx;
      barA.scale.x = Math.max(0.0005, a1 - a0);
      barA.position.x = (a0 + a1) / 2;
      const b1 = c - L / 2;
      barB.scale.x = Math.max(0.0005, Math.abs(b1 - a1));
      barB.position.x = (a1 + b1) / 2;
      tagA.position.set((a0 + a1) / 2, THICK, (SLIDE_W + BAND) / 2);
      tagB.position.set((a1 + b1) / 2, THICK, 0);
      const fb = (b1 - a1) / L;
      la.set(`log a = ${(idx / L).toFixed(3)} × ${Math.round(L * 1000)} mm`);
      // with the right-hand 1 over a the slide reaches back: the hairline stands at log a + log b − 1 = log(ab ÷ 10)
      lb.set(s >= 0 ? `+ log b = ${fb.toFixed(3)} → log ab = ${(c / L).toFixed(3)}` : `+ (log b − 1) = −${Math.abs(fb).toFixed(3)} → log(ab ÷ 10) = ${(c / L).toFixed(3)}`);
    },
    setInside(on) {
      inside = on;
      barA.visible = barB.visible = on;
    },
    state: () => stateFn(),
    dispose() {
      la.dispose();
      lb.dispose();
      for (const t of [upperTex, slideTex, lowerTex]) t.dispose();
      mA.dispose();
      mB.dispose();
    },
  };
}

/** Draw one scale's graduations and figures along an edge of a face. */
function drawScale(ctx: CanvasRenderingContext2D, rule: SlideRule, id: ScaleId, o: { x0: number; h: number; edge: 'top' | 'bottom' | 'middle' }): void {
  const def = SCALES[id];
  const L = rule.length;
  const px = (v: number) => o.x0 + SlideRule.frac(id, v) * L * PPM;
  const long = o.h * 0.42;
  const tick = (x: number, len: number, w = 2) => {
    ctx.fillStyle = '#1a1712';
    if (o.edge === 'top') ctx.fillRect(x - w / 2, 0, w, len);
    else if (o.edge === 'bottom') ctx.fillRect(x - w / 2, o.h - len, w, len);
    else ctx.fillRect(x - w / 2, o.h / 2 - len / 2, w, len);
  };
  const fig = (x: number, text: string, big: boolean) => {
    ctx.fillStyle = def.inverted ? '#a01c14' : '#1a1712';
    ctx.font = `${big ? 600 : 400} ${Math.round(o.h * (big ? 0.26 : 0.18))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = o.edge === 'top' ? long + o.h * 0.16 : o.edge === 'bottom' ? o.h - long - o.h * 0.16 : o.h * 0.2;
    ctx.fillText(text, x, y);
  };
  // the scale's name at the left end
  ctx.fillStyle = '#3a2e1c';
  ctx.font = `600 ${Math.round(o.h * 0.22)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(id, o.x0 * 0.45, o.edge === 'top' ? o.h * 0.25 : o.edge === 'bottom' ? o.h * 0.75 : o.h * 0.5);

  if (def.linear) {
    const g = rule.graduation(id, 0.5);
    const n = Math.round(1 / g);
    for (let j = 0; j <= n; j++) {
      const v = j * g;
      const x = o.x0 + v * L * PPM;
      const tenth = Math.abs(v * 10 - Math.round(v * 10)) < 1e-9;
      const half = Math.abs(v * 20 - Math.round(v * 20)) < 1e-9;
      tick(x, tenth ? long : half ? long * 0.7 : long * 0.45);
      if (tenth) fig(x, Math.round(v * 10) === 10 ? '1' : `.${Math.round(v * 10)}`, false);
    }
    return;
  }
  const breaks = def.decades === 1 ? [1, 2, 4, 10] : [1, 2, 5, 10];
  for (let k = 0; k < def.decades; k++) {
    const base = 10 ** k;
    for (let r = 0; r < breaks.length - 1; r++) {
      const a = breaks[r] * base;
      const b = breaks[r + 1] * base;
      const gstep = rule.graduation(id, a);
      const n = Math.round((b - a) / gstep);
      for (let j = 0; j < n + (r === breaks.length - 2 && k === def.decades - 1 ? 1 : 0); j++) {
        const v = a + j * gstep;
        const m = v / base;
        const x = px(v);
        const whole = Math.abs(m - Math.round(m)) < 1e-9;
        const tenth = Math.abs(m * 10 - Math.round(m * 10)) < 1e-9;
        const half = Math.abs(m * 2 - Math.round(m * 2)) < 1e-9;
        if (whole) {
          tick(x, long, 3);
          const label = Math.round(m) === 10 && k === def.decades - 1 ? (def.decades === 1 ? '1' : String(10 ** def.decades)) : String(Math.round(m) * (def.decades > 1 && k > 0 ? base : 1));
          fig(x, label, true);
        } else if (half && gstep < 0.5 * base) tick(x, long * 0.75);
        else if (tenth && gstep < 0.1 * base) {
          tick(x, long * 0.62);
          if (m < 2 && def.decades === 1) fig(x, String(Math.round((m - 1) * 10)), false);
        } else tick(x, long * 0.4, 1.4);
      }
    }
  }
}
