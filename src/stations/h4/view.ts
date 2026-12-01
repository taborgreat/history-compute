/**
 * H4's bench, left to right: your computer and its terminal; the Ethernet
 * coax with two transceiver taps; the gateway; a data set and the leased line
 * on three small poles, with the noise knob; a data set and your friend's
 * computer and terminal. Scale models (about 1:6), with the people as
 * figurines; the terminals' screens are drawn large enough to read.
 *
 * Live: the Ethernet lights where a frame's signal is on the cable (it fills
 * the whole cable: at 10 Mbit/s a frame is kilometres long); on the leased
 * line each packet is a block travelling from its first bit leaving to its
 * last bit arriving, labelled with TCP's numbers; a packet the line loses
 * turns red at the far end and is thrown away. The gateway's queue for the
 * line stacks up beside it. Inside: each side's TCP buffer (acknowledged, in
 * flight, not yet sent; in order, held early, free), the gateway's routing
 * table and the ARP table, and the protocol stack on each machine.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { packetLabel, packetColor, ipText, type TcpConnection } from '../../systems/net/tcpip';
import type { HopRecord } from '../../systems/net';
import { h } from '../../ui/dom';
import { CABLE_M, showAddr } from './eras';
import type { H4Model, Transfer } from './model';
import './h4.css';

defineMaterial('h4-cabinet', { color: 0xc9c4b6, metalness: 0.12, roughness: 0.55 });
defineMaterial('h4-cabinet-blue', { color: 0x3f5f86, metalness: 0.15, roughness: 0.5 });
defineMaterial('h4-cabinet-dark', { color: 0x2d3036, metalness: 0.25, roughness: 0.5 });
defineMaterial('h4-panel', { color: 0x1d2024, metalness: 0.3, roughness: 0.5 });
defineMaterial('h4-coax-1980', { color: 0xe8c21e, metalness: 0.05, roughness: 0.55 });
defineMaterial('h4-coax-1973', { color: 0x2b2d30, metalness: 0.05, roughness: 0.6 });
defineMaterial('h4-terminal', { color: 0xd8d0bb, metalness: 0.05, roughness: 0.55 });
defineMaterial('h4-dataset', { color: 0x6c6f73, metalness: 0.2, roughness: 0.5 });
defineMaterial('h4-wire-pair', { color: 0x30302d, metalness: 0.1, roughness: 0.7 });

const X_A = -0.56;
const X_GW = -0.08;
const X_DS1 = 0.07;
const X_DS2 = 0.45;
const X_B = 0.58;
const Z_MACH = -0.14;
/** The terminals stand at the front corners, turned toward the middle; their people sit beside them. */
const TERM_A = { x: -0.78, z: 0.13, yaw: 0.4 };
const TERM_B = { x: 0.76, z: 0.13, yaw: -0.4 };
const COAX = { x0: -0.9, x1: 0.0, y: 0.012, z: 0.36, r: 0.0055 };
const LINE_Y = 0.17;
const POLES = [0.15, 0.26, 0.37];
const KNOB_X = 0.26;

