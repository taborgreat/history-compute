/**
 * The plugboard's look, and its Inside view: a removable control panel lying
 * face up (its own XZ plane, y up; hub rows run along x, row 0 at −z), the
 * hubs and the printed labels and lines on its face, and the patch wires as
 * arched cords with metal tips, colour-coded by length.
 *
 * Use it: press on a hub and drag to another to plug a wire; or click one
 * hub, then another. Click a wire to pull it out. Inside: the wires and hubs
 * that carried an impulse on the machine's last cycle light up. A wire the
 * machine can't take (its layout's `canConnect`) is refused, and the hover
 * tag says why.
 *
 * `upright: true` stands the board up, its face toward +z and its first row at
 * the top, the object's origin at the middle of its bottom edge (ENIAC's
 * panels stood); dragging follows the board's own plane. `space` is the
 * board's own space either way: `hubLocal` points are in it.
 *
 * No station logic: a station places the object, says which panel to show
 * (`panel()`), whether it can be wired now (`editable()`), and what the
 * machine routed last (`live()`).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { disposeTree } from '../../bench/stage';
import { defineMaterial, FLOW, mat } from '../materials';
import type { ControlPanel, Hub, HubId, PanelLayout, PatchWire, Routed } from './model';
import './plugboard.css';

defineMaterial('plugboard-frame', { color: 0x3b3f44, metalness: 0.7, roughness: 0.45 });
defineMaterial('plugboard-tip', { color: 0xc9ccd0, metalness: 0.9, roughness: 0.25 });
/** IBM colour-coded panel wires by length; these colours are the Bench's. */
const WIRE_COLOURS = [0xb8322a, 0xd2a32a, 0x2f7d46, 0x2c5aa0, 0x5a3a7a, 0x222226];
WIRE_COLOURS.forEach((c, i) => defineMaterial(`plugboard-wire-${i}`, { color: c, metalness: 0.05, roughness: 0.55 }));
/** Wire length buckets (m) for the colours. */
const LENGTHS = [0.03, 0.07, 0.13, 0.22, 0.34];

export interface PlugboardViewOptions {
  name?: string;
  /** Metres between hubs along a row (default 6.35 mm, a quarter inch). */
  pitch?: number;
  /** Metres between rows (default 1.7 pitches, room for the printed labels). */
  rowPitch?: number;
  /** The board to show (it may be swapped or taken away). */
  panel: () => ControlPanel | null;
  /** Can it be wired now? (A board in its machine cannot; default yes.) */
  editable?: () => boolean;
  /** What the machine routed on its last cycle, for the Inside lens. */
  live?: () => Routed | null;
  /** A line for the hover label, beside the hub's name. */
  describe?: (hub: Hub) => string | null;
  onWire?: (added: boolean) => void;
  /** Face colour of the board (CSS) and ink. */
  face?: string;
  ink?: string;
  /** Stand the board upright (face toward +z, first row at the top, origin at the bottom edge) instead of lying face up. */
  upright?: boolean;
}

