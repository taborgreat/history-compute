/**
 * H9's bench. On the left, CERN: the black cube serving the Web (real size:
 * a foot each way), its screen showing each request as it comes and the
 * answer's first lines, raw, CR and LF shown; CERN's name server and its
 * gateway on CERN's Ethernet. On the right, your friend's site: their
 * machine and either a VT100 with the line-mode browser (v1) or a
 * workstation's screen with the graphical browser (v2), the site's name
 * server and gateway. At the back, the Internet: the backbones' gateway with
 * lines out to a root server and to the server for CH. Every packet moves
 * along its line or cable while it is on it.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { packetColor, packetLabel } from '../../systems/net/tcpip';
import { bindGlassKeys, buildGlassTerminalView } from '../../systems/terminal/glass/view';
import { drawSocketBoard, type SockEvent } from '../../systems/unix/net';
import type { H9Model } from './model';
import { YOUR_URL } from './pages';
import { WIN_H, WIN_W } from './window';
import { NAMES } from './world';
import './h9.css';

defineMaterial('h9-cube', { color: 0x161618, metalness: 0.35, roughness: 0.45 });
defineMaterial('h9-monitor', { color: 0x1c1c1f, metalness: 0.2, roughness: 0.5 });
defineMaterial('h9-box', { color: 0xbdb8ac, metalness: 0.12, roughness: 0.55 });
defineMaterial('h9-ns', { color: 0x4a5a6c, metalness: 0.2, roughness: 0.5 });
defineMaterial('h9-line', { color: 0x30302d, metalness: 0.1, roughness: 0.7 });
defineMaterial('h9-coax', { color: 0xe8c21e, metalness: 0.05, roughness: 0.55 });

type XZ = [number, number];
/** Where each node of the network stands on the bench. */
const AT: Record<string, XZ> = {
  INFO: [-0.88, -0.22],
  'CERN-NS': [-0.6, -0.6],
  'CERN-GW': [-0.36, -0.6],
  CORE: [0, -0.7],
  ROOT: [-0.18, -0.94],
  CH: [0.18, -0.94],
  'SITE-GW': [0.36, -0.6],
  'SITE-NS': [0.6, -0.6],
  WS: [0.92, -0.38],
};

