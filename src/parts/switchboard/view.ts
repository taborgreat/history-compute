/**
 * The switchboard's look (born at B2): one operator's position of a
 * common-battery lamp board, enlarged so its jacks and cords can be worked.
 *
 *  - The upright panel: a row of jacks, each with its number above and its
 *    line lamp below. Behind the panel (Inside): each line's line relay and
 *    cut-off relay, their armatures moving.
 *  - The keyshelf: the cord pairs, rear (answering) plugs and front (calling)
 *    plugs standing in their holes, a supervisory lamp in front of each, and
 *    each pair's listening key (locks over) and ringing key (springs back).
 *    Under the shelf (Inside): the supervisory relays.
 *  - Drag a plug onto a jack to put it in; drag it off to take it out. Click
 *    a listening key; hold a ringing key. What those mean is the station's
 *    (`onPlug`, `onListen`, `onRing`).
 *
 * Plugs glide between the shelf and the jacks on the sim clock when the model
 * moves them (the operator's hand), so pause and slow motion work.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { Sim } from '../../core/sim';
import { defineMaterial, FLOW, mat } from '../materials';
import type { Relay } from '../relay/model';
import { block, type V3 } from '../wire/view';
import type { CordEndId, Switchboard } from './model';
import './switchboard.css';

defineMaterial('switchboard-oak', { color: 0x8a5d34, metalness: 0, roughness: 0.55 });
defineMaterial('switchboard-panel', { color: 0x2a211b, metalness: 0.1, roughness: 0.6 });
defineMaterial('switchboard-cord', { color: 0x6b2f25, metalness: 0, roughness: 0.85 });
defineMaterial('switchboard-cord-call', { color: 0x3c4a5a, metalness: 0, roughness: 0.85 });

export interface SwitchboardViewOptions {
  name?: string;
  scale?: number;
  /** A plug dropped on a jack (or off the board: null). Return false to send it back. */
  onPlug?: (pair: number, end: CordEndId, jack: number | null) => boolean | void;
  onListen?: (pair: number, on: boolean) => void;
  onRing?: (pair: number, on: boolean) => void;
}

export interface SwitchboardView extends PartView {
  /** Where each line comes into the board (at the back, table level), in world space. */
  lineEntry(k: number): THREE.Vector3;
  /** The front of jack k, world space (for an operator's hand, a camera). */
  jackFront(k: number): THREE.Vector3;
  step(dt: number): void;
}

// layout, in the board's own space (metres at scale 1)
const W = 0.66;
const SHELF_Y = 0.11;
const PANEL_Z = -0.05;
const JACK_Y = 0.36;
const LAMP_Y = 0.315;
const ROW_ANSWER_Z = -0.015;
const ROW_CALL_Z = 0.02;
const SUP_Z = { answer: 0.05, call: 0.07 } as const;
const KEY_Z = 0.112;
const PLUG_LEN = 0.05;

function lampMaterial(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0, roughness: 0.3, transparent: true, opacity: 0.92 });
}

