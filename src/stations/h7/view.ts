/**
 * H7's bench: alder and birch, two VAX-11/780s running 4.2BSD (scale
 * models, about 1:5), on the lab's yellow Ethernet with a transceiver tap
 * for each; your VT100 in front of alder, your friend's in front of birch
 * (full size, their screens drawn from the terminals' own memory).
 *
 * Use: type on the terminal that has the keyboard (click a terminal to move
 * it there); each Ethernet frame lights the cable while it is on it, with
 * the TCP segment it carries written above. Inside: above each machine its
 * kernel's board: every process that holds a socket, its file descriptors,
 * and each socket joined to its TCP connection: the send buffer (written,
 * not yet acknowledged), the receive buffer (arrived in order, not yet
 * read), the connection's state and numbers, down to IP on il0.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { WireRun } from '../../parts/wire/view';
import { packetLabel } from '../../systems/net/tcpip';
import { bindGlassKeys, buildGlassTerminalView } from '../../systems/terminal/glass/view';
import { drawSocketBoard, type Socket } from '../../systems/unix/net';
import { CABLE_M, type H7Model, type Host } from './model';
import './h7.css';

defineMaterial('h7-vax', { color: 0xd9d6cc, metalness: 0.08, roughness: 0.55 });
defineMaterial('h7-vax-band', { color: 0x37306a, metalness: 0.15, roughness: 0.45 });
defineMaterial('h7-vax-dark', { color: 0x26262b, metalness: 0.25, roughness: 0.5 });
defineMaterial('h7-coax', { color: 0xe8c21e, metalness: 0.05, roughness: 0.55 });
defineMaterial('h7-xcvr', { color: 0x8a8f96, metalness: 0.35, roughness: 0.4 });
defineMaterial('h7-drop', { color: 0x4b4f56, metalness: 0.1, roughness: 0.7 });

const X_ALDER = -0.34;
const X_BIRCH = 0.34;
const Z_VAX = -0.52;
const COAX = { x0: -0.8, x1: 0.8, y: 0.012, z: -0.26 };
const TERM = { alder: { x: -0.66, z: 0.16, yaw: 0.55 }, birch: { x: 0.66, z: 0.16, yaw: -0.55 } };

export function buildSocketsView(ctx: ViewContext, model: H7Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'h7';
  stage.root.add(root);
  const offs: (() => void)[] = [];
  const runs: WireRun[] = [];

  // ---- the VAXes (scale models) -------------------------------------------------------------------------------------------------
  interface Vax {
    g: THREE.Group;
    lamps: THREE.MeshStandardMaterial[];
    port: THREE.Vector3;
    disk: THREE.Mesh;
  }
  const vax = (host: Host, x: number): Vax => {
    const g = new THREE.Group();
    g.name = host.name;
    // the CPU cabinet, an expansion cabinet, and an RP06 pack drive beside them
    const W = 0.15;
    const H = 0.34;
    const D = 0.16;
    const lamps: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 2; i++) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat('h7-vax'));
      cab.position.set(-W / 2 - 0.004 + i * (W + 0.004) - W / 2, H / 2, 0);
      cab.castShadow = true;
      cab.receiveShadow = true;
      cab.userData.casing = true;
      g.add(cab);
      const band = new THREE.Mesh(new THREE.BoxGeometry(W + 0.002, 0.035, D + 0.002), mat('h7-vax-band'));
      band.position.set(cab.position.x, H - 0.025, 0);
      g.add(band);
      if (i === 0) {
        // the console's control panel: a key switch and lamps
        const panel = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.04, 0.004), mat('h7-vax-dark'));
        panel.position.set(cab.position.x, H - 0.075, D / 2 + 0.002);
        g.add(panel);
        for (let j = 0; j < 5; j++) {
          const m = new THREE.MeshStandardMaterial({ color: 0x3a2e22, emissive: 0x000000, emissiveIntensity: 1.4, roughness: 0.4 });
          const l = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.003), m);
          l.position.set(cab.position.x - 0.04 + j * 0.02, H - 0.075, D / 2 + 0.005);
          g.add(l);
          lamps.push(m);
        }
      }
      // inside: boards in the card cage
      for (let j = 0; j < 4; j++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.004, H * 0.55, D * 0.8), new THREE.MeshStandardMaterial({ color: 0x2f6b3c, emissive: 0x0b2a14, emissiveIntensity: 0.5 }));
        b.position.set(cab.position.x - 0.045 + j * 0.03, H * 0.42, 0);
        g.add(b);
      }
    }
    const disk = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.14), mat('h7-vax'));
    disk.position.set(W + 0.08, 0.08, 0.01);
    disk.castShadow = true;
    disk.userData.casing = true;
    g.add(disk);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 24), mat('h7-vax-dark'));
    lid.position.set(disk.position.x, 0.166, 0.01);
    g.add(lid);
    g.position.set(x, 0, Z_VAX);
    root.add(g);
    stage.label(g, `${host.name}: a VAX-11/780, 4.2BSD\nil0 ${host.addr}`, { offset: [0, H + 0.06, 0], className: 'h7-machine', occlude: true });
    stage.tagPart(g, 'unix-kernel', () => kernelCard(host), {
      name: `${host.name}: a VAX-11/780 running 4.2BSD`,
      rule: 'The Unix kernel with TCP/IP inside it. A program makes a socket and gets a file descriptor; read and write on it move bytes through TCP’s buffers. The kernel’s TCP numbers the bytes, keeps each until it is acknowledged, and hands segments to IP, which puts them in Ethernet frames on il0.',
    });
    return { g, lamps, port: new THREE.Vector3(x - 0.08, 0.05, Z_VAX + D / 2), disk };
  };
  const vaxes = { alder: vax(model.alder, X_ALDER), birch: vax(model.birch, X_BIRCH) };

  const kernelCard = (h: Host): Record<string, unknown> => {
    const k = h.unix.kernel;
    return {
      processes: k.live.length,
      running: k.running ? `${k.running.pid} ${k.running.name}` : 'idle',
      sockets: h.inet.sockets.size,
      'remote logins (pseudo-terminals in use)': h.inet.ptys.filter((p) => p.masterOpen).length,
      'TCP segments sent / received': `${h.inet.tcp.connections.reduce((a, c) => a + c.stats.segmentsSent, 0)} / ${h.inet.tcp.connections.reduce((a, c) => a + c.stats.segmentsReceived, 0)}`,
    };
  };

  // ---- the Ethernet: the coax, a transceiver for each machine, a drop cable up to it ---------------------------------------------------
  const coaxLen = COAX.x1 - COAX.x0;
  const xAt = (m: number) => COAX.x0 + (m / CABLE_M) * coaxLen;
  const coax = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, coaxLen, 16), mat('h7-coax'));
  coax.rotation.z = Math.PI / 2;
  coax.position.set((COAX.x0 + COAX.x1) / 2, COAX.y, COAX.z);
  coax.name = 'cable';
  root.add(coax);
  for (const x of [COAX.x0, COAX.x1]) {
    const term = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 12), mat('h7-xcvr'));
    term.rotation.z = Math.PI / 2;
    term.position.set(x + (x < 0 ? -0.01 : 0.01), COAX.y, COAX.z);
    root.add(term);
  }
  stage.tagPart(coax, 'ethernet', () => ({ length: `${CABLE_M} m (drawn about 1:30)`, speed: '10 Mbit/s', 'frames sent': model.stats().frames }), {
    name: 'The lab’s Ethernet (H3)',
    rule: 'One coaxial cable, 10 Mbit/s. A machine sends when the cable is quiet; every tap hears every frame and keeps the ones addressed to it. Each frame here carries one IP datagram, and each datagram one TCP segment.',
  });
  const dropRuns: { host: Host; run: WireRun }[] = [];
  for (const h of model.hosts) {
    const tapX = xAt(h.name === 'alder' ? 12 : 38);
    const x = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.026), mat('h7-xcvr'));
    x.position.set(tapX, COAX.y + 0.008, COAX.z);
    root.add(x);
    stage.label(x, `${h.name}’s transceiver`, { inside: true, offset: [0, 0.03, 0], className: 'small' });
    const v = vaxes[h.name];
    const run = new WireRun({
      points: [
        [tapX, COAX.y + 0.01, COAX.z - 0.012],
        [tapX, 0.006, COAX.z - 0.08],
        [v.port.x, 0.006, v.port.z + 0.06],
        [v.port.x, v.port.y, v.port.z],
      ],
      current: () => (sim.now - lastFrameAt(h) < 3000 ? 0.02 : 0),
      iRef: 0.02,
      radius: 0.0035,
      smooth: true,
      material: 'h7-drop',
      color: FLOW.signal,
    });
    root.add(run.object);
    runs.push(run);
    dropRuns.push({ host: h, run });
  }
  const frameSeen = new Map<string, number>();
  const lastFrameAt = (h: Host) => frameSeen.get(h.name) ?? -1e12;
  offs.push(
    model.cable.burstStarted.on((b) => {
      frameSeen.set(String(b.port.node.address), sim.now);
      lastFrameText = `${b.port.node.address} → ${packetLabel(b.frame)}`;
      lastFrameEnd = sim.now;
      frameLabel.set(lastFrameText);
    }),
  );

  // frames on the cable: lit where the signal is, with the segment's label
  const glowMat = new THREE.MeshBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.85, toneMapped: false });
  const glows: THREE.Mesh[] = [];
  const glowAt = (i: number) => {
    while (glows.length <= i) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 1, 12), glowMat);
      m.rotation.z = Math.PI / 2;
      m.visible = false;
      root.add(m);
      glows.push(m);
    }
    return glows[i];
  };
  const frameLabelObj = new THREE.Object3D();
  frameLabelObj.position.set(0, COAX.y + 0.05, COAX.z);
  root.add(frameLabelObj);
  const frameLabel = stage.label(frameLabelObj, '', { className: 'h7-frame' });
  let lastFrameText = '';
  let lastFrameEnd = -1e12;

  // ---- the terminals ------------------------------------------------------------------------------------------------------------------
  const terms = model.hosts.map((h) => {
    const p = TERM[h.name];
    const v = buildGlassTerminalView({ stage, audio, sim }, h.vt, { name: `${h.name}-terminal`, volume: h.name === 'alder' ? 0.5 : 0.3, insideLabels: h.name === 'alder' });
    v.object.position.set(p.x, 0, p.z);
    v.object.rotation.y = p.yaw;
    root.add(v.object);
    stage.label(v.object, `${h.name === 'alder' ? 'Your' : 'Your friend’s'} VT100 on ${h.name}`, { offset: [0, 0.43, -0.2], occlude: true });
    const keys = bindGlassKeys(stage, sim, h.vt, { enabled: () => model.focus === h.name });
    // clicking a terminal gives it the keyboard
    offs.push(stage.interact(v.screen, { card: false, cursor: 'text', onClick: () => model.setFocus(h.name) }));
    // its serial line back to the machine
    const back = vaxes[h.name].port.clone().add(new THREE.Vector3(0.05, -0.04, 0));
    const run = new WireRun({
      points: [
        [p.x + (h.name === 'alder' ? -0.12 : 0.12), 0.01, p.z - 0.22],
        [p.x + (h.name === 'alder' ? -0.16 : 0.16), 0.006, p.z - 0.4],
        [back.x + 0.03, 0.006, back.z + 0.12],
        [back.x + 0.03, 0.02, back.z],
      ],
      current: () => (sim.now - Math.max(h.vt.line.toHost.since, h.vt.line.toTerminal.since) < 2_500 ? 0.02 : 0),
      iRef: 0.02,
      radius: 0.0022,
      smooth: true,
      material: 'enamel-black',
      color: FLOW.mark,
    });
    root.add(run.object);
    runs.push(run);
    return { h, v, keys };
  });

  // ---- people -------------------------------------------------------------------------------------------------------------------------
  // each person sits in front of their keyboard, off to the outer side (so the camera sees the screen past them)
  const seat = (t: { x: number; z: number; yaw: number }, side: number) => {
    const f = [Math.sin(t.yaw), Math.cos(t.yaw)];
    const r = [Math.cos(t.yaw), -Math.sin(t.yaw)];
    const p: [number, number, number] = [t.x + f[0] * 0.5 + side * r[0] * 0.34, 0, t.z + f[1] * 0.5 + side * r[1] * 0.34];
    const kx = t.x + f[0] * 0.3;
    const kz = t.z + f[1] * 0.3;
    return { p, yaw: Math.atan2(kx - p[0], kz - p[2]) };
  };
  const ys = seat(TERM.alder, -1);
  const you = people.figure({ name: 'you', role: 'seated', position: ys.p, scale: 1.4 }) as PersonFigureExt;
  you.face(ys.yaw, 0);
  you.do('type', { drive: () => (model.alder.vt.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });
  const fs = seat(TERM.birch, 1);
  const friend = people.figure({ name: 'your friend', role: 'seated', position: fs.p, scale: 1.4 }) as PersonFigureExt;
  friend.face(fs.yaw, 0);
  friend.do('type', { drive: () => (model.birch.vt.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) });

  // ---- Inside: each kernel's board --------------------------------------------------------------------------------------------------
  const BW = 0.66;
  const BH = 0.46;
  const boards = model.hosts.map((h) => {
    const s = stage.surface({ width: BW, height: BH, pxPerMetre: 1500, emissive: true, name: `${h.name}-board` });
    s.mesh.position.set(h.name === 'alder' ? X_ALDER : X_BIRCH, 0.68, Z_VAX - 0.02);
    s.mesh.rotation.x = -0.12;
    s.mesh.visible = false;
    root.add(s.mesh);
    return { h, s, dirty: true };
  });
  for (const b of boards) offs.push(b.h.inet.changed.on(() => (b.dirty = true)));

  // ---- HUD ------------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'Two VAXes, one Ethernet · 4.2BSD, 1983', corner: 'tr' });
  const setKeys = hud.readout(panel, 'Your keyboard types on', '');
  const setAlder = hud.readout(panel, 'alder', '');
  const setBirch = hud.readout(panel, 'birch', '');
  const setSeg = hud.readout(panel, 'Last segment', '');
  const row = document.createElement('div');
  row.className = 'hud-row';
  panel.append(row);
  const toAlder = hud.button(row, 'Type on alder', () => model.setFocus('alder'), { title: 'Your terminal, on alder (or click it)' });
  const toBirch = hud.button(row, 'Type on birch', () => model.setFocus('birch'), { title: 'Your friend’s terminal, on birch (or click it)' });
  const row2 = document.createElement('div');
  row2.className = 'hud-row';
  panel.append(row2);
  hud.button(row2, 'Send my message for me', () => model.adapter.carry?.(), { primary: true, title: 'You compile send.c (if it isn’t yet), run send birch, and type the message, then ^D' });
  // a handshake takes about a millisecond: slow the clock right down when the next one starts
  let armed = false;
  const slowBtn = hud.button(
    row2,
    'Slow motion at the next connection',
    () => {
      armed = !armed;
      slowBtn.classList.toggle('primary', armed);
    },
    { title: 'When a program next opens a connection (its SYN goes out), the clock drops to a millisecond a second: watch the handshake and the data in the Wire lens' },
  );
  for (const h of model.hosts) {
    offs.push(
      h.inet.tcp.events.on((e) => {
        if (!armed || e.what !== 'send' || !e.seg?.flags.syn || e.seg.flags.ack) return;
        armed = false;
        slowBtn.classList.remove('primary');
        ctx.clock.setSpeed(1 / 1000);
        hud.toast(`${h.name} opens a connection: slow motion, a millisecond a second. Watch the Wire lens.`, 4000);
      }),
    );
  }

  // ---- camera ---------------------------------------------------------------------------------------------------------------------------
  const front = (t: { x: number; z: number; yaw: number }, d: number, y: number): [number, number, number] => [t.x + Math.sin(t.yaw) * d, y, t.z + Math.cos(t.yaw) * d];
  stage.addView('The bench', { position: [0, 1.2, 1.65], target: [0, 0.14, -0.18] });
  stage.addView('Your terminal', { position: front(TERM.alder, 0.85, 0.5), target: [TERM.alder.x, 0.2, TERM.alder.z] });
  stage.addView('Your friend’s terminal', { position: front(TERM.birch, 0.85, 0.5), target: [TERM.birch.x, 0.2, TERM.birch.z] });
  stage.addView('The two machines', { position: [0, 0.62, 0.62], target: [0, 0.18, Z_VAX] });
  stage.addView('Inside: both kernels', { position: [0.13, 0.7, 0.5], target: [0.13, 0.66, Z_VAX] });
  // close up on each screen: straight in front of it
  root.updateMatrixWorld(true);
  for (const t of terms) {
    const c = t.v.object.localToWorld(t.v.spots.screen.clone());
    const yaw = TERM[t.h.name].yaw;
    const d = 0.3;
    stage.addView(t.h.name === 'alder' ? 'Your screen' : 'Your friend’s screen', { position: [c.x + Math.sin(yaw) * d, c.y + 0.03, c.z + Math.cos(yaw) * d], target: [c.x, c.y, c.z] });
  }
  stage.addView('Inside alder', { position: [X_ALDER, 0.72, 0.18], target: [X_ALDER, 0.67, Z_VAX] });
  stage.addView('Inside birch', { position: [X_BIRCH, 0.72, 0.18], target: [X_BIRCH, 0.67, Z_VAX] });
  stage.setView('The bench', false);

  const applyMode = (m: 'use' | 'inside') => {
    const inside = m === 'inside';
    for (const t of terms) t.v.setInside(inside);
    for (const r of runs) r.setInside(inside);
    for (const b of boards) {
      b.s.mesh.visible = inside;
      b.dirty = true;
    }
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  let boardAt = 0;
  return {
    frame(dt) {
      for (const t of terms) {
        t.keys.frame();
        t.v.update();
      }
      for (const r of runs) r.update(dt);
      // frames on the cable
      let i = 0;
      const now = sim.now;
      for (const b of model.cable.bursts) {
        for (const [a, z] of model.cable.extent(b, now)) {
          const g = glowAt(i++);
          const x0 = xAt(a);
          const x1 = xAt(z);
          g.visible = true;
          g.scale.set(1, Math.max(0.002, x1 - x0), 1);
          g.position.set((x0 + x1) / 2, COAX.y, COAX.z);
        }
      }
      for (; i < glows.length; i++) glows[i].visible = false;
      frameLabel.setVisible(now - lastFrameEnd < 400_000);
      // the machines' lamps: the processor busy, a frame in or out
      for (const h of model.hosts) {
        const v = vaxes[h.name];
        const busy = !!h.unix.kernel.running;
        const net = now - lastFrameAt(h) < 50_000;
        v.lamps.forEach((m, j) => m.emissive.setHex(j === 0 ? 0x33ff66 : j === 1 && busy ? 0xffb347 : j === 2 && net ? 0x6fd3ff : 0x000000));
      }
      const t = performance.now();
      if (stage.mode === 'inside' && t - boardAt > 160) {
        boardAt = t;
        for (const b of boards) {
          if (!b.dirty) continue;
          b.dirty = false;
          drawSocketBoard(b.s.ctx, b.s.canvas, b.h.inet, `${b.h.name}: the 4.2BSD kernel`);
          b.s.update();
        }
      }
      if (t - hudAt < 150) return;
      hudAt = t;
      setKeys(model.focus === 'alder' ? 'alder (your VT100)' : 'birch (your friend’s VT100)');
      toAlder.classList.toggle('primary', model.focus === 'alder');
      toBirch.classList.toggle('primary', model.focus === 'birch');
      setAlder(doing(model.alder));
      setBirch(doing(model.birch));
      setSeg(lastFrameText || '—');
    },
    dispose() {
      for (const off of offs) off();
      for (const t of terms) {
        t.keys.dispose();
        t.v.dispose();
      }
      for (const r of runs) r.dispose();
      glowMat.dispose();
      for (const b of model.hosts) void b;
    },
  };
}

/** What the person's terminal is running, in a few words. */
function doing(h: Host): string {
  const k = h.unix.kernel;
  const fg = k.live.filter((p) => p.tty?.name === 'tty00' && p.stat !== 'SZOMB').sort((a, b) => b.pid - a.pid)[0];
  if (!fg || fg.name === '-' || fg.name === 'getty') return 'getty: waiting for someone to log in';
  const sock = fg.fds.find((f) => f?.kind === 'socket');
  const what = fg.what ? ` (${fg.what})` : '';
  return `${fg.pid} ${fg.name}${sock ? ` · ${(sock.ops.target as Socket).describe()}` : ''}${what}`;
}