export function buildWebView(ctx: ViewContext, model: H9Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'h9';
  stage.root.add(root);
  const offs: (() => void)[] = [];
  const disposables: { dispose(): void }[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- the network: boxes, lines, cables ----------------------------------------------------------------------------------------------
  const internet = new THREE.Group();
  internet.name = 'internet';
  root.add(internet);
  const box = (name: string, at: XZ, size: [number, number, number], look: string, label: string, cls = 'h9-ns', parent: THREE.Object3D = internet) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat(look));
    m.position.set(at[0], size[1] / 2, at[1]);
    m.castShadow = true;
    m.name = name;
    parent.add(m);
    stage.label(m, label, { offset: [0, size[1] / 2 + 0.035, 0], className: cls, occlude: true });
    return m;
  };
  box('core', AT.CORE, [0.14, 0.07, 0.1], 'h9-box', 'the Internet’s backbones\n(one gateway here)');
  const nsCard = (title: string, s: () => Record<string, unknown>, rule: string) => ({ title, s, rule });
  const servers = [
    { id: 'root', at: AT.ROOT, label: `${NAMES.root.name}\na root server`, ns: model.nameServers.root },
    { id: 'ch', at: AT.CH, label: `${NAMES.ch.name}\nfor CH.`, ns: model.nameServers.ch },
    { id: 'cern-ns', at: AT['CERN-NS'], label: `${NAMES.cernNs.name}\nfor CERN.CH.`, ns: model.nameServers.cern },
    { id: 'site-ns', at: AT['SITE-NS'], label: 'your friend’s site’s\nname server', ns: model.named },
  ];
  for (const s of servers) {
    const m = box(s.id, s.at, [0.07, 0.09, 0.07], 'h9-ns', s.label);
    const c = nsCard(s.label, () => ({ questions: s.ns.counts.queries, 'answered from its own zones': s.ns.counts.authoritative, 'sent elsewhere (referrals)': s.ns.counts.referrals, 'from its cache': s.ns.counts.fromCache, 'names cached': s.ns.resolver?.cache.entries().length ?? '—' }), 'A name server answers for its part of the tree, or says who does.');
    stage.tagPart(m, 'name-server', c.s, { name: s.label.replace('\n', ' '), rule: s.id === 'site-ns' ? 'Your friend’s site’s name server: it takes the browser’s question and asks down the tree itself (a root, then CH.’s server, then CERN’s), then keeps the answers for as long as each one’s time to live says.' : c.rule });
  }
  box('cern-gw', AT['CERN-GW'], [0.06, 0.05, 0.06], 'h9-box', 'CERN’s gateway');
  box('site-gw', AT['SITE-GW'], [0.06, 0.05, 0.06], 'h9-box', 'the site’s gateway');
  const wsBox = box('ws', AT.WS, model.version === 'v1' ? [0.16, 0.22, 0.16] : [0.18, 0.05, 0.16], 'h9-box', `your friend’s machine\n${NAMES.ws.addr}`, 'h9-machine', root);
  stage.tagPart(wsBox, 'unix-kernel', () => ({ processes: model.ws.unix.kernel.live.length, 'running now': model.ws.unix.kernel.running?.name ?? 'idle', sockets: model.ws.inet.sockets.size }), {
    name: 'Your friend’s machine',
    rule: 'Unix with TCP/IP in its kernel (H7). The browser is a process: it asks the resolver for the server’s address, opens a socket, connects to port 80, writes the request and reads the page.',
  });

  // lines to the backbones, and each site's Ethernet
  const top = (k: string, y = 0.025) => v3(AT[k][0], y, AT[k][1]);
  const lineOf = (a: string, b: string, look: string, r: number) => {
    const p0 = top(a);
    const p1 = top(b);
    const len = p0.distanceTo(p1);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat(look));
    m.position.copy(p0).add(p1).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(v3(0, 1, 0), p1.clone().sub(p0).normalize());
    root.add(m);
    return m;
  };
  lineOf('CERN-GW', 'CORE', 'h9-line', 0.003);
  lineOf('SITE-GW', 'CORE', 'h9-line', 0.003);
  lineOf('ROOT', 'CORE', 'h9-line', 0.003);
  lineOf('CH', 'CORE', 'h9-line', 0.003);
  lineOf('INFO', 'CERN-NS', 'h9-coax', 0.0045);
  lineOf('CERN-NS', 'CERN-GW', 'h9-coax', 0.0045);
  lineOf('WS', 'SITE-NS', 'h9-coax', 0.0045);
  lineOf('SITE-NS', 'SITE-GW', 'h9-coax', 0.0045);

  // packets: a small block moving along its line while it is on it
  const hops: { from: THREE.Vector3; to: THREE.Vector3; t0: number; t1: number; color: string; label: string }[] = [];
  offs.push(
    model.world.net.hopStarted.on((r) => {
      const a = AT[String(r.from)];
      const b = AT[String(r.to)];
      if (!a || !b) return;
      hops.push({ from: top(String(r.from), 0.04), to: top(String(r.to), 0.04), t0: r.t0, t1: r.t1, color: packetColor(r.packet) ?? '#6fd3ff', label: packetLabel(r.packet) });
      if (hops.length > 200) hops.splice(0, hops.length - 120);
    }),
  );
  const pMats = new Map<string, THREE.MeshBasicMaterial>();
  const pGeo = new THREE.BoxGeometry(0.022, 0.012, 0.012);
  const pMeshes: THREE.Mesh[] = [];
  const pMesh = (i: number, color: string) => {
    let m = pMats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      pMats.set(color, m);
    }
    while (pMeshes.length <= i) {
      const mesh = new THREE.Mesh(pGeo, m);
      root.add(mesh);
      pMeshes.push(mesh);
    }
    pMeshes[i].material = m;
    return pMeshes[i];
  };
  const lastPacket = new THREE.Object3D();
  lastPacket.position.set(0, 0.16, -0.66);
  root.add(lastPacket);
  const packetTag = stage.label(lastPacket, '', { className: 'h9-packet' });
  let packetShownAt = -1e12;

  // ---- CERN: the black cube, its screen and keyboard ----------------------------------------------------------------------------------
  const server = new THREE.Group();
  server.name = 'server';
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.305, 0.305, 0.305), mat('h9-cube'));
  cube.position.set(AT.INFO[0], 0.1525, AT.INFO[1]);
  cube.castShadow = true;
  cube.userData.casing = true;
  server.add(cube);
  const monitor = new THREE.Group();
  const mon = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 0.08), mat('h9-monitor'));
  mon.position.set(0, 0.26, 0);
  mon.castShadow = true;
  monitor.add(mon);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.12), mat('h9-monitor'));
  stand.position.set(0, 0.04, 0);
  monitor.add(stand);
  const logSurf = stage.surface({ width: 0.39, height: 0.29, pxPerMetre: 1800, emissive: true, name: 'server-screen' });
  logSurf.mesh.position.set(0, 0.26, 0.041);
  monitor.add(logSurf.mesh);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.15), mat('h9-monitor'));
  kb.position.set(0, 0.01, 0.2);
  monitor.add(kb);
  monitor.position.set(-0.5, 0, 0.18);
  monitor.rotation.y = 0.45;
  server.add(monitor);
  root.add(server);
  stage.label(cube, `info.cern.ch: the server\n${NAMES.server.addr} · CERN, Geneva`, { offset: [0, 0.22, 0], className: 'h9-machine', occlude: true });
  stage.tagPart(cube, 'unix-kernel', () => ({ requests: model.fetches.length, 'running now': model.server.unix.kernel.running?.name ?? 'idle', 'httpd processes': model.server.unix.kernel.live.filter((p) => p.name === 'httpd').length }), {
    name: 'The server: a black cube at CERN',
    rule: `Its Web server, httpd, listens on port 80. For each connection it forks a process that reads the request, finds the file under /usr/local/www, writes it back (${model.era.http === '0.9' ? 'HTTP/0.9: the document alone' : 'HTTP/1.0: a status line and headers first'}) and closes the connection.`,
  });

  // the server's screen: the HTTP conversation as text
  const log: { dir: 'in' | 'out'; text: string }[] = [];
  let logDirty = true;
  const raw = (s: string) => s.replace(/\r/g, '␍').replace(/\n/g, '␊\n');
  offs.push(
    model.server.inet.events.on((e: SockEvent) => {
      if (e.prog !== 'httpd' || !e.data) return;
      if (e.call === 'read') for (const l of raw(e.data).split('\n')) if (l) log.push({ dir: 'in', text: l });
      if (e.call === 'write') {
        const head = model.era.http === '1.0' ? e.data.slice(0, e.data.indexOf('\r\n\r\n') + 4) : '';
        for (const l of raw(head).split('\n')) if (l) log.push({ dir: 'out', text: l });
        log.push({ dir: 'out', text: `[${e.data.length - head.length} bytes: ${e.data.slice(head.length, head.length + 30).replace(/\s+/g, ' ')}…]` });
      }
      if (log.length > 60) log.splice(0, log.length - 40);
      logDirty = true;
    }),
  );
  const drawLog = () => {
    const g = logSurf.ctx;
    const c = logSurf.canvas;
    g.fillStyle = '#0c0c0e';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#d0d0d0';
    g.font = 'bold 22px ui-monospace, Menlo, Consolas, monospace';
    g.textBaseline = 'top';
    g.fillText(`httpd on info.cern.ch: port 80 (HTTP/${model.era.http})`, 16, 12);
    g.font = '17px ui-monospace, Menlo, Consolas, monospace';
    const lines = log.slice(-26);
    lines.forEach((l, i) => {
      g.fillStyle = l.dir === 'in' ? '#7ee081' : '#ffcf6e';
      g.fillText(`${l.dir === 'in' ? '→' : '←'} ${l.text}`.slice(0, 64), 16, 48 + i * 18.5);
    });
    if (!lines.length) {
      g.fillStyle = '#8a8a8a';
      g.fillText('waiting for a request…', 16, 48);
    }
    logSurf.update();
  };

  // ---- your friend's screen ----------------------------------------------------------------------------------------------------------
  const friendSpot = { x: 0.5, z: 0.18, yaw: -0.45 };
  let screenSurf: ReturnType<typeof stage.surface> | null = null;
  let termView: ReturnType<typeof buildGlassTerminalView> | null = null;
  let termKeys: ReturnType<typeof bindGlassKeys> | null = null;
  const friendScreen = new THREE.Group();
  friendScreen.position.set(friendSpot.x, 0, friendSpot.z);
  friendScreen.rotation.y = friendSpot.yaw;
  root.add(friendScreen);
  if (model.vt) {
    termView = buildGlassTerminalView({ stage, audio, sim }, model.vt, { name: 'friend-terminal', volume: 0.4 });
    friendScreen.add(termView.object);
    stage.label(termView.object, 'Your friend’s VT100: the line-mode browser', { offset: [0, 0.43, -0.2], occlude: true });
    termKeys = bindGlassKeys(stage, sim, model.vt);
  } else if (model.win) {
    const win = model.win;
    friendScreen.name = 'friend-screen';
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.4), mat('h9-box'));
    body.position.set(0, 0.24, -0.16);
    body.castShadow = true;
    friendScreen.add(body);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), mat('h9-box'));
    foot.position.set(0, 0.025, -0.14);
    friendScreen.add(foot);
    screenSurf = stage.surface({ width: 0.4, height: 0.3, pxPerMetre: WIN_W / 0.4, emissive: true, name: 'browser-screen', crisp: false });
    screenSurf.mesh.position.set(0, 0.25, 0.041);
    friendScreen.add(screenSurf.mesh);
    const kb2 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.14), mat('h9-box'));
    kb2.position.set(0, 0.01, 0.2);
    friendScreen.add(kb2);
    const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.08), mat('h9-box'));
    mouse.position.set(0.26, 0.01, 0.2);
    friendScreen.add(mouse);
    stage.label(body, 'Your friend’s workstation: a graphical browser', { offset: [0, 0.24, 0.1], occlude: true });
    const surf = screenSurf;
    offs.push(
      stage.interact(surf.mesh, {
        card: false,
        cursor: 'pointer',
        onClick: (e) => {
          if (!e.uv) return;
          const p = surf.toPixels(e.uv);
          const r = win.click(p.x * (WIN_W / surf.canvas.width), p.y * (WIN_H / surf.canvas.height));
          if (r === 'field') hud.toast('Type the address, then RETURN.', 2500);
        },
      }),
      stage.keys.on('*', {
        down: (e) => {
          if (win.typing === null) return;
          if (e.key === 'Enter') win.key('\r');
          else if (e.key === 'Backspace') win.key('\b');
          else if (e.key.length === 1) win.key(e.key);
          else return;
          e.preventDefault();
        },
      }),
    );
  }
  // the cable from your friend's screen to their machine
  const cablePts = [v3(friendSpot.x, 0.01, friendSpot.z - 0.2), v3(AT.WS[0], 0.01, AT.WS[1] + 0.12)];
  {
    const len = cablePts[0].distanceTo(cablePts[1]);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, len, 8), mat('h9-line'));
    m.position.copy(cablePts[0]).add(cablePts[1]).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(v3(0, 1, 0), cablePts[1].clone().sub(cablePts[0]).normalize());
    root.add(m);
  }
  const imgData = screenSurf ? screenSurf.ctx.createImageData(WIN_W, WIN_H) : null;
  let winVersion = -1;
  const paintWin = () => {
    const win = model.win;
    if (!win || !screenSurf || !imgData) return;
    if (win.version === winVersion) return;
    winVersion = win.version;
    const b = win.bitmap;
    const d = imgData.data;
    for (let y = 0; y < WIN_H; y++)
      for (let x = 0; x < WIN_W; x++) {
        const on = b.get(x, y);
        const i = (y * WIN_W + x) * 4;
        d[i] = on ? 20 : 216;
        d[i + 1] = on ? 20 : 214;
        d[i + 2] = on ? 24 : 204;
        d[i + 3] = 255;
      }
    const c = screenSurf.canvas;
    if (c.width === WIN_W && c.height === WIN_H) screenSurf.ctx.putImageData(imgData, 0, 0);
    else {
      const tmp = document.createElement('canvas');
      tmp.width = WIN_W;
      tmp.height = WIN_H;
      tmp.getContext('2d')!.putImageData(imgData, 0, 0);
      screenSurf.ctx.imageSmoothingEnabled = true;
      screenSurf.ctx.drawImage(tmp, 0, 0, c.width, c.height);
    }
    screenSurf.update();
  };

  // ---- people -------------------------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'seated', position: [-0.92, 0, 0.62], scale: 1.4 }) as PersonFigureExt;
  you.face(Math.atan2(-0.5 + 0.92, 0.3 - 0.62), 0);
  you.do('read');
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [0.92, 0, 0.62], scale: 1.4 }) as PersonFigureExt;
  friend.face(Math.atan2(0.5 - 0.92, 0.3 - 0.62), 0);
  friend.do(model.vt ? 'type' : 'read', model.vt ? { drive: () => (model.vt!.keyboard.held().some((k) => k.kind !== 'shift') ? 1 : 0) } : undefined);

  // ---- HUD -----------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: model.era.label, corner: 'tr' });
  const setShows = hud.readout(panel, 'Your friend’s browser shows', '');
  const setReq = hud.readout(panel, 'Last request', '');
  const setPkt = hud.readout(panel, 'On the wire', '');
  const row = document.createElement('div');
  row.className = 'hud-row';
  panel.append(row);
  hud.button(row, 'Publish my message for me', () => model.adapter.carry?.(), { primary: true, title: 'You write your message into your page on the server, with a link to your friend’s page; then you tell your friend its address and they fetch it' });
  const row2 = document.createElement('div');
  row2.className = 'hud-row';
  panel.append(row2);
  hud.button(row2, 'Give your friend the address', () => model.open(YOUR_URL), { title: `Your friend types ${YOUR_URL}` });
  hud.button(row2, 'Reload', () => model.reload(), { title: 'Your friend fetches the page again' });
  // a fetch is over in about a second: stop the clock when the next page is drawn, to read it all in the Wire lens
  const row3 = document.createElement('div');
  row3.className = 'hud-row';
  panel.append(row3);
  let stopArmed = false;
  let seenAtArm = 0;
  const stopBtn = hud.button(
    row3,
    'Stop the clock when the next page is drawn',
    () => {
      stopArmed = !stopArmed;
      seenAtArm = model.seen.length;
      stopBtn.classList.toggle('primary', stopArmed);
    },
    { title: 'Then open the Wire lens: the DNS questions, and the request and the answer as raw text inside the TCP segments' },
  );
  offs.push(
    model.changed.on(() => {
      if (!stopArmed || model.seen.length <= seenAtArm) return;
      stopArmed = false;
      stopBtn.classList.remove('primary');
      ctx.clock.setRunning(false);
      hud.toast('The page is drawn: the clock is stopped. The Wire lens has the whole fetch.', 4000);
    }),
  );

  // ---- camera ---------------------------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0, 1.25, 1.55], target: [0, 0.12, -0.25] });
  root.updateMatrixWorld(true);
  const sc = logSurf.mesh.getWorldPosition(new THREE.Vector3());
  stage.addView('The server', { position: [sc.x + Math.sin(0.45) * 0.58, sc.y + 0.05, sc.z + Math.cos(0.45) * 0.58], target: [sc.x, sc.y, sc.z] });
  const fsObj = screenSurf ? screenSurf.mesh : termView!.screen;
  const fc = fsObj.getWorldPosition(new THREE.Vector3());
  stage.addView('Your friend’s screen', { position: [fc.x + Math.sin(friendSpot.yaw) * (screenSurf ? 0.5 : 0.38), fc.y + 0.03, fc.z + Math.cos(friendSpot.yaw) * (screenSurf ? 0.5 : 0.38)], target: [fc.x, fc.y, fc.z] });
  stage.addView('The Internet', { position: [0, 0.72, 0.1], target: [0, 0.05, -0.68] });
  stage.setView('The bench', false);

  // Inside: each machine's processes, their descriptors and sockets, joined to TCP
  const boards = [
    { inet: model.server.inet, title: 'info.cern.ch: httpd and its sockets', x: -0.66 },
    { inet: model.ws.inet, title: `your friend’s machine: ${model.vt ? 'www' : 'the browser'} and its socket`, x: 0.66 },
  ].map((b) => {
    const s = stage.surface({ width: 0.62, height: 0.43, pxPerMetre: 1500, emissive: true, name: 'board' });
    s.mesh.position.set(b.x, 0.66, -0.42);
    s.mesh.rotation.x = -0.12;
    s.mesh.rotation.y = b.x < 0 ? 0.22 : -0.22;
    s.mesh.visible = false;
    root.add(s.mesh);
    const o = { ...b, s, dirty: true };
    offs.push(b.inet.changed.on(() => (o.dirty = true)));
    return o;
  });
  stage.addView('Inside: the two machines', { position: [0.12, 0.84, 1.08], target: [0.12, 0.6, -0.42] });
  let boardAt = 0;
  const drawBoards = () => {
    if (stage.mode !== 'inside' || performance.now() - boardAt < 160) return;
    boardAt = performance.now();
    for (const b of boards) {
      if (!b.dirty) continue;
      b.dirty = false;
      drawSocketBoard(b.s.ctx, b.s.canvas, b.inet, b.title);
      b.s.update();
    }
  };
  const applyMode = (m: 'use' | 'inside') => {
    termView?.setInside(m === 'inside');
    for (const b of boards) {
      b.s.mesh.visible = m === 'inside';
      b.dirty = true;
    }
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  let hudAt = 0;
  return {
    frame() {
      termKeys?.frame();
      termView?.update();
      paintWin();
      drawBoards();
      if (logDirty) {
        logDirty = false;
        drawLog();
      }
      // the packets
      const now = sim.now;
      let i = 0;
      for (const h of hops) {
        if (now < h.t0 || now > h.t1) continue;
        const f = (now - h.t0) / Math.max(1, h.t1 - h.t0);
        const m = pMesh(i++, h.color);
        m.visible = true;
        m.position.lerpVectors(h.from, h.to, f);
        if (now - packetShownAt > 120_000) {
          packetTag.set(h.label);
          packetShownAt = now;
        }
      }
      for (; i < pMeshes.length; i++) pMeshes[i].visible = false;
      packetTag.setVisible(now - packetShownAt < 600_000);
      const t = performance.now();
      if (t - hudAt < 150) return;
      hudAt = t;
      setShows(model.showing.url || '—');
      const f = model.fetches[model.fetches.length - 1];
      setReq(f ? f.request.split('\r\n')[0] : '—');
      setPkt(now - packetShownAt < 600_000 ? packetTag.el.textContent ?? '' : '—');
    },
    dispose() {
      for (const off of offs) off();
      termKeys?.dispose();
      termView?.dispose();
      pGeo.dispose();
      for (const m of pMats.values()) m.dispose();
      for (const d of disposables) d.dispose();
      void FLOW;
    },
  };
}