export function buildSwitchboardView(stage: Stage, board: Switchboard, sim: Sim, o: SwitchboardViewOptions = {}): SwitchboardView {
  const g = new THREE.Group();
  g.name = o.name ?? 'switchboard';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const N = board.lines.length;
  const P = board.pairs.length;
  const jackX = (k: number) => -W / 2 + 0.07 + ((W - 0.14) * k) / Math.max(1, N - 1);
  const pairX = (p: number) => -W / 2 + 0.11 + ((W - 0.22) * p) / Math.max(1, P - 1);

  // ---- the cabinet ---------------------------------------------------------------------------------
  const cabinet = new THREE.Group();
  cabinet.userData.casing = true;
  body.add(cabinet);
  const back = block(W, 0.52, 0.025, 'switchboard-oak');
  back.position.z = PANEL_Z - 0.05;
  cabinet.add(back);
  for (const x of [-W / 2 + 0.0125, W / 2 - 0.0125]) {
    const side = block(0.025, 0.52, 0.2, 'switchboard-oak');
    side.position.set(x, 0, PANEL_Z + 0.04);
    cabinet.add(side);
  }
  const top = block(W + 0.02, 0.025, 0.12, 'switchboard-oak');
  top.position.set(0, 0.5, PANEL_Z - 0.01);
  cabinet.add(top);
  const front = block(W - 0.05, 0.13, 0.012, 'switchboard-oak');
  front.position.set(0, -0.0, 0.135);
  cabinet.add(front);
  // the jack panel: see-through in the Inside lens, so the relays behind it show (the jacks and lamps stay solid)
  const panel = block(W - 0.05, 0.2, 0.012, 'switchboard-panel');
  panel.position.set(0, 0.25, PANEL_Z);
  panel.userData.casing = true;
  body.add(panel);
  // the keyshelf
  const shelf = block(W - 0.05, 0.014, 0.18, 'switchboard-oak');
  shelf.position.set(0, SHELF_Y - 0.014, 0.045);
  body.add(shelf);
  const legs = block(W - 0.05, SHELF_Y - 0.014, 0.01, 'switchboard-oak');
  legs.position.set(0, 0, PANEL_Z + 0.01);
  cabinet.add(legs);

  // ---- jacks, numbers, line lamps ---------------------------------------------------------------------
  const lineLampMats: THREE.MeshStandardMaterial[] = [];
  const labels: ReturnType<Stage['label']>[] = [];
  const jackGroups: THREE.Group[] = [];
  for (let k = 0; k < N; k++) {
    const jg = new THREE.Group();
    jg.name = `jack-${board.lines[k].number}`;
    jg.position.set(jackX(k), 0, PANEL_Z + 0.006);
    body.add(jg);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0025, 8, 20), mat('brass'));
    ring.position.set(0, JACK_Y, 0.002);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0075, 16), mat('ink'));
    hole.position.set(0, JACK_Y, 0.0015);
    jg.add(ring, hole);
    const lm = lampMaterial(0xfff1c8);
    lineLampMats.push(lm);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.008, 16), lm);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, LAMP_Y, 0.004);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0018, 6, 16), mat('nickel'));
    bezel.position.set(0, LAMP_Y, 0.006);
    jg.add(lamp, bezel);
    const num = new THREE.Object3D();
    num.position.set(0, JACK_Y + 0.03, 0.01);
    jg.add(num);
    labels.push(stage.label(num, board.lines[k].number, { className: 'sb-number' }));
    stage.tagPart(jg, 'line-signal', () => board.lineState(k));
    jackGroups.push(jg);
  }
  const jackPoint = (k: number) => new THREE.Vector3(jackX(k), JACK_Y, PANEL_Z + 0.008);

  // ---- relays behind the panel (Inside) ------------------------------------------------------------------
  type MiniRelay = { arm: THREE.Object3D; relay: Relay };
  const minis: MiniRelay[] = [];
  const mini = (relay: Relay, at: V3, color: string, label?: string) => {
    const r = new THREE.Group();
    r.position.set(...at);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.026, 12), mat(color));
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.01;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.003, 0.034), mat('iron-dark'));
    const arm = new THREE.Group();
    arm.position.set(0, 0.02, -0.013);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.002, 0.03), mat('iron'));
    bar.position.z = 0.015;
    arm.add(bar);
    r.add(coil, base, arm);
    body.add(r);
    minis.push({ arm, relay });
    stage.tagPart(r, 'relay', () => relay.state());
    if (label) labels.push(stage.label(r, label, { inside: true, offset: [0, 0.035, 0], className: 'sb-tag' }));
    return r;
  };
  for (let k = 0; k < N; k++) {
    mini(board.lines[k].lineRelay, [jackX(k) - 0.013, 0.2, PANEL_Z - 0.03], 'copper-coil', k === 0 ? 'line relay' : undefined);
    mini(board.lines[k].cutOff, [jackX(k) + 0.013, 0.2, PANEL_Z - 0.03], 'brass-dark', k === 0 ? 'cut-off relay' : undefined);
  }

  // ---- cord pairs: plugs, supervisory lamps, keys --------------------------------------------------------------
  interface PlugView {
    pair: number;
    end: CordEndId;
    obj: THREE.Group;
    home: THREE.Vector3;
    cord: THREE.Mesh | null;
    cordKey: string;
    lampMat: THREE.MeshStandardMaterial;
    anim: { from: THREE.Vector3; fromIn: number; t0: number; dur: number } | null;
    dragging: THREE.Vector3 | null;
    /** 0 upright on the shelf, 1 lying in a jack */
    inness: number;
  }
  const plugs: PlugView[] = [];
  const keys: { pair: number; listen: THREE.Group; ring: THREE.Group }[] = [];
  for (let p = 0; p < P; p++) {
    const x = pairX(p);
    const pg = new THREE.Group();
    pg.name = `cord-pair-${p + 1}`;
    body.add(pg);
    for (const end of ['answer', 'call'] as CordEndId[]) {
      const z = end === 'answer' ? ROW_ANSWER_Z : ROW_CALL_Z;
      const holeRing = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.0018, 6, 16), mat('nickel'));
      holeRing.rotation.x = -Math.PI / 2;
      holeRing.position.set(x, SHELF_Y + 0.001, z);
      pg.add(holeRing);
      const plug = new THREE.Group();
      plug.name = `plug-${p + 1}-${end}`;
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.006, PLUG_LEN * 0.62, 12), mat(end === 'answer' ? 'switchboard-cord' : 'switchboard-cord-call'));
      sleeve.position.y = PLUG_LEN * 0.31;
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, PLUG_LEN * 0.3, 12), mat('brass'));
      shell.position.y = PLUG_LEN * 0.77;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 10, 8), mat('brass'));
      tip.position.y = PLUG_LEN * 0.93;
      plug.add(sleeve, shell, tip);
      pg.add(plug);
      const lm = lampMaterial(0xe8f2ff);
      const supLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 14), lm);
      supLamp.position.set(x + (end === 'answer' ? -0.012 : 0.012), SHELF_Y + 0.002, SUP_Z[end]);
      pg.add(supLamp);
      const home = new THREE.Vector3(x, SHELF_Y, z);
      const pv: PlugView = { pair: p, end, obj: plug, home, cord: null, cordKey: '', lampMat: lm, anim: null, dragging: null, inness: 0 };
      plugs.push(pv);
      stage.interact(plug, {
        cursor: 'grab',
        dragPlane: 'vertical',
        onDown: () => {
          pv.dragging = plug.position.clone();
        },
        onDrag: (e) => {
          if (!e.planePoint) return;
          const local = body.worldToLocal(e.planePoint.clone());
          pv.dragging = local;
        },
        onUp: () => {
          const at = pv.dragging;
          pv.dragging = null;
          if (!at) return;
          let best: number | null = null;
          let bestD = 0.045;
          for (let k = 0; k < N; k++) {
            const d = Math.hypot(at.x - jackX(k), at.y - JACK_Y);
            if (d < bestD) {
              best = k;
              bestD = d;
            }
          }
          const onShelf = at.y < SHELF_Y + 0.09 && at.z > PANEL_Z + 0.02;
          const target = best !== null ? best : onShelf || at.y < JACK_Y - 0.06 ? null : board.pairs[p][end].jack;
          const ok = o.onPlug?.(p, end, target);
          if (ok === false) {
            pv.anim = { from: at.clone(), fromIn: pv.inness, t0: sim.now, dur: 300_000 };
          } else pv.anim = { from: at.clone(), fromIn: pv.inness, t0: sim.now, dur: 200_000 };
        },
      });
    }
    // the keys: listening (left), ringing (right)
    const keyLever = (dx: number, color: string) => {
      const k = new THREE.Group();
      k.position.set(x + dx, SHELF_Y, KEY_Z);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.03, 0.006), mat('nickel'));
      lever.position.y = 0.015;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 10, 8), mat(color));
      knob.position.y = 0.032;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.003, 0.014), mat('iron-dark'));
      const pivot = new THREE.Group();
      pivot.add(lever, knob);
      k.add(base, pivot);
      pg.add(k);
      return { k, pivot };
    };
    const lk = keyLever(-0.014, 'bakelite');
    const rk = keyLever(0.014, 'magnet-red');
    lk.k.name = `listening-key-${p + 1}`;
    rk.k.name = `ringing-key-${p + 1}`;
    keys.push({ pair: p, listen: lk.pivot, ring: rk.pivot });
    stage.interact(lk.k, { onClick: () => o.onListen?.(p, !board.pairs[p].listening), cursor: 'pointer' });
    stage.interact(rk.k, { onDown: () => o.onRing?.(p, true), onUp: () => o.onRing?.(p, false), cursor: 'pointer' });
    stage.tagPart(pg, 'cord-pair', () => board.pairState(p));
    // supervisory relays under the shelf (Inside)
    mini(board.pairs[p].answer.supervisory, [x - 0.02, SHELF_Y - 0.05, 0.04], 'copper-coil', p === 0 ? 'supervisory relays' : undefined);
    mini(board.pairs[p].call.supervisory, [x + 0.02, SHELF_Y - 0.05, 0.04], 'copper-coil');
    const pl = new THREE.Object3D();
    pl.position.set(x, SHELF_Y + 0.0, 0.135);
    pg.add(pl);
    labels.push(stage.label(pl, `cord ${p + 1}`, { className: 'sb-cord', offset: [0, -0.012, 0.02] }));
  }
  labels.push(stage.label(body, 'listening key · ringing key', { className: 'sb-hint', offset: [pairX(0), SHELF_Y + 0.06, KEY_Z + 0.02] }));
  stage.tagPart(g, 'switchboard', () => board.state());

  /** Where a plug sits: upright in its hole, or lying in its jack (with the cord coming out behind). */
  const target = (pv: PlugView): { pos: THREE.Vector3; inn: number } => {
    const j = board.pairs[pv.pair][pv.end].jack;
    if (j === null) return { pos: pv.home.clone(), inn: 0 };
    const jp = jackPoint(j);
    return { pos: new THREE.Vector3(jp.x, jp.y, jp.z + PLUG_LEN * 0.95), inn: 1 };
  };
  const setCord = (pv: PlugView) => {
    // a cord from under the shelf, through its hole, to the back of the plug
    const tail = new THREE.Vector3(0, -0.002, 0).applyEuler(pv.obj.rotation).add(pv.obj.position);
    const key = `${tail.x.toFixed(3)},${tail.y.toFixed(3)},${tail.z.toFixed(3)}`;
    if (key === pv.cordKey) return;
    pv.cordKey = key;
    if (pv.inness < 0.02 && pv.home.distanceTo(pv.obj.position) < 0.002) {
      if (pv.cord) pv.cord.visible = false;
      return;
    }
    const h0 = pv.home.clone();
    const pts = [new THREE.Vector3(h0.x, h0.y - 0.03, h0.z), h0.clone(), new THREE.Vector3((h0.x + tail.x) / 2, Math.max(h0.y, tail.y) + 0.02, (h0.z + tail.z) / 2 + 0.03), tail];
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0022, 6, false);
    if (!pv.cord) {
      pv.cord = new THREE.Mesh(geo, mat(pv.end === 'answer' ? 'switchboard-cord' : 'switchboard-cord-call'));
      pv.cord.castShadow = true;
      body.add(pv.cord);
    } else {
      pv.cord.geometry.dispose();
      pv.cord.geometry = geo;
    }
    pv.cord.visible = true;
  };
  const tmpEuler = new THREE.Euler();
  const posePlug = (pv: PlugView) => {
    let pos: THREE.Vector3;
    let inn: number;
    if (pv.dragging) {
      pos = pv.dragging.clone();
      inn = Math.min(1, Math.max(0, (pos.y - (SHELF_Y + 0.05)) / 0.12));
      pos.z = Math.max(pos.z, PANEL_Z + PLUG_LEN * 0.95);
    } else {
      const t = target(pv);
      pos = t.pos;
      inn = t.inn;
      if (pv.anim) {
        const u = Math.min(1, Math.max(0, (sim.now - pv.anim.t0) / pv.anim.dur));
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        pos = pv.anim.from.clone().lerp(t.pos, e);
        pos.y += Math.sin(Math.PI * e) * 0.04;
        inn = pv.anim.fromIn + (t.inn - pv.anim.fromIn) * e;
        if (u >= 1) pv.anim = null;
      }
    }
    pv.inness = inn;
    pv.obj.position.copy(pos);
    // upright on the shelf (tip up); lying in a jack (tip toward the panel, −z)
    tmpEuler.set(-(Math.PI / 2) * inn, 0, 0);
    pv.obj.rotation.copy(tmpEuler);
    setCord(pv);
  };

  // plugs glide when the model moves them
  const offPlug = board.changed.on((e) => {
    if (e.kind !== 'plug') return;
    const pv = plugs.find((x) => x.pair === e.pair && x.end === e.end);
    if (!pv || pv.dragging) return;
    pv.anim = { from: pv.obj.position.clone(), fromIn: pv.inness, t0: sim.now, dur: 350_000 };
  });

  const entries = Array.from({ length: N }, (_, k) => new THREE.Vector3(jackX(k), 0.004, PANEL_Z - 0.06));
  const update = () => {
    for (let k = 0; k < N; k++) {
      const v = board.glow(board.lines[k].lamp);
      lineLampMats[k].emissiveIntensity = 0.05 + 2.4 * v;
      lineLampMats[k].color.setRGB(0.55 + 0.45 * v, 0.5 + 0.44 * v, 0.4 + 0.38 * v);
    }
    for (const pv of plugs) {
      posePlug(pv);
      const lamp = board.pairs[pv.pair][pv.end].lamp;
      const v = board.glow(lamp);
      pv.lampMat.emissiveIntensity = 0.05 + 2.2 * v;
      pv.lampMat.color.setRGB(0.5 + 0.5 * v, 0.52 + 0.48 * v, 0.56 + 0.44 * v);
    }
    for (const k of keys) {
      const pr = board.pairs[k.pair];
      k.listen.rotation.x = pr.listening ? -0.5 : 0;
      k.ring.rotation.x = pr.ringing ? 0.45 : 0;
    }
    for (const m of minis) m.arm.rotation.x = -0.18 * m.relay.armature.at();
  };
  update();
  return {
    partId: 'switchboard',
    object: g,
    lineEntry: (k) => body.localToWorld(entries[k].clone()),
    jackFront: (k) => body.localToWorld(jackPoint(k).add(new THREE.Vector3(0, 0, 0.06))),
    update,
    step: () => undefined,
    setInside: () => undefined,
    state: () => board.state(),
    dispose() {
      offPlug();
      for (const l of labels) l.dispose();
      for (const m of lineLampMats) m.dispose();
      for (const pv of plugs) pv.lampMat.dispose();
    },
  };
}

/** The flow colours a station can use for the board's two kinds of current. */
export const BOARD_FLOW = { talking: FLOW.current, ringing: FLOW.signal } as const;
