/**
 * H3's bench: one coaxial cable across the table, ten stations tapped onto it.
 *
 *   terminator ══════════════════ the cable (500 m or 1 km, shortened) ══════════════════ terminator
 *        ▲ transceiver       ▲              ▲      …                                ▲
 *     Station 1 (you)    Station 2      Station 3                           Station 10 (your friend)
 *
 * Signals are drawn where they are on the cable at this instant: a burst
 * spreads both ways from its tap at 0.77 c, and its tail follows when its
 * station stops. Where two signals overlap the cable is red: a collision.
 * The jam (the last few bits a station sends after it hears a collision)
 * glows orange. Each transceiver's lamp shows its station: sending (green),
 * jamming (red), backing off (amber), waiting for quiet (blue).
 * Inside: the cable's jacket opens to show the signal on the centre
 * conductor, and every station's controller state.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { defineMaterial, mat } from '../../parts/materials';
import type { Burst } from '../../systems/net';
import { h } from '../../ui/dom';
import { FRIEND, STATIONS, YOU, type H3Model, type H3Station } from './model';
import './h3.css';

defineMaterial('h3-coax-1980', { color: 0xe8c21e, metalness: 0.05, roughness: 0.55 });
defineMaterial('h3-coax-1973', { color: 0x2b2d30, metalness: 0.05, roughness: 0.6 });
defineMaterial('h3-mau', { color: 0x9aa0a8, metalness: 0.5, roughness: 0.4 });
defineMaterial('h3-alto', { color: 0xd9d2bf, metalness: 0.05, roughness: 0.55 });
defineMaterial('h3-alto-dark', { color: 0x4a4740, metalness: 0.1, roughness: 0.6 });
defineMaterial('h3-ws', { color: 0xcfcac0, metalness: 0.05, roughness: 0.5 });
defineMaterial('h3-desk', { color: 0x8a6a48, metalness: 0, roughness: 0.7 });

const X0 = -1.16;
const X1 = 1.16;
const CABLE_Z = -0.2;
const CABLE_Y = 0.014;
const CABLE_R = 0.0085;
const SIG_R = 0.0118;
const ST_Z = 0.16;
/** One colour a station, none of them yellow (the 1980 cable is yellow). Yours is blue. */
const COLORS = ['#3fa9ff', '#7ee081', '#ff6fb1', '#b48cff', '#36d6c8', '#9be36f', '#ff8fd8', '#6f8dff', '#e4e4e4', '#d07bff'];

