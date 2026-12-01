/**
 * The breadboard's look and its Inside view: a pine board with a + rail at the
 * back and a − rail at the front, a battery of dry cells, knife switches on the
 * left, a row of relay mounts (the carried relay part in its 1930s telephone
 * style, two changeover sets in its spring pile-up, and a terminal strip) and
 * lamps on the right.
 *
 * Use it: drag from one post to another to lay a wire; click a wire to take it
 * away; click a switch (or press 1, 2, 3) to throw it. Inside: the solved
 * current moves along every wire, the relays' fields grow, the springs move.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { disposeTree } from '../../bench/stage';
import { defineMaterial, FLOW, glowMaterial, mat } from '../materials';
import { buildRelayView, type RelayView } from '../relay/view';
import { fmtAmps } from '../relay/model';
import { bindingPost, block, WireRun, type V3 } from '../wire/view';
import { postName, type Breadboard, type BoardWire, type TerminalId } from './model';
import './breadboard.css';

defineMaterial('board-pine', { color: 0xa98259, metalness: 0, roughness: 0.82 });
defineMaterial('board-drycell', { color: 0x2d4f78, metalness: 0.1, roughness: 0.55 });
defineMaterial('board-carbon', { color: 0x1e1e20, metalness: 0.2, roughness: 0.5 });
const WIRE_COLORS: [string, number][] = [
  ['red', 0xa8322c],
  ['green', 0x2f7a46],
  ['blue', 0x2c5aa0],
  ['yellow', 0xc9a227],
  ['white', 0xd9d4c7],
  ['black', 0x222224],
  ['brown', 0x6b4426],
  ['orange', 0xc8682a],
];
for (const [n, c] of WIRE_COLORS) defineMaterial(`board-wire-${n}`, { color: c, metalness: 0, roughness: 0.55 });

const TOP = 0.016; // board thickness: everything stands on y = TOP
const POST_H = 0.013;
const PITCH = 0.027;
const MOUNT_W = 0.106;
const SWITCH_COL = 0.17;
const LAMP_COL = 0.16;

export interface BreadboardViewOptions {
  name?: string;
  /** Scale of the telephone relay on each mount (default 0.8: about 9 cm long). */
  relayScale?: number;
  /** Keys 1, 2, 3… throw the switches (default true). */
  keys?: boolean;
  /** For a station's sounds. */
  onWire?: (added: boolean) => void;
  onSwitch?: (i: number, on: boolean) => void;
}