export function buildTcpIpView(ctx: ViewContext, model: H4Model): StationView {
  const { stage, hud, people, sim, audio } = ctx;
  const era = model.era;
  const root = new THREE.Group();
  root.name = 'h4';
  stage.root.add(root);
  const disposers: (() => void)[] = [];
  const labels: { dispose(): void }[] = [];
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // ---- machines ------------------------------------------------------------------------------------------------------------
  const cabinet = (name: string, x: number, look: string, w = 0.11, hgt = 0.3, d = 0.13) => {
    const g = new THREE.Group();
    g.name = name;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat(look));
    body.position.y = hgt / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.casing = true;
    g.add(body);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, hgt * 0.16, 0.003), mat('h4-panel'));
    panel.position.set(0, hgt * 0.8, d / 2 + 0.001);
    g.add(panel);
    // a row of lamps on the panel
    const lamps: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000, emissiveIntensity: 1 });
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.002), m);
      l.position.set(-w * 0.32 + i * w * 0.128, hgt * 0.8, d / 2 + 0.0035);
      g.add(l);
      lamps.push(m);
    }
    // inside: a board and the network interface
    const board = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, hgt * 0.5, 0.004), new THREE.MeshStandardMaterial({ color: 0x2f5a3a, emissive: 0x0a2a14, emissiveIntensity: 0.6 }));
    board.position.set(0, hgt * 0.4, 0);
    g.add(board);
    g.position.set(x, 0, Z_MACH);
    root.add(g);
    return { g, lamps, board, top: v3(x, hgt, Z_MACH), hgt };
  };
  const A = cabinet('host-A', X_A, era.version === 'v3' ? 'h4-cabinet' : 'h4-cabinet-blue');
  const B = cabinet('host-B', X_B, 'h4-cabinet-blue');
  const GW = cabinet('gateway', X_GW, 'h4-cabinet-dark', 0.09, 0.13, 0.11);
  stage.tagPart(A.g, 'host', () => hostCard('A'), { name: `${cap(era.hostA)}: a host`, rule: 'A host runs programs, and the TCP and IP that carry their bytes. Its TCP numbers every byte it sends, keeps each until it is acknowledged, and sends again what isn’t acknowledged in time. Its IP puts each segment in a datagram addressed to the far host and hands it to the gateway, the first hop on the way.' });
  stage.tagPart(B.g, 'host', () => hostCard('B'), { name: `${cap(era.hostB)}: a host`, rule: 'Its TCP acknowledges the next byte it expects and says how much more it will take (the window). Bytes that come early are held until the gap before them is filled; bytes that come twice are thrown away and acknowledged again. Its program reads the bytes in order and writes the file.' });
  stage.tagPart(GW.g, 'gateway', () => gatewayCard(), {
    name: 'Gateway (today: a router)',
    rule: era.style === '1974'
      ? 'Takes a packet out of one network and puts it into the next, looking only at the internetwork header: which network is it for? It knows nothing of the connection. In the 1974 design a gateway may cut a packet into smaller ones, rewriting each one’s sequence number and byte count.'
      : 'Takes a datagram out of one network and puts it into the next, looking only at the IP header: it finds the destination network in its routing table, takes one from the time to live, and sends the datagram one hop nearer. It knows nothing of TCP: lost or not, it promises nothing.',
  });
  const tagA = stage.label(A.g, `${cap(era.hostA)}\n${showAddr(era, era.addr.A)}`, { offset: [0, A.hgt + 0.05, 0], className: 'h4-machine' });
  const tagB = stage.label(B.g, `${cap(era.hostB)}\n${showAddr(era, era.addr.B)}`, { offset: [0, B.hgt + 0.05, 0], className: 'h4-machine' });
  const tagGW = stage.label(GW.g, `${era.style === '1974' ? 'GATEWAY' : 'Gateway'}\n${showAddr(era, era.addr.G1)} · ${showAddr(era, era.addr.G2)}`, { offset: [0, GW.hgt + 0.05, 0], className: 'h4-machine' });
  labels.push(tagA, tagB, tagGW);

  // ---- the protocol stacks (they glow when the version changes) ------------------------------------------------------------
  const stackText = (who: 'A' | 'GW' | 'B') => {
    if (era.style === '1974') return who === 'GW' ? 'internetwork header only' : 'TCP (1974): everything';
    const top = who === 'GW' ? '' : 'TCP\n';
    const low = who === 'A' ? 'Ethernet' : who === 'B' ? 'leased line' : 'Ethernet | line';
    return `${top}IP\n${low}`;
  };
  const plaque = (name: string, parent: THREE.Group, y: number, who: 'A' | 'GW' | 'B') => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.004), new THREE.MeshStandardMaterial({ color: 0x23303d, emissive: 0x16222e, emissiveIntensity: 0.6 }));
    m.name = name;
    m.position.set(0, y, 0.07);
    parent.add(m);
    labels.push(stage.label(m, stackText(who), { offset: [0, 0, 0.004], className: 'h4-stack' }));
  };
  plaque('stack-A', A.g, 0.17, 'A');
  plaque('stack-B', B.g, 0.17, 'B');
  plaque('stack-GW', GW.g, 0.06, 'GW');

  // ---- the terminals and their screens ---------------------------------------------------------------------------------------
  const terminal = (pos: { x: number; z: number; yaw: number }, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.2, 0.06), mat('h4-terminal'));
    body.position.set(0, 0.11, -0.01);
    body.castShadow = true;
    g.add(body);
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.07), mat('h4-terminal'));
    kb.position.set(0, 0.0075, 0.07);
    g.add(kb);
    const screen = stage.surface({ width: 0.22, height: 0.165, pxPerMetre: 2400, emissive: true, name: `${name}-screen` });
    screen.mesh.position.set(0, 0.115, 0.021);
    g.add(screen.mesh);
    g.position.set(pos.x, 0, pos.z);
    g.rotation.y = pos.yaw;
    root.add(g);
    return { g, screen };
  };
  const termA = terminal(TERM_A, 'terminal-A');
  const termB = terminal(TERM_B, 'terminal-B');
  // the terminals' cables to their computers
  for (const [t, x] of [[TERM_A, X_A], [TERM_B, X_B]] as const) {
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(t.x, 0.004, t.z - 0.04), v3((t.x + x) / 2, 0.004, (t.z + Z_MACH) / 2 + 0.05), v3(x + (x < 0 ? -0.05 : 0.05), 0.02, Z_MACH)]), 20, 0.002, 6), mat('rubber')));
  }

  // ---- the Ethernet coax ---------------------------------------------------------------------------------------------------------------
  const ether = new THREE.Group();
  ether.name = 'ethernet';
  const cx = (m: number) => COAX.x0 + (m / CABLE_M) * (COAX.x1 - COAX.x0);
  const coaxLen = COAX.x1 - COAX.x0;
  const jacket = new THREE.Mesh(new THREE.CylinderGeometry(COAX.r, COAX.r, coaxLen, 16), mat(era.ether.year >= 1980 ? 'h4-coax-1980' : 'h4-coax-1973'));
  jacket.rotation.z = Math.PI / 2;
  jacket.position.set((COAX.x0 + COAX.x1) / 2, COAX.y, COAX.z);
  jacket.castShadow = true;
  ether.add(jacket);
  for (const end of [COAX.x0, COAX.x1]) {
    const term = new THREE.Mesh(new THREE.CylinderGeometry(COAX.r * 1.6, COAX.r * 1.6, 0.018, 12), mat('brass'));
    term.rotation.z = Math.PI / 2;
    term.position.set(end + (end < 0 ? -0.009 : 0.009), COAX.y, COAX.z);
    ether.add(term);
  }
  const tap = (m: number, toX: number, toZ: number, toY: number) => {
    const x = cx(m);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.026), mat('h4-dataset'));
    box.position.set(x, COAX.y + 0.012, COAX.z - 0.012);
    ether.add(box);
    const drop = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(x, COAX.y + 0.02, COAX.z - 0.02), v3(x, 0.006, (COAX.z + toZ) / 2), v3(toX, 0.006, toZ + 0.07), v3(toX, toY, toZ + 0.066)]), 24, 0.0022, 6),
      mat('rubber'),
    );
    ether.add(drop);
  };
  tap(model.portA.x, X_A, Z_MACH, 0.05);
  tap(model.portGw.x, X_GW, Z_MACH, 0.03);
  root.add(ether);
  stage.tagPart(ether, 'ethernet-coax', () => ({ cable: era.ether.name, length: `${CABLE_M} m`, frames: model.cable.totals.frames, collisions: model.cable.totals.collisions, 'signals on it now': model.cable.bursts.length }), {
    name: era.ether.year >= 1980 ? 'Ethernet coax (10 Mbit/s)' : 'The experimental Ethernet (2.94 Mbit/s)',
    rule: 'One shared cable. A station listens, sends when it is quiet, and backs off if two send at once (H3). Here it carries IP datagrams inside Ethernet frames: your computer addresses each frame to the gateway’s Ethernet address, found by ARP (1983) or from the low eight bits of its IP address (the experimental Ethernet).',
  });
  labels.push(stage.label(ether, era.ether.year >= 1980 ? 'Ethernet: 10 Mbit/s' : 'Ethernet: 2.94 Mbit/s', { offset: [(COAX.x0 + COAX.x1) / 2, 0.04, COAX.z + 0.03], className: 'h4-tag' }));
  // the signal on the cable: glowing spans, reused
  const glowPool: THREE.Mesh[] = [];
  const glowFor = (i: number) => {
    while (glowPool.length <= i) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(COAX.r * 1.45, COAX.r * 1.45, 1, 12), new THREE.MeshStandardMaterial({ color: 0x6fd3ff, emissive: 0x6fd3ff, emissiveIntensity: 1.1, transparent: true, opacity: 0.75 }));
      m.rotation.z = Math.PI / 2;
      m.frustumCulled = false;
      root.add(m);
      glowPool.push(m);
    }
    return glowPool[i];
  };

  // ---- the leased line: data sets, poles, the pair, the noise knob -----------------------------------------------------------------
  const lineGroup = new THREE.Group();
  lineGroup.name = 'leased-line';
  const dataset = (x: number, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.07), mat('h4-dataset'));
    b.position.y = 0.0175;
    b.castShadow = true;
    g.add(b);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000, emissiveIntensity: 1 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.005, 0.002), lampMat);
    lamp.position.set(-0.015, 0.025, 0.036);
    g.add(lamp);
    g.position.set(x, 0, Z_MACH + 0.02);
    lineGroup.add(g);
    stage.tagPart(g, 'data-set', () => ({ rate: `${era.lineBps / 1000} kbit/s each way`, line: model.line.up ? 'working' : 'cut' }), {
      name: era.lineBps >= 56000 ? 'Data set (a DATAPHONE digital service unit)' : 'Data set (a wideband modem)',
      rule: 'Joins a computer’s interface to the leased telephone circuit and keeps the bits in step at each end. Both directions run at once (full duplex).',
    });
    return { g, lampMat };
  };
  const ds1 = dataset(X_DS1, 'dataset-1');
  const ds2 = dataset(X_DS2, 'dataset-2');
  const lineStart = v3(X_DS1 + 0.03, 0.03, Z_MACH + 0.02);
  const lineEnd = v3(X_DS2 - 0.03, 0.03, Z_MACH + 0.02);
  const pts = [lineStart, ...POLES.map((x) => v3(x, LINE_Y, Z_MACH + 0.02)), lineEnd];
  for (const x of POLES) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, LINE_Y + 0.01, 8), mat('pole-wood'));
    pole.position.set(x, (LINE_Y + 0.01) / 2, Z_MACH + 0.02);
    pole.castShadow = true;
    lineGroup.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.05), mat('pole-wood'));
    arm.position.set(x, LINE_Y, Z_MACH + 0.02);
    lineGroup.add(arm);
  }
  // the two directions, a few mm apart: A → B in front, B → A behind
  const curveFwd = new THREE.CatmullRomCurve3(pts.map((p) => p.clone().add(v3(0, 0.004, 0.012))));
  const curveBack = new THREE.CatmullRomCurve3(pts.map((p) => p.clone().add(v3(0, 0.004, -0.012))).reverse());
  for (const c of [curveFwd, curveBack]) lineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c, 80, 0.0016, 6), mat('h4-wire-pair')));
  // the cords from the gateway and to host B
  lineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(X_GW + 0.045, 0.02, Z_MACH), v3(X_DS1 - 0.03, 0.015, Z_MACH + 0.02)]), 8, 0.002, 6), mat('rubber')));
  lineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(X_DS2 + 0.03, 0.015, Z_MACH + 0.02), v3(X_B - 0.055, 0.03, Z_MACH)]), 8, 0.002, 6), mat('rubber')));
  root.add(lineGroup);
  stage.tagPart(lineGroup, 'leased-line', () => ({ rate: `${era.lineBps / 1000} kbit/s each way`, 'packets sent': model.line.counts.sent, 'lost to noise': model.line.counts.lost, loses: `${Math.round(model.loss * 100)}%` }), {
    name: 'Leased line',
    rule: 'A telephone circuit rented by the month, joined to a data set at each end; here a network of its own, with the gateway at one end and your friend’s computer at the other. Noise garbles some packets: the far end’s check fails and it throws them away. Nothing on the line sends them again: TCP must.',
  });
  labels.push(stage.label(lineGroup, `leased line · ${era.lineBps / 1000} kbit/s`, { offset: [0.33, LINE_Y + 0.06, Z_MACH + 0.02], className: 'h4-tag' }));

  // the noise knob, on a little box under the middle of the line
  const knob = new THREE.Group();
  knob.name = 'loss-knob';
  const kbox = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), mat('h4-cabinet-dark'));
  kbox.position.y = 0.02;
  knob.add(kbox);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 20), mat('bakelite'));
  dial.rotation.x = Math.PI / 2;
  dial.position.set(0, 0.022, 0.024);
  knob.add(dial);
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.012, 0.002), glowMaterial(0xff6b4a, 0.8));
  pointer.position.set(0, 0.006, 0.006);
  const pointerPivot = new THREE.Group();
  pointerPivot.position.set(0, 0.022, 0.026);
  pointerPivot.add(pointer);
  knob.add(pointerPivot);
  knob.position.set(KNOB_X, 0, Z_MACH + 0.11);
  root.add(knob);
  const knobTag = stage.label(knob, '', { offset: [0, 0.07, 0], className: 'h4-knob' });
  labels.push(knobTag);
  const STEPS = [0, 0.1, 0.2, 0.3, 0.5];
  const turnKnob = () => {
    const i = STEPS.findIndex((s) => Math.abs(s - model.loss) < 0.001);
    const nextLoss = STEPS[(i + 1) % STEPS.length];
    model.setLoss(nextLoss);
    audio.play('ratchet', { volume: 0.3 });
    hud.toast(nextLoss === 0 ? 'The line is quiet: it loses nothing.' : `The line now loses ${Math.round(nextLoss * 100)}% of packets${nextLoss === 0.2 ? ': one in five' : ''}.`, 2400);
  };
  stage.interact(knob, { cursor: 'pointer', onClick: () => turnKnob() });
  stage.tagPart(knob, 'noise-knob', () => ({ loses: `${Math.round(model.loss * 100)}% of packets` }), {
    name: 'The noise knob (the bench’s own)',
    rule: 'Sets the chance that the line garbles a packet so badly that the far end throws it away. Click to turn it: nothing, 10 %, 20 % (one in five), 30 %, 50 %.',
  });

  // ---- v3: the flag day ------------------------------------------------------------------------------------------------------------
  if (era.version === 'v3') {
    const sign = new THREE.Group();
    sign.name = 'flag-day';
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.004), mat('paper'));
    board.position.set(0, 0.08, 0);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.06, 6), mat('pole-wood'));
    post.position.y = 0.03;
    sign.add(board, post);
    sign.position.set(-0.32, 0, -0.36);
    sign.rotation.y = 0;
    root.add(sign);
    labels.push(stage.label(sign, '1 January 1983\nNCP off · TCP/IP only', { offset: [0, 0.14, 0], className: 'h4-flag' }));
  }

  // ---- packets on the line, and what the gateway holds ------------------------------------------------------------------------------
  interface Block {
    mesh: THREE.Mesh;
    material: THREE.MeshStandardMaterial;
    tag: THREE.Sprite;
    key: string;
  }
  const blocks: Block[] = [];
  const blockGeo = new THREE.BoxGeometry(0.022, 0.012, 0.012);
  const texCache = new Map<string, THREE.CanvasTexture>();
  const textTexture = (text: string, color: string) => {
    const key = text + color;
    let t = texCache.get(key);
    if (!t) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 40;
      const g = c.getContext('2d')!;
      g.font = 'bold 20px ui-monospace, Consolas, monospace';
      const w = Math.min(250, g.measureText(text).width + 14);
      g.fillStyle = 'rgba(20,18,15,0.85)';
      g.beginPath();
      g.roundRect((256 - w) / 2, 3, w, 34, 7);
      g.fill();
      g.fillStyle = color;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 128, 21);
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
      tag.scale.set(0.12, 0.019, 1);
      tag.renderOrder = 10;
      tag.frustumCulled = false;
      root.add(mesh, tag);
      blocks.push({ mesh, material, tag, key: '' });
    }
    return blocks[i];
  };
  // packets lost on the line: a red mark at the far end for a moment
  interface LostMark {
    sprite: THREE.Sprite;
    until: number;
  }
  const lostMarks: LostMark[] = [];
  const offLost = model.net.hopLost.on((r: HopRecord) => {
    if (r.medium !== model.line.name) return;
    const toB = r.from === 'GW';
    const at = (toB ? curveFwd : curveBack).getPoint(0.97);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(`✗ lost: ${packetLabel(r.packet)}`, '#ff8f8f'), depthTest: false, transparent: true }));
    sprite.scale.set(0.16, 0.025, 1);
    sprite.position.copy(at).add(v3(0, 0.04, 0));
    sprite.renderOrder = 11;
    root.add(sprite);
    lostMarks.push({ sprite, until: performance.now() + 1800 });
    if (ctx.clock.speed <= 1) audio.play('thunk', { volume: 0.25, pitch: 1.6 });
  });
  disposers.push(offLost);
  // the gateway's queue for the line
  const queueGeo = new THREE.BoxGeometry(0.016, 0.008, 0.016);
  const queueMeshes: THREE.Mesh[] = [];
  const queueFor = (i: number) => {
    while (queueMeshes.length <= i) {
      const m = new THREE.Mesh(queueGeo, new THREE.MeshStandardMaterial({ color: 0x6fd3ff, emissive: 0x2a6f9f, emissiveIntensity: 0.6 }));
      root.add(m);
      queueMeshes.push(m);
    }
    return queueMeshes[i];
  };

  // ---- Inside: the buffers, the tables ------------------------------------------------------------------------------------------------
  const bufA = stage.surface({ width: 0.4, height: 0.075, pxPerMetre: 1500, emissive: true, name: 'send-buffer' });
  bufA.mesh.position.set(X_A + 0.02, 0.47, Z_MACH + 0.02);
  bufA.mesh.rotation.x = -0.35;
  root.add(bufA.mesh);
  // TCP numbers bytes: the carried byte
  stage.tagPart(bufA.mesh, 'byte', () => {
    const c = model.current?.client;
    return c ? { 'first byte numbered': c.iss + (era.style === '1974' ? 0 : 1), 'next to send': c.sndNxt, 'oldest unacknowledged': c.sndUna, window: c.sndWnd } : { numbering: 'starts at the handshake' };
  });
  const bufB = stage.surface({ width: 0.4, height: 0.075, pxPerMetre: 1500, emissive: true, name: 'receive-buffer' });
  bufB.mesh.position.set(X_B - 0.02, 0.47, Z_MACH + 0.02);
  bufB.mesh.rotation.x = -0.35;
  root.add(bufB.mesh);
  const gwTable = stage.label(GW.g, '', { offset: [0, 0.3, 0], className: 'h4-stack', inside: true });
  labels.push(gwTable);
  const insideOn = (on: boolean) => {
    bufA.mesh.visible = bufB.mesh.visible = on;
    for (const c of [A, B, GW]) c.board.visible = on;
  };
  const offMode = stage.onMode((m) => insideOn(m === 'inside'));
  disposers.push(offMode);
  insideOn(stage.mode === 'inside');

  // ---- people ------------------------------------------------------------------------------------------------------------------------
  // beside the terminals, turned to their screens (figurines: about 1:6, like the machines)
  const you = people.figure({ name: 'you', role: 'seated', position: [TERM_A.x - 0.13, 0, TERM_A.z + 0.16], scale: 1 });
  you.setSeated(true, 'chair');
  you.object.rotation.y = Math.PI - 0.75;
  const friend = people.figure({ name: 'your friend', role: 'seated', position: [TERM_B.x + 0.13, 0, TERM_B.z + 0.16], scale: 1 });
  friend.setSeated(true, 'chair');
  friend.object.rotation.y = Math.PI + 0.75;
  let youDoing = '';
  let friendDoing = '';
  let doneSeen = 0;

  // ---- cameras ---------------------------------------------------------------------------------------------------------------------
  stage.addView('Overview', { position: [0.13, 0.8, 1.45], target: [0.13, 0.1, 0.0] });
  stage.addView('Your computer', { position: [-0.55, 0.42, 0.72], target: [-0.72, 0.13, -0.02] });
  stage.addView('The gateway', { position: [X_GW + 0.05, 0.35, 0.55], target: [X_GW, 0.06, 0.05] });
  stage.addView('The leased line', { position: [0.26, 0.4, 0.62], target: [0.26, 0.1, Z_MACH + 0.03] });
  stage.addView('Your friend’s computer', { position: [0.55, 0.42, 0.72], target: [0.72, 0.13, -0.02] });
  stage.setView('Overview', false);

  // ---- HUD -----------------------------------------------------------------------------------------------------------------------------------
  const panel = hud.panel({ title: 'TCP/IP', corner: 'tr', className: 'h4-panel' });
  const setWhen = hud.readout(panel, 'When', era.label);
  const setLine = hud.readout(panel, 'The line loses', '');
  const setA = hud.readout(panel, 'Your computer', '');
  const setB = hud.readout(panel, 'Your friend’s', '');
  const setLast = hud.readout(panel, 'Lost on the line', '');
  const setAgain = hud.readout(panel, 'Sent again', '');
  const row1 = h('div', { class: 'h4-hud-row' });
  const sendMsg = h('button', { class: 'btn small primary', title: 'Send your message to your friend’s computer as a file', onclick: () => model.sendMessage() }, 'Send your message');
  const sendFile = h('button', { class: 'btn small', title: 'A file of 64 numbered lines, 4,096 bytes: watch the window slide', onclick: () => model.sendFile() }, 'Send a 4 KB file');
  const knobBtn = h('button', { class: 'btn small', title: 'Turn the noise knob', onclick: () => turnKnob() }, 'Noise knob ↻');
  row1.append(sendMsg, sendFile, knobBtn);
  panel.append(row1, h('div', { class: 'h4-hint' }, 'Open the Wire lens: every segment hop by hop, with its sequence number and ack. Slow the clock to watch the packets cross.'));
  setWhen(era.label);
  const legend = hud.panel({ title: 'Inside', corner: 'bl', className: 'h4-panel' });
  legend.append(
    h(
      'div',
      { class: 'h4-hint' },
      'Over your computer: its send buffer: acknowledged (green), in flight (blue), not yet sent (grey), and the window it may fill. Over your friend’s: its receive buffer: in order (amber), held because they came early (orange), and the free space it offers as its window. Blocks on the line run from a packet’s first bit leaving to its last bit arriving.',
    ),
  );
  const onMode = (m: string) => (legend.style.display = m === 'inside' ? '' : 'none');
  disposers.push(stage.onMode(onMode));
  onMode(stage.mode);

  // ---- drawing helpers --------------------------------------------------------------------------------------------------------
  /** A network's number as the version wrote it ('net 2' in 1974). */
  function netName(n: string): string {
    return era.style === '1974' ? `net ${n.split('.')[0]}` : n;
  }
  function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function hostCard(who: 'A' | 'B'): Record<string, unknown> {
    const t = model.current;
    const c = who === 'A' ? t?.client : t?.server;
    const node = who === 'A' ? model.hostA : model.hostB;
    return {
      address: showAddr(era, ipText(node.interfaces[0].addr)),
      ...(c ? c.snapshot() : { state: who === 'A' ? 'no connection' : 'listening on port 20' }),
      'IP datagrams sent / received': `${node.counts.sent} / ${node.counts.received}`,
    };
  }
  function gatewayCard(): Record<string, unknown> {
    const rows = model.gateway.routeRows();
    const arp = model.gateway.interfaces[0].arp;
    return {
      ...Object.fromEntries(rows.map((r) => [`to ${netName(r.network)}`, `${r.iface} (${r.gateway === 'direct' ? 'direct' : r.gateway})`])),
      forwarded: model.gateway.counts.forwarded,
      'waiting for the line': model.line.a.queue.length + (model.line.a.current ? 1 : 0),
      ...(arp ? { ARP: arp.rows().map((r) => `${r.ip} → ${r.mac}`).join(', ') || 'empty' } : {}),
    };
  }

  const drawScreenA = (t: Transfer | null) => {
    const { ctx: g, canvas } = termA.screen;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#071209';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#7ef59a';
    g.font = '19px ui-monospace, Consolas, monospace';
    const lines: string[] = [];
    lines.push(`${era.style === '1974' ? 'TCP (1974)' : 'TCP/IP'} on ${era.hostA}`);
    lines.push(`me: ${showAddr(era, era.addr.A)}`);
    lines.push('');
    if (!t) {
      lines.push('Ready. Press Send.');
    } else {
      const c = t.client;
      lines.push(`send ${t.name} to ${showAddr(era, era.addr.B)}`);
      lines.push(`  port ${c?.remote.port ?? ''}, ${t.bytes.length} bytes`);
      lines.push(`state   ${c?.state ?? '—'}`);
      if (c) {
        const base = era.style === '1974' ? c.iss : c.iss + 1;
        const rel = (s: number) => Math.max(0, Math.min(t.bytes.length, (s - base) >>> 0 > t.bytes.length + 2 ? 0 : (s - base) >>> 0));
        lines.push(`sent    ${rel(c.sndNxt)}`);
        lines.push(`acked   ${rel(c.sndUna)}`);
        lines.push(`window  ${c.sndWnd}`);
        lines.push(`again   ${t.resent} segment${t.resent === 1 ? '' : 's'}`);
        lines.push(`timeout ${Math.round(c.rto / 1000)} ms`);
      }
      if (t.doneAt !== null) lines.push(t.identical ? 'delivered: every byte, in order' : 'not delivered');
    }
    lines.forEach((s, i) => g.fillText(s, 14, 30 + i * 25));
    termA.screen.update();
  };
  const drawScreenB = (t: Transfer | null) => {
    const { ctx: g, canvas } = termB.screen;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = '#100a02';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffc861';
    g.font = '17px ui-monospace, Consolas, monospace';
    const head = t ? `${t.name}: ${t.received.length} of ${t.bytes.length} bytes` : `listening on port 20`;
    g.fillText(head, 12, 26);
    if (t) {
      const text = String.fromCharCode(...t.received.slice(-1200));
      const rows: string[] = [];
      for (const ln of text.split('\n')) {
        let s = ln;
        while (s.length > 38) {
          rows.push(s.slice(0, 38));
          s = s.slice(38);
        }
        rows.push(s);
      }
      const tail = rows.slice(-11);
      tail.forEach((s, i) => g.fillText(s, 12, 56 + i * 23));
      if (t.identical !== null) {
        g.fillStyle = t.identical ? '#7ef59a' : '#ff8f8f';
        g.fillText(t.identical ? '✓ byte-identical to what was sent' : '✗ not the same', 12, H - 14);
      }
    }
    termB.screen.update();
  };
  const drawBuffer = (s: typeof bufA, c: TcpConnection | null | undefined, t: Transfer | null, side: 'send' | 'receive') => {
    const { ctx: g, canvas } = s;
    const W = canvas.width;
    const H = canvas.height;
    g.fillStyle = 'rgba(14,16,20,0.92)';
    g.fillRect(0, 0, W, H);
    g.font = '15px ui-monospace, Consolas, monospace';
    g.fillStyle = '#cfe8ff';
    const title = side === 'send' ? 'TCP send buffer' : 'TCP receive buffer';
    if (!c || !t) {
      g.fillText(`${title}: empty`, 8, 20);
      s.update();
      return;
    }
    const n = Math.max(1, t.bytes.length);
    const x0 = 8;
    const w = W - 16;
    const y = 32;
    const bh = H - 44;
    const X = (b: number) => x0 + (Math.max(0, Math.min(n, b)) / n) * w;
    g.fillStyle = '#3a3f46';
    g.fillRect(x0, y, w, bh);
    if (side === 'send') {
      const base = era.style === '1974' ? c.iss : c.iss + 1;
      const rel = (q: number) => {
        const d = (q - base) >>> 0;
        return d > n + 2 ? 0 : Math.min(d, n);
      };
      const una = rel(c.sndUna);
      const nxt = rel(c.sndNxt);
      g.fillStyle = '#4caf6a';
      g.fillRect(x0, y, X(una) - x0, bh);
      g.fillStyle = '#3d8fd6';
      g.fillRect(X(una), y, X(nxt) - X(una), bh);
      g.strokeStyle = '#ffe066';
      g.lineWidth = 2;
      g.strokeRect(X(una), y - 3, X(una + c.sndWnd) - X(una), bh + 6);
      g.fillStyle = '#cfe8ff';
      g.fillText(`${title}: acked ${una} · in flight ${nxt - una} · window ${c.sndWnd}`, 8, 20);
    } else {
      const base = era.style === '1974' ? c.irs : c.irs + 1;
      const got = Math.min(n, t.received.length);
      g.fillStyle = '#e09a2c';
      g.fillRect(x0, y, X(got) - x0, bh);
      for (const [sq, len] of c.heldSegments()) {
        const off = (sq - base) >>> 0;
        g.fillStyle = '#ff7a3c';
        g.fillRect(X(off), y + 3, Math.max(2, X(off + len) - X(off)), bh - 6);
      }
      g.strokeStyle = '#ffe066';
      g.lineWidth = 2;
      g.strokeRect(X(got), y - 3, X(got + c.rcvWnd) - X(got), bh + 6);
      g.fillStyle = '#cfe8ff';
      g.fillText(`${title}: in order ${got} · held ${c.heldSegments().length} · window ${c.rcvWnd}`, 8, 20);
    }
    s.update();
  };

  // ---- every frame ---------------------------------------------------------------------------------------------------------------
  let hudAt = 0;
  let screenAt = 0;
  const tmp = new THREE.Vector3();
  return {
    frame() {
      const t = sim.now;
      // the Ethernet: where each frame's signal is on the cable
      let gi = 0;
      for (const b of model.cable.bursts) {
        for (const [a, z] of model.cable.extent(b, t)) {
          const m = glowFor(gi++);
          const xa = cx(a);
          const xb = cx(z);
          m.visible = true;
          m.scale.set(1, Math.max(0.001, xb - xa), 1);
          m.position.set((xa + xb) / 2, COAX.y, COAX.z);
          const col = packetColor(b.frame) ?? '#6fd3ff';
          const mt = m.material as THREE.MeshStandardMaterial;
          mt.color.set(b.outcome === 'collided' ? '#ff5a5a' : col);
          mt.emissive.set(b.outcome === 'collided' ? '#ff5a5a' : col);
        }
      }
      for (let i = gi; i < glowPool.length; i++) glowPool[i].visible = false;

      // the leased line: packets as blocks, from first bit out to last bit in
      let bi = 0;
      for (const f of model.line.flights) {
        const r = f.record;
        const span = Math.max(1e-6, r.t1 - r.t0);
        const u = Math.min(1, Math.max(0, (t - r.t0) / span));
        const fwd = r.from === 'GW';
        (fwd ? curveFwd : curveBack).getPoint(u, tmp);
        const blk = getBlock(bi++);
        const color = packetColor(r.packet) ?? '#6fd3ff';
        blk.material.color.set(color);
        blk.material.emissive.set(color);
        blk.mesh.position.copy(tmp);
        blk.mesh.visible = true;
        const label = packetLabel(r.packet);
        if (blk.key !== label + color) {
          blk.tag.material.map = textTexture(label, color);
          blk.tag.material.needsUpdate = true;
          blk.key = label + color;
        }
        blk.tag.position.copy(tmp).add(v3(0, fwd ? 0.03 : 0.052, 0));
        blk.tag.visible = true;
      }
      for (let i = bi; i < blocks.length; i++) blocks[i].mesh.visible = blocks[i].tag.visible = false;
      const now = performance.now();
      for (let i = lostMarks.length - 1; i >= 0; i--) {
        const lm = lostMarks[i];
        if (now > lm.until) {
          root.remove(lm.sprite);
          lm.sprite.material.dispose();
          lostMarks.splice(i, 1);
        } else lm.sprite.material.opacity = Math.min(1, (lm.until - now) / 600);
      }
      // the gateway's queue for the line
      const waiting = model.line.a.queue;
      for (let i = 0; i < Math.max(waiting.length, queueMeshes.length); i++) {
        const q = queueFor(i);
        q.visible = i < waiting.length;
        if (!q.visible) continue;
        q.position.set(X_GW + 0.07, 0.006 + i * 0.01, Z_MACH + 0.07);
        const col = packetColor(waiting[i]) ?? '#6fd3ff';
        const qm = q.material as THREE.MeshStandardMaterial;
        qm.color.set(col);
        qm.emissive.set(col);
      }

      // lamps: a machine's lamps flicker while it sends; the data sets while the line carries
      const busyA = model.portA.busy || !!model.portA.burst;
      const busyGW = model.portGw.busy || model.line.a.busy;
      const busyB = model.line.b.busy;
      A.lamps.forEach((m, i) => m.emissive.setHex(busyA && (i + Math.floor(now / 90)) % 3 === 0 ? 0xffc04a : i === 0 ? 0x3fe06a : 0x1a1a1a));
      GW.lamps.forEach((m, i) => m.emissive.setHex(busyGW && (i + Math.floor(now / 70)) % 2 === 0 ? 0xffc04a : i === 0 ? 0x3fe06a : 0x1a1a1a));
      B.lamps.forEach((m, i) => m.emissive.setHex(busyB && (i + Math.floor(now / 90)) % 3 === 0 ? 0xffc04a : i === 0 ? 0x3fe06a : 0x1a1a1a));
      ds1.lampMat.emissive.setHex(model.line.a.current ? 0xffc04a : 0x2a5a2a);
      ds2.lampMat.emissive.setHex(model.line.b.current ? 0xffc04a : 0x2a5a2a);
      // the pointer sweeps from the left (nothing lost) to the right (half lost)
      pointerPivot.rotation.z = 2.2 - (model.loss / 0.5) * 4.4;

      // people
      const cur = model.current;
      const sending = !!cur && model.busy;
      const yNow = sending ? 'type' : 'idle';
      if (yNow !== youDoing) {
        youDoing = yNow;
        you.do(yNow as 'type' | 'idle');
      }
      const fNow = cur && cur.received.length > 0 ? 'read' : 'idle';
      if (fNow !== friendDoing) {
        friendDoing = fNow;
        friend.do(fNow as 'read' | 'idle');
      }
      const finished = model.transfers.filter((x) => x.doneAt !== null && x.identical).length;
      if (finished > doneSeen) {
        doneSeen = finished;
        friend.say(cur?.kind === 'message' ? 'Your message came through, every byte.' : 'The whole file came through.', 2600);
      }

      if (now - screenAt > 120) {
        screenAt = now;
        drawScreenA(cur);
        drawScreenB(cur);
        if (stage.mode === 'inside') {
          drawBuffer(bufA, cur?.client, cur, 'send');
          drawBuffer(bufB, cur?.server, cur, 'receive');
          gwTable.set(
            `${era.style === '1974' ? 'GATEWAY' : 'gateway'} routing table\n` +
              model.gateway
                .routeRows()
                .map((r) => `${netName(r.network).padEnd(13)} → ${r.iface}`)
                .join('\n') +
              (model.gateway.interfaces[0].arp ? `\nARP: ${model.gateway.interfaces[0].arp.rows().map((r) => `${r.ip}→${r.mac.slice(-5)}`).join(' ') || '—'}` : ''),
          );
        }
      }
      if (now - hudAt > 150) {
        hudAt = now;
        knobTag.set(model.loss === 0 ? 'line noise: none' : `line noise: loses ${Math.round(model.loss * 100)}%${model.loss === 0.2 ? ' (1 in 5)' : ''}`);
        setLine(model.loss === 0 ? 'nothing' : `${Math.round(model.loss * 100)}% of packets`);
        setA(cur?.client ? `${cur.client.state}${cur.client.inFlight ? `, ${cur.client.inFlight} in flight` : ''}` : 'idle');
        setB(cur?.server ? `${cur.server.state}, ${cur.received.length} bytes` : 'listening');
        setLast(cur ? (cur.lost ? `${cur.lost}: ${cur.lostData} with data, ${cur.lost - cur.lostData} acks` : 'none') : '—');
        setAgain(cur ? `${cur.resent} segment${cur.resent === 1 ? '' : 's'}${cur.lost > cur.lostData && !cur.lostData ? ' (a later ack covers a lost one)' : ''}` : '—');
        sendMsg.disabled = model.busy;
        sendFile.disabled = model.busy;
      }
    },
    dispose() {
      for (const d of disposers) d();
      for (const l of labels) l.dispose();
      for (const lm of lostMarks) lm.sprite.material.dispose();
      for (const tx of texCache.values()) tx.dispose();
    },
  };
}