export function buildEthernetView(ctx: ViewContext, model: H3Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const v1 = model.version === 'v1';
  const L = model.segment.lengthM;
  const X = (m: number) => X0 + ((X1 - X0) * m) / L;
  const root = new THREE.Group();
  root.name = 'h3';
  stage.root.add(root);
  const disposers: (() => void)[] = [];

  // ---- the cable: jacket (see-through Inside), centre conductor, terminators, the 2.5 m marks ---------------------------------
  const cable = new THREE.Group();
  cable.name = 'cable';
  const len = X1 - X0;
  const jacket = new THREE.Mesh(new THREE.CylinderGeometry(CABLE_R, CABLE_R, len, 18, 1), mat(v1 ? 'h3-coax-1973' : 'h3-coax-1980'));
  jacket.rotation.z = Math.PI / 2;
  jacket.position.set(0, CABLE_Y, CABLE_Z);
  jacket.castShadow = true;
  jacket.userData.casing = true;
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, len, 8), mat('copper'));
  core.rotation.z = Math.PI / 2;
  core.position.copy(jacket.position);
  cable.add(jacket, core);
  for (const x of [X0, X1]) {
    const term = new THREE.Mesh(new THREE.CylinderGeometry(CABLE_R * 1.35, CABLE_R * 1.35, 0.03, 16), mat('brass'));
    term.rotation.z = Math.PI / 2;
    term.position.set(x + (x < 0 ? -0.015 : 0.015), CABLE_Y, CABLE_Z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(CABLE_R * 0.9, CABLE_R * 0.9, 0.012, 12), mat('enamel-black'));
    cap.rotation.z = Math.PI / 2;
    cap.position.set(x + (x < 0 ? -0.036 : 0.036), CABLE_Y, CABLE_Z);
    cable.add(term, cap);
  }
  if (!v1) {
    // the black bands every 2.5 m where a transceiver may be tapped (one in four drawn)
    const bandGeo = new THREE.CylinderGeometry(CABLE_R * 1.03, CABLE_R * 1.03, 0.0025, 14);
    for (let m = 0; m <= L; m += 10) {
      const band = new THREE.Mesh(bandGeo, mat('enamel-black'));
      band.rotation.z = Math.PI / 2;
      band.position.set(X(m), CABLE_Y, CABLE_Z);
      cable.add(band);
    }
  }
  root.add(cable);
  const tTerm1 = stage.label(cable, 'terminator', { offset: [X0 - 0.04, -0.012, CABLE_Z + 0.035], className: 'h3-tag' });
  const tTerm2 = stage.label(cable, 'terminator', { offset: [X1 + 0.04, -0.012, CABLE_Z + 0.035], className: 'h3-tag' });
  const tCable = stage.label(cable, v1 ? `the Ether: 1 km of coax, 2.94 Mbit/s` : `500 m of Ethernet coax, 10 Mbit/s`, { offset: [0, 0.05, CABLE_Z - 0.02], className: 'h3-tag' });
  disposers.push(() => (tTerm1.dispose(), tTerm2.dispose(), tCable.dispose()));
  stage.tagPart(cable, 'ethernet-coax', () => ({ length: `${L} m`, 'signal speed': '0.77 c (231 m a µs)', 'end to end': formatDuration(model.segment.endToEnd), 'signals on it now': model.segment.bursts.filter((b) => sim.now < b.t1 + model.segment.endToEnd).length, frames: model.segment.totals.frames, collisions: model.segment.totals.collisions }), {
    name: v1 ? 'The Ether (1973)' : 'Ethernet coax (1980)',
    rule: 'One cable for every station. A signal put on it at a tap travels both ways at about 0.77 times the speed of light and is heard at every tap; terminators at the ends soak it up so it doesn’t echo back. Two signals on the same stretch at once are a collision: both are spoiled there.',
  });

  // ---- stations: a transceiver on the cable, a drop cable, and the workstation ----------------------------------------------------
  interface StationObj {
    s: H3Station;
    group: THREE.Group;
    lampMat: THREE.MeshStandardMaterial;
    screen: THREE.Mesh;
    stateTag: { el: HTMLElement; set(t: string): void; dispose(): void };
    busyTag: { el: HTMLElement; set(t: string): void; dispose(): void };
  }
  const transceivers = new THREE.Group();
  transceivers.name = 'transceivers';
  root.add(transceivers);
  const stationsGroup = new THREE.Group();
  stationsGroup.name = 'stations';
  root.add(stationsGroup);
  let hovered: number | null = null;
  const objs: StationObj[] = model.stations.map((s) => {
    const x = X(s.x);
    // the transceiver, clamped on the cable
    const mau = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.028), mat('h3-mau'));
    box.position.set(0, CABLE_Y + 0.004, 0.006);
    box.userData.casing = true;
    const probe = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.012, 6), mat('copper'));
    probe.position.set(0, CABLE_Y + 0.004, 0);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: new THREE.Color(0x000000), emissiveIntensity: 1, roughness: 0.4 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 10, 8), lampMat);
    lamp.position.set(0, CABLE_Y + 0.016, 0.014);
    mau.add(box, probe, lamp);
    mau.position.set(x, 0, CABLE_Z);
    transceivers.add(mau);
    // the drop cable to the station
    const drop = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x, CABLE_Y, CABLE_Z + 0.02), new THREE.Vector3(x, 0.003, CABLE_Z + 0.07), new THREE.Vector3(x, 0.003, ST_Z - 0.09)]), 8, 0.0022, 6),
      mat('rubber'),
    );
    root.add(drop);
    // the workstation
    const g = new THREE.Group();
    g.name = `station-${s.index + 1}`;
    g.position.set(x, 0, ST_Z);
    const screen = v1 ? buildAlto(g) : buildWorkstation(g);
    stationsGroup.add(g);
    const tag = stage.label(g, s.index === YOU ? `${s.name} · you` : s.index === FRIEND ? `${s.name} · your friend` : s.name, { offset: [0, v1 ? 0.2 : 0.17, 0], className: 'h3-tag' });
    const addr = stage.label(g, s.address, { offset: [0, -0.005, 0.085], inside: true, className: 'h3-tag' });
    const stateTag = stage.label(mau, '', { offset: [0, 0.055, 0], inside: true, className: 'h3-state' });
    const busyTag = stage.label(g, 'sending', { offset: [0, v1 ? 0.235 : 0.205, 0], className: 'h3-state transmit' });
    busyTag.el.style.visibility = 'hidden';
    disposers.push(() => (tag.dispose(), addr.dispose(), stateTag.dispose(), busyTag.dispose()));
    stage.interact(g, {
      cursor: 'pointer',
      onClick: () => {
        if (s.index === YOU) {
          if (ctx.courier.allSent) hud.toast('Your message has all gone out. Clear it, or write a new one, in the Message tab.', 3500);
          model.sendMessage();
        } else model.toggleBusy(s.index);
      },
      onHover: (over) => (hovered = over ? s.index : hovered === s.index ? null : hovered),
    });
    stage.tagPart(mau, 'ethernet-transceiver', () => macState(s), {
      name: v1 ? 'Transceiver and Alto Ethernet interface' : 'Transceiver and Ethernet controller',
      rule: 'Listens at its tap: while another signal passes, it waits; when the cable has been quiet for the gap, it sends. While sending it listens on: another signal arriving is a collision, so it jams, stops, and waits a random number of slots, 0 or 1 after the first collision, 0–3 after the second, doubling each time. Every frame passes every tap; it keeps the ones with its own address.',
    });
    return { s, group: g, lampMat, screen, stateTag, busyTag };
  });
  const macState = (s: H3Station): Record<string, unknown> => {
    const p = s.port;
    const b = p.lastBackoff;
    return {
      address: s.address,
      'metres along the cable': s.x,
      state: p.state,
      'collisions (this frame)': p.attempts,
      'last backoff': b ? `${b.slots} of 0–${b.range - 1} slots` : '—',
      'signals at the tap': p.present.size,
      sent: p.stats.sent,
      'kept (its own)': p.stats.received,
      'heard and let go': p.stats.ignored,
      'spoiled (collisions)': p.stats.damaged,
      busy: s.busy ? 'sending frames of its own' : 'idle',
    };
  };

  // ---- the screens of your station and your friend's ----------------------------------------------------------------------------
  const yourScreen = stage.surface({ width: v1 ? 0.052 : 0.07, height: v1 ? 0.066 : 0.05, pxPerMetre: 6000, emissive: true, name: 'your-screen' });
  const friendScreen = stage.surface({ width: v1 ? 0.052 : 0.07, height: v1 ? 0.066 : 0.05, pxPerMetre: 6000, emissive: true, name: 'friend-screen' });
  for (const [surf, o] of [
    [yourScreen, objs[YOU]],
    [friendScreen, objs[FRIEND]],
  ] as const) {
    surf.mesh.position.copy(o.screen.position);
    surf.mesh.position.z += 0.0035;
    o.group.add(surf.mesh);
  }
  const drawScreen = (surf: typeof yourScreen, lines: string[]) => {
    const g = surf.ctx;
    const { width: W, height: H } = surf.canvas;
    g.fillStyle = v1 ? '#f4f1e6' : '#0d1a12';
    g.fillRect(0, 0, W, H);
    g.fillStyle = v1 ? '#151515' : '#9cf0b0';
    const fs = Math.round(W / 14);
    g.font = `${fs}px ui-monospace, Consolas, monospace`;
    const wrap: string[] = [];
    for (const l of lines) for (let i = 0; i < Math.max(1, l.length); i += 13) wrap.push(l.slice(i, i + 13));
    wrap.slice(-Math.floor(H / (fs * 1.25))).forEach((l, i) => g.fillText(l, W * 0.06, fs * 1.3 + i * fs * 1.2));
    surf.update();
  };
  let yourSig = '';
  let friendSig = '';

  // ---- people ---------------------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'clerk seated', position: [X(model.stations[YOU].x), 0, ST_Z + 0.13], scale: 0.42 });
  you.setSeated(true);
  you.object.rotation.y = Math.PI;
  const friend = people.figure({ name: 'your friend', role: 'clerk seated', position: [X(model.stations[FRIEND].x), 0, ST_Z + 0.13], scale: 0.42 });
  friend.setSeated(true);
  friend.object.rotation.y = Math.PI;
  let youDoing = '';
  let friendDoing = '';

  // ---- signals on the cable ---------------------------------------------------------------------------------------------------------
  const sigGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
  const sigs: THREE.Mesh[] = [];
  const sigMats = COLORS.map((c) => new THREE.MeshStandardMaterial({ color: new THREE.Color(c), emissive: new THREE.Color(c), emissiveIntensity: 0.9, transparent: true, opacity: 0.78, roughness: 0.3, side: THREE.DoubleSide }));
  const colourOf = new Map(model.stations.map((s) => [s.port, s.index] as const));
  const jamMat = new THREE.MeshStandardMaterial({ color: 0xff7a2f, emissive: 0xff7a2f, emissiveIntensity: 1.2, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const hitMat = new THREE.MeshStandardMaterial({ color: 0xff2d2d, emissive: 0xff2d2d, emissiveIntensity: 1.6, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
  const getSig = (i: number) => {
    while (sigs.length <= i) {
      const m = new THREE.Mesh(sigGeo, sigMats[0]);
      m.rotation.z = Math.PI / 2;
      m.frustumCulled = false;
      root.add(m);
      sigs.push(m);
    }
    return sigs[i];
  };
  let nSig = 0;
  const putSig = (lo: number, hi: number, material: THREE.Material, r: number) => {
    if (hi - lo <= 1e-6) return;
    const m = getSig(nSig++);
    m.visible = true;
    m.material = material;
    const a = X(lo);
    const b = X(hi);
    m.position.set((a + b) / 2, CABLE_Y, CABLE_Z);
    m.scale.set(r, Math.max(0.0015, b - a), r);
  };
  /** The part of a burst's spans that is jam: emitted after jamAt. */
  const jamSpans = (b: Burst, t: number): [number, number][] => {
    if (b.jamAt === null || t < b.jamAt) return [];
    const v = 1 / model.segment.usPerMetre;
    const outer = (t - b.jamAt) * v;
    const inner = Number.isFinite(b.t1) ? Math.max(0, (t - b.t1) * v) : 0;
    const out: [number, number][] = [];
    const lo1 = Math.max(0, b.x - outer);
    const hi1 = Math.min(L, b.x - inner);
    const lo2 = Math.max(0, b.x + inner);
    const hi2 = Math.min(L, b.x + outer);
    if (inner <= 0) {
      if (hi2 > lo1) out.push([lo1, hi2]);
    } else {
      if (hi1 > lo1) out.push([lo1, hi1]);
      if (hi2 > lo2) out.push([lo2, hi2]);
    }
    return out;
  };

  // ---- cameras ---------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0, 0.78, 1.22], target: [0, 0.16, -0.12] });
  stage.addView('The whole cable', { position: [0, 0.55, 0.9], target: [0, 0.02, -0.18] });
  stage.addView('Your station', { position: [X(model.stations[YOU].x) + 0.25, 0.3, 0.75], target: [X(model.stations[YOU].x) + 0.05, 0.05, 0.0] });
  stage.addView('A tap on the cable', { position: [X(model.stations[4].x) + 0.06, 0.12, CABLE_Z + 0.2], target: [X(model.stations[4].x), CABLE_Y, CABLE_Z] });
  stage.addView('Your friend’s station', { position: [X(model.stations[FRIEND].x) - 0.25, 0.3, 0.75], target: [X(model.stations[FRIEND].x) - 0.05, 0.05, 0.0] });
  stage.setView('Overview', false);

  // ---- HUD: the live graph -------------------------------------------------------------------------------------------------------------
  const graphPanel = hud.panel({ title: 'Load and throughput (measured live)', corner: 'tr' });
  const canvas = h('canvas', { class: 'h3-graph', width: 560, height: 300, style: 'width:280px;height:150px' }) as HTMLCanvasElement;
  graphPanel.append(canvas, h('div', { class: 'h3-hint' }, 'Click stations to make them send. Each point: the share of the cable carrying frames that got through, at that load. Fill it in at 1/100× or faster.'));
  const drawGraph = () => {
    const g = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    const padL = 64;
    const padB = 52;
    const padT = 16;
    const padR = 16;
    g.clearRect(0, 0, W, H);
    const maxLoad = (STATIONS - 1) * model.config.offered;
    const gx = (load: number) => padL + (load / maxLoad) * (W - padL - padR);
    const gy = (u: number) => H - padB - u * (H - padB - padT);
    g.strokeStyle = '#4a453d';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(padL, padT);
    g.lineTo(padL, H - padB);
    g.lineTo(W - padR, H - padB);
    g.stroke();
    g.fillStyle = '#8d877c';
    g.font = '20px system-ui, sans-serif';
    for (const u of [0, 0.5, 1]) {
      g.fillText(`${u * 100}%`, 8, gy(u) + 7);
      g.strokeStyle = '#2f2b26';
      g.beginPath();
      g.moveTo(padL, gy(u));
      g.lineTo(W - padR, gy(u));
      g.stroke();
    }
    for (let k = 1; k < STATIONS; k++) {
      const load = k * model.config.offered;
      if (k % 2 === 1 || STATIONS < 8) g.fillText(`${Math.round(load * 100)}%`, gx(load) - 18, H - padB + 24);
    }
    g.fillText('offered load (stations sending × their share)', padL, H - 6);
    // everything offered gets through, up to the cable's capacity
    g.setLineDash([6, 6]);
    g.strokeStyle = '#6b655b';
    g.beginPath();
    g.moveTo(gx(0), gy(0));
    g.lineTo(gx(Math.min(1, maxLoad)), gy(Math.min(1, maxLoad)));
    if (maxLoad > 1) g.lineTo(gx(maxLoad), gy(1));
    g.stroke();
    g.setLineDash([]);
    // the current load
    const now = model.load * model.config.offered;
    g.strokeStyle = 'rgba(201, 162, 255, 0.5)';
    g.beginPath();
    g.moveTo(gx(now), padT);
    g.lineTo(gx(now), H - padB);
    g.stroke();
    // measured points
    const pts = model.points();
    g.strokeStyle = '#ffb347';
    g.lineWidth = 3;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(gx(p.load), gy(p.throughput)) : g.moveTo(gx(p.load), gy(p.throughput))));
    g.stroke();
    for (const p of pts) {
      g.fillStyle = '#ffb347';
      g.beginPath();
      g.arc(gx(p.load), gy(p.throughput), 6, 0, Math.PI * 2);
      g.fill();
      if (p.collided > 0.002) {
        g.fillStyle = '#ff5a5a';
        g.fillRect(gx(p.load) - 4, gy(p.collided), 8, Math.max(2, gy(0) - gy(p.collided)));
      }
    }
    g.fillStyle = '#e8e2d6';
    g.font = '20px system-ui, sans-serif';
    g.fillText('throughput', padL + 8, padT + 22);
    g.fillStyle = '#ff5a5a';
    g.fillText('▮ lost to collisions', padL + 130, padT + 22);
  };

  // your message
  const msgPanel = hud.panel({ title: 'Your message', corner: 'tl' });
  const setState = hud.readout(msgPanel, 'Your interface', 'idle');
  const setCols = hud.readout(msgPanel, 'Collisions', '0');
  const setLoad = hud.readout(msgPanel, 'Others sending', '0');
  const recv = h('div', { class: 'h3-recv' });
  msgPanel.append(h('div', { class: 'hud-label' }, 'Your friend’s screen'), recv);
  const sendBtn = hud.button(msgPanel, 'Send it to your friend', () => model.sendMessage(), { primary: true, title: 'Your station puts your message in a frame addressed to your friend’s station (space bar)' });
  msgPanel.append(
    h(
      'div',
      { class: 'h3-row' },
      h('button', { class: 'btn small', title: 'Stations 3 and 7 each send one frame at the same instant', onclick: () => model.twoAtOnce() }, 'Two at once'),
      h('button', { class: 'btn small', title: 'Every other station sends frames of its own', onclick: () => model.everyoneElse(true) }, 'Everyone sends'),
      h('button', { class: 'btn small', onclick: () => model.everyoneElse(false) }, 'All stop'),
    ),
  );
  const legend = hud.panel({ title: 'Inside', corner: 'bl' });
  legend.append(
    h(
      'div',
      { class: 'h3-hint' },
      'The cable’s jacket is open: each colour is one station’s signal on the centre conductor, spreading both ways at 0.77 c. Red: two signals on the same stretch, a collision. Orange: the jam a station sends after hearing one. The tags are each controller’s state.',
    ),
  );
  stage.keys.on(' ', { down: (e) => !e.repeat && model.sendMessage() });
  const onMode = (m: string) => (legend.style.display = m === 'inside' ? '' : 'none');
  stage.onMode(onMode);
  onMode(stage.mode);

  // sounds: a tick for a frame received whole, a crack for a collision heard at your tap
  const offSnd = [
    model.stations[YOU].port.collided.on(() => audio.play('relay', { volume: 0.25, pitch: 1.6 })),
    model.stations[FRIEND].port.frameReceived.on(() => audio.play('tick', { volume: 0.3 })),
  ];
  disposers.push(() => offSnd.forEach((f) => f()));

  // ---- every frame -------------------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  let graphAt = 0;
  return {
    frame() {
      const t = sim.now;
      nSig = 0;
      // each burst where it is on the cable now, and the jam at its end
      const spans: { b: Burst; lo: number; hi: number }[] = [];
      for (const b of model.segment.bursts) {
        for (const [lo, hi] of model.segment.extent(b, t)) {
          spans.push({ b, lo, hi });
          putSig(lo, hi, sigMats[(colourOf.get(b.port) ?? 0) % COLORS.length], SIG_R);
        }
        for (const [lo, hi] of jamSpans(b, t)) putSig(lo, hi, jamMat, SIG_R * 1.12);
      }
      // where two signals overlap: a collision
      for (let i = 0; i < spans.length; i++)
        for (let j = i + 1; j < spans.length; j++) {
          if (spans[i].b === spans[j].b) continue;
          const lo = Math.max(spans[i].lo, spans[j].lo);
          const hi = Math.min(spans[i].hi, spans[j].hi);
          if (hi > lo) putSig(lo, hi, hitMat, SIG_R * 1.25);
        }
      for (let i = nSig; i < sigs.length; i++) sigs[i].visible = false;

      // lamps, busy tags, hover
      for (const o of objs) {
        const p = o.s.port;
        const col = p.state === 'transmit' ? 0x3fe06a : p.state === 'jam' ? 0xff3030 : p.state === 'backoff' ? 0xffa53a : p.state === 'waiting' ? 0x4fb8ff : o.s.busy ? 0x9a7bff : 0x222222;
        o.lampMat.emissive.setHex(col);
        o.lampMat.color.setHex(col === 0x222222 ? 0x333333 : col);
        o.busyTag.el.style.visibility = o.s.busy ? 'visible' : 'hidden';
        o.group.scale.setScalar(hovered === o.s.index ? 1.06 : 1);
      }

      // the people and the screens
      const youNow = model.stations[YOU].port.state === 'idle' ? 'idle' : 'type';
      if (youNow !== youDoing) {
        youDoing = youNow;
        you.do(youNow as 'idle' | 'type');
      }
      const friendNow = model.received ? 'read' : 'idle';
      if (friendNow !== friendDoing) {
        friendDoing = friendNow;
        friend.do(friendNow as 'idle' | 'read');
      }
      const yp = model.stations[YOU].port;
      const ys = `${yp.state}|${yp.attempts}|${ctx.courier.message?.sent ?? 0}`;
      if (ys !== yourSig) {
        yourSig = ys;
        const m = ctx.courier.message;
        const lines = ['TO ' + model.stations[FRIEND].address, (m?.text ?? '').slice(0, 52)];
        if (yp.state !== 'idle') lines.push(`${yp.state.toUpperCase()}${yp.attempts ? ` (${yp.attempts} coll.)` : ''}`);
        drawScreen(yourScreen, lines);
      }
      if (model.received !== friendSig) {
        friendSig = model.received;
        drawScreen(friendScreen, ['FROM ' + model.stations[YOU].address, model.received || '…']);
      }

      const now = performance.now();
      if (now - hudAt > 100) {
        hudAt = now;
        const st = model.stats();
        const b = yp.lastBackoff;
        setState(yp.state === 'backoff' && b ? `backing off: ${b.slots} of 0–${b.range - 1} slots` : yp.state === 'waiting' ? 'waiting for a quiet cable' : yp.state === 'transmit' ? 'sending' : yp.state === 'jam' ? 'collision! jamming' : st.framesOut ? 'sent' : 'idle');
        setCols(`${st.collisions}${st.givenUp ? ` · given up ${st.givenUp}× and sent again` : ''}`);
        setLoad(`${model.load} of ${STATIONS - 1} · cable ${Math.round(st.recentThroughput * 100)}% good frames`);
        recv.textContent = model.received || '…';
        sendBtn.disabled = ctx.courier.allSent;
        if (stage.mode === 'inside') {
          for (const o of objs) {
            const p = o.s.port;
            const lb = p.lastBackoff;
            const text = p.state === 'backoff' && lb ? `backoff ${lb.slots}/0–${lb.range - 1}` : p.state === 'waiting' ? (p.carrier ? 'waiting: carrier' : 'waiting: gap') : p.state === 'transmit' ? 'sending' : p.state === 'jam' ? 'JAM' : 'idle';
            o.stateTag.set(text);
            o.stateTag.el.className = `stage-label inside-only h3-state ${p.state}`;
          }
        }
      }
      if (now - graphAt > 250) {
        graphAt = now;
        drawGraph();
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const m of sigMats) m.dispose();
      jamMat.dispose();
      hitMat.dispose();
    },
  };
}

/** A Xerox Alto at about 1:5: the portrait screen on its stand, the keyboard, the cabinet beside the desk. Returns the screen mesh. */
function buildAlto(g: THREE.Group): THREE.Mesh {
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.1), mat('h3-desk'));
  desk.position.set(0, 0.07, 0);
  const legGeo = new THREE.BoxGeometry(0.006, 0.07, 0.006);
  for (const [x, z] of [
    [-0.08, -0.045],
    [0.08, -0.045],
    [-0.08, 0.045],
    [0.08, 0.045],
  ]) {
    const leg = new THREE.Mesh(legGeo, mat('h3-desk'));
    leg.position.set(x, 0.035, z);
    g.add(leg);
  }
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.062, 0.07), mat('h3-alto'));
  cab.position.set(0.055, 0.031, -0.005);
  cab.castShadow = true;
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.08, 0.04), mat('h3-alto'));
  monitor.position.set(-0.01, 0.12, -0.02);
  monitor.castShadow = true;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.066), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.3 }));
  screen.position.set(-0.01, 0.12, 0.0005);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.006, 0.025), mat('h3-alto-dark'));
  kb.position.set(-0.01, 0.076, 0.03);
  const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.005, 0.012), mat('h3-alto-dark'));
  mouse.position.set(0.04, 0.076, 0.03);
  g.add(desk, cab, monitor, screen, kb, mouse);
  return screen;
}

