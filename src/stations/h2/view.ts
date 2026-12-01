/**
 * H2's bench: the Model 33 at UCLA, life-size, and beside it a map of the
 * western United States with the ARPANET of December 1969 standing on it.
 *
 *   Model 33 ─ cable ─▶ UCLA: SDS Sigma 7 ─ IMP 1 ══ 50 kbit/s ══ IMP 2 ─ SDS 940: SRI ══ IMP 4 ─ PDP-10: Utah
 *                                                ╚═══ IMP 3 ─ IBM 360/75: UCSB ═══╝
 *
 * Packets move along the leased lines where their bits are (a packet of one
 * character, 144 bits, takes 2.9 ms to send at 50 kbit/s, nearly as long as
 * it takes to cross from UCLA to SRI). Click a line to cut it. Kline and
 * Duvall talk on the telephone as the characters cross.
 * Inside: each IMP's routing table, and the copies it holds until the next
 * IMP acknowledges them.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { defineMaterial, mat } from '../../parts/materials';
import { bindModel33Keys, buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import type { ImpMessage, ImpPacket } from '../../systems/net';
import type { H2Model } from './model';
import { mapXZ, site, SITES, type SiteId } from './sites';
import './h2.css';

defineMaterial('h2-imp', { color: 0x7d858c, metalness: 0.35, roughness: 0.5 });
defineMaterial('h2-imp-panel', { color: 0x2c3035, metalness: 0.3, roughness: 0.5 });
defineMaterial('h2-host-blue', { color: 0x5a7ea6, metalness: 0.2, roughness: 0.5 });
defineMaterial('h2-host-grey', { color: 0xbfc3c4, metalness: 0.15, roughness: 0.55 });
defineMaterial('h2-host-cream', { color: 0xd9cfb4, metalness: 0.05, roughness: 0.6 });
defineMaterial('h2-host-orange', { color: 0xc8823c, metalness: 0.15, roughness: 0.5 });
defineMaterial('h2-board-edge', { color: 0x3b3328, metalness: 0, roughness: 0.8 });

const BOARD = { x0: -0.43, x1: 1.26, z0: -0.68, z1: 0.66 };
const BOARD_Y = 0.012;
const M33: [number, number, number] = [-0.84, 0, 0.2];

/** Where each site's IMP and host stand on the map (beside the city, so neighbours don't crowd). */
const PLACE: Record<SiteId, { imp: [number, number]; host: [number, number] }> = {
  UCLA: { imp: [0.3, 0.45], host: [0.42, 0.47] },
  UCSB: { imp: [0.11, 0.33], host: [0.1, 0.22] },
  SRI: { imp: [-0.12, -0.03], host: [-0.03, -0.1] },
  UTAH: { imp: [0.97, -0.47], host: [1.09, -0.5] },
};
/** Where each site's name tag floats: out over the sea or inland, clear of its neighbours. */
const TAG_AT: Record<SiteId, [number, number, number]> = {
  UCLA: [0.5, 0.17, 0.58],
  UCSB: [-0.1, 0.15, 0.36],
  SRI: [-0.31, 0.16, -0.07],
  UTAH: [1.04, 0.22, -0.64],
};
const HOST_LOOK: Record<SiteId, string> = { UCLA: 'h2-host-blue', SRI: 'h2-host-grey', UCSB: 'h2-host-blue', UTAH: 'h2-host-orange' };