export interface PlugboardView {
  readonly object: THREE.Group;
  /** The board's size in metres: x across, z down (in its own space). */
  readonly size: { w: number; d: number };
  readonly layout: PanelLayout;
  /** The board's own space (hubs on its face, the face's normal +y): the object itself lying flat, turned inside it when upright. */
  readonly space: THREE.Object3D;
  readonly upright: boolean;
  /** A hub's top, in the board's own space. */
  hubLocal(id: HubId): THREE.Vector3;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

const MARGIN = 0.016;
const THICK = 0.012;

export function buildPlugboardView(stage: Stage, layout: PanelLayout, o: PlugboardViewOptions): PlugboardView {
  const pitch = o.pitch ?? 0.00635;
  const rowPitch = o.rowPitch ?? pitch * 1.7;
  const g = new THREE.Group();
  g.name = o.name ?? 'plugboard';
  const W = layout.width * pitch + 2 * MARGIN;
  const D = layout.height * rowPitch + 2 * MARGIN;
  // the board's own space: lying flat it is the object itself; upright it is turned a quarter about x inside it,
  // so the face looks toward +z with its first row at the top, standing on its bottom rail at the object's origin
  const upright = !!o.upright;
  const space: THREE.Object3D = upright ? new THREE.Group() : g;
  if (upright) {
    space.name = `${g.name} board`;
    space.rotation.x = Math.PI / 2;
    space.position.y = D / 2 + 0.004;
    g.add(space);
  }
  const x0 = -W / 2 + MARGIN + pitch / 2;
  const z0 = -D / 2 + MARGIN + rowPitch / 2;
  const hubPos = (h: Hub) => new THREE.Vector3(x0 + h.x * pitch, THICK, z0 + h.y * rowPitch);
  let inside = false;
  const disposers: (() => void)[] = [];

  // ---- the board and its frame -----------------------------------------------------------------------------
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W, THICK, D), mat('plugboard-frame'));
  slab.position.y = THICK / 2;
  slab.castShadow = true;
  slab.receiveShadow = true;
  space.add(slab);
  for (const [w, d, x, z] of [
    [W + 0.008, 0.008, 0, -D / 2],
    [W + 0.008, 0.008, 0, D / 2],
    [0.008, D, -W / 2, 0],
    [0.008, D, W / 2, 0],
  ] as [number, number, number, number][]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w, THICK * 1.4, d), mat('plugboard-frame'));
    rail.position.set(x, THICK * 0.7, z);
    rail.castShadow = true;
    space.add(rail);
  }
  // handles at the two ends: the board lifts out of the machine
  for (const sx of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 8, 16, Math.PI), mat('plugboard-tip'));
    handle.rotation.y = Math.PI / 2;
    handle.position.set(sx * (W / 2 + 0.006), THICK * 1.2, 0);
    handle.castShadow = true;
    space.add(handle);
  }

  // ---- the face: hubs, labels, the printed lines joining common hubs ---------------------------------------------
  const ppm = 3600;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(W * ppm));
  canvas.height = Math.max(64, Math.round(D * ppm));
  const cx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = stage.renderer?.capabilities.getMaxAnisotropy() ?? 4;
  const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.1 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, D), faceMat);
  face.rotation.x = -Math.PI / 2;
  face.position.y = THICK + 0.0002;
  face.name = `${g.name} face`;
  space.add(face);
  const px = (h: Hub) => ({ x: (h.x * pitch + MARGIN + pitch / 2) * ppm, y: (h.y * rowPitch + MARGIN + rowPitch / 2) * ppm });
  const hubR = pitch * 0.3 * ppm;
  const faceColour = o.face ?? '#2c3136';
  const ink = o.ink ?? '#e9e2cf';
  let drawnLive: Routed | null | undefined;
  let drawnPending: HubId | null | undefined;
  const drawFace = (live: Routed | null, pending: HubId | null) => {
    if (live === drawnLive && pending === drawnPending) return;
    drawnLive = live;
    drawnPending = pending;
    cx.fillStyle = faceColour;
    cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.strokeStyle = ink;
    cx.fillStyle = ink;
    cx.lineWidth = Math.max(1, ppm * 0.00035);
    cx.textBaseline = 'bottom';
    const font = Math.round(rowPitch * ppm * 0.36);
    for (const grp of layout.groups) {
      const hubs = layout.list.filter((h) => h.group === grp);
      if (!hubs.length) continue;
      const first = px(hubs[0]);
      cx.font = `600 ${font}px "Helvetica Neue", Arial, sans-serif`;
      cx.textAlign = 'left';
      cx.fillText(grp.label, first.x - hubR, first.y - hubR * 1.35);
      // the printed line joining each set of common hubs
      const common = Math.max(1, grp.common ?? 1);
      if (common > 1)
        for (let k = 0; k < hubs.length; k += common) {
          const set = hubs.slice(k, k + common).map(px);
          cx.beginPath();
          cx.moveTo(set[0].x, set[0].y + hubR * 1.25);
          cx.lineTo(set[set.length - 1].x, set[set.length - 1].y + hubR * 1.25);
          cx.stroke();
        }
      // span names under their hubs
      cx.font = `${Math.round(font * 0.82)}px "Helvetica Neue", Arial, sans-serif`;
      cx.textAlign = 'center';
      cx.textBaseline = 'top';
      for (const s of grp.spans ?? []) {
        const a = hubs.find((h) => h.index === s.from);
        const b = hubs.find((h) => h.index === s.to);
        if (!a || !b) continue;
        const pa = px(a);
        const pb = px(b);
        cx.fillText(s.label, (pa.x + pb.x) / 2, pa.y + hubR * 1.4);
      }
      // hub numbers every ten along long rows
      if (!grp.spans && grp.count >= 10 && !grp.common) {
        cx.font = `${Math.round(font * 0.7)}px "Helvetica Neue", Arial, sans-serif`;
        for (const h of hubs) if (h.index % 10 === 0 || h.index === 1 || h.index === 5 || h.index % 10 === 5) {
          const p = px(h);
          cx.fillText(String(h.index), p.x, p.y + hubR * 1.25);
        }
      }
      cx.textBaseline = 'bottom';
    }
    // the hubs: a dark socket in a light ring
    for (const h of layout.list) {
      const p = px(h);
      const lit = inside && live ? live.live(h.id) : false;
      cx.beginPath();
      cx.arc(p.x, p.y, hubR * 1.08, 0, Math.PI * 2);
      cx.fillStyle = lit ? '#7ee081' : h.kind === 'exit' ? '#b9b2a2' : '#d8d2c2';
      cx.fill();
      cx.beginPath();
      cx.arc(p.x, p.y, hubR * 0.62, 0, Math.PI * 2);
      cx.fillStyle = '#0d0e10';
      cx.fill();
      if (h.id === pending) {
        cx.beginPath();
        cx.arc(p.x, p.y, hubR * 1.5, 0, Math.PI * 2);
        cx.strokeStyle = '#ffd36b';
        cx.lineWidth = hubR * 0.35;
        cx.stroke();
        cx.lineWidth = Math.max(1, ppm * 0.00035);
        cx.strokeStyle = ink;
      }
    }
    tex.needsUpdate = true;
  };

  // ---- the wires ------------------------------------------------------------------------------------------------------
  const wireGroup = new THREE.Group();
  space.add(wireGroup);
  const litMat = new THREE.MeshStandardMaterial({ color: FLOW.signal, emissive: FLOW.signal, emissiveIntensity: 0.9, roughness: 0.4 });
  const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const tipGeo = new THREE.CylinderGeometry(pitch * 0.22, pitch * 0.22, pitch * 1.1, 10);
  const views = new Map<number, { tube: THREE.Mesh; pick: THREE.Mesh; tips: THREE.Mesh[]; base: THREE.Material; wire: PatchWire }>();
  let shownPanel: ControlPanel | null = null;
  let shownVersion = -1;
  const pathFor = (w: PatchWire): THREE.CubicBezierCurve3 | null => {
    const a = layout.hub(w.a);
    const b = layout.hub(w.b);
    if (!a || !b) return null;
    const pa = hubPos(a);
    const pb = hubPos(b);
    pa.y += pitch * 0.9;
    pb.y += pitch * 0.9;
    const d = pa.distanceTo(pb);
    const lift = Math.min(0.07, 0.008 + d * 0.28) + (w.id % 4) * 0.002;
    const side = new THREE.Vector3(pb.z - pa.z, 0, pa.x - pb.x).normalize().multiplyScalar(((w.id % 5) - 2) * pitch * 0.25);
    return new THREE.CubicBezierCurve3(pa, pa.clone().add(new THREE.Vector3(0, lift, 0)).add(side), pb.clone().add(new THREE.Vector3(0, lift, 0)).add(side), pb);
  };
  const colourFor = (w: PatchWire) => {
    const a = layout.hub(w.a);
    const b = layout.hub(w.b);
    if (!a || !b) return 0;
    const d = hubPos(a).distanceTo(hubPos(b));
    const k = LENGTHS.findIndex((l) => d <= l);
    return k === -1 ? WIRE_COLOURS.length - 1 : k;
  };
  const clearWires = () => {
    for (const v of views.values()) {
      wireGroup.remove(v.tube, v.pick, ...v.tips);
      v.tube.geometry.dispose();
      v.pick.geometry.dispose();
    }
    views.clear();
  };
  const syncWires = () => {
    const p = o.panel();
    if (p === shownPanel && p?.version === shownVersion) return;
    if (p !== shownPanel) clearWires();
    shownPanel = p;
    shownVersion = p?.version ?? -1;
    const want = new Set(p?.wires.map((w) => w.id) ?? []);
    for (const [id, v] of views)
      if (!want.has(id)) {
        wireGroup.remove(v.tube, v.pick, ...v.tips);
        v.tube.geometry.dispose();
        v.pick.geometry.dispose();
        views.delete(id);
      }
    for (const w of p?.wires ?? []) {
      if (views.has(w.id)) continue;
      const curve = pathFor(w);
      if (!curve) continue;
      const base = mat(`plugboard-wire-${colourFor(w)}`);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, pitch * 0.16, 6, false), base);
      tube.castShadow = true;
      const pick = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, pitch * 0.42, 5, false), pickMat);
      const tips = [curve.v0, curve.v3].map((pt) => {
        const t = new THREE.Mesh(tipGeo, mat('plugboard-tip'));
        t.position.set(pt.x, pt.y - pitch * 0.55, pt.z);
        return t;
      });
      wireGroup.add(tube, pick, ...tips);
      stage.tagPart(pick, 'patch-wire', () => ({ from: layout.hubName(w.a), to: layout.hubName(w.b) }));
      stage.interact(pick, {
        cursor: 'pointer',
        onClick: () => {
          if (!(o.editable?.() ?? true)) {
            hover(`${layout.hubName(w.a)} → ${layout.hubName(w.b)} (take the board out of the machine to rewire it)`, curve.getPoint(0.5));
            return;
          }
          shownPanel?.disconnect(w.id);
          o.onWire?.(false);
          hover(null);
        },
        onHover: (over) => hover(over ? `${layout.hubName(w.a)} → ${layout.hubName(w.b)}${(o.editable?.() ?? true) ? ' · click to pull it out' : ''}` : null, curve.getPoint(0.5)),
      });
      views.set(w.id, { tube, pick, tips, base, wire: w });
    }
  };

  // ---- the hover label ---------------------------------------------------------------------------------------------
  const hoverAt = new THREE.Object3D();
  space.add(hoverAt);
  const hoverLabel = stage.label(hoverAt, '', { offset: [0, 0.012, 0], className: 'plugboard-hover' });
  // through setVisible: the label renderer sets the element's own `display` every frame, so hiding by style never stuck
  // (an empty tag sat at the middle of every board)
  hoverLabel.setVisible(false);
  disposers.push(() => hoverLabel.dispose());
  const hover = (text: string | null, at?: THREE.Vector3, refused = false) => {
    hoverLabel.el.classList.toggle('refused', refused);
    if (!text || !at) {
      hoverLabel.setVisible(false);
      return;
    }
    hoverAt.position.copy(at);
    hoverLabel.set(text);
    hoverLabel.setVisible(true);
  };
  const hubText = (h: Hub) => {
    const extra = o.describe?.(h);
    return `${layout.hubName(h.id)}${extra ? ` · ${extra}` : ''}`;
  };

  // ---- wiring by hand: drag hub to hub, or click one then the other --------------------------------------------
  const nearest = (local: THREE.Vector3): Hub | null => {
    const hx = (local.x - x0) / pitch;
    const hy = (local.z - z0) / rowPitch;
    let best: Hub | null = null;
    let bd = 0.62;
    for (const h of layout.list) {
      const d = Math.hypot(h.x - hx, ((h.y - hy) * rowPitch) / pitch);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  };
  const dragGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const dragLine = new THREE.Line(dragGeo, new THREE.LineBasicMaterial({ color: 0xffd36b, depthTest: false }));
  dragLine.renderOrder = 10;
  dragLine.visible = false;
  space.add(dragLine);
  let from: Hub | null = null;
  let pending: Hub | null = null;
  let moved = false;
  const toLocal = (p: THREE.Vector3) => space.worldToLocal(p.clone());
  /** 'A → B', or 'A ✕ B: why' for a wire the machine can't take (and that reason). */
  const pairText = (a: Hub, b: Hub): { text: string; why: string | null } => {
    const why = layout.refusal(a.id, b.id);
    return { text: why ? `${layout.hubName(a.id)} ✕ ${hubText(b)}: ${why}` : `${layout.hubName(a.id)} → ${hubText(b)}`, why };
  };
  /** Plug a wire; a wire the machine refuses is not plugged, and the tag says why (returns true then). */
  const plug = (a: Hub, b: Hub): boolean => {
    const p = o.panel();
    if (!p || a.id === b.id) return false;
    const pair = pairText(a, b);
    if (pair.why) {
      hover(pair.text, hubPos(b), true);
      return true;
    }
    if (p.connect(a.id, b.id)) o.onWire?.(true);
    return false;
  };
  stage.interact(face, {
    cursor: 'crosshair',
    ...(upright ? { dragPlane: 'vertical' as const } : {}),
    onDown: (e) => {
      moved = false;
      if (!o.panel() || !(o.editable?.() ?? true)) return;
      const h = nearest(toLocal(e.point));
      from = h;
      if (!h) return;
      const a = hubPos(h);
      dragGeo.setFromPoints([a, a]);
    },
    onDrag: (e) => {
      // upright: where the pointer meets the board's own plane (the stage's vertical plane faces the camera)
      const at = upright ? (facePoint(e.native) ?? e.planePoint) : e.planePoint;
      if (!from || !at) return;
      moved = true;
      const a = hubPos(from);
      const b = toLocal(at);
      b.y = a.y;
      dragGeo.setFromPoints([a, b]);
      dragLine.visible = true;
      const t = nearest(b);
      const pair = t && t.id !== from.id ? pairText(from, t) : null;
      hover(pair ? pair.text : `from ${layout.hubName(from.id)}: drag to another hub`, b, !!pair?.why);
    },
    onUp: (e) => {
      dragLine.visible = false;
      const a = from;
      from = null;
      if (!a || !moved) return;
      const drop = upright ? facePoint(e.native) : null;
      const b = nearest(toLocal(drop ?? (e.point.lengthSq() > 0 ? e.point : space.localToWorld(hubPos(a)))));
      const refused = b && b.id !== a.id ? plug(a, b) : false;
      if (!refused) hover(null);
    },
    onClick: (e) => {
      if (moved || !o.panel()) return;
      const h = nearest(toLocal(e.point));
      if (!h) {
        pending = null;
        hover(null);
        return;
      }
      if (!(o.editable?.() ?? true)) {
        hover(`${hubText(h)} (take the board out of the machine to rewire it)`, hubPos(h));
        return;
      }
      if (pending && pending.id !== h.id) {
        const refused = plug(pending, h);
        pending = null;
        if (!refused) hover(null);
      } else {
        pending = pending?.id === h.id ? null : h;
        hover(pending ? `${hubText(h)}: now click the hub to wire it to` : null, hubPos(h));
      }
    },
  });

  // the hub under the pointer (the stage reports only entering and leaving the board, so follow the pointer here)
  const dom = stage.renderer?.domElement ?? null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let lastHover: HubId | null = null;
  const onMove = (ev: PointerEvent) => {
    if (!dom || from || !g.visible || !o.panel()) return;
    const r = dom.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    const hit = ray.intersectObject(face, false)[0];
    if (!hit) {
      if (lastHover && !pending) hover(null);
      lastHover = null;
      return;
    }
    const h = nearest(toLocal(hit.point));
    if (!h || h.id === lastHover) return;
    lastHover = h.id;
    const pair = pending && pending.id !== h.id ? pairText(pending, h) : null;
    hover(pending ? (pair ? pair.text : `${layout.hubName(pending.id)} → ${hubText(h)}`) : hubText(h), hubPos(h), !!pair?.why);
  };
  dom?.addEventListener('pointermove', onMove);
  disposers.push(() => dom?.removeEventListener('pointermove', onMove));
  /** Where the pointer's ray meets the board's own plane, in world space (for dragging on an upright board). */
  const facePlane = new THREE.Plane();
  const faceNormal = new THREE.Vector3();
  const facePoint = (ev: PointerEvent): THREE.Vector3 | null => {
    if (!dom) return null;
    const r = dom.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    face.updateWorldMatrix(true, false);
    faceNormal.set(0, 0, 1).transformDirection(face.matrixWorld);
    facePlane.setFromNormalAndCoplanarPoint(faceNormal, face.getWorldPosition(new THREE.Vector3()));
    return ray.ray.intersectPlane(facePlane, new THREE.Vector3());
  };

  // ---- every frame -------------------------------------------------------------------------------------------------
  let lastLive: Routed | null = null;
  syncWires();
  drawFace(null, null);
  return {
    object: g,
    size: { w: W, d: D },
    layout,
    space,
    upright,
    hubLocal(id) {
      const h = layout.hub(id);
      return h ? hubPos(h) : new THREE.Vector3();
    },
    update() {
      syncWires();
      const live = inside ? (o.live?.() ?? null) : null;
      if (live !== lastLive) {
        lastLive = live;
        const ids = live ? live.wires() : new Set<number>();
        for (const v of views.values()) v.tube.material = ids.has(v.wire.id) ? litMat : v.base;
      }
      drawFace(live, pending?.id ?? null);
    },
    setInside(on) {
      inside = on;
      if (!on) {
        lastLive = null;
        for (const v of views.values()) v.tube.material = v.base;
        drawFace(null, pending?.id ?? null);
      }
    },
    dispose() {
      for (const d of disposers) d();
      clearWires();
      tex.dispose();
      faceMat.dispose();
      litMat.dispose();
      pickMat.dispose();
      tipGeo.dispose();
      dragGeo.dispose();
      disposeTree(slab);
    },
  };
}