export interface BreadboardView {
  readonly object: THREE.Group;
  /** Each post's top, in the board's space. */
  readonly posts: Map<TerminalId, THREE.Object3D>;
  readonly switches: THREE.Object3D[];
  readonly lamps: THREE.Object3D[];
  readonly relays: RelayView[];
  readonly size: { w: number; d: number };
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildBreadboardView(stage: Stage, board: Breadboard, o: BreadboardViewOptions = {}): BreadboardView {
  const g = new THREE.Group();
  g.name = o.name ?? 'breadboard';
  const nR = board.relays.length;
  const W = SWITCH_COL + nR * MOUNT_W + LAMP_COL + 0.04;
  const D = 0.42;
  const x0 = -W / 2;
  const posts = new Map<TerminalId, THREE.Object3D>();
  const pickables: { id: TerminalId; mesh: THREE.Mesh }[] = [];
  const disposers: (() => void)[] = [];
  const runs: WireRun[] = [];
  let inside = false;

  // ---- the board and its rails ------------------------------------------------------------------------
  const base = block(W, TOP, D, 'board-pine');
  base.receiveShadow = true;
  g.add(base);
  stage.tagPart(base, 'breadboard', () => ({
    wires: board.wires.length,
    'relays wired': board.relaysWired().length,
    'battery current': fmtAmps(board.batteryCurrent),
  }));
  const railZ = { plus: -D / 2 + 0.035, minus: D / 2 - 0.03 };
  const postGeo = { h: POST_H, r: 0.0036 };
  const addPost = (id: TerminalId, parent: THREE.Object3D, x: number, z: number, y = TOP) => {
    const p = bindingPost(postGeo.h, postGeo.r);
    p.position.set(x, y, z);
    parent.add(p);
    const top = new THREE.Object3D();
    top.position.set(x, y + postGeo.h, z);
    parent.add(top);
    posts.set(id, top);
    const pick = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 10, 8), pickMaterial);
    pick.position.set(x, y + postGeo.h * 0.7, z);
    pick.renderOrder = -1;
    parent.add(pick);
    pickables.push({ id, mesh: pick });
    return top;
  };
  const pickMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const nRail = board.opts.railPosts ?? 6;
  for (const which of ['plus', 'minus'] as const) {
    const z = railZ[which];
    const bar = block(W - 0.06, 0.004, 0.009, which === 'plus' ? 'brass' : 'brass-dark');
    bar.position.set(0, TOP + 0.002, z);
    bar.position.y = TOP;
    g.add(bar);
    for (let i = 1; i <= nRail; i++) {
      const x = x0 + 0.06 + ((W - 0.12) * (i - 1)) / (nRail - 1);
      addPost(`${which}${i}`, g, x, z, TOP + 0.004);
    }
    const tag = new THREE.Object3D();
    tag.position.set(x0 + 0.03, TOP + 0.02, z);
    g.add(tag);
    const l = stage.label(tag, which === 'plus' ? `+ ${Math.round(board.battery.volts)} V` : '−', { className: `board-rail board-rail-${which}` });
    disposers.push(() => l.dispose());
  }

  // ---- the battery of dry cells, behind the board, wired to the rails --------------------------------------
  const bat = new THREE.Group();
  bat.name = 'battery';
  bat.position.set(x0 + 0.12, 0, -D / 2 - 0.085);
  const box = block(0.17, 0.012, 0.15, 'wood');
  bat.add(box);
  const cells = board.battery.cells;
  const per = Math.ceil(Math.sqrt(cells));
  for (let i = 0; i < cells; i++) {
    const cx = -0.06 + (i % per) * (0.12 / Math.max(1, per - 1));
    const cz = -0.052 + Math.floor(i / per) * (0.104 / Math.max(1, Math.ceil(cells / per) - 1));
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.062, 16), mat('board-drycell'));
    cell.position.set(cx, 0.012 + 0.031, cz);
    cell.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.006, 10), mat('board-carbon'));
    cap.position.set(cx, 0.012 + 0.065, cz);
    bat.add(cell, cap);
  }
  const batPlus = new THREE.Object3D();
  batPlus.position.set(0.075, 0.08, -0.06);
  const batMinus = new THREE.Object3D();
  batMinus.position.set(-0.075, 0.08, 0.06);
  bat.add(batPlus, batMinus);
  g.add(bat);
  stage.tagPart(bat, 'battery', () => board.battery.state());
  const batTag = stage.label(bat, `battery: ${cells} dry cells, ${board.battery.volts.toFixed(0)} V`, { inside: true, offset: [0, 0.11, 0], className: 'board-tag' });
  disposers.push(() => batTag.dispose());
  g.updateMatrixWorld(true);
  const local = (obj: THREE.Object3D) => g.worldToLocal(obj.getWorldPosition(new THREE.Vector3()));
  {
    const bp = local(batPlus);
    const firstPlus = posts.get('plus1')!.position;
    const r1 = new WireRun({
      points: [[bp.x, bp.y, bp.z], [bp.x, bp.y + 0.03, bp.z + 0.02], [firstPlus.x, firstPlus.y + 0.02, firstPlus.z - 0.03], [firstPlus.x, firstPlus.y, firstPlus.z]],
      current: () => board.battery.current,
      iRef: 0.1,
      material: 'board-wire-red',
      radius: 0.0018,
      smooth: true,
    });
    const bm = local(batMinus);
    const firstMinus = posts.get('minus1')!.position;
    const r2 = new WireRun({
      points: [[bm.x, bm.y, bm.z], [x0 - 0.02, 0.03, bm.z + 0.05], [x0 - 0.025, 0.02, firstMinus.z], [firstMinus.x, firstMinus.y + 0.02, firstMinus.z], [firstMinus.x, firstMinus.y, firstMinus.z]],
      current: () => -board.battery.current,
      iRef: 0.1,
      material: 'board-wire-black',
      radius: 0.0018,
      smooth: true,
    });
    g.add(r1.object, r2.object);
    runs.push(r1, r2);
  }

  // ---- switches (left column) ------------------------------------------------------------------------------
  const nS = board.switches.length;
  const switchObjs: THREE.Object3D[] = [];
  const blades: { pivot: THREE.Group; angle: number }[] = [];
  const switchLabels: ReturnType<Stage['label']>[] = [];
  board.switches.forEach((s, i) => {
    const sg = new THREE.Group();
    sg.name = `switch-${i + 1}`;
    const z = -0.11 + (nS > 1 ? (0.22 * i) / (nS - 1) : 0.11);
    sg.position.set(x0 + 0.03 + SWITCH_COL / 2, TOP, z);
    sg.add(block(0.09, 0.008, 0.05, 'bakelite'));
    addPost(`S${i + 1}.in`, sg, -0.03, 0.014, 0.008);
    addPost(`S${i + 1}.out`, sg, 0.03, 0.014, 0.008);
    // the knife: a copper blade hinged at the left clip, closing into the right one
    const hinge = block(0.006, 0.014, 0.012, 'copper');
    hinge.position.set(-0.022, 0.008, -0.008);
    const jaw = block(0.006, 0.014, 0.012, 'copper');
    jaw.position.set(0.024, 0.008, -0.008);
    sg.add(hinge, jaw);
    const pivot = new THREE.Group();
    pivot.position.set(-0.022, 0.008 + 0.011, -0.008);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.0025, 0.007), mat('copper'));
    blade.position.set(0.025, 0, 0);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.018, 10), mat('bakelite'));
    handle.position.set(0.052, 0.008, 0);
    blade.castShadow = handle.castShadow = true;
    pivot.add(blade, handle);
    sg.add(pivot);
    blades.push({ pivot, angle: 0.9 });
    g.add(sg);
    switchObjs.push(sg);
    stage.tagPart(sg, 'switch', () => ({ switch: s.label, meaning: s.caption || '—', state: s.sw.closed ? 'closed: current can flow' : 'open' }));
    stage.interact(sg, {
      cursor: 'pointer',
      onClick: () => {
        board.toggleSwitch(i);
        o.onSwitch?.(i, s.sw.closed);
      },
    });
    const l = stage.label(sg, '', { offset: [0, 0.05, -0.01], className: 'board-switch' });
    switchLabels.push(l);
    disposers.push(() => l.dispose());
  });
  if (o.keys !== false)
    board.switches.forEach((_, i) => {
      if (i < 9)
        stage.keys.on(String(i + 1), {
          down: (e) => {
            if (e.repeat) return;
            board.toggleSwitch(i);
            o.onSwitch?.(i, board.switches[i].sw.closed);
          },
        });
    });

  // ---- relay mounts (the middle row) --------------------------------------------------------------------
  const relayViews: RelayView[] = [];
  const mountX = (i: number) => x0 + 0.02 + SWITCH_COL + MOUNT_W * (i + 0.5);
  const legendTex = legendTexture();
  board.relays.forEach((r, i) => {
    const m = new THREE.Group();
    m.name = `mount-${r.label}`;
    m.position.set(mountX(i), TOP, -0.005);
    const plate = block(0.098, 0.005, 0.215, 'bakelite');
    m.add(plate);
    // the legend printed on the plate
    const legend = new THREE.Mesh(new THREE.PlaneGeometry(0.096, 0.1), new THREE.MeshStandardMaterial({ map: legendTex, transparent: true, roughness: 0.8 }));
    legend.rotation.x = -Math.PI / 2;
    legend.position.set(0, 0.0052, 0.056);
    m.add(legend);
    // the relay: a 1930s telephone relay, its two changeover sets in the pile-up over its coil
    const rv = buildRelayView(stage, r.relay, { name: `relay-${r.label}`, style: 'telephone', contactSets: 2, scale: o.relayScale ?? 0.8, title: r.label, labels: false, coilRef: 0.06, contactRef: 0.06 });
    rv.object.position.set(0, 0.005, -0.05);
    m.add(rv.object);
    relayViews.push(rv);
    // the terminal strip
    addPost(`${r.label}.coil1`, m, -0.0135, 0.019, 0.005);
    addPost(`${r.label}.coil2`, m, 0.0135, 0.019, 0.005);
    for (const set of [1, 2]) {
      const z = 0.019 + set * PITCH;
      addPost(`${r.label}.${set}.C`, m, -PITCH, z, 0.005);
      addPost(`${r.label}.${set}.NO`, m, 0, z, 0.005);
      addPost(`${r.label}.${set}.NC`, m, PITCH, z, 0.005);
    }
    const tag = stage.label(m, r.label, { offset: [0, 0.075, -0.07], className: 'board-relay' });
    disposers.push(() => tag.dispose());
    g.add(m);
  });

  // ---- lamps (right column) ---------------------------------------------------------------------------------
  const nL = board.lamps.length;
  const lampObjs: THREE.Object3D[] = [];
  const glows: { mat: THREE.MeshStandardMaterial; light: THREE.PointLight; i: number }[] = [];
  const cards: { draw(): void }[] = [];
  board.lamps.forEach((l, i) => {
    const lg = new THREE.Group();
    lg.name = `lamp-${i + 1}`;
    const z = -0.11 + (nL > 1 ? (0.22 * i) / (nL - 1) : 0.11);
    lg.position.set(W / 2 - 0.02 - LAMP_COL / 2, TOP, z);
    lg.add(block(0.075, 0.006, 0.05, 'bakelite'));
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.016, 16), mat('brass-dark'));
    socket.position.set(0, 0.014, -0.006);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.016, 20, 14), mat('glass'));
    glass.position.set(0, 0.036, -0.006);
    const fm = glowMaterial(0xffc861, 0);
    fm.color.set(0x8a7a5a);
    const filament = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 12, 8), fm);
    filament.position.copy(glass.position);
    const light = new THREE.PointLight(0xffc861, 0, 0.5, 2);
    light.position.copy(glass.position);
    socket.castShadow = true;
    lg.add(socket, glass, filament, light);
    glows.push({ mat: fm, light, i });
    addPost(`L${i + 1}.a`, lg, -0.026, 0.012, 0.006);
    addPost(`L${i + 1}.b`, lg, 0.026, 0.012, 0.006);
    // the caption card in front of it
    const card = stage.surface({ width: 0.07, height: 0.02, pxPerMetre: 5000, name: `lamp ${i + 1} card` });
    card.mesh.rotation.x = -Math.PI / 2;
    card.mesh.position.set(0, 0.0065, 0.032);
    lg.add(card.mesh);
    cards.push({
      draw() {
        const { ctx, canvas } = card;
        ctx.fillStyle = '#efe7d2';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#3a2f20';
        ctx.font = `600 ${Math.round(canvas.height * 0.5)}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(l.caption || `lamp ${i + 1}`, canvas.width / 2, canvas.height / 2 + 2);
        card.update();
      },
    });
    g.add(lg);
    lampObjs.push(lg);
    stage.tagPart(lg, 'lamp', () => ({ lamp: `${i + 1}${l.caption ? ` (${l.caption})` : ''}`, current: fmtAmps(l.lamp.current), brightness: `${Math.round(l.lamp.brightness * 100)}%`, rating: '24 V, 3 W' }));
  });
  const relabel = () => {
    board.switches.forEach((s, i) => switchLabels[i].set(s.caption ? `${s.label} · ${s.caption}` : s.label));
    for (const c of cards) c.draw();
  };
  relabel();

  // ---- wires ------------------------------------------------------------------------------------------------
  const wireViews = new Map<number, { run: WireRun; pick: THREE.Mesh; mid: THREE.Vector3 }>();
  const wireGroup = new THREE.Group();
  g.add(wireGroup);
  const pathFor = (w: BoardWire): V3[] => {
    const a = posts.get(w.a)!.getWorldPosition(new THREE.Vector3());
    const b = posts.get(w.b)!.getWorldPosition(new THREE.Vector3());
    g.worldToLocal(a);
    g.worldToLocal(b);
    const d = a.distanceTo(b);
    const side = new THREE.Vector3(b.z - a.z, 0, a.x - b.x).normalize().multiplyScalar(((w.id % 5) - 2) * 0.006);
    const lift = 0.014 + Math.min(0.055, d * 0.1) + (w.id % 3) * 0.004;
    const mid = a.clone().lerp(b, 0.5).add(side);
    mid.y = Math.max(a.y, b.y) + lift;
    return [
      [a.x, a.y, a.z],
      [a.x + side.x * 0.3, a.y + 0.012, a.z + side.z * 0.3],
      [mid.x, mid.y, mid.z],
      [b.x + side.x * 0.3, b.y + 0.012, b.z + side.z * 0.3],
      [b.x, b.y, b.z],
    ];
  };
  // one tag that follows the pointer: the post or wire under it
  const hoverAt = new THREE.Object3D();
  g.add(hoverAt);
  const hoverLabel = stage.label(hoverAt, '', { offset: [0, 0.03, 0], className: 'board-hover' });
  hoverLabel.el.style.display = 'none';
  disposers.push(() => hoverLabel.dispose());
  const hover = (text: string | null, at?: THREE.Vector3) => {
    if (!text || !at) {
      hoverLabel.el.style.display = 'none';
      return;
    }
    hoverAt.position.copy(at);
    hoverLabel.set(text);
    hoverLabel.el.style.display = '';
  };

  const pickWireMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const syncWires = () => {
    const want = new Set(board.wires.map((w) => w.id));
    for (const [id, v] of wireViews)
      if (!want.has(id)) {
        wireGroup.remove(v.run.object, v.pick);
        v.run.dispose();
        disposeTree(v.run.object);
        v.pick.geometry.dispose();
        wireViews.delete(id);
      }
    for (const w of board.wires) {
      if (wireViews.has(w.id)) continue;
      const pts = pathFor(w);
      const color = WIRE_COLORS[w.id % WIRE_COLORS.length][0];
      const run = new WireRun({ points: pts, current: () => w.sw.current, iRef: 0.06, material: `board-wire-${color}`, radius: 0.0014, smooth: true, spacing: 0.016 });
      run.setInside(inside);
      const curve = new THREE.CatmullRomCurve3(
        pts.map((p) => new THREE.Vector3(...p)),
        false,
        'centripetal',
        0.3,
      );
      const pick = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0055, 6, false), pickWireMat);
      const mid = new THREE.Vector3(...pts[2]);
      stage.tagPart(pick, 'hookup-wire', () => ({ from: postName(board, w.a), to: postName(board, w.b), current: fmtAmps(w.sw.current) }));
      stage.interact(pick, {
        cursor: 'pointer',
        onClick: () => {
          board.disconnect(w.id);
          o.onWire?.(false);
          hover(null);
        },
        onHover: (over) => hover(over ? `${postName(board, w.a)} → ${postName(board, w.b)} · click to take it away` : null, mid),
      });
      wireGroup.add(run.object, pick);
      wireViews.set(w.id, { run, pick, mid });
    }
  };
  syncWires();
  const offChanged = board.changed.on(() => {
    syncWires();
    relabel();
  });

  // ---- dragging a new wire from post to post ----------------------------------------------------------------------
  const dragLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const dragLine = new THREE.Line(dragLineGeo, new THREE.LineBasicMaterial({ color: 0xffd36b, depthTest: false }));
  dragLine.renderOrder = 10;
  dragLine.visible = false;
  g.add(dragLine);
  let dragFrom: TerminalId | null = null;
  let dragTo = new THREE.Vector3();
  const nearestPost = (p: THREE.Vector3, max = 0.022): TerminalId | null => {
    let best: TerminalId | null = null;
    let bd = max;
    for (const [id, top] of posts) {
      const w = top.getWorldPosition(new THREE.Vector3());
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  };
  for (const { id, mesh } of pickables) {
    stage.interact(mesh, {
      cursor: 'crosshair',
      onHover: (over) => hover(over ? postName(board, id) : null, over ? local(posts.get(id)!) : undefined),
      onDown: () => {
        dragFrom = id;
        const a = local(posts.get(id)!);
        dragTo = a.clone();
        dragLineGeo.setFromPoints([a, a]);
        dragLine.visible = true;
      },
      onDrag: (e) => {
        if (!dragFrom || !e.planePoint) return;
        dragTo = g.worldToLocal(e.planePoint.clone());
        const a = local(posts.get(dragFrom)!);
        dragLineGeo.setFromPoints([a, dragTo.clone().setY(a.y)]);
        const near = nearestPost(e.planePoint, 0.02);
        hover(near && near !== dragFrom ? `→ ${postName(board, near)}` : 'drag to another post', dragTo);
      },
      onUp: (e) => {
        dragLine.visible = false;
        const from = dragFrom;
        dragFrom = null;
        hover(null);
        if (!from) return;
        const target = (e.point.lengthSq() > 0 ? nearestPost(e.point, 0.02) : null) ?? nearestPost(g.localToWorld(dragTo.clone()), 0.02);
        if (target && target !== from && board.connect(from, target)) o.onWire?.(true);
      },
    });
  }

  // ---- every frame ---------------------------------------------------------------------------------------------------
  return {
    object: g,
    posts,
    switches: switchObjs,
    lamps: lampObjs,
    relays: relayViews,
    size: { w: W, d: D },
    update(dt) {
      for (const rv of relayViews) {
        rv.update();
        rv.step(dt);
      }
      for (const r of runs) r.update(dt);
      for (const v of wireViews.values()) v.run.update(dt);
      board.switches.forEach((s, i) => {
        const b = blades[i];
        const target = s.sw.closed ? 0 : 0.95;
        b.angle += (target - b.angle) * Math.min(1, dt * 14);
        b.pivot.rotation.z = b.angle;
      });
      for (const gl of glows) {
        const b = board.lamps[gl.i].lamp.brightness;
        gl.mat.emissiveIntensity = b * 4;
        gl.mat.color.setHex(b > 0.05 ? 0xffd27a : 0x8a7a5a);
        gl.light.intensity = b * 0.35;
      }
    },
    setInside(on) {
      inside = on;
      for (const rv of relayViews) rv.setInside(on);
      for (const r of runs) r.setInside(on);
      for (const v of wireViews.values()) v.run.setInside(on);
    },
    dispose() {
      offChanged();
      for (const d of disposers) d();
      for (const rv of relayViews) rv.dispose();
      for (const r of runs) r.dispose();
      for (const v of wireViews.values()) v.run.dispose();
      pickMaterial.dispose();
      pickWireMat.dispose();
      legendTex.dispose();
    },
  };
}

/** The legend printed on every relay mount: the coil, then two changeover sets, C NO NC. */
function legendTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 400;
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, c.width, c.height);
  x.fillStyle = '#e9dcc0';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  // posts sit at (in the plane's 0.096 × 0.1 m): coil row z 0.019, set rows 0.046, 0.073 (plane centred at 0.056)
  const toPx = (mx: number, mz: number) => [((mx + 0.048) / 0.096) * c.width, ((mz - 0.056 + 0.05) / 0.1) * c.height];
  x.font = '600 30px system-ui, sans-serif';
  const [cx, cy] = toPx(0, 0.0065);
  x.fillText('coil', cx, cy);
  x.font = '600 26px system-ui, sans-serif';
  for (const [label, mx] of [
    ['C', -PITCH],
    ['NO', 0],
    ['NC', PITCH],
  ] as [string, number][]) {
    const [px, py] = toPx(mx, 0.034);
    x.fillText(label, px, py);
  }
  x.font = '600 24px system-ui, sans-serif';
  for (const set of [1, 2]) {
    const [px, py] = toPx(-0.044, 0.019 + set * PITCH);
    x.fillText(String(set), px + 6, py);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
