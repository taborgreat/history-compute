/**
 * H1's bench: Baran's distributed network as a planning map on the table.
 *
 *   you (A's multiplexing station) ─ Node A … eight huts with microwave towers, fourteen beams … Node H ─ your friend
 *
 * Every block on a link is drawn where its bits really are: from its last bit
 * (the tail, still leaving the sender while it is being sent) to its first
 * bit (the head, travelling at the speed of light). At 1.5 Mbit/s a 1024-bit
 * block is about 127 miles long in flight, so it fills most of a link.
 * Beside each node: blocks waiting for a free link (solid) and carbon copies
 * held until the next node confirms (outlines). Click a beam to cut it.
 * Inside: every node's handover table for H, link by link.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import { h } from '../../ui/dom';
import type { HopRecord } from '../../systems/net';
import { NODES, nodeDef } from './mesh';
import { blockColor, DEST, SOURCE, type BlockPayload, type H1Model } from './model';
import './h1.css';

defineMaterial('h1-concrete', { color: 0xbdb6a8, metalness: 0, roughness: 0.92 });
defineMaterial('h1-roof', { color: 0x6c6a66, metalness: 0.1, roughness: 0.7 });
defineMaterial('h1-tower', { color: 0xa3a8ae, metalness: 0.65, roughness: 0.4 });
defineMaterial('h1-dish', { color: 0xeeece6, metalness: 0.15, roughness: 0.45 });
defineMaterial('h1-board-edge', { color: 0x3b3328, metalness: 0, roughness: 0.8 });
defineMaterial('h1-desk', { color: 0x7a5a3a, metalness: 0, roughness: 0.7 });
defineMaterial('h1-tty', { color: 0xd8cfb4, metalness: 0.05, roughness: 0.5 });

const BOARD_Y = 0.012;
const TOWER_H = 0.12;
const TOP_Y = BOARD_Y + TOWER_H + 0.004;
const BAR_W = 0.013;
const STATION: Record<string, [number, number]> = { A: [-1.02, 0.34], H: [1.0, 0.33] };

export function buildPacketView(ctx: ViewContext, model: H1Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const root = new THREE.Group();
  root.name = 'h1';
  stage.root.add(root);
  const disposers: (() => void)[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- the map board ------------------------------------------------------------------------------------
  const BW = 2.44;
  const BD = 1.22;
  const base = new THREE.Mesh(new THREE.BoxGeometry(BW + 0.04, BOARD_Y, BD + 0.04), mat('h1-board-edge'));
  base.position.set(0, BOARD_Y / 2, 0.0);
  base.receiveShadow = true;
  root.add(base);
  const board = stage.surface({ width: BW, height: BD, pxPerMetre: 700, name: 'map' });
  board.mesh.rotation.x = -Math.PI / 2;
  board.mesh.position.set(0, BOARD_Y + 0.0006, 0);
  root.add(board.mesh);
  drawBoard(board.ctx, board.canvas, BW, BD, model);
  board.update();

  // ---- nodes: a hut and a microwave tower each ------------------------------------------------------------------
  interface NodeObj {
    group: THREE.Group;
    top: THREE.Vector3;
    waiting: THREE.Mesh[];
    copies: THREE.Mesh[];
    tableTag: { el: HTMLElement; set(t: string): void; dispose(): void };
  }
  const nodeObjs = new Map<string, NodeObj>();
  const cubeGeo = new THREE.BoxGeometry(0.016, 0.012, 0.012);
  for (const n of NODES) {
    const g = new THREE.Group();
    g.name = `node-${n.id}`;
    g.position.set(n.x, BOARD_Y, n.z);
    const hut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.036, 0.05), mat('h1-concrete'));
    hut.position.set(0, 0.018, 0.035);
    hut.castShadow = hut.receiveShadow = true;
    hut.userData.casing = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.005, 0.056), mat('h1-roof'));
    roof.position.set(0, 0.0385, 0.035);
    roof.userData.casing = true;
    g.add(hut, roof);
    // inside the hut (Inside lens): the switching computer's cabinet and its core store
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.03, 0.016), mat('enamel-grey'));
    cab.position.set(-0.012, 0.016, 0.035);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.02, 0.012), new THREE.MeshStandardMaterial({ color: 0x2a2f38, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0.25 }));
    core.position.set(0.014, 0.012, 0.035);
    g.add(cab, core);
    // the tower: a tapering lattice mast with a ring of dishes, one toward each neighbour
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.012, TOWER_H, 4, 1, true), mat('h1-tower'));
    mast.position.set(0, TOWER_H / 2, -0.012);
    mast.rotation.y = Math.PI / 4;
    mast.castShadow = true;
    g.add(mast);
    for (let k = 1; k <= 3; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012 - k * 0.002, 0.0012, 4, 4), mat('h1-tower'));
      ring.rotation.x = Math.PI / 2;
      ring.rotation.z = Math.PI / 4;
      ring.position.set(0, (TOWER_H * k) / 4, -0.012);
      g.add(ring);
    }
    const top = v3(n.x, TOP_Y, n.z - 0.012);
    for (const l of model.links) {
      if (l.a !== n.id && l.b !== n.id) continue;
      const other = nodeDef(l.a === n.id ? l.b : l.a);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.003, 14), mat('h1-dish'));
      const dir = v3(other.x - n.x, 0, other.z - n.z).normalize();
      dish.position.set(dir.x * 0.008, TOWER_H - 0.004, -0.012 + dir.z * 0.008);
      dish.quaternion.setFromUnitVectors(v3(0, 1, 0), dir);
      g.add(dish);
    }
    root.add(g);
    const label = stage.label(g, `Node ${n.id}`, { offset: [0, TOWER_H + 0.035, -0.012], className: 'h1-tag' });
    disposers.push(() => label.dispose());
    const tableTag = stage.label(g, '', { offset: [0.075, 0.07, 0.03], inside: true, className: 'h1-table-tag' });
    disposers.push(() => tableTag.dispose());
    stage.tagPart(g, 'switching-node', () => nodeState(n.id), {
      name: 'Switching node (Baran, 1964)',
      rule: 'Stores each block whole, confirms it to the node it came from, learns from its handover number which way its sender lies, adds one to the number and passes it on at once: on the link its table says is shortest to the destination, or, if that one is busy, on the next best that is free. Keeps a carbon copy until the next node confirms.',
    });
    nodeObjs.set(n.id, { group: g, top, waiting: [], copies: [], tableTag });
  }
  const nodeState = (id: string): Record<string, unknown> => {
    const n = model.nodes.get(id)!;
    const row: string[] = [];
    for (const p of n.ports) row.push(`${p.peer?.address}:${p.up ? fmtNum(n.table.get(DEST, p)) : '✂'}`);
    return {
      node: id,
      links: n.ports.length,
      'blocks waiting for a free link': n.store.length,
      'carbon copies held': n.hop.held,
      'copies sent again': n.resent,
      [`handover table for ${DEST}`]: row.join('  '),
    };
  };

  // ---- the multiplexing stations at A and H, and the people ---------------------------------------------------------
  const stationGroup = (id: string) => {
    const [x, z] = STATION[id];
    const g = new THREE.Group();
    g.name = `station-${id}`;
    g.position.set(x, BOARD_Y, z);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.006, 0.07), mat('h1-desk'));
    desk.position.y = 0.032;
    const legGeo = new THREE.BoxGeometry(0.005, 0.032, 0.005);
    for (const [lx, lz] of [
      [-0.06, -0.03],
      [0.06, -0.03],
      [-0.06, 0.03],
      [0.06, 0.03],
    ]) {
      const leg = new THREE.Mesh(legGeo, mat('h1-desk'));
      leg.position.set(lx, 0.016, lz);
      g.add(leg);
    }
    const tty = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.04), mat('h1-tty'));
    tty.position.set(0, 0.046, -0.008);
    const platen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.044, 10), mat('enamel-black'));
    platen.rotation.z = Math.PI / 2;
    platen.position.set(0, 0.058, -0.018);
    g.add(desk, tty, platen);
    root.add(g);
    // the local line from the station to its node
    const nd = nodeDef(id);
    const pts = [v3(x, BOARD_Y + 0.002, z - 0.03), v3(nd.x, BOARD_Y + 0.002, nd.z + 0.06)];
    const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 4, 0.0018, 5), mat('rubber'));
    root.add(line);
    stage.tagPart(g, 'multiplexing-station', () => (id === SOURCE ? { cuts: 'the message into numbered blocks', 'blocks made': model.blocks.size } : { 'next number wanted': model.reassembly.next, 'held for a gap': [...model.reassembly.held.keys()].sort((a, b) => a - b).join(' ') || 'none', delivered: model.delivered }), {
      name: 'Multiplexing station',
      rule: id === SOURCE ? 'Cuts what its users send into standard message blocks, each with the address it is going to, the address it is from, a handover number of zero and its own number in the sequence, and hands them to its switching node.' : 'Takes the blocks addressed to it as they come, in any order and sometimes twice, holds the early ones, and hands the text on in order of the blocks’ numbers. A repeat of a number already handed on is thrown away.',
    });
    return g;
  };
  stationGroup(SOURCE);
  stationGroup(DEST);
  // your friend's paper: the text as it is handed on, in order
  const paper = stage.surface({ width: 0.046, height: 0.05, pxPerMetre: 5000, name: 'friend-paper' });
  paper.mesh.position.set(STATION.H[0], BOARD_Y + 0.08, STATION.H[1] - 0.026);
  paper.mesh.rotation.x = -0.15;
  root.add(paper.mesh);
  let paperText = '\u0000';
  const drawPaper = (text: string) => {
    if (text === paperText) return;
    paperText = text;
    const g = paper.ctx;
    const { width: W, height: H } = paper.canvas;
    g.fillStyle = '#f3eedf';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d1b18';
    g.font = `bold ${Math.round(W / 11)}px "Courier New", monospace`;
    const per = 10;
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += per) lines.push(text.slice(i, i + per));
    lines.slice(-6).forEach((l, i) => g.fillText(l, W * 0.06, H * 0.18 + i * (W / 8.5)));
    paper.update();
  };
  drawPaper('');

  const you = people.figure({ name: 'you', role: 'seated', position: [STATION.A[0] - 0.005, BOARD_Y, STATION.A[1] + 0.07], scale: 0.42 });
  you.setSeated(true);
  you.object.rotation.y = Math.PI;
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [STATION.H[0] + 0.005, BOARD_Y, STATION.H[1] + 0.07], scale: 0.42 });
  friend.setSeated(true);
  friend.object.rotation.y = Math.PI;
  const doing = new Map<object, string>();
  const act = (f: typeof you, what: 'idle' | 'read' | 'hand-over') => {
    if (doing.get(f) === what) return;
    doing.set(f, what);
    f.do(what);
  };

  // ---- links: beams from tower to tower; click one to cut it ---------------------------------------------------------
  interface LinkObj {
    group: THREE.Group;
    beam: THREE.Mesh;
    beamMat: THREE.MeshStandardMaterial;
    halves: THREE.Mesh[];
    a: THREE.Vector3;
    b: THREE.Vector3;
    cutTag: { el: HTMLElement; set(t: string): void; dispose(): void };
    lenTag: { el: HTMLElement; set(t: string): void; dispose(): void };
  }
  let hovered: number | null = null;
  const linkObjs: LinkObj[] = model.links.map((l) => {
    const g = new THREE.Group();
    g.name = `link-${l.a}-${l.b}`;
    const a = nodeObjs.get(l.a)!.top.clone();
    const b = nodeObjs.get(l.b)!.top.clone();
    const len = a.distanceTo(b);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), b.clone().sub(a).normalize());
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x7fb2dc, emissive: new THREE.Color(0x3d7bb0), emissiveIntensity: 0.5, transparent: true, opacity: 0.8, roughness: 0.4 });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, len, 8), beamMat);
    beam.position.copy(mid);
    beam.quaternion.copy(q);
    g.add(beam);
    // a cut beam: two halves with a gap between, red
    const cutMat = new THREE.MeshStandardMaterial({ color: 0xff5a5a, emissive: new THREE.Color(0x8a1f1f), emissiveIntensity: 0.6, roughness: 0.5 });
    const halves = [0, 1].map((k) => {
      const half = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, len * 0.42, 6), cutMat);
      half.position.copy(a.clone().lerp(b, k === 0 ? 0.21 : 0.79));
      half.quaternion.copy(q);
      half.visible = false;
      g.add(half);
      return half;
    });
    // something fat and invisible to click
    const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len * 0.86, 6), new THREE.MeshBasicMaterial({ visible: false }));
    pick.position.copy(mid);
    pick.quaternion.copy(q);
    g.add(pick);
    root.add(g);
    stage.interact(pick, {
      cursor: 'pointer',
      onClick: () => {
        if (stage.mode !== 'use') return;
        const wasUp = l.link.up;
        model.toggle(l.index);
        audio.play(wasUp ? 'thunk' : 'click', { volume: 0.4 });
        hud.toast(wasUp ? `Cut ${l.a}–${l.b}: anything on it is lost; the nodes at each end send their carbon copies another way.` : `Mended ${l.a}–${l.b}.`, 3200);
      },
      onHover: (over) => (hovered = over ? l.index : hovered === l.index ? null : hovered),
    });
    stage.tagPart(g, 'microwave-link', () => ({ link: `${l.a}–${l.b}`, miles: Math.round(l.miles), 'one way': formatDuration(l.link.delay), state: l.link.up ? 'working' : 'cut', 'blocks on it now': l.link.flights.filter((f) => f.record.packet.kind === 'block').length, 'sent / lost': `${l.link.counts.sent} / ${l.link.counts.lost}` }), {
      name: 'Microwave link, 1.5 Mbit/s',
      rule: 'A duplex radio link between two towers in sight of each other. Each end sends one block at a time, bit after bit: 1024 bits take 683 µs at 1.5 Mbit/s, and the signal crosses at the speed of light, about 5.4 µs a mile. Cut it, and what is on it is lost.',
    });
    const cutTag = stage.label(g, '✂ cut', { offset: [mid.x, mid.y + 0.02, mid.z], className: 'h1-cut-tag' });
    cutTag.el.style.visibility = 'hidden';
    const lenTag = stage.label(g, `${Math.round(l.miles)} mi`, { offset: [mid.x, mid.y - 0.025, mid.z], inside: true, className: 'h1-tag' });
    disposers.push(() => (cutTag.dispose(), lenTag.dispose()));
    return { group: g, beam, beamMat, halves, a, b, cutTag, lenTag };
  });

  // ---- pools: blocks on the beams, confirmations, blocks waiting, carbon copies -------------------------------------------
  const barGeo = new THREE.BoxGeometry(1, 1, 1);
  const bars: THREE.Mesh[] = [];
  const barMat = (color: string) => new THREE.MeshStandardMaterial({ color: new THREE.Color(color), emissive: new THREE.Color(color), emissiveIntensity: 0.45, roughness: 0.4 });
  const getBar = (i: number) => {
    while (bars.length <= i) {
      const m = new THREE.Mesh(barGeo, barMat('#ffffff'));
      m.castShadow = true;
      m.frustumCulled = false;
      root.add(m);
      bars.push(m);
    }
    return bars[i];
  };
  const dotGeo = new THREE.SphereGeometry(0.004, 8, 6);
  const dotMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.8 });
  const dots: THREE.Mesh[] = [];
  const getDot = (i: number) => {
    while (dots.length <= i) {
      const m = new THREE.Mesh(dotGeo, dotMat);
      m.frustumCulled = false;
      root.add(m);
      dots.push(m);
    }
    return dots[i];
  };
  const tags: THREE.Sprite[] = [];
  const tagTex = new Map<number, THREE.CanvasTexture>();
  const numberTexture = (n: number) => {
    let t = tagTex.get(n);
    if (!t) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 32;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(20,18,15,0.78)';
      g.beginPath();
      g.roundRect(2, 2, 60, 28, 6);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 20px ui-monospace, Consolas, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`#${n}`, 32, 17);
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      tagTex.set(n, t);
    }
    return t;
  };
  const getTag = (i: number) => {
    while (tags.length <= i) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
      s.scale.set(0.034, 0.017, 1);
      s.renderOrder = 10;
      s.frustumCulled = false;
      root.add(s);
      tags.push(s);
    }
    return tags[i];
  };
  const cubeMats = new Map<number, THREE.MeshStandardMaterial>();
  const cubeMat = (seq: number) => {
    let m = cubeMats.get(seq);
    if (!m) cubeMats.set(seq, (m = barMat(blockColor(seq))));
    return m;
  };
  const copyMats = new Map<number, THREE.MeshBasicMaterial>();
  const copyMat = (seq: number) => {
    let m = copyMats.get(seq);
    if (!m) copyMats.set(seq, (m = new THREE.MeshBasicMaterial({ color: new THREE.Color(blockColor(seq)), wireframe: true })));
    return m;
  };
  const sideCubes = new Map<string, { waiting: THREE.Mesh[]; copies: THREE.Mesh[] }>();
  for (const n of NODES) sideCubes.set(n.id, { waiting: [], copies: [] });
  const placeCubes = (id: string, kind: 'waiting' | 'copies', seqs: number[]) => {
    const list = sideCubes.get(id)![kind];
    const n = nodeDef(id);
    while (list.length < seqs.length) {
      const m = new THREE.Mesh(cubeGeo, kind === 'waiting' ? cubeMat(0) : copyMat(0));
      root.add(m);
      list.push(m);
    }
    list.forEach((m, i) => {
      const on = i < seqs.length;
      m.visible = on;
      if (!on) return;
      m.material = kind === 'waiting' ? cubeMat(seqs[i]) : copyMat(seqs[i]);
      // a stack beside the hut: waiting blocks on its left, carbon copies on its right
      const col = Math.floor(i / 6);
      const row = i % 6;
      const side = kind === 'waiting' ? -1 : 1;
      m.position.set(n.x + side * (0.056 + col * 0.02), BOARD_Y + 0.007 + row * 0.013, n.z + 0.05);
    });
  };

  // a block lost on a cut link falls off the beam
  interface Falling {
    mesh: THREE.Mesh;
    from: THREE.Vector3;
    t0: number;
    span: number;
  }
  const falling: Falling[] = [];
  const offLost = model.net.hopLost.on((r: HopRecord) => {
    if (r.packet.kind !== 'block' || r.lost !== 'cut') return;
    const l = model.links.find((x) => x.link.name === r.medium);
    if (!l) return;
    const lo = linkObjs[l.index];
    const fromA = r.from === l.a;
    const pos = l.link.position(r, r.tLost ?? sim.now);
    const f = (pos.head + pos.tail) / 2;
    const p = fromA ? lo.a.clone().lerp(lo.b, f) : lo.b.clone().lerp(lo.a, f);
    const m = new THREE.Mesh(cubeGeo, cubeMat((r.packet.payload as BlockPayload).seq).clone());
    (m.material as THREE.MeshStandardMaterial).transparent = true;
    m.position.copy(p);
    root.add(m);
    falling.push({ mesh: m, from: p, t0: sim.now, span: Math.max(l.link.delay * 2.5, 600) });
  });
  disposers.push(offLost);

  // ---- cameras ------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 1.72, 1.02], target: [0, -0.05, 0.1] });
  stage.addView('Node A and you', { position: [-0.78, 0.36, 0.78], target: [-0.98, 0.06, 0.12] });
  stage.addView('The middle of the mesh', { position: [-0.05, 0.5, 0.7], target: [-0.05, 0.06, -0.02] });
  stage.addView('Node H and your friend', { position: [0.8, 0.36, 0.8], target: [0.98, 0.06, 0.12] });
  stage.addView('Down the mesh from A', { position: [-1.45, 0.32, 0.05], target: [0.4, 0.05, 0.0] });
  stage.setView('Overview', false);

  // ---- HUD ------------------------------------------------------------------------------------------------------------
  const send = hud.panel({ title: 'At A: your message', corner: 'tl', className: 'h1-panel' });
  const setSent = hud.readout(send, 'Blocks', '—');
  const setNet = hud.readout(send, 'In the network', '0');
  const setCuts = hud.readout(send, 'Links cut', 'none');
  const sendBtn = hud.button(send, 'Send it from A', () => model.send(), { primary: true, title: 'The multiplexing station cuts what is left of the message into numbered blocks and hands them to node A (space bar)' });
  hud.button(send, 'Mend all links', () => model.mendAll(), { title: 'Put every cut link back' });
  send.append(h('div', { class: 'h1-hint' }, 'Click a beam to cut it (or mend it). Watch at 1/2000×: the whole message crosses in a few milliseconds.'));
  const atH = hud.panel({ title: 'At H: back in order by number', corner: 'tr', className: 'h1-panel' });
  const shelf = h('div', { class: 'h1-shelf' });
  const text = h('div', { class: 'h1-text' });
  const setH = hud.readout(atH, 'Next wanted', '#0');
  atH.append(shelf, text);
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.append(
    h(
      'div',
      { class: 'h1-hint' },
      'A bar on a beam is a block where its bits are: tail at the sender, head racing ahead at the speed of light. White dots are confirmations. Beside each node: solid cubes wait for a free link; outlines are carbon copies kept until the next node confirms. The tags are each node’s handover numbers for H, link by link: the lowest is its first choice.',
    ),
  );
  stage.keys.on(' ', { down: (e) => !e.repeat && model.send() });
  const onMode = (m: string) => (legend.style.display = m === 'inside' ? '' : 'none');
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- every frame ------------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  let shelfSig = '';
  const tmpQ = new THREE.Quaternion();
  const xAxis = v3(1, 0, 0);
  return {
    frame() {
      const t = sim.now;
      // links: cut or working, hovered
      model.links.forEach((l, i) => {
        const lo = linkObjs[i];
        const up = l.link.up;
        lo.beam.visible = up;
        lo.halves.forEach((hh) => (hh.visible = !up));
        lo.cutTag.el.style.visibility = up ? 'hidden' : 'visible';
        lo.beamMat.emissiveIntensity = hovered === i ? 1.3 : 0.5;
        lo.beamMat.opacity = hovered === i ? 1 : 0.8;
      });
      // blocks and confirmations where their bits are
      let nb = 0;
      let nd = 0;
      let nt = 0;
      for (const l of model.links) {
        const lo = linkObjs[l.index];
        for (const f of l.link.flights) {
          const r = f.record;
          const fromA = r.from === l.a;
          const p0 = fromA ? lo.a : lo.b;
          const p1 = fromA ? lo.b : lo.a;
          const pos = l.link.position(r, t);
          if (pos.head <= pos.tail) continue;
          if (r.packet.kind === 'block') {
            const seq = (r.packet.payload as BlockPayload).seq;
            const tail = p0.clone().lerp(p1, pos.tail);
            const head = p0.clone().lerp(p1, pos.head);
            const bar = getBar(nb++);
            bar.visible = true;
            const mid = tail.clone().add(head).multiplyScalar(0.5);
            bar.position.copy(mid);
            const dir = head.clone().sub(tail);
            const len = Math.max(0.004, dir.length());
            tmpQ.setFromUnitVectors(xAxis, dir.normalize());
            bar.quaternion.copy(tmpQ);
            bar.scale.set(len, BAR_W, BAR_W);
            const col = blockColor(seq);
            const m = bar.material as THREE.MeshStandardMaterial;
            if (m.userData.col !== col) {
              m.color.set(col);
              m.emissive.set(col);
              m.userData.col = col;
            }
            const tip = getDot(nd++);
            tip.visible = true;
            tip.position.copy(head);
            tip.scale.setScalar(1.9);
            const tag = getTag(nt++);
            tag.visible = true;
            tag.material.map = numberTexture(seq);
            tag.position.copy(head).add(v3(0, 0.018, 0));
          } else {
            const dot = getDot(nd++);
            dot.visible = true;
            dot.scale.setScalar(1);
            dot.position.copy(p0.clone().lerp(p1, pos.head));
          }
        }
      }
      for (let i = nb; i < bars.length; i++) bars[i].visible = false;
      for (let i = nd; i < dots.length; i++) dots[i].visible = false;
      for (let i = nt; i < tags.length; i++) tags[i].visible = false;
      // beside each node: blocks waiting, carbon copies held
      for (const [id, n] of model.nodes) {
        placeCubes(id, 'waiting', n.store.map((s) => s.block.payload.seq));
        placeCubes(id, 'copies', [...n.hop.copies.values()].map((c) => (c.packet.payload as BlockPayload).seq));
      }
      // blocks falling off cut links
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        const u = (t - f.t0) / f.span;
        if (u >= 1 || u < 0) {
          root.remove(f.mesh);
          f.mesh.geometry !== cubeGeo && f.mesh.geometry.dispose();
          (f.mesh.material as THREE.Material).dispose();
          falling.splice(i, 1);
          continue;
        }
        f.mesh.position.set(f.from.x, f.from.y - u * u * (f.from.y - BOARD_Y - 0.006), f.from.z);
        f.mesh.rotation.z = u * 2.5;
        (f.mesh.material as THREE.MeshStandardMaterial).opacity = 1 - u * 0.6;
      }
      // people
      const s = model.stats();
      act(you, s.inNetwork > 0 && s.delivered === 0 ? 'hand-over' : 'idle');
      act(friend, model.delivered.length ? 'read' : 'idle');
      drawPaper(model.delivered);

      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        setSent(s.blocks ? `${s.blocks} made · ${s.delivered} delivered in order` : '—');
        setNet(`${s.inNetwork}${s.resent ? ` · ${s.resent} carbon cop${s.resent === 1 ? 'y' : 'ies'} sent again` : ''}`);
        const cut = model.links.filter((l) => !l.link.up).map((l) => `${l.a}–${l.b}`);
        setCuts(cut.length ? cut.join(', ') : 'none');
        sendBtn.disabled = ctx.courier.allSent;
        sendBtn.textContent = ctx.courier.allSent ? 'All sent' : model.blocks.size ? 'Send the rest' : 'Send it from A';
        setH(`#${model.reassembly.next}${model.reassembly.held.size ? ` · holding ${[...model.reassembly.held.keys()].sort((a, b) => a - b).map((x) => '#' + x).join(' ')}` : ''}`);
        const sig = `${model.blocks.size}|${model.reassembly.next}|${[...model.reassembly.held.keys()].join(',')}`;
        if (sig !== shelfSig) {
          shelfSig = sig;
          shelf.replaceChildren(
            ...[...model.blocks.keys()].map((seq) => {
              const held = model.reassembly.held.has(seq);
              const done = seq < model.reassembly.next;
              return h('span', { class: 'h1-slot' + (held ? ' held' : done ? ' done' : ''), style: held || done ? `background:${blockColor(seq)}` : '', title: held ? 'arrived early: held until the gap before it fills' : done ? 'handed on, in order' : 'not here yet' }, `#${seq}`);
            }),
          );
          text.textContent = model.delivered || '…';
        }
        // Inside: each node's table for H
        if (stage.mode === 'inside') {
          for (const [id, o] of nodeObjs) {
            if (id === DEST) {
              o.tableTag.set('the destination');
              continue;
            }
            const n = model.nodes.get(id)!;
            const ranked = n.ports.map((p) => ({ to: p.peer!.address, est: p.up ? n.table.get(DEST, p) : Infinity, busy: p.busy }));
            const best = Math.min(...ranked.map((r) => r.est));
            o.tableTag.set(`to ${DEST} via\n` + ranked.map((r) => `${r.to} ${Number.isFinite(r.est) ? fmtNum(r.est) : '✂'}${r.est === best ? ' ◀' : ''}${r.busy ? ' busy' : ''}`).join('\n'));
          }
        }
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const t of tagTex.values()) t.dispose();
      for (const m of cubeMats.values()) m.dispose();
      for (const m of copyMats.values()) m.dispose();
      dotMat.dispose();
    },
  };
}

function fmtNum(x: number): string {
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

/** The planning map: a pale grid, a scale bar, the title, the stations' names. */
function drawBoard(g: CanvasRenderingContext2D, c: HTMLCanvasElement, w: number, d: number, model: H1Model): void {
  const W = c.width;
  const H = c.height;
  const px = (x: number) => ((x + w / 2) / w) * W;
  const pz = (z: number) => ((z + d / 2) / d) * H;
  g.fillStyle = '#e8e1cd';
  g.fillRect(0, 0, W, H);
  // a faint grid every 25 miles
  g.strokeStyle = 'rgba(80, 100, 120, 0.14)';
  g.lineWidth = 1;
  const step = (25 / 150) * (W / w);
  for (let x = 0; x < W; x += step) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y < H; y += step) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  // the links' ground paths, faint
  g.strokeStyle = 'rgba(60, 70, 90, 0.35)';
  g.setLineDash([10, 8]);
  g.lineWidth = 2;
  for (const l of model.links) {
    const a = nodeDef(l.a);
    const b = nodeDef(l.b);
    g.beginPath();
    g.moveTo(px(a.x), pz(a.z));
    g.lineTo(px(b.x), pz(b.z));
    g.stroke();
  }
  g.setLineDash([]);
  // title
  g.fillStyle = '#3b3328';
  g.font = `600 ${Math.round(H / 48)}px Georgia, "Times New Roman", serif`;
  g.fillText('A distributed network: eight switching nodes, fourteen microwave links', W * 0.3, H * 0.93);
  g.font = `italic ${Math.round(H / 66)}px Georgia, "Times New Roman", serif`;
  g.fillText('after P. Baran, On Distributed Communications, RAND, 1964', W * 0.3, H * 0.962);
  // scale bar: 50 miles
  const bar = (50 / 150) * (W / w);
  const x0 = W * 0.82;
  const y0 = H * 0.08;
  g.fillStyle = '#3b3328';
  g.fillRect(x0, y0, bar, 6);
  g.fillStyle = '#e8e1cd';
  g.fillRect(x0 + bar / 2, y0 + 1, bar / 2 - 1, 4);
  g.fillStyle = '#3b3328';
  g.font = `${Math.round(H / 64)}px Georgia, serif`;
  g.fillText('0', x0 - 4, y0 - 6);
  g.fillText('50 miles', x0 + bar - 30, y0 - 6);
  // a compass rose
  const cx = W * 0.94;
  const cy = H * 0.16;
  g.strokeStyle = '#3b3328';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(cx, cy + 30);
  g.lineTo(cx, cy - 30);
  g.stroke();
  g.beginPath();
  g.moveTo(cx - 8, cy - 18);
  g.lineTo(cx, cy - 32);
  g.lineTo(cx + 8, cy - 18);
  g.fill();
  g.fillText('N', cx - 7, cy - 38);
}