/** An early-1980s workstation at about 1:5: a cabinet under the desk, a landscape screen, a keyboard. Returns the screen mesh. */
function buildWorkstation(g: THREE.Group): THREE.Mesh {
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.1), mat('h3-desk'));
  desk.position.set(0, 0.07, 0);
  const legGeo = new THREE.BoxGeometry(0.006, 0.07, 0.006);
  for (const [x, z] of [
    [-0.08, -0.045],
    [0.08, -0.045],
    [-0.08, 0.045],
    [0.08, 0.045],
  ]) {
    const leg = new THREE.Mesh(legGeo, mat('h3-desk'));
    leg.position.set(x, 0.035, z);
    g.add(leg);
  }
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.064, 0.075), mat('h3-ws'));
  cab.position.set(0.058, 0.032, -0.005);
  cab.castShadow = true;
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.064, 0.05), mat('h3-ws'));
  monitor.position.set(-0.01, 0.111, -0.022);
  monitor.castShadow = true;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.05), new THREE.MeshStandardMaterial({ color: 0x0b120d, roughness: 0.3 }));
  screen.position.set(-0.01, 0.111, 0.0035);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.006, 0.026), mat('h3-alto-dark'));
  kb.position.set(-0.01, 0.076, 0.03);
  g.add(desk, cab, monitor, screen, kb);
  return screen;
}