export function buildArpanetView(ctx: ViewContext, model: H2Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const root = new THREE.Group();
  root.name = 'h2';
  stage.root.add(root);
  const disposers: (() => void)[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- the map --------------------------------------------------------------------------------------------------------------
  const bw = BOARD.x1 - BOARD.x0;
  const bd = BOARD.z1 - BOARD.z0;
  const base = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.03, BOARD_Y, bd + 0.03), mat('h2-board-edge'));
  base.position.set((BOARD.x0 + BOARD.x1) / 2, BOARD_Y / 2, (BOARD.z0 + BOARD.z1) / 2);
  base.receiveShadow = true;
  root.add(base);
  const map = stage.surface({ width: bw, height: bd, pxPerMetre: 900, name: 'map' });
  map.mesh.rotation.x = -Math.PI / 2;
  map.mesh.position.set((BOARD.x0 + BOARD.x1) / 2, BOARD_Y + 0.0006, (BOARD.z0 + BOARD.z1) / 2);
  root.add(map.mesh);
  drawMap(map.ctx, map.canvas);
  map.update();

  // ---- the sites: an IMP and a host each -------------------------------------------------------------------------------------
  interface SiteObj {
    group: THREE.Group;
    impTop: THREE.Vector3;
    hostTop: THREE.Vector3;
    impLamp: THREE.MeshStandardMaterial;
    hostLamp: THREE.MeshStandardMaterial;
    tableTag: { el: HTMLElement; set(t: string): void; dispose(): void };
    stateTag: { el: HTMLElement; set(t: string): void; dispose(): void };
  }
  const siteObjs = new Map<SiteId, SiteObj>();
  for (const s of SITES) {
    const g = new THREE.Group();
    g.name = `site-${s.id}`;
    const p = PLACE[s.id];
    // the IMP: a Honeywell DDP-516 in its grey cabinet, about 1:12
    const imp = new THREE.Group();
    imp.name = `imp-${s.id}`;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.05), mat('h2-imp'));
    cab.position.y = 0.065;
    cab.castShadow = true;
    cab.userData.casing = true;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.03, 0.002), mat('h2-imp-panel'));
    panel.position.set(0, 0.1, 0.026);
    const impLamp = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: new THREE.Color(0x000000), emissiveIntensity: 1 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.002), impLamp);
    lamp.position.set(0, 0.093, 0.028);
    // inside: the core memory and the modem interfaces
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: 0x2a2f38, emissive: 0x2a6f9f, emissiveIntensity: 0.3 }));
    core.position.set(0, 0.045, 0);
    imp.add(cab, panel, lamp, core);
    imp.position.set(p.imp[0], BOARD_Y, p.imp[1]);
    g.add(imp);
    // the host, a row of cabinets
    const host = new THREE.Group();
    host.name = `host-${s.id}`;
    const look = HOST_LOOK[s.id];
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, 0.045), mat(k === 1 ? 'h2-host-cream' : look));
      c.position.set((k - 1) * 0.037, 0.055, 0);
      c.castShadow = true;
      host.add(c);
    }
    const hostLamp = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: new THREE.Color(0x000000), emissiveIntensity: 1 });
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.002), hostLamp);
    hl.position.set(0, 0.09, 0.0235);
    host.add(hl);
    host.position.set(p.host[0], BOARD_Y, p.host[1]);
    host.rotation.y = Math.atan2(p.imp[0] - p.host[0], p.imp[1] - p.host[1]) + Math.PI / 2;
    g.add(host);
    // the 1822 cable between them
    const cable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(p.imp[0], BOARD_Y + 0.003, p.imp[1]), v3((p.imp[0] + p.host[0]) / 2, BOARD_Y + 0.003, (p.imp[1] + p.host[1]) / 2 + 0.01), v3(p.host[0], BOARD_Y + 0.003, p.host[1])]), 8, 0.0018, 5),
      mat('rubber'),
    );
    g.add(cable);
    root.add(g);
    const tag = stage.label(g, `${s.name} · IMP ${s.imp}\n${s.host}`, { offset: TAG_AT[s.id], className: 'h2-site' });
    const tableTag = stage.label(imp, '', { offset: [0, 0.27, 0], inside: true, className: 'h2-site' });
    const stateTag = stage.label(host, '', { offset: [0, 0.15, 0], className: 'h2-dead-tag' });
    stateTag.el.style.visibility = 'hidden';
    disposers.push(() => (tag.dispose(), tableTag.dispose(), stateTag.dispose()));
    const impNode = model.imps.get(s.id)!;
    stage.tagPart(imp, 'imp', () => impState(s.id), {
      name: 'IMP: Interface Message Processor (Honeywell DDP-516)',
      rule: 'Takes a message from its host, cuts it into packets of up to 1008 bits, and sends each on the line its routing table says is quickest. Keeps each packet until the next IMP acknowledges it, and sends it again if no acknowledgment comes in time. Puts the packets of a message for its own host back together, hands it over, and sends the sender a RFNM: Ready For Next Message. Every half-second it tells its neighbours how far it thinks every IMP is.',
    });
    void impNode;
    stage.tagPart(host, 'host', () => ({ host: s.host, site: `${s.name}, ${s.place}`, 'IMP installed': s.installed, ...(s.id === 'SRI' ? { 'the Exec': model.crashed ? 'crashed' : model.exec.state } : {}) }), {
      name: `Host: ${s.host}`,
      rule: 'The site’s own computer. It hands messages for other hosts to its IMP over a cable (BBN Report 1822: a bit at a time, each one handshaken), and takes in the messages its IMP hands it. It sends one message at a time on each link, waiting for the RFNM before the next.',
    });
    siteObjs.set(s.id, { group: g, impTop: v3(p.imp[0], BOARD_Y + 0.11, p.imp[1]), hostTop: v3(p.host[0], BOARD_Y + 0.11, p.host[1]), impLamp, hostLamp, tableTag, stateTag });
  }
  const impState = (id: SiteId): Record<string, unknown> => {
    const imp = model.imps.get(id)!;
    const rows = imp.dv.rows();
    return {
      IMP: imp.name,
      'packets held until acknowledged': imp.hop.held,
      'messages being put together': imp.reassembly.size,
      ...Object.fromEntries(rows.map((r) => [`to ${r.dst.replace('IMP', 'IMP ')}`, `via ${r.best.replace(/^IMP (\d) \((.*)\)$/, '$2')}`])),
    };
  };

  // ---- the leased lines: arcs from IMP to IMP; click one to cut it ------------------------------------------------------------
  interface LineObj {
    curve: THREE.QuadraticBezierCurve3;
    mesh: THREE.Mesh;
    material: THREE.MeshStandardMaterial;
    cutTag: { el: HTMLElement; set(t: string): void; dispose(): void };
  }
  let hovered: number | null = null;
  const lineObjs: LineObj[] = model.lines.map((l) => {
    const a = siteObjs.get(l.a)!.impTop;
    const b = siteObjs.get(l.b)!.impTop;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += 0.05 + a.distanceTo(b) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone());
    const material = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6, metalness: 0.2 });
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.0022, 6), material);
    mesh.castShadow = true;
    const g = new THREE.Group();
    g.name = `line-${l.a}-${l.b}`;
    g.add(mesh);
    const pick = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.016, 6), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(pick);
    root.add(g);
    const midPt = curve.getPoint(0.5);
    const lenTag = stage.label(g, `${Math.round(l.miles)} mi · 50 kbit/s`, { offset: [midPt.x, midPt.y + 0.025, midPt.z], className: 'h2-tag', inside: true });
    const cutTag = stage.label(g, '✂ cut', { offset: [midPt.x, midPt.y - 0.02, midPt.z], className: 'h2-dead-tag' });
    cutTag.el.style.visibility = 'hidden';
    disposers.push(() => (lenTag.dispose(), cutTag.dispose()));
    stage.interact(pick, {
      cursor: 'pointer',
      onClick: () => {
        if (stage.mode !== 'use') return;
        const up = l.link.up;
        model.toggle(l.index);
        audio.play(up ? 'thunk' : 'click', { volume: 0.4 });
        hud.toast(up ? `Cut ${site(l.a).name}–${site(l.b).name}. The IMPs notice when its routing messages stop (2.5 s), then route round it.` : `Mended ${site(l.a).name}–${site(l.b).name}. The IMPs believe it after 30 routing messages in a row (15 s).`, 4200);
      },
      onHover: (over) => (hovered = over ? l.index : hovered === l.index ? null : hovered),
    });
    stage.tagPart(g, 'leased-line', () => ({ line: `${site(l.a).name}–${site(l.b).name}`, miles: Math.round(l.miles), 'one way': formatDuration(l.link.delay), state: l.link.up ? 'working' : 'cut', 'packets sent / lost': `${l.link.counts.sent} / ${l.link.counts.lost}` }), {
      name: '50 kbit/s leased line',
      rule: 'A full-duplex telephone circuit leased from AT&T, with a modem at each end that keeps the bits in step: 20 µs a bit each way, and about 10 µs a mile for the signal to get there. Cut it, and anything on it is lost.',
    });
    return { curve, mesh, material, cutTag };
  });

  // ---- packets on the lines ------------------------------------------------------------------------------------------------
  const SEG = 14;
  interface Trace {
    line: THREE.Line;
    head: THREE.Mesh;
    tag: THREE.Sprite;
  }
  const traces: Trace[] = [];
  const headGeo = new THREE.SphereGeometry(0.006, 10, 8);
  const texCache = new Map<string, THREE.CanvasTexture>();
  const textTexture = (text: string, color: string) => {
    const key = text + color;
    let t = texCache.get(key);
    if (!t) {
      const c = document.createElement('canvas');
      c.width = 96;
      c.height = 40;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(20,18,15,0.82)';
      g.beginPath();
      g.roundRect(2, 2, 92, 36, 7);
      g.fill();
      g.fillStyle = color;
      g.font = 'bold 22px ui-monospace, Consolas, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text.slice(0, 7), 48, 21);
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      texCache.set(key, t);
    }
    return t;
  };
  const getTrace = (i: number): Trace => {
    while (traces.length <= i) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 }));
      line.frustumCulled = false;
      const head = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 }));
      head.frustumCulled = false;
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
      tag.scale.set(0.045, 0.019, 1);
      tag.renderOrder = 10;
      tag.frustumCulled = false;
      root.add(line, head, tag);
      traces.push({ line, head, tag });
    }
    return traces[i];
  };
  const tmp = new THREE.Vector3();

  // ---- the Model 33 at UCLA, and its cable to the Sigma 7 -------------------------------------------------------------------------
  const tty = buildModel33View({ stage, audio }, model.tty, { name: 'model 33' });
  tty.object.position.set(...M33);
  root.add(tty.object);
  const ttyLabel = stage.label(tty.object, 'Model 33 at UCLA · your keyboard types on it', { offset: [0, 0.42, -0.2], className: 'h2-tag' });
  disposers.push(() => ttyLabel.dispose());
  const sigma = PLACE.UCLA.host;
  const lead = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(M33[0] + 0.1, 0.004, M33[2] - 0.22), v3(-0.55, 0.004, 0.5), v3(BOARD.x0 + 0.02, BOARD_Y + 0.003, 0.56), v3(sigma[0] - 0.05, BOARD_Y + 0.003, sigma[1] + 0.05), v3(sigma[0], BOARD_Y + 0.003, sigma[1])]), 60, 0.0022, 6),
    mat('rubber'),
  );
  root.add(lead);
  const keys = bindModel33Keys(stage, sim, model.tty, model.typist);
  disposers.push(() => keys.dispose());

  // ---- people: Kline at the terminal, Duvall at SRI, on the telephone -------------------------------------------------------------
  const kline = people.figure({ name: 'Charley Kline (you)', role: 'operator seated', position: [M33[0] + 0.33, 0, M33[2] + 0.1], scale: 1 });
  kline.setSeated(true);
  kline.object.rotation.y = -Math.PI / 2;
  const sri = PLACE.SRI.host;
  const duvall = people.figure({ name: 'Bill Duvall', role: 'operator', position: [sri[0] + 0.1, BOARD_Y, sri[1] + 0.02], scale: 0.42 });
  duvall.object.rotation.y = -Math.PI / 2;
  const offTalk = model.talk.on((t) => (t.who === 'kline' ? kline : duvall).say(t.text, 1800));
  disposers.push(offTalk);
  let klineDoing = '';
  let duvallDoing = '';
  // in 1971, your friend at SRI reads the mail when it lands
  const friend = people.figure({ name: 'your friend (1971)', role: 'clerk seated', position: [sri[0] - 0.02, BOARD_Y, sri[1] + 0.12], scale: 0.42 });
  friend.setSeated(true);
  friend.object.rotation.y = Math.PI;
  let friendDoing = '';
  let mailsSeen = 0;

  // ---- cameras ----------------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.05, 1.15, 1.35], target: [0.12, 0.02, 0.0] });
  stage.addView('The terminal at UCLA', { position: [M33[0] + 0.05, 0.62, M33[2] + 0.72], target: [M33[0], 0.18, M33[2] - 0.1] });
  stage.addView('The map', { position: [0.42, 1.25, 0.75], target: [0.42, 0.0, -0.02] });
  stage.addView('UCLA and UCSB', { position: [0.3, 0.36, 0.95], target: [0.26, 0.06, 0.38] });
  stage.addView('SRI', { position: [-0.05, 0.34, 0.42], target: [-0.08, 0.06, -0.06] });
  stage.addView('Utah', { position: [1.05, 0.36, -0.05], target: [1.02, 0.06, -0.49] });
  stage.setView('Overview', false);

  // ---- HUD -------------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'UCLA → SRI', corner: 'tr', className: 'h2-panel' });
  const setWhen = hud.readout(panel, 'When', '');
  const setSri = hud.readout(panel, 'SRI’s 940', '');
  const setRt = hud.readout(panel, 'Round trip', '—');
  const setLines = hud.readout(panel, 'Lines', '');
  const row1 = h('div', { class: 'h2-row' });
  const row2 = h('div', { class: 'h2-row' });
  panel.append(row1, row2);
  row1.append(
    h('button', { class: 'btn small', title: '29 October 1969, about 9 pm: L, O, G typed a few seconds apart', onclick: () => model.replay() }, 'Replay the first try'),
    h('button', { class: 'btn small', title: '22:30 the same evening: it works', onclick: () => model.logIn() }, '22:30: log in'),
  );
  const mailBtn = h('button', { class: 'btn small primary', title: 'Late 1971: mail your message to FRIEND@SRI', onclick: () => (model.mode === 'mail' ? model.stopMail() : model.adapter.carry?.()) }, 'Mail it (1971)');
  row2.append(mailBtn);
  panel.append(h('div', { class: 'h2-hint' }, 'Type on your keyboard: each key goes out on the Model 33, across the network, and comes back. Slow the clock (1/100×) to watch the packets.'));
  const mailTag = stage.label(siteObjs.get('SRI')!.group, '', { offset: [PLACE.SRI.host[0] - 0.12, 0.05, PLACE.SRI.host[1] + 0.1], className: 'h2-mailbox' });
  mailTag.el.style.visibility = 'hidden';
  disposers.push(() => mailTag.dispose());
  const legend = hud.panel({ title: 'Inside', corner: 'bl', className: 'h2-panel' });
  legend.append(
    h(
      'div',
      { class: 'h2-hint' },
      'A line on a lead is a packet where its bits are: from its last bit, leaving the IMP, to its first, arriving. Blue: your characters going to SRI; green: echoes coming back; amber: mail; violet: RFNMs and acknowledgments. Over each IMP: its routing table (estimated delay to each IMP, and the line it uses).',
    ),
  );
  const onMode = (m: string) => (legend.style.display = m === 'inside' ? '' : 'none');
  stage.onMode(onMode);
  onMode(stage.mode);

  // ---- every frame ------------------------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  return {
    frame(dt) {
      keys.frame();
      tty.update(dt);
      const t = sim.now;
      // lines: cut or not, hovered
      model.lines.forEach((l, i) => {
        const o = lineObjs[i];
        const up = l.link.up;
        o.material.color.setHex(!up ? 0xc23a3a : hovered === i ? 0x6fd3ff : 0x2b2b2b);
        o.material.emissive.setHex(!up ? 0x5a1010 : hovered === i ? 0x1d4f6e : 0x000000);
        o.cutTag.el.style.visibility = up ? 'hidden' : 'visible';
      });
      // packets where their bits are on the leased lines
      let n = 0;
      for (const l of model.lines) {
        const o = lineObjs[l.index];
        for (const f of l.link.flights) {
          const r = f.record;
          if (r.packet.kind === 'routing') continue;
          const pos = l.link.position(r, t);
          if (pos.head <= pos.tail) continue;
          const fromA = r.from === model.imps.get(l.a)!.address;
          const at = (u: number) => o.curve.getPoint(fromA ? u : 1 - u, tmp);
          const tr = getTrace(n++);
          const arr = tr.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let k = 0; k <= SEG; k++) {
            const u = pos.tail + ((pos.head - pos.tail) * k) / SEG;
            at(u);
            arr.setXYZ(k, tmp.x, tmp.y, tmp.z);
          }
          arr.needsUpdate = true;
          const color = r.packet.color ?? '#c9a2ff';
          (tr.line.material as THREE.LineBasicMaterial).color.set(color);
          (tr.head.material as THREE.MeshStandardMaterial).color.set(color);
          (tr.head.material as THREE.MeshStandardMaterial).emissive.set(color);
          at(pos.head);
          tr.head.position.copy(tmp);
          const big = r.packet.kind === 'packet';
          tr.head.scale.setScalar(big ? 1 : 0.55);
          tr.line.visible = tr.head.visible = true;
          tr.tag.visible = big;
          if (big) {
            const p = r.packet.payload as ImpPacket;
            tr.tag.material.map = textTexture(p.msg.purpose === 'mail' ? 'mail' : p.msg.label, color);
            tr.tag.position.copy(tmp).add(new THREE.Vector3(0, 0.022, 0));
          }
        }
      }
      for (let i = n; i < traces.length; i++) traces[i].line.visible = traces[i].head.visible = traces[i].tag.visible = false;

      // lamps: an IMP lights while it holds packets; a host while it talks
      for (const [id, o] of siteObjs) {
        const imp = model.imps.get(id)!;
        o.impLamp.emissive.setHex(imp.hop.held > 0 ? 0xffc04a : 0x2a2a2a);
        const host = model.hosts.get(id)!;
        o.hostLamp.emissive.setHex(host.dead ? 0xff3030 : id === 'UCLA' || id === 'SRI' ? 0x3fe06a : 0x2a2a2a);
        o.stateTag.el.style.visibility = host.dead ? 'visible' : 'hidden';
        o.stateTag.set('crashed');
      }

      // people
      const typing = model.typist.busy || model.tty.sending;
      const kNow = typing ? 'type' : 'idle';
      if (kNow !== klineDoing) {
        klineDoing = kNow;
        kline.do(kNow as 'type' | 'idle');
      }
      const dNow = model.crashed ? 'think' : 'listen';
      if (dNow !== duvallDoing) {
        duvallDoing = dNow;
        duvall.do(dNow as 'think' | 'listen');
      }
      const box = model.mailbox.get('FRIEND') ?? [];
      friend.setVisible(model.mode === 'mail' || box.length > 0);
      const fNow = box.length ? 'read' : 'idle';
      if (fNow !== friendDoing) {
        friendDoing = fNow;
        friend.do(fNow as 'read' | 'idle');
      }
      if (box.length > mailsSeen) {
        mailsSeen = box.length;
        friend.say('Mail from UCLA!', 2200);
      }

      const now = performance.now();
      if (now - hudAt > 120) {
        hudAt = now;
        setWhen(model.mode === 'mail' ? 'late 1971: the mail program' : model.era === 'first-try' ? '29 Oct 1969, the first try' : '29 Oct 1969, 22:30');
        setSri(model.crashed ? 'crashed' : model.loggedIn ? 'logged in' : model.exec.state === 'command' ? 'waiting for a command' : model.exec.state === 'name' ? 'LOGIN: your name, then .' : model.exec.state === 'password' ? 'PASSWORD-: then .' : model.exec.state);
        const rt = model.roundTrips;
        setRt(rt.length ? `${Math.round(rt[rt.length - 1] / 1000)} ms (${rt.length} characters)` : '—');
        const cut = model.lines.filter((l) => !l.link.up);
        setLines(cut.length ? `cut: ${cut.map((l) => `${site(l.a).name}–${site(l.b).name}`).join(', ')}` : 'all working');
        mailBtn.textContent = model.mode === 'mail' ? 'Back to SRI' : 'Mail it (1971)';
        const box = model.mailbox.get('FRIEND');
        mailTag.el.style.visibility = box?.length ? 'visible' : 'hidden';
        if (box?.length) mailTag.set(`FRIEND’s mailbox at SRI\n${box.length} message${box.length === 1 ? '' : 's'}: ${box[box.length - 1].slice(0, 40)}`);
        if (stage.mode === 'inside') {
          for (const [id, o] of siteObjs) {
            const imp = model.imps.get(id)!;
            const rows = imp.dv.rows();
            o.tableTag.set(`${imp.name}\n` + rows.map((r) => `to ${r.dst.replace('IMP', '')}: ${r.best.replace(/^IMP (\d) \((.*)\)$/, '$2')} ${Math.min(...Object.values(r.via))}`).join('\n') + `\nheld: ${imp.hop.held}`);
          }
        }
      }
    },
    dispose() {
      for (const d of disposers) d();
      tty.dispose();
      for (const t of texCache.values()) t.dispose();
    },
  };
}

