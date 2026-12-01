/**
 * H8's bench: the domain name tree of 1 September 1987, laid out on a board
 * the way the tree goes, top to bottom: the four root servers at the back,
 * EXAMPLE.'s server in the middle, your friend's organization (two buildings)
 * at the front right, your lab (a workstation, the VAX running named, a
 * gateway) at the front left. One gateway in the middle stands for the
 * ARPANET; a line runs from it to every site, and every packet is drawn on
 * its line from its first bit leaving to its last bit arriving, labelled
 * (DNS questions yellow, referrals amber, answers green, mail blue). Gold
 * arcs above the board are the tree itself: which server hands which part of
 * the name on to which. Beside the VAX stands its cache, each record with its
 * TTL running down; in front, the old HOSTS.TXT. Scale models (about 1:8);
 * the people are figurines.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { dnsColor, dnsIn, dnsLabel, rrText, ttlText, TYPE } from '../../systems/net/dns';
import { packetColor, packetLabel } from '../../systems/net/tcpip';
import type { EthernetSegment, Link } from '../../systems/net';
import { h } from '../../ui/dom';
import type { H8Model } from './model';
import { LAB, ORG, ROOTS, TLD } from './world';
import './h8.css';

defineMaterial('h8-board', { color: 0x1e2a33, metalness: 0.05, roughness: 0.85 });
defineMaterial('h8-dec20', { color: 0x5b6c86, metalness: 0.15, roughness: 0.5 });
defineMaterial('h8-vax', { color: 0xc9c4b6, metalness: 0.12, roughness: 0.55 });
defineMaterial('h8-vax-trim', { color: 0x7a2f2a, metalness: 0.15, roughness: 0.5 });
defineMaterial('h8-gateway', { color: 0x2d3036, metalness: 0.25, roughness: 0.5 });
defineMaterial('h8-panel', { color: 0x1d2024, metalness: 0.3, roughness: 0.5 });
defineMaterial('h8-terminal', { color: 0xd8d0bb, metalness: 0.05, roughness: 0.55 });
defineMaterial('h8-coax', { color: 0xe8c21e, metalness: 0.05, roughness: 0.55 });
defineMaterial('h8-line', { color: 0x3a3d42, metalness: 0.1, roughness: 0.7 });
defineMaterial('h8-floor-old', { color: 0x3b3a33, metalness: 0, roughness: 0.9 });
defineMaterial('h8-floor-new', { color: 0x2f3a33, metalness: 0, roughness: 0.9 });

const BOARD = { w: 2.16, d: 1.2, cx: 0, cz: -0.04, y: 0.006 };
const Y = BOARD.y + 0.002;
const P = {
  core: [-0.08, -0.12] as [number, number],
  roots: [-0.56, -0.2, 0.16, 0.52].map((x) => [x, -0.5] as [number, number]),
  tld: [0.8, -0.22] as [number, number],
  orgGw: [0.4, 0.0] as [number, number],
  ns: [0.52, 0.27] as [number, number],
  hostOld: [0.7, 0.15] as [number, number],
  hostNew: [0.88, 0.15] as [number, number],
  friendTerm: [0.66, 0.44] as [number, number],
  labGw: [-0.42, 0.1] as [number, number],
  vax: [-0.64, 0.2] as [number, number],
  ws: [-0.9, 0.2] as [number, number],
  hostsTxt: [0.06, 0.36] as [number, number],
  cache: [-0.86, -0.46] as [number, number],
};
/** How long the machine takes to slide to its new building on the bench (sim time, µs). */
const MOVE_SHOW = 2e6;