/** The western United States from real latitudes and longitudes: the coast, the states, the bay, the Great Salt Lake. */
function drawMap(g: CanvasRenderingContext2D, c: HTMLCanvasElement): void {
  const W = c.width;
  const H = c.height;
  const px = (lat: number, lon: number): [number, number] => {
    const [x, z] = mapXZ(lat, lon);
    return [((x - BOARD.x0) / (BOARD.x1 - BOARD.x0)) * W, ((z - BOARD.z0) / (BOARD.z1 - BOARD.z0)) * H];
  };
  const poly = (pts: [number, number][], fill?: string, stroke?: string, dash?: number[]) => {
    g.beginPath();
    pts.forEach(([lat, lon], i) => {
      const [x, y] = px(lat, lon);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    if (fill) {
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.setLineDash(dash ?? []);
      g.strokeStyle = stroke;
      g.lineWidth = 3;
      g.stroke();
      g.setLineDash([]);
    }
  };
  // the sea, then the land
  g.fillStyle = '#9fb7c4';
  g.fillRect(0, 0, W, H);
  const coast: [number, number][] = [
    [42.0, -124.21], [41.75, -124.2], [41.3, -124.1], [40.8, -124.2], [40.44, -124.41], [40.0, -124.05], [39.6, -123.8], [39.0, -123.7],
    [38.7, -123.45], [38.3, -123.05], [38.0, -122.95], [37.8, -122.52], [37.5, -122.5], [37.1, -122.3], [36.95, -122.05], [36.8, -121.8],
    [36.6, -121.9], [36.3, -121.9], [35.9, -121.5], [35.6, -121.15], [35.2, -120.85], [34.9, -120.65], [34.55, -120.65], [34.45, -120.47],
    [34.4, -119.85], [34.4, -119.7], [34.25, -119.25], [34.05, -118.8], [34.0, -118.5], [33.8, -118.4], [33.75, -118.2], [33.6, -117.9],
    [33.4, -117.6], [33.1, -117.3], [32.8, -117.25], [32.53, -117.12],
  ];
  const land: [number, number][] = [[46, -124.3], ...coast, [31.0, -117.1], [31.0, -105.0], [46, -105.0]];
  poly(land, '#e6dcc0');
  // the San Francisco Bay and the Great Salt Lake
  poly([[37.86, -122.3], [37.7, -122.2], [37.55, -122.12], [37.46, -122.06], [37.5, -122.2], [37.64, -122.36], [37.8, -122.42]], '#9fb7c4');
  poly([[41.7, -112.85], [41.55, -112.4], [41.2, -112.15], [40.85, -112.25], [40.75, -112.6], [41.0, -112.95], [41.4, -113.05]], '#9fb7c4');
  // state lines
  const border = 'rgba(90, 70, 50, 0.55)';
  poly([[32.53, -117.12], [32.72, -114.72], [34.3, -114.15], [35.0, -114.63], [39.0, -120.0], [42.0, -120.0]], undefined, border, [10, 7]);
  poly([[35.0, -114.63], [36.15, -114.75], [36.15, -114.05], [42.0, -114.04]], undefined, border, [10, 7]);
  poly([[42.0, -124.21], [42.0, -111.05], [41.0, -111.05], [41.0, -109.05], [37.0, -109.05], [37.0, -114.05]], undefined, border, [10, 7]);
  poly([[32.72, -114.72], [32.0, -111.0]], undefined, border, [10, 7]);
  // names
  g.fillStyle = 'rgba(80, 64, 44, 0.75)';
  g.font = `600 ${Math.round(H / 34)}px Georgia, serif`;
  const name = (t: string, lat: number, lon: number) => {
    const [x, y] = px(lat, lon);
    g.fillText(t, x, y);
  };
  name('CALIFORNIA', 36.2, -120.6);
  name('NEVADA', 39.3, -117.8);
  name('UTAH', 38.6, -112.4);
  name('ARIZONA', 34.0, -112.8);
  name('OREGON', 42.6, -122.5);
  name('IDAHO', 42.6, -115.0);
  g.fillStyle = 'rgba(40, 60, 80, 0.6)';
  g.font = `italic ${Math.round(H / 34)}px Georgia, serif`;
  name('Pacific Ocean', 34.0, -124.2);
  // the four cities, at their real places
  g.font = `${Math.round(H / 46)}px Georgia, serif`;
  for (const [t, lat, lon, dx] of [
    ['Los Angeles', 34.05, -118.25, 12],
    ['Santa Barbara', 34.42, -119.7, -150],
    ['Menlo Park', 37.45, -122.18, -125],
    ['Salt Lake City', 40.76, -111.89, 12],
    ['San Francisco', 37.77, -122.42, -150],
  ] as [string, number, number, number][]) {
    const [x, y] = px(lat, lon);
    g.fillStyle = '#3b3328';
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
    g.fillText(t, x + dx, y - 10);
  }
  // title
  g.fillStyle = '#2f3f4c';
  g.font = `600 ${Math.round(H / 40)}px Georgia, serif`;
  g.fillText('The ARPANET, December 1969', W * 0.03, H * 0.93);
  g.font = `italic ${Math.round(H / 56)}px Georgia, serif`;
  g.fillText('four IMPs, four hosts, four 50 kbit/s lines', W * 0.03, H * 0.96);
}

export type { ImpMessage };