export function buildDnsView(ctx: ViewContext, model: H8Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const w = model.world;
  const root = new THREE.Group();
  root.name = 'h8';
  stage.root.add(root);
  const disposers: (() => void)[] = [];
  const labels: { dispose(): void }[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- the board: the tree's rows, the buildings ------------------------------------------------------------------------------
  const base = new THREE.Mesh(new THREE.BoxGeometry(BOARD.w + 0.03, BOARD.y, BOARD.d + 0.03), mat('h8-board'));
  base.position.set(BOARD.cx, BOARD.y / 2, BOARD.cz);
  base.receiveShadow = true;
  root.add(base);
  const map = stage.surface({ width: BOARD.w, height: BOARD.d, pxPerMetre: 620, name: 'map' });
  map.mesh.rotation.x = -Math.PI / 2;
  map.mesh.position.set(BOARD.cx, BOARD.y + 0.0007, BOARD.cz);
  root.add(map.mesh);
  drawBoard(map.ctx, map.canvas);
  map.update();

  // ---- machines -----------------------------------------------------------------------------------------------------------------------
  interface Mach {
    g: THREE.Group;
    lamps: THREE.MeshStandardMaterial[];
    hgt: number;
    tag: ReturnType<typeof stage.label>;
  }
  const machine = (name: string, at: [number, number], look: string, text: string, size: [number, number, number] = [0.08, 0.14, 0.07], trim?: string): Mach => {
    const [wd, hgt, dp] = size;
    const g = new THREE.Group();
    g.name = name;
    const body = new THREE.Mesh(new THREE.BoxGeometry(wd, hgt, dp), mat(look));
    body.position.y = hgt / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.casing = true;
    g.add(body);
    if (trim) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(wd * 1.01, hgt * 0.12, dp * 1.01), mat(trim));
      t.position.y = hgt * 0.94;
      t.userData.casing = true;
      g.add(t);
    }
    const panel = new THREE.Mesh(new THREE.BoxGeometry(wd * 0.8, hgt * 0.14, 0.003), mat('h8-panel'));
    panel.position.set(0, hgt * 0.72, dp / 2 + 0.001);
    g.add(panel);
    const lamps: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000, emissiveIntensity: 1 });
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.005, 0.002), m);
      l.position.set(-wd * 0.3 + i * wd * 0.15, hgt * 0.72, dp / 2 + 0.003);
      g.add(l);
      lamps.push(m);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(wd * 0.7, hgt * 0.5, 0.004), new THREE.MeshStandardMaterial({ color: 0x2f5a3a, emissive: 0x0a2a14, emissiveIntensity: 0.6 }));
    board.position.set(0, hgt * 0.4, 0);
    board.name = `${name}-board`;
    g.add(board);
    g.position.set(at[0], Y, at[1]);
    root.add(g);
    const tag = stage.label(g, text, { offset: [0, hgt + 0.045, 0], className: 'h8-machine' });
    labels.push(tag);
    return { g, lamps, hgt, tag };
  };

  const rootsGroup = new THREE.Group();
  rootsGroup.name = 'roots';
  root.add(rootsGroup);
  const rootM = ROOTS.map((r, i) => {
    const m = machine(`root-${r.id}`, P.roots[i], r.os === 'TOPS-20' ? 'h8-dec20' : 'h8-vax', `${r.name}\n${r.addrs[0]}`, r.os === 'TOPS-20' ? [0.11, 0.15, 0.08] : [0.08, 0.15, 0.07], r.os === 'TOPS-20' ? undefined : 'h8-vax-trim');
    rootsGroup.attach(m.g);
    stage.tagPart(m.g, 'root-server', () => serverCard(model.roots[i]), {
      name: `${r.name}: a root server`,
      rule: `${r.place}. A ${r.cpu} running ${r.os} and ${r.software}. It holds the root zone: the root servers’ own addresses, and which servers answer for each top-level domain. Asked about HOST.EXAMPLE it doesn’t give the address; it refers the asker to EXAMPLE.’s server, with that server’s address (glue).`,
    });
    return m;
  });
  const tldM = machine('tld', P.tld, 'h8-vax', `${TLD.name}\n${TLD.addrs[0]}`, [0.08, 0.13, 0.07], 'h8-vax-trim');
  stage.tagPart(tldM.g, 'name-server', () => serverCard(model.tldNs), {
    name: `${TLD.name}: EXAMPLE.’s server (the bench’s own)`,
    rule: 'It holds the zone EXAMPLE.: its own records, and for each organization under it (LAB.EXAMPLE, HOST.EXAMPLE) the NS record naming that organization’s server and the server’s address. Asked about HOST.EXAMPLE, it refers the asker on.',
  });

  // your friend's organization
  const org = new THREE.Group();
  org.name = 'org';
  root.add(org);
  const orgGwM = machine('org-gw', P.orgGw, 'h8-gateway', `${ORG.gw.name}`, [0.06, 0.06, 0.06]);
  const nsM = machine('org-ns', P.ns, 'h8-vax', `${ORG.ns.name}\n${ORG.ns.addr}`, [0.07, 0.12, 0.06], 'h8-vax-trim');
  const hostM = machine('host', P.hostOld, 'h8-vax', `${ORG.host.name}\n${ORG.host.old}`, [0.07, 0.12, 0.06], 'h8-vax-trim');
  for (const m of [orgGwM, nsM, hostM]) org.attach(m.g);
  stage.tagPart(nsM.g, 'name-server', () => serverCard(model.orgNs), {
    name: `${ORG.ns.name}: HOST.EXAMPLE’s own server`,
    rule: 'It holds HOST.EXAMPLE’s zone and answers for it with authority (AA). When the machine moves, its system manager edits one line of this zone file, adds one to the serial, and reloads it: no other server in the tree changes.',
  });
  stage.tagPart(hostM.g, 'host', () => ({ name: ORG.host.name, address: model.hostAddr, moved: model.moved ? 'yes' : 'no', 'letters in the mailbox': model.mailbox.length }), {
    name: `${ORG.host.name}: your friend’s machine`,
    rule: 'A VAX running 4.3BSD; sendmail listens on TCP port 25 and puts letters in /usr/spool/mail/friend. In Use, click it to move it to the new building and its new address.',
  });
  stage.tagPart(orgGwM.g, 'gateway', () => ({ routes: model.world.org.gw.routeRows().map((r) => `${r.network}/${r.mask} → ${r.iface}`).join('; ') }), {
    name: `${ORG.gw.name}: the organization’s gateway`,
    rule: 'Joins the line from the ARPANET to the two buildings’ Ethernets: one class C network cut into two subnets (RFC 950, 1985), 203.0.113.0 to 127 in the old building and 128 to 255 in the new.',
  });

  // your lab
  const lab = new THREE.Group();
  lab.name = 'lab';
  root.add(lab);
  const labGwM = machine('lab-gw', P.labGw, 'h8-gateway', `${LAB.gw.name}`, [0.06, 0.06, 0.06]);
  const vaxM = machine('named', P.vax, 'h8-vax', `${LAB.vax.name}\n${LAB.vax.addr} · named`, [0.09, 0.16, 0.07], 'h8-vax-trim');
  const wsM = machine('workstation', P.ws, 'h8-terminal', `${LAB.ws.name}\n${LAB.ws.addr}`, [0.07, 0.05, 0.07]);
  for (const m of [labGwM, vaxM, wsM]) lab.attach(m.g);
  stage.tagPart(vaxM.g, 'name-server', () => ({ ...serverCard(model.named), 'records cached': model.cacheRows().length }), {
    name: `${LAB.vax.name}: the lab’s named (BIND, 4.3BSD)`,
    rule: 'Holds LAB.EXAMPLE, and looks up every other name for the machines of the lab: asked with RD set, it walks the tree from the root servers in named.ca, following each referral, and keeps every record it hears for its TTL. The next asker gets the answer from the cache, at once. Its small red button sends it SIGHUP: it reloads, and its cache is emptied.',
  });
  stage.tagPart(wsM.g, 'workstation', () => ({ address: LAB.ws.addr, resolver: 'the 4.3BSD stub: asks 192.0.2.2 with RD set', 'letters sent': model.letters.filter((l) => l.deliveredAt !== null).length }), {
    name: `${LAB.ws.name}: your workstation`,
    rule: 'A MicroVAX II running 4.3BSD. Its C library has no cache and never walks the tree: gethostbyname sends one question, RD set, to the name server in /etc/resolv.conf, and waits 4 s, then 8, 16, 32. sendmail then connects to the address it gets, port 25. Click its keyboard (or press Enter) to send.',
  });
  stage.tagPart(labGwM.g, 'gateway', () => ({ routes: model.world.lab.gw.routeRows().map((r) => `${r.network}/${r.mask} → ${r.iface}`).join('; ') }), {
    name: `${LAB.gw.name}: the lab’s gateway`,
    rule: 'Joins the lab’s Ethernet to its line to the ARPANET. Everything for another network goes this way.',
  });

  // the workstation's screen and keyboard
  const wsScreen = stage.surface({ width: 0.17, height: 0.128, pxPerMetre: 3000, emissive: true, name: 'ws-screen' });
  const monitor = new THREE.Group();
  monitor.name = 'ws-monitor';
  const mbody = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.145, 0.06), mat('h8-terminal'));
  mbody.position.set(0, 0.0725, -0.01);
  mbody.castShadow = true;
  monitor.add(mbody);
  wsScreen.mesh.position.set(0, 0.075, 0.0205);
  monitor.add(wsScreen.mesh);
  monitor.position.set(P.ws[0] + 0.02, Y, P.ws[1] + 0.09);
  monitor.rotation.y = 0.75;
  root.add(monitor);
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.05), mat('h8-terminal'));
  kb.name = 'ws-keyboard';
  kb.position.set(P.ws[0] + 0.1, Y + 0.006, P.ws[1] + 0.16);
  kb.rotation.y = 0.75;
  root.add(kb);
  stage.interact(kb, { cursor: 'pointer', card: false, onClick: () => send() });
  disposers.push(stage.keys.on('Enter', { down: () => send() }));

  // the restart button on the VAX
  const restartBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 14), glowMaterial(0xd9483b, 0.5));
  restartBtn.rotation.x = Math.PI / 2;
  restartBtn.position.set(P.vax[0] + 0.03, Y + 0.05, P.vax[1] + 0.037);
  restartBtn.name = 'restart-named';
  root.add(restartBtn);
  stage.interact(restartBtn, { cursor: 'pointer', card: false, onClick: () => restart() });
  stage.interact(hostM.g, { cursor: 'pointer', onClick: () => stage.mode === 'use' && move() });

  // the friend's terminal and screen
  const friendScreen = stage.surface({ width: 0.15, height: 0.112, pxPerMetre: 3000, emissive: true, name: 'friend-screen' });
  const fmon = new THREE.Group();
  const fbody = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.13, 0.055), mat('h8-terminal'));
  fbody.position.set(0, 0.065, -0.01);
  fbody.castShadow = true;
  fmon.add(fbody);
  friendScreen.mesh.position.set(0, 0.067, 0.0185);
  fmon.add(friendScreen.mesh);
  fmon.position.set(P.friendTerm[0], Y, P.friendTerm[1]);
  fmon.rotation.y = -0.35;
  root.add(fmon);

  // ---- the core and the lines --------------------------------------------------------------------------------------------------------
  const coreM = machine('core', P.core, 'h8-gateway', 'the ARPANET\nand its gateways', [0.1, 0.05, 0.08]);
  stage.tagPart(coreM.g, 'gateway', () => ({ 'datagrams passed on': model.world.core.counts.forwarded }), {
    name: 'The ARPANET and its gateways (one box on the bench)',
    rule: 'Stands for everything between the sites: the ARPANET’s IMPs and the gateways to the MILNET and the campus networks. It passes each datagram on toward its destination network; it knows nothing of names.',
  });
  interface LineDraw {
    link: Link;
    curve: THREE.CatmullRomCurve3;
  }
  const lineDraws: LineDraw[] = [];
  const corePt = v3(P.core[0], Y + 0.01, P.core[1]);
  const lineTo = (link: Link, at: [number, number], lift = 0.01) => {
    const end = v3(at[0], Y + lift, at[1] + 0.045);
    const mid = corePt.clone().lerp(end, 0.5);
    mid.y += 0.03;
    const curve = new THREE.CatmullRomCurve3([corePt.clone(), mid, end]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.0022, 6), mat('h8-line'));
    tube.name = `line-${link.name}`;
    root.add(tube);
    lineDraws.push({ link, curve });
  };
  w.roots.forEach((r, i) => lineTo(r.line, P.roots[i]));
  lineTo(w.tld.line, P.tld);
  lineTo(w.lab.line, P.labGw);
  lineTo(w.org.line, P.orgGw);

  // the Ethernets: yellow coax with the signal glowing where it is
  interface Cable {
    seg: EthernetSegment;
    x0: number;
    x1: number;
    z: number;
  }
  const cables: Cable[] = [
    { seg: w.lab.cable, x0: -0.98, x1: -0.38, z: 0.35 },
    { seg: w.org.oldCable, x0: 0.4, x1: 0.77, z: 0.34 },
    { seg: w.org.newCable, x0: 0.8, x1: 1.02, z: 0.34 },
  ];
  for (const c of cables) {
    const len = c.x1 - c.x0;
    const coax = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 12), mat('h8-coax'));
    coax.rotation.z = Math.PI / 2;
    coax.position.set((c.x0 + c.x1) / 2, Y + 0.004, c.z);
    root.add(coax);
  }
  const drop = (from: [number, number], cable: Cable, dx = 0) => {
    const x = from[0] + dx;
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(x, Y + 0.004, cable.z), v3(x, Y + 0.004, (cable.z + from[1]) / 2 + 0.03), v3(x, Y + 0.02, from[1] + 0.035)]), 12, 0.0017, 6), mat('rubber')));
  };
  drop(P.ws, cables[0]);
  drop(P.vax, cables[0]);
  drop(P.labGw, cables[0]);
  drop(P.ns, cables[1]);
  drop(P.orgGw, cables[1], 0.01);
  drop([0.84, P.orgGw[1]], cables[2]);
  const glowPool: THREE.Mesh[] = [];
  const glowFor = (i: number) => {
    while (glowPool.length <= i) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 1, 10), new THREE.MeshStandardMaterial({ color: 0x6fd3ff, emissive: 0x6fd3ff, emissiveIntensity: 1.1, transparent: true, opacity: 0.8 }));
      m.rotation.z = Math.PI / 2;
      m.frustumCulled = false;
      root.add(m);
      glowPool.push(m);
    }
    return glowPool[i];
  };

  // ---- the tree: gold arcs from each zone's servers to the servers it hands a part of the name on to -------------------------------------
  interface Arc {
    zone: string;
    mesh: THREE.Mesh;
    material: THREE.MeshStandardMaterial;
  }
  const arcs: Arc[] = [];
  const treeGroup = new THREE.Group();
  treeGroup.name = 'tree';
  root.add(treeGroup);
  const arc = (zone: string, from: THREE.Vector3, to: THREE.Vector3, text: string, at = 0.5) => {
    const mid = from.clone().lerp(to, 0.5);
    mid.y += 0.2;
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const material = new THREE.MeshStandardMaterial({ color: 0xe8c35a, emissive: 0xb88a20, emissiveIntensity: 0.35, transparent: true, opacity: 0.55 });
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.0028, 6), material);
    treeGroup.add(mesh);
    arcs.push({ zone, mesh, material });
    const p = curve.getPoint(at);
    labels.push(stage.label(treeGroup, text, { offset: [p.x, p.y + 0.008, p.z], className: 'h8-arc' }));
  };
  const rootTop = v3((P.roots[0][0] + P.roots[3][0]) / 2, 0.26, P.roots[0][1]);
  const tldTop = v3(P.tld[0], Y + 0.2, P.tld[1]);
  arc('', rootTop, tldTop, 'EXAMPLE. → NS.NIC.EXAMPLE', 0.55);
  arc('EXAMPLE', tldTop, v3(P.ns[0], Y + 0.19, P.ns[1]), 'HOST.EXAMPLE → NS.HOST', 0.72);
  arc('EXAMPLE', tldTop, v3(P.vax[0], Y + 0.23, P.vax[1]), 'LAB.EXAMPLE → VAX.LAB', 0.5);
  const rootSign = stage.label(rootsGroup, 'the root  ( . )', { offset: [rootTop.x, 0.33, rootTop.z], className: 'h8-sign' });
  labels.push(rootSign);

  // ---- Inside: what each server holds (its zone file's lines), and what the workstation knows -------------------------------------------------
  const zonePlaque = (m: Mach, text: () => string, lift = 0.12) => {
    const l = stage.label(m.g, text(), { offset: [0, m.hgt + lift, 0], className: 'h8-zone', inside: true });
    labels.push(l);
    return { l, text };
  };
  /** A zone's records at some names, one line each, as a zone file writes them. */
  const recs = (which: 'root' | 'example' | 'host' | 'lab', names: string[], types: number[]) => () => {
    const z = model.zone(which);
    return names
      .flatMap((n) => z.find(n).filter((r) => types.includes(r.type)))
      .map((r) => rrText(z.served(r)).replace(/\s+/g, ' '))
      .join('\n');
  };
  const plaques = [
    zonePlaque(rootM[0], () => 'the root zone (every root server):\n' + recs('root', ['EXAMPLE', 'NS.NIC.EXAMPLE'], [TYPE.NS, TYPE.A])(), 0.17),
    zonePlaque(tldM, () => 'EXAMPLE.:\n' + recs('example', ['HOST.EXAMPLE', 'NS.HOST.EXAMPLE', 'LAB.EXAMPLE', 'VAX.LAB.EXAMPLE'], [TYPE.NS, TYPE.A])()),
    zonePlaque(nsM, () => `HOST.EXAMPLE (serial ${model.zone('host').serial}):\n` + recs('host', ['HOST.EXAMPLE'], [TYPE.NS, TYPE.A])()),
    zonePlaque(vaxM, () => `named: LAB.EXAMPLE, and a cache of ${model.cacheRows().length} record${model.cacheRows().length === 1 ? '' : 's'}`),
    zonePlaque(wsM, () => model.files.resolvConf.trim()),
  ];

  // ---- the cache board: every record named holds, its TTL running down ----------------------------------------------------------------------
  const cacheStand = new THREE.Group();
  cacheStand.name = 'cache';
  const cacheBoard = stage.surface({ width: 0.4, height: 0.27, pxPerMetre: 1800, emissive: true, name: 'cache-board' });
  cacheBoard.mesh.position.set(0, 0.2, 0);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.29, 0.01), mat('h8-panel'));
  frame.position.set(0, 0.2, -0.006);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.07, 0.01), mat('h8-panel'));
  legL.position.set(-0.17, 0.035, -0.006);
  const legR = legL.clone();
  legR.position.x = 0.17;
  cacheStand.add(frame, cacheBoard.mesh, legL, legR);
  cacheStand.position.set(P.cache[0], Y, P.cache[1]);
  cacheStand.rotation.y = 0.18;
  root.add(cacheStand);
  stage.tagPart(cacheStand, 'dns-cache', () => ({ records: model.cacheRows().length, 'HOST.EXAMPLE': model.cacheSays() ? `${model.cacheSays()!.addr}, ${ttlText(model.cacheSays()!.left)} left` : 'not cached' }), {
    name: 'named’s cache (on the lab’s VAX)',
    rule: 'Every record named has heard, kept for its TTL: a referral’s NS records and their addresses, and the answers. Each counts down on the clock and is forgotten at zero; until then, named gives it out without asking anyone, even if the record has since changed at its source.',
  });
  // a cord from the cache board to the VAX, so it reads as the VAX's
  root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(P.cache[0] + 0.1, Y + 0.004, P.cache[1] + 0.03), v3(P.vax[0] - 0.08, Y + 0.004, P.vax[1] - 0.3), v3(P.vax[0], Y + 0.02, P.vax[1] - 0.036)]), 24, 0.0015, 6), mat('rubber')));

  // ---- HOSTS.TXT: a printout on a stand -------------------------------------------------------------------------------------------------------
  const hosts = new THREE.Group();
  hosts.name = 'hosts-txt';
  const stack = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.03, 0.15), mat('paper'));
  stack.position.set(0, 0.015, 0.04);
  stack.castShadow = true;
  const sheet = stage.surface({ width: 0.3, height: 0.2, pxPerMetre: 2000, name: 'hosts-sheet' });
  sheet.mesh.position.set(0, 0.11, -0.03);
  sheet.mesh.rotation.x = -0.45;
  const easel = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.21, 0.006), mat('walnut'));
  easel.position.set(0, 0.108, -0.034);
  easel.rotation.x = -0.45;
  hosts.add(stack, easel, sheet.mesh);
  hosts.position.set(P.hostsTxt[0], Y, P.hostsTxt[1]);
  root.add(hosts);
  stage.tagPart(hosts, 'hosts-txt', () => ({ 'HOST.EXAMPLE': model.hostsSays() ?? 'not listed', entries: model.hostsTxt.entries.length }), {
    name: 'HOSTS.TXT: the old way',
    rule: 'One table of every host’s name and address, kept by the NIC at SRI and fetched by every site by FTP (RFC 608, 1974; the format of RFC 952, 1985). A new machine, or a moved one, was known only once the NIC had changed the table and each site had fetched it again.',
  });

  // ---- packets on the lines -------------------------------------------------------------------------------------------------------------------
  interface Block {
    mesh: THREE.Mesh;
    material: THREE.MeshStandardMaterial;
    tag: THREE.Sprite;
    key: string;
  }
  const blocks: Block[] = [];
  const blockGeo = new THREE.BoxGeometry(0.026, 0.014, 0.014);
  const texCache = new Map<string, THREE.CanvasTexture>();
  const textTexture = (text: string, color: string) => {
    const key = text + color;
    let t = texCache.get(key);
    if (!t) {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 40;
      const g = c.getContext('2d')!;
      g.font = 'bold 19px ui-monospace, Consolas, monospace';
      const wpx = Math.min(316, g.measureText(text).width + 14);
      g.fillStyle = 'rgba(20,18,15,0.86)';
      g.beginPath();
      g.roundRect((320 - wpx) / 2, 3, wpx, 34, 7);
      g.fill();
      g.fillStyle = color;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 160, 21);
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      texCache.set(key, t);
      if (texCache.size > 300) {
        const first = texCache.keys().next().value as string;
        texCache.get(first)?.dispose();
        texCache.delete(first);
      }
    }
    return t;
  };
  const getBlock = (i: number): Block => {
    while (blocks.length <= i) {
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 });
      const mesh = new THREE.Mesh(blockGeo, material);
      mesh.frustumCulled = false;
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
      tag.scale.set(0.19, 0.024, 1);
      tag.renderOrder = 10;
      tag.frustumCulled = false;
      root.add(mesh, tag);
      blocks.push({ mesh, material, tag, key: '' });
    }
    return blocks[i];
  };
  const shortLabel = (pk: Parameters<typeof packetLabel>[0]): { text: string; color: string } => {
    const d = dnsIn(pk);
    if (d) return { text: `DNS ${dnsLabel(d)}`, color: dnsColor(d) };
    return { text: packetLabel(pk), color: packetColor(pk) ?? '#6fd3ff' };
  };

  // ---- people ------------------------------------------------------------------------------------------------------------------------------
  const you = people.figure({ name: 'you', role: 'seated', position: [P.ws[0] + 0.21, 0, P.ws[1] + 0.25], scale: 1 });
  you.setSeated(true, 'chair');
  you.object.rotation.y = Math.PI + 0.75;
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [P.friendTerm[0] + 0.07, 0, P.friendTerm[1] + 0.14], scale: 1 });
  friend.setSeated(true, 'chair');
  friend.object.rotation.y = Math.PI - 0.35;
  // the system manager comes only to move the machine
  const manager = people.figure({ name: 'the system manager', position: [P.hostOld[0] + 0.02, 0, P.hostOld[1] + 0.1], scale: 1 });
  manager.object.rotation.y = Math.PI / 2;
  manager.setVisible(false);
  let youDoing = '';
  let friendDoing = '';
  let managerMoved = false;
  let readSeen = 0;

  // ---- cameras ----------------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.06, 1.22, 1.36], target: [0.06, 0.0, -0.13] });
  stage.addView('Your lab', { position: [-0.98, 0.42, 0.78], target: [-0.74, 0.1, 0.18] });
  stage.addView('The cache', { position: [-0.74, 0.34, 0.2], target: [-0.86, 0.2, -0.46] });
  stage.addView('The root servers', { position: [-0.05, 0.55, 0.32], target: [-0.05, 0.1, -0.5] });
  stage.addView('EXAMPLE.', { position: [0.62, 0.45, 0.3], target: [0.74, 0.08, -0.24] });
  stage.addView('Your friend’s organization', { position: [0.72, 0.52, 0.98], target: [0.72, 0.06, 0.2] });
  stage.addView('HOSTS.TXT', { position: [0.06, 0.42, 0.78], target: [0.06, 0.1, 0.33] });
  stage.setView('Overview', false);

  // ---- HUD ----------------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'DNS · 1 September 1987', corner: 'tr', className: 'h8-panel' });
  const setLetter = hud.readout(panel, 'Your letter', '');
  const setLookup = hud.readout(panel, 'The lookup', '');
  const setHost = hud.readout(panel, 'HOST.EXAMPLE is at', '');
  const setCache = hud.readout(panel, 'The lab’s cache says', '');
  const setHosts = hud.readout(panel, 'HOSTS.TXT says', '');
  const row = h('div', { class: 'h8-hud-row' });
  const sendBtn = h('button', { class: 'btn small primary', title: 'Mail your message to friend@HOST.EXAMPLE (Enter)', onclick: () => send() }, 'Send your message');
  const moveBtn = h('button', { class: 'btn small', title: 'Your friend’s system manager moves HOST.EXAMPLE to the new building and a new address', onclick: () => move() }, 'Move HOST.EXAMPLE');
  const restartBtnHud = h('button', { class: 'btn small', title: 'kill -HUP named: the lab’s name server reloads its files, and all its cached data is lost', onclick: () => restart() }, 'Restart named');
  row.append(sendBtn, moveBtn, restartBtnHud);
  panel.append(row);

  function send(): void {
    const l = model.sendMessage();
    if (!l) hud.toast(model.letters.some((x) => x.deliveredAt === null) ? 'Your letter is still in sendmail’s hands.' : 'Nothing left to send.', 2200);
    else audio.play('key-down', { volume: 0.3 });
  }
  function move(): void {
    if (!model.moveHost()) {
      hud.toast('HOST.EXAMPLE has already moved.', 2000);
      return;
    }
    audio.play('thunk', { volume: 0.3 });
    hud.toast(`HOST.EXAMPLE moves to the new building: ${ORG.host.old} → ${ORG.host.new}. One line changes, in NS.HOST.EXAMPLE’s zone file.`, 4200);
  }
  function restart(): void {
    model.restartNamed();
    audio.play('relay', { volume: 0.3 });
    hud.toast('named restarted on the lab’s VAX: its cache is empty, so the next lookup walks the tree again.', 3200);
  }

  // ---- cards ----------------------------------------------------------------------------------------------------------------------------------
  function serverCard(s: H8Model['named']): Record<string, unknown> {
    const z = s.zones.map((x) => `${x.origin || '.'} (serial ${x.serial})`).join(', ');
    return { zones: z || 'none', 'questions answered': s.counts.queries, referrals: s.counts.referrals, 'with authority': s.counts.authoritative, ...(s.recursive ? { 'by recursion': s.counts.recursions, 'from its cache': s.counts.fromCache } : {}) };
  }

  // ---- drawing ------------------------------------------------------------------------------------------------------------------------------
  function drawBoard(g: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void {
    const W = canvas.width;
    const H = canvas.height;
    const sx = (x: number) => ((x - (BOARD.cx - BOARD.w / 2)) / BOARD.w) * W;
    const sz = (z: number) => ((z - (BOARD.cz - BOARD.d / 2)) / BOARD.d) * H;
    g.fillStyle = '#1b2630';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(160,190,210,0.07)';
    g.lineWidth = 1;
    for (let x = 0; x < W; x += 31) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let y = 0; y < H; y += 31) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    const band = (z0: number, z1: number, text: string, color: string) => {
      g.fillStyle = color;
      g.fillRect(0, sz(z0), W, sz(z1) - sz(z0));
      g.fillStyle = 'rgba(235,225,200,0.5)';
      g.font = 'bold 22px ui-sans-serif, system-ui, sans-serif';
      g.fillText(text, 14, sz(z0) + 28);
    };
    band(-0.64, -0.36, 'THE ROOT  ( . )', 'rgba(232,195,90,0.06)');
    band(-0.32, -0.08, 'TOP LEVEL  ( EXAMPLE. )', 'rgba(232,195,90,0.035)');
    const area = (x0: number, z0: number, x1: number, z1: number, text: string, fill: string) => {
      g.fillStyle = fill;
      g.strokeStyle = 'rgba(235,225,200,0.28)';
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(sx(x0), sz(z0), sx(x1) - sx(x0), sz(z1) - sz(z0), 10);
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(235,225,200,0.6)';
      g.font = '17px ui-sans-serif, system-ui, sans-serif';
      g.fillText(text, sx(x0) + 8, sz(z1) - 10);
    };
    area(0.36, -0.04, 1.06, 0.53, 'ORGANIZATION  HOST.EXAMPLE', 'rgba(60,70,60,0.25)');
    area(0.44, 0.08, 0.78, 0.47, 'old building · .0–127', 'rgba(90,85,70,0.3)');
    area(0.8, 0.08, 1.03, 0.47, 'new building · .128–255', 'rgba(70,95,80,0.3)');
    area(-1.06, 0.02, -0.36, 0.53, 'YOUR LAB  LAB.EXAMPLE · 192.0.2', 'rgba(60,65,80,0.3)');
    // the legend, top right
    const legend: [string, string][] = [
      ['#ffe066', 'a question'],
      ['#ffb347', 'a referral: ask them'],
      ['#7ee081', 'an answer'],
      ['#6fd3ff', 'the mail (TCP)'],
    ];
    legend.forEach(([c, t], i) => {
      const x = sx(0.5) + (i % 2) * 190;
      const y = sz(-0.585) + Math.floor(i / 2) * 22;
      g.fillStyle = c;
      g.fillRect(x, y - 12, 18, 12);
      g.fillStyle = 'rgba(235,225,200,0.65)';
      g.font = '15px ui-sans-serif, system-ui, sans-serif';
      g.fillText(t, x + 24, y);
    });
  }

  const drawCache = () => {
    const { ctx: g, canvas } = cacheBoard;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#0d1410';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#9ff0b0';
    g.font = 'bold 26px ui-monospace, Consolas, monospace';
    g.fillText('named’s cache · VAX.LAB.EXAMPLE', 16, 34);
    const rows = model.cacheRows();
    g.font = '21px ui-monospace, Consolas, monospace';
    if (!rows.length) {
      g.fillStyle = '#7fae8a';
      g.fillText('empty: it knows only the root servers', 16, 80);
      g.fillText('(named.ca, read when it starts)', 16, 108);
    }
    const shown = rows.slice(-11);
    const cut = (x: string, n: number) => (x.length > n ? x.slice(0, n - 1) + '…' : x);
    g.font = '19px ui-monospace, Consolas, monospace';
    shown.forEach((r, i) => {
      const y = 70 + i * 36;
      const frac = r.ttl > 0 ? r.left / r.ttl : 0;
      const isHost = r.name.toUpperCase() === 'HOST.EXAMPLE' && r.type === 'A';
      g.fillStyle = isHost ? (model.moved && r.data !== model.hostAddr ? '#ff9b8f' : '#ffe9a6') : '#cfe8d6';
      g.fillText(cut(r.name, 15), 14, y);
      g.fillText(r.type, 200, y);
      g.fillText(cut(r.data, 17), 245, y);
      // the countdown: a bar that empties, and the time left
      g.fillStyle = '#23352a';
      g.fillRect(W - 250, y - 15, 90, 13);
      g.fillStyle = frac > 0.25 ? '#4caf6a' : '#e0a33c';
      g.fillRect(W - 250, y - 15, 90 * frac, 13);
      g.fillStyle = '#cfe8d6';
      g.font = '18px ui-monospace, Consolas, monospace';
      g.fillText(ttlText(r.left), W - 152, y);
      g.font = '19px ui-monospace, Consolas, monospace';
    });
    g.fillStyle = '#6f8f78';
    g.font = '18px ui-monospace, Consolas, monospace';
    g.fillText(`+ named.ca: ${model.named.resolver!.cache.hintEntries().filter((e) => e.rr.type === 2).length} root servers, kept for good`, 16, H - 14);
    cacheBoard.update();
  };

  const wrap = (s: string, n: number): string[] => {
    const out: string[] = [];
    let t = s;
    while (t.length > n) {
      out.push(t.slice(0, n));
      t = '  ' + t.slice(n);
    }
    out.push(t);
    return out;
  };
  const drawWs = () => {
    const { ctx: g, canvas } = wsScreen;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#071209';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#7ef59a';
    g.font = '17px ui-monospace, Consolas, monospace';
    const lines: string[] = [];
    for (const m of model.mailLines.slice(-14)) lines.push(...wrap(m.dir === 'out' && /^[A-Z]{4}|^\./.test(m.line) && !m.line.startsWith('friend') ? `>>> ${m.line}` : m.line, 44));
    const l = model.lookups[model.lookups.length - 1];
    if (l && l.t1 === null) lines.push(`(asking ${LAB.vax.name} for ${l.name}…)`);
    const tail = lines.slice(-15);
    if (!tail.length) tail.push('% ', '', 'Press Send (or Enter) to mail', 'friend@HOST.EXAMPLE');
    tail.forEach((s, i) => g.fillText(s, 10, 24 + i * 25));
    g.strokeStyle = 'rgba(126,245,154,0.15)';
    g.strokeRect(1, 1, W - 2, H - 2);
    wsScreen.update();
  };
  const drawFriend = () => {
    const { ctx: g, canvas } = friendScreen;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#100a02';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffc861';
    g.font = '15px ui-monospace, Consolas, monospace';
    const box = model.mailbox;
    const lines: string[] = [`"/usr/spool/mail/friend": ${box.length} message${box.length === 1 ? '' : 's'}`];
    box.slice(-3).forEach((r, i) => lines.push(`${i === box.slice(-3).length - 1 ? '>' : ' '} ${box.length - box.slice(-3).length + i + 1} ${r.from}`));
    const last = box[box.length - 1];
    if (last) {
      lines.push('');
      for (const ln of last.body.split('\n')) lines.push(...wrap(ln, 32));
    }
    lines.push('', `this machine: ${model.hostAddr}`);
    lines.slice(-12).forEach((s, i) => g.fillText(s, 8, 20 + i * 21));
    friendScreen.update();
  };
  const drawHosts = () => {
    const { ctx: g, canvas } = sheet;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#f1ead6';
    g.fillRect(0, 0, W, H);
    // the green bars of fanfold paper
    g.fillStyle = 'rgba(150,200,150,0.25)';
    for (let y = 30; y < H; y += 60) g.fillRect(0, y, W, 30);
    g.fillStyle = '#26231d';
    g.font = 'bold 15px ui-monospace, Consolas, monospace';
    g.fillText('HOSTS.TXT  (fetched by FTP from SRI-NIC.ARPA)', 12, 22);
    g.font = '12.5px ui-monospace, Consolas, monospace';
    const text = model.files.hostsTxt.split('\n').filter((l) => l && !l.startsWith(';  20') && !l.startsWith(';')).slice(0, 18);
    let y = 44;
    for (const ln of text) {
      const isHost = /HOST\.EXAMPLE/.test(ln) && !/NS\.HOST/.test(ln);
      if (isHost) {
        g.fillStyle = model.moved ? 'rgba(220,70,60,0.18)' : 'rgba(240,200,60,0.35)';
        g.fillRect(6, y - 13, W - 12, 18);
      }
      g.fillStyle = '#26231d';
      for (const part of wrap(ln, 74)) {
        g.fillText(part, 10, y);
        y += 17;
      }
    }
    if (model.moved) {
      g.fillStyle = '#b3261e';
      g.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
      g.fillText(`Out of date: HOST.EXAMPLE moved to ${model.hostAddr}. The NIC hasn’t heard,`, 10, H - 30);
      g.fillText('and this copy won’t change until the next one is fetched.', 10, H - 12);
    }
    sheet.update();
  };
  drawHosts();
  let hostsMovedDrawn = false;

  // ---- every frame ----------------------------------------------------------------------------------------------------------------------------
  let screenAt = 0;
  let hudAt = 0;
  const tmp = new THREE.Vector3();
  return {
    frame() {
      const t = sim.now;
      const now = performance.now();
      // packets on the lines
      let bi = 0;
      for (const d of lineDraws) {
        for (const f of d.link.flights) {
          const r = f.record;
          const span = Math.max(1e-6, r.t1 - r.t0);
          const u = Math.min(1, Math.max(0, (t - r.t0) / span));
          const out = r.from === 'CORE';
          d.curve.getPoint(out ? u : 1 - u, tmp);
          const blk = getBlock(bi++);
          const { text, color } = shortLabel(r.packet);
          blk.material.color.set(color);
          blk.material.emissive.set(color);
          blk.mesh.position.copy(tmp);
          blk.mesh.visible = true;
          if (blk.key !== text + color) {
            blk.tag.material.map = textTexture(text, color);
            blk.tag.material.needsUpdate = true;
            blk.key = text + color;
          }
          blk.tag.position.copy(tmp).add(v3(0, 0.03 + (bi % 2) * 0.022, 0));
          blk.tag.visible = true;
        }
      }
      for (let i = bi; i < blocks.length; i++) blocks[i].mesh.visible = blocks[i].tag.visible = false;

      // the Ethernets
      let gi = 0;
      for (const c of cables) {
        const L = c.seg.lengthM;
        for (const b of c.seg.bursts) {
          for (const [a, z] of c.seg.extent(b, t)) {
            const m = glowFor(gi++);
            const xa = c.x0 + (a / L) * (c.x1 - c.x0);
            const xb = c.x0 + (z / L) * (c.x1 - c.x0);
            m.visible = true;
            m.scale.set(1, Math.max(0.001, xb - xa), 1);
            m.position.set((xa + xb) / 2, Y + 0.004, c.z);
            const d = dnsIn(b.frame);
            const col = d ? dnsColor(d) : (packetColor(b.frame) ?? '#6fd3ff');
            const mt = m.material as THREE.MeshStandardMaterial;
            mt.color.set(col);
            mt.emissive.set(col);
          }
        }
      }
      for (let i = gi; i < glowPool.length; i++) glowPool[i].visible = false;

      // the host's move: it slides to the new building, its drop follows
      const mv = model.movedAt === null ? 0 : Math.min(1, Math.max(0, (t - model.movedAt) / MOVE_SHOW));
      const hx = P.hostOld[0] + (P.hostNew[0] - P.hostOld[0]) * mv;
      hostM.g.position.set(hx, Y, P.hostOld[1]);
      if (model.moved && !managerMoved) {
        managerMoved = true;
        manager.setVisible(true);
        manager.do('carry');
        manager.walkTo(P.hostNew[0] - 0.02, P.hostNew[1] + 0.12, MOVE_SHOW);
        hostM.tag.set(`${ORG.host.name}\n${ORG.host.new}`);
      }
      if (managerMoved && !manager.walking) manager.do('idle');

      // the tree: the zone being asked glows, and so does its server
      const waiting = model.named.resolver!.waiting();
      const zonesAsked = new Set(waiting.map((s) => s.zone.toUpperCase()));
      for (const a of arcs) {
        const on = zonesAsked.has(a.zone);
        a.material.emissiveIntensity = on ? 1.4 : 0.35;
        a.material.opacity = on ? 0.95 : 0.55;
      }
      const blink = Math.floor(now / 120) % 2 === 0;
      const asking = (addr: number) => waiting.some((s) => s.addr === addr);
      rootM.forEach((m, i) => {
        const on = w.roots[i].node.addresses.some(asking);
        m.lamps.forEach((l, k) => l.emissive.setHex(on && blink && k % 2 === 0 ? 0xffe066 : k === 0 ? 0x3fe06a : 0x1a1a1a));
      });
      const lampsFor = (m: Mach, on: boolean, color = 0xffc04a) => m.lamps.forEach((l, k) => l.emissive.setHex(on && (k + Math.floor(now / 90)) % 3 === 0 ? color : k === 0 ? 0x3fe06a : 0x1a1a1a));
      lampsFor(tldM, w.tld.node.addresses.some(asking), 0xffe066);
      lampsFor(nsM, w.org.ns.addresses.some(asking), 0xffe066);
      lampsFor(vaxM, waiting.length > 0);
      lampsFor(wsM, model.lookups.some((l) => l.t1 === null) || model.letters.some((l) => l.attempts.some((a) => a.outcome === 'connecting')));
      lampsFor(hostM, w.org.hostOld.busy || w.org.hostNew.busy);
      lampsFor(coreM, w.core.ports.some((p) => p.busy));
      lampsFor(labGwM, w.lab.gw.ports.some((p) => p.busy));
      lampsFor(orgGwM, w.org.gw.ports.some((p) => p.busy));

      // people
      const typing = model.letters.some((l) => l.deliveredAt === null && l.attempts.length <= 1 && sim.now - l.queuedAt < 2e6);
      const yNow = typing ? 'type' : model.lookups.some((l) => l.t1 === null) ? 'look' : 'idle';
      if (yNow !== youDoing) {
        youDoing = yNow;
        you.do(yNow as 'type' | 'look' | 'idle');
      }
      const reading = model.letters.some((l) => l.deliveredAt !== null && l.readAt === null);
      const fNow = reading ? 'read' : 'idle';
      if (fNow !== friendDoing) {
        friendDoing = fNow;
        friend.do(fNow as 'read' | 'idle');
      }
      const read = model.letters.filter((l) => l.readAt !== null).length;
      if (read > readSeen) {
        readSeen = read;
        friend.say(model.moved ? 'It found me in the new building.' : 'Got your letter.', 2600);
      }

      if (now - screenAt > 150) {
        screenAt = now;
        drawCache();
        drawWs();
        drawFriend();
        if (stage.mode === 'inside') for (const pq of plaques) pq.l.set(pq.text());
        if (model.moved && !hostsMovedDrawn) {
          hostsMovedDrawn = true;
          drawHosts();
        }
      }
      if (now - hudAt > 200) {
        hudAt = now;
        const l = model.letters[model.letters.length - 1];
        const a = l?.attempts[l.attempts.length - 1];
        setLetter(
          !l
            ? 'not sent yet'
            : l.deliveredAt !== null
              ? `delivered to ${ipShow(l.deliveredTo)}`
              : a?.outcome === 'deferred'
                ? `in the queue: next try ${clock(l.nextTry)}`
                : a?.outcome === 'connecting'
                  ? `connecting to ${ipShow(a.addr)}`
                  : 'looking up HOST.EXAMPLE',
        );
        const lk = model.lookups[model.lookups.length - 1];
        const step = waiting[0];
        setLookup(!lk ? '—' : lk.t1 === null ? (step ? `asking ${step.server}` : 'asking the lab’s named') : lk.fromCache ? `from the cache (${ttlText(lk.ttl ?? 0)} left)` : lk.walk ? `${lk.walk.steps.length} questions down the tree` : lk.err ?? 'done');
        setHost(model.hostAddr + (model.moved ? ' (moved)' : ''));
        const c = model.cacheSays();
        setCache(c ? `${c.addr}, ${ttlText(c.left)} left` : 'nothing');
        setHosts(model.hostsSays() ?? 'not listed');
        moveBtn.disabled = model.moved;
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const l of labels) l.dispose();
      for (const tx of texCache.values()) tx.dispose();
    },
  };

  function ipShow(a: number | null): string {
    if (a === null) return '—';
    return [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');
  }
  function clock(t: number | null): string {
    if (t === null) return '—';
    const hh = sim.timeOfDay(t) ?? 0;
    return `${String(Math.floor(hh)).padStart(2, '0')}:${String(Math.floor((hh % 1) * 60)).padStart(2, '0')}`;
  }
}
