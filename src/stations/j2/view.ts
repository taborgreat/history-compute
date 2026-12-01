/**
 * J2's bench: the 1702A (a 24-pin ceramic package with its quartz window), the
 * PROM programmer at the front left (ZIF socket, LOOP and ADDRESS readouts,
 * BURN and STOP), the UV eraser at the front right (drawer, timer, START), the
 * 8008 board at the back with its PROM socket and RESET button, wired to a
 * Teletype Model 33 at the back left. The engineer, a figurine at the corner,
 * carries the chip between them: click a socket (or the drawer) to have it
 * moved there. Inside, the cases go see-through (the eraser's tube, the
 * chip in the drawer), and the cell view stands behind the board: one word's
 * eight floating gates with their electrons, and the whole array.
 *
 * Keys: 1 programmer, 2 eraser, 3 board (move the chip); B burn; E erase
 * (start or stop); R reset the board.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import { buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import { bannerAt, bannerText } from './board';
import { CELLS, READ_THRESHOLD } from './eprom';
import type { J2Model, Place } from './model';
import { PROGRAM_SPEC } from './programmer';
import { drawCells } from './view-cells';
import './j2.css';

defineMaterial('j2-ceramic', { color: 0xe8e2d6, metalness: 0.02, roughness: 0.55 });
defineMaterial('j2-gold', { color: 0xd8b04a, metalness: 0.95, roughness: 0.25 });
defineMaterial('j2-quartz', { color: 0xdfe9f2, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.28, physical: true });
defineMaterial('j2-pin', { color: 0xc8ccd0, metalness: 0.9, roughness: 0.3 });
defineMaterial('j2-pcb', { color: 0x1f5a37, metalness: 0.1, roughness: 0.6 });
defineMaterial('j2-dip-black', { color: 0x1b1b1d, metalness: 0.1, roughness: 0.5 });
defineMaterial('j2-socket', { color: 0x262626, metalness: 0.05, roughness: 0.7 });
defineMaterial('j2-zif', { color: 0x2c6c9c, metalness: 0.1, roughness: 0.45 });
defineMaterial('j2-programmer', { color: 0xb9b2a0, metalness: 0.1, roughness: 0.5 });
defineMaterial('j2-panel-dark', { color: 0x202326, metalness: 0.2, roughness: 0.5 });
defineMaterial('j2-eraser', { color: 0x3b4047, metalness: 0.3, roughness: 0.45 });
defineMaterial('j2-foam', { color: 0x141414, metalness: 0, roughness: 1 });
defineMaterial('j2-key', { color: 0xd9d4c4, metalness: 0.05, roughness: 0.4 });
defineMaterial('j2-key-red', { color: 0xa8382c, metalness: 0.05, roughness: 0.4 });
defineMaterial('j2-cable', { color: 0x2d2d30, metalness: 0, roughness: 0.8 });

const TTY_AT = new THREE.Vector3(-0.47, 0, -0.2);
const BOARD_AT = new THREE.Vector3(0.06, 0, -0.26);
const PROG_AT = new THREE.Vector3(-0.18, 0, 0.2);
const ERASER_AT = new THREE.Vector3(0.3, 0, 0.19);
const PAD_AT = new THREE.Vector3(0.06, 0, 0.3);
const CELLS_AT = new THREE.Vector3(0.43, 0, -0.33);

const PLACE_NAME: Record<Place, string> = { programmer: 'in the programmer', eraser: 'in the eraser', board: 'in the board', bench: 'on the bench' };

export function buildJ2View(ctx: ViewContext, model: J2Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const root = new THREE.Group();
  root.name = 'j2 bench';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];
  const offs: (() => void)[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);
  const box = (w: number, hgt: number, d: number, m: THREE.Material, name = '') => {
    const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(w, hgt, d)), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    return mesh;
  };

  // ---- the chip -------------------------------------------------------------------------------------------------------------
  const chipG = new THREE.Group();
  chipG.name = '1702a';
  const CH = { L: 0.0315, W: 0.0152, H: 0.0038 };
  const body = box(CH.L, CH.H, CH.W, mat('j2-ceramic'), '1702a body');
  body.position.y = CH.H / 2 + 0.002;
  chipG.add(body);
  const lid = new THREE.Mesh(own(new THREE.BoxGeometry(0.014, 0.0004, 0.011)), mat('j2-gold'));
  lid.position.set(0, CH.H + 0.0022, 0);
  chipG.add(lid);
  // the die under the window: the array drawn by charge
  const dieCanvas = document.createElement('canvas');
  dieCanvas.width = 128;
  dieCanvas.height = 64;
  const dieTex = own(new THREE.CanvasTexture(dieCanvas));
  dieTex.colorSpace = THREE.SRGBColorSpace;
  const dieMat = own(new THREE.MeshStandardMaterial({ map: dieTex, roughness: 0.35, metalness: 0.4, emissive: 0x000000 }));
  const die = new THREE.Mesh(own(new THREE.PlaneGeometry(0.0056, 0.0042)), dieMat);
  die.rotation.x = -Math.PI / 2;
  die.position.set(0, CH.H + 0.00245, 0);
  chipG.add(die);
  const windowDisc = new THREE.Mesh(own(new THREE.CylinderGeometry(0.0038, 0.0038, 0.0006, 32)), mat('j2-quartz'));
  windowDisc.position.set(0, CH.H + 0.0029, 0);
  chipG.add(windowDisc);
  const pinGeo = own(new THREE.BoxGeometry(0.0006, 0.0042, 0.0004));
  for (let i = 0; i < 12; i++)
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pinGeo, mat('j2-pin'));
      p.position.set(-CH.L / 2 + 0.0024 + i * 0.00254, 0.0021, side * (CH.W / 2 + 0.0003));
      chipG.add(p);
    }
  root.add(chipG);
  stage.tagPart(chipG, '1702a', () => ({ where: model.where, 'bits at 1': model.chip.ones(), 'dose so far': `${model.chip.dose().toFixed(2)} W·s/cm²`, banner: bannerText(model.chip.readAll()) || '(none)' }), {
    name: 'Intel 1702A EPROM',
    rule: '2048 bits as 256 words of 8. Each bit is a FAMOS transistor whose gate floats in oxide: programmed, it holds trapped electrons and reads 1; erased by ultraviolet through the quartz window, its charge drains away and it reads 0. An erased 1702A reads 00H.',
  });
  const drawDie = () => {
    const g = dieCanvas.getContext('2d')!;
    g.fillStyle = '#4a5160';
    g.fillRect(0, 0, 128, 64);
    for (let i = 0; i < CELLS; i++) {
      const q = model.chip.charge(i);
      const x = (i % 64) * 2;
      const y = Math.floor(i / 64) * 2;
      g.fillStyle = q > READ_THRESHOLD ? `rgb(${170 + 80 * q}, ${140 + 60 * q}, 70)` : `rgb(${70 + 120 * q}, ${90 + 90 * q}, ${120 + 100 * q})`;
      g.fillRect(x, y, 2, 2);
    }
    dieTex.needsUpdate = true;
  };
  drawDie();

  // ---- the programmer -----------------------------------------------------------------------------------------------------------
  const prog = new THREE.Group();
  prog.name = 'programmer';
  prog.position.copy(PROG_AT);
  root.add(prog);
  const PW = 0.27;
  const PD = 0.19;
  const PH = 0.075;
  const pCase = box(PW, PH, PD, mat('j2-programmer'), 'programmer case');
  pCase.position.y = PH / 2;
  pCase.userData.casing = true;
  prog.add(pCase);
  const pPanel = stage.surface({ width: PW - 0.02, height: PD - 0.02, pxPerMetre: 2400, name: 'programmer panel' });
  pPanel.mesh.rotation.x = -Math.PI / 2;
  pPanel.mesh.position.set(0, PH + 0.0006, 0);
  prog.add(pPanel.mesh);
  // the ZIF socket on top, left
  const zifAt = new THREE.Vector3(-0.07, PH, -0.03);
  const zif = box(0.05, 0.009, 0.02, mat('j2-zif'), 'zif socket');
  zif.position.set(zifAt.x, PH + 0.0045, zifAt.z);
  prog.add(zif);
  const lever = new THREE.Group();
  lever.position.set(zifAt.x - 0.026, PH + 0.007, zifAt.z + 0.008);
  const leverArm = box(0.003, 0.003, 0.03, mat('j2-pin'));
  leverArm.position.z = 0.015;
  lever.add(leverArm);
  prog.add(lever);
  const PROG_SPOT = zifAt.clone().setY(PH + 0.009);
  // keys: BURN, STOP; lamps: PROGRAM, OK, ERROR
  const mkKey = (parent: THREE.Object3D, name: string, x: number, z: number, red = false) => {
    const k = box(0.016, 0.008, 0.012, mat(red ? 'j2-key-red' : 'j2-key'), name);
    k.position.set(x, PH + 0.004, z);
    parent.add(k);
    return k;
  };
  const burnKey = mkKey(prog, 'burn key', 0.075, 0.055, true);
  const stopKey = mkKey(prog, 'stop key', 0.105, 0.055);
  const lampGeo = own(new THREE.SphereGeometry(0.0035, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const lampColors = new Map<THREE.MeshStandardMaterial, number>();
  const mkLamp = (parent: THREE.Object3D, color: number, x: number, y: number, z: number) => {
    const m = own(glowMaterial(color, 0));
    lampColors.set(m, color);
    m.color.setHex(0x2a2222);
    const l = new THREE.Mesh(lampGeo, m);
    l.position.set(x, y, z);
    parent.add(l);
    return m;
  };
  const lampProgram = mkLamp(prog, 0xff3b2a, 0.04, PH, 0.02);
  const lampOk = mkLamp(prog, 0x5cff6a, 0.075, PH, 0.02);
  const lampErr = mkLamp(prog, 0xff3b2a, 0.105, PH, 0.02);
  stage.label(prog, 'PROM programmer', { offset: [0, PH + 0.06, 0] });
  stage.tagPart(prog, 'programmer', () => ({ state: model.programmer.state, loop: `${model.programmer.loop} of 32`, word: model.programmer.addr.toString(16).toUpperCase() }), {
    name: 'PROM programmer',
    rule: 'Burns a 1702A by the data sheet: for every word, the address in its complement, the data on the outputs (−48 V for a 1, ground for a 0), then VDD and the program pin to −48 V and VGG to −35 V for 3 ms; a word every 15 ms (20 % duty); all 256 words, 32 times over: about two minutes. Then it reads every word back.',
  });

  // ---- the UV eraser -------------------------------------------------------------------------------------------------------------
  const er = new THREE.Group();
  er.name = 'uv eraser';
  er.position.copy(ERASER_AT);
  root.add(er);
  const EW = 0.23;
  const ED = 0.13;
  const EH = 0.085;
  const eCase = box(EW, EH, ED, mat('j2-eraser'), 'eraser case');
  eCase.position.y = EH / 2;
  eCase.userData.casing = true;
  er.add(eCase);
  const ePanel = stage.surface({ width: EW - 0.02, height: ED - 0.03, pxPerMetre: 2400, name: 'eraser panel' });
  ePanel.mesh.rotation.x = -Math.PI / 2;
  ePanel.mesh.position.set(0, EH + 0.0006, -0.005);
  er.add(ePanel.mesh);
  // the drawer (slides toward you while the chip goes in or out)
  const drawer = new THREE.Group();
  drawer.name = 'eraser drawer';
  er.add(drawer);
  const drawerFront = box(0.12, 0.022, 0.006, mat('j2-panel-dark'), 'drawer front');
  drawerFront.position.set(0, 0.016, ED / 2 + 0.003);
  drawer.add(drawerFront);
  const drawerTray = box(0.11, 0.004, 0.09, mat('j2-foam'), 'drawer tray');
  drawerTray.position.set(0, 0.008, ED / 2 - 0.045);
  drawer.add(drawerTray);
  const handle = box(0.04, 0.005, 0.006, mat('j2-pin'));
  handle.position.set(0, 0.016, ED / 2 + 0.008);
  drawer.add(handle);
  const ERASER_SPOT_LOCAL = new THREE.Vector3(0, 0.01, ED / 2 - 0.045);
  // the tube, an inch above the tray
  const tubeMat = own(new THREE.MeshStandardMaterial({ color: 0xcfc6ea, emissive: 0x9d6bff, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.85 }));
  const tube = new THREE.Mesh(own(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 16)), tubeMat);
  tube.rotation.z = Math.PI / 2;
  tube.position.set(0, 0.01 + 0.0254, ED / 2 - 0.045);
  tube.name = 'uv tube';
  er.add(tube);
  // the violet glow at the slit in front
  const slitMat = own(glowMaterial(0x9d6bff, 0));
  const slit = new THREE.Mesh(own(new THREE.BoxGeometry(0.1, 0.004, 0.001)), slitMat);
  slit.position.set(0, 0.034, ED / 2 + 0.0006);
  er.add(slit);
  const startKey = mkKey(er, 'start key', 0.075, 0.035, false);
  startKey.position.y = EH + 0.004;
  const uvLamp = mkLamp(er, 0x9d6bff, 0.075, EH, -0.015);
  stage.label(er, 'UV eraser (2537 Å)', { offset: [0, EH + 0.06, 0] });
  stage.tagPart(er, 'uv-eraser', () => ({ lamp: model.eraser.lamp.name, on: model.eraser.on, 'time left': fmtMinSec(model.eraser.remaining()), 'dose on the chip': `${model.chip.dose().toFixed(2)} W·s/cm²` }), {
    name: 'UV eraser',
    rule: 'A short-wave mercury tube (2537 Å) an inch above the chip’s window. The photons (4.9 eV) let the electrons trapped on the floating gates escape over the oxide’s barrier. Intel recommended 6 W·s/cm² for the 1702A: 17.5 minutes under a UVS-54, 8.3 under an S-52. Opening the drawer switches it off.',
  });

  // ---- the board ------------------------------------------------------------------------------------------------------------------
  const brd = new THREE.Group();
  brd.name = '8008 board';
  brd.position.copy(BOARD_AT);
  root.add(brd);
  const BW = 0.25;
  const BD = 0.16;
  const pcb = box(BW, 0.0016, BD, mat('j2-pcb'), 'pcb');
  pcb.position.y = 0.012;
  brd.add(pcb);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const st = new THREE.Mesh(own(new THREE.CylinderGeometry(0.003, 0.003, 0.012, 8)), mat('brass'));
    st.position.set(sx * (BW / 2 - 0.008), 0.006, sz * (BD / 2 - 0.008));
    brd.add(st);
  }
  const top = 0.0128;
  const dip = (n: number, wide: boolean, m: THREE.Material, x: number, z: number, name = '') => {
    const len = (n / 2) * 0.00254 + 0.002;
    const d = box(len, 0.004, wide ? 0.0152 : 0.0075, m, name);
    d.position.set(x, top + 0.0035, z);
    brd.add(d);
    return d;
  };
  const i8008 = dip(18, false, mat('j2-ceramic'), -0.05, -0.02, '8008');
  const lid8008 = new THREE.Mesh(own(new THREE.BoxGeometry(0.009, 0.0003, 0.005)), mat('j2-gold'));
  lid8008.position.set(i8008.position.x, top + 0.0057, i8008.position.z);
  brd.add(lid8008);
  const socket = dip(24, true, mat('j2-socket'), 0.045, -0.02, 'prom socket');
  socket.scale.y = 0.5;
  socket.position.y = top + 0.0018;
  const BOARD_SPOT = new THREE.Vector3(0.045, top + 0.0034, -0.02);
  for (let k = 0; k < 6; k++) dip(k < 2 ? 16 : 14, false, mat('j2-dip-black'), -0.085 + k * 0.034, 0.045, '');
  const resetKey = box(0.012, 0.008, 0.012, mat('j2-key-red'), 'reset key');
  resetKey.position.set(0.1, top + 0.004, 0.055);
  brd.add(resetKey);
  const ledMat = own(glowMaterial(0xff3b2a, 0));
  const led = new THREE.Mesh(own(new THREE.SphereGeometry(0.0022, 10, 8)), ledMat);
  led.position.set(0.1, top + 0.002, 0.03);
  brd.add(led);
  const connector = box(0.03, 0.008, 0.008, mat('j2-dip-black'), 'tty connector');
  connector.position.set(-BW / 2 + 0.02, top + 0.004, -BD / 2 + 0.01);
  brd.add(connector);
  stage.label(brd, '8008 board', { offset: [0, 0.07, 0] });
  stage.tagPart(brd, '8008-board', () => ({ '8008': model.board.runner.state, PC: model.board.cpu.PC.toString(16).toUpperCase(), 'line (port 8)': model.board.port8 & 1 ? 'mark' : 'space', 'PROM socket': model.where === 'board' ? 'the 1702A' : 'empty' }), {
    name: 'The 8008 board',
    rule: 'An 8008 at 500 kHz, a PROM socket at 0000H–00FFH and an output latch on port 8 whose bit 0 drives the Teletype’s line. At RESET the 8008 runs the program in the PROM; with no UART on the board, the program times each unit of each character itself, 110 baud.',
  });
  // the cable to the Teletype
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(BOARD_AT.x - BW / 2 + 0.02, 0.016, BOARD_AT.z - BD / 2 + 0.01),
    new THREE.Vector3(BOARD_AT.x - BW / 2 - 0.04, 0.004, BOARD_AT.z - BD / 2 - 0.02),
    new THREE.Vector3(TTY_AT.x + 0.2, 0.004, TTY_AT.z - 0.12),
    new THREE.Vector3(TTY_AT.x + 0.12, 0.03, TTY_AT.z - 0.2),
  ]);
  const cable = new THREE.Mesh(own(new THREE.TubeGeometry(cableCurve, 40, 0.0025, 6, false)), mat('j2-cable'));
  root.add(cable);

  // ---- the Teletype ----------------------------------------------------------------------------------------------------------------
  const tv = buildModel33View({ stage, audio }, model.board.tty, { name: 'teletype', volume: 0.55, interactive: false });
  tv.object.position.copy(TTY_AT);
  tv.object.rotation.y = 0.38;
  root.add(tv.object);
  stage.label(tv.object, 'Teletype Model 33 KSR', { offset: [0, 0.45, -0.2] });

  // ---- the bench pad (where the chip can be put down) ----------------------------------------------------------------------------------
  const pad = box(0.07, 0.004, 0.05, mat('j2-foam'), 'foam pad');
  pad.position.set(PAD_AT.x, 0.002, PAD_AT.z);
  root.add(pad);

  // ---- the cell view (Inside) ----------------------------------------------------------------------------------------------------------
  const cellsG = new THREE.Group();
  cellsG.name = 'cell view';
  cellsG.position.copy(CELLS_AT);
  cellsG.rotation.y = -0.35;
  root.add(cellsG);
  const CW = 0.34;
  const CHh = 0.25;
  const cellSurf = stage.surface({ width: CW, height: CHh, pxPerMetre: 3000, emissive: true, name: 'cell view surface' });
  cellSurf.mesh.position.set(0, 0.03 + CHh / 2, 0);
  cellsG.add(cellSurf.mesh);
  const easel = box(CW + 0.01, CHh + 0.01, 0.006, mat('j2-panel-dark'));
  easel.position.set(0, 0.03 + CHh / 2, -0.004);
  cellsG.add(easel);
  const leg = box(0.01, 0.03, 0.04, mat('j2-panel-dark'));
  leg.position.set(0, 0.015, -0.01);
  cellsG.add(leg);
  stage.label(cellsG, 'Inside: the cells', { offset: [0, CHh + 0.06, 0], inside: true });
  stage.tagPart(cellsG, 'famos-cell', () => ({ word: cellWord.toString(16).toUpperCase(), reads: model.chip.read(cellWord).toString(16).toUpperCase() }), {
    name: 'FAMOS cells',
    rule: 'Each bit: a p-channel transistor whose gate is sealed in oxide, connected to nothing. Hot electrons from a −48 V pulse land on it and stay; their charge turns the transistor on (a 1). Ultraviolet lets them escape (a 0). The dots stand for the trapped electrons.',
  });

  // ---- the engineer -----------------------------------------------------------------------------------------------------------------
  const fig = people.figure({ name: 'the engineer', role: 'engineer', position: [-0.02, 0, -0.5], scale: 1 }) as PersonFigureExt;
  fig.face(-0.3, 0);
  let lastDoing = '';
  let lastSaid = 0;

  // ---- places, and moving the chip ------------------------------------------------------------------------------------------------------
  const world = (g: THREE.Object3D, local: THREE.Vector3) => g.localToWorld(local.clone());
  const spotOf = (p: Place): THREE.Vector3 => {
    root.updateMatrixWorld(true);
    if (p === 'programmer') return world(prog, PROG_SPOT);
    if (p === 'eraser') return world(drawer, ERASER_SPOT_LOCAL);
    if (p === 'board') return world(brd, BOARD_SPOT);
    return new THREE.Vector3(PAD_AT.x, 0.004, PAD_AT.z);
  };
  let from: Place = 'board';
  const placeChip = (now: number) => {
    const w = model.where;
    const e = model.engineer;
    const to = model.goingTo;
    let pos: THREE.Vector3;
    let lift = 0;
    if (w !== 'hand') {
      from = w;
      pos = spotOf(w);
      // lifting it out
      if (to && e.doing && e.at === w && e.endsAt > e.startedAt) lift = 0.02 * Math.min(1, (now - e.startedAt) / (e.endsAt - e.startedAt));
    } else {
      const a = spotOf(from);
      const b = to ? spotOf(to) : a;
      if (e.doing.startsWith('carries') && e.endsAt > e.startedAt) {
        const u = Math.min(1, Math.max(0, (now - e.startedAt) / (e.endsAt - e.startedAt)));
        const s = u * u * (3 - 2 * u);
        pos = a.clone().lerp(b, s);
        lift = 0.02 + Math.sin(Math.PI * s) * 0.08;
      } else if (e.endsAt > e.startedAt && e.at === to) {
        const u = Math.min(1, Math.max(0, (now - e.startedAt) / (e.endsAt - e.startedAt)));
        pos = b.clone();
        lift = 0.02 * (1 - u);
      } else {
        pos = a.clone();
        lift = 0.02;
      }
    }
    chipG.position.set(pos.x, pos.y + lift, pos.z);
    // the chip lies along the socket's length
    chipG.rotation.y = 0;
  };

  // the drawer comes out while the chip goes in or out of it
  let drawerOut = 0;
  const drawerTarget = () => {
    const e = model.engineer;
    if (e.at === 'eraser' && (e.doing.startsWith('opens') || e.doing.startsWith('lays'))) return 1;
    return 0;
  };

  // ---- the controls -----------------------------------------------------------------------------------------------------------------------
  const say = (r: { ok: boolean; why?: string }) => {
    if (r.why) hud.toast(r.why, 4000);
  };
  const moveTo = (p: Place) => {
    const r = model.moveChip(p);
    say(r);
  };
  const click = (obj: THREE.Object3D, fn: () => void) => offs.push(stage.interact(obj, { cursor: 'pointer', onClick: () => fn() }));
  click(zif, () => moveTo('programmer'));
  click(drawerFront, () => moveTo('eraser'));
  click(handle, () => moveTo('eraser'));
  click(socket, () => moveTo('board'));
  click(pad, () => moveTo('bench'));
  click(burnKey, () => {
    audio.play('key-down', { volume: 0.4 });
    say(model.burn());
  });
  click(stopKey, () => {
    audio.play('key-down', { volume: 0.4 });
    model.stopBurn();
  });
  click(startKey, () => {
    audio.play('key-down', { volume: 0.4 });
    if (model.eraser.on) model.stopErase();
    else say(model.erase());
  });
  click(resetKey, () => {
    audio.play('key-down', { volume: 0.4 });
    say(model.resetBoard());
  });
  offs.push(stage.keys.on('1', { down: () => moveTo('programmer') }));
  offs.push(stage.keys.on('2', { down: () => moveTo('eraser') }));
  offs.push(stage.keys.on('3', { down: () => moveTo('board') }));
  offs.push(stage.keys.on('b', { down: () => say(model.burn()) }));
  offs.push(stage.keys.on('e', { down: () => (model.eraser.on ? model.stopErase() : say(model.erase())) }));
  offs.push(stage.keys.on('r', { down: () => say(model.resetBoard()) }));

  // ---- camera views ---------------------------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [0, 0.62, 0.98], target: [0, 0.05, -0.02] });
  const chipView = (p: Place) => {
    const c = spotOf(p);
    stage.addView('The chip', { position: [c.x, c.y + 0.045, c.z + 0.035], target: [c.x, c.y + 0.004, c.z] });
  };
  chipView('board');
  let viewFor: string = 'board';
  stage.addView('The programmer', { position: [PROG_AT.x, 0.33, PROG_AT.z + 0.32], target: [PROG_AT.x, 0.05, PROG_AT.z] });
  stage.addView('The UV eraser', { position: [ERASER_AT.x, 0.3, ERASER_AT.z + 0.3], target: [ERASER_AT.x, 0.04, ERASER_AT.z] });
  stage.addView('The board', { position: [BOARD_AT.x, 0.28, BOARD_AT.z + 0.27], target: [BOARD_AT.x, 0.01, BOARD_AT.z] });
  root.updateMatrixWorld(true);
  const paperW = tv.object.localToWorld(tv.spots.paper.clone());
  stage.addView('The Teletype’s paper', { position: [paperW.x + 0.05, paperW.y + 0.16, paperW.z + 0.3], target: [paperW.x, paperW.y, paperW.z] });
  stage.addView('Inside: the cells', { position: [CELLS_AT.x - 0.12, 0.17, CELLS_AT.z + 0.36], target: [CELLS_AT.x, 0.155, CELLS_AT.z] });
  stage.setView('The bench', false);

  // ---- the HUD -------------------------------------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: '1702A EPROM · 1971', corner: 'tr', className: 'j2-hud' });
  const rChip = hud.readout(p, 'the chip', '');
  const rProg = hud.readout(p, 'programmer', '');
  const rUv = hud.readout(p, 'UV eraser', '');
  const rBoard = hud.readout(p, '8008 board', '');
  const rEng = hud.readout(p, 'engineer', '');
  const rFit = hud.readout(p, 'banner', '');
  const row = h('div', { class: 'hud-row' });
  p.append(row);
  const doBtn = hud.button(row, 'Change the banner (the engineer)', () => (model.engineer.busy ? model.engineer.cancel() : model.changeBanner()), { primary: true, title: 'The engineer erases the chip if it needs it, burns the message as the banner, puts it in the board and presses RESET' });
  hud.button(row, 'RESET the board', () => say(model.resetBoard()));
  const tip = h('div', { class: 'j2-tip' });
  p.append(tip);

  // ---- the speed decides the detail ------------------------------------------------------------------------------------------------------------------
  let lastSim = sim.now;
  let rate = 1e6;
  const watchSpeed = (dt: number) => {
    const adv = sim.now - lastSim;
    lastSim = sim.now;
    if (dt > 0) rate = rate * 0.8 + (adv / dt) * 0.2;
    model.setFast(ctx.clock.running && rate > 2.5e6);
  };

  // ---- Inside ----------------------------------------------------------------------------------------------------------------------------------------
  const applyMode = (mode: 'use' | 'inside') => {
    const inside = mode === 'inside';
    tv.setInside(inside);
    cellsG.visible = inside;
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  // ---- every frame ----------------------------------------------------------------------------------------------------------------------------------------
  let cellWord = bannerAt();
  let hudAt = 0;
  let panelAt = 0;
  let dieVersion = -1;
  let dieAt = 0;
  let cellsAt = 0;
  let wall = 0;
  let lastPulse = false;
  let lastLine = true;
  return {
    frame(dt) {
      wall += dt;
      watchSpeed(dt);
      const now = sim.now;
      tv.update(dt);
      placeChip(now);
      const m = model;
      if (m.where !== 'hand' && m.where !== viewFor) {
        viewFor = m.where;
        chipView(m.where);
      }
      // the programmer's lamps and lever
      const pr = m.programmer;
      const lit = (lm: THREE.MeshStandardMaterial, v: number) => {
        lm.emissiveIntensity = v;
        lm.color.setHex(v > 0 ? lampColors.get(lm)! : 0x2a2222);
      };
      lit(lampProgram, pr.pulsing ? 3 : pr.busy ? 0.4 : 0);
      lit(lampOk, pr.state === 'done' ? 2.2 : 0);
      lit(lampErr, pr.state === 'failed' ? 2.6 : 0);
      const leverUp = m.where !== 'programmer' || (m.engineer.at === 'programmer' && m.goingTo !== null);
      lever.rotation.x += ((leverUp ? -1.2 : 0) - lever.rotation.x) * Math.min(1, dt * 10);
      if (pr.pulsing !== lastPulse) {
        lastPulse = pr.pulsing;
        if (pr.pulsing && ctx.clock.speed <= 1 && ctx.clock.running) audio.play('relay', { volume: 0.05, pitch: 1.6 });
      }
      // the eraser
      const on = m.eraser.on;
      tubeMat.emissiveIntensity = on ? 2.4 : 0;
      slitMat.emissiveIntensity = on ? 2.5 : 0;
      slitMat.color.setHex(on ? 0x9d6bff : 0x1d1a24);
      uvLamp.emissiveIntensity = on ? 2.5 : 0;
      uvLamp.color.setHex(on ? 0x9d6bff : 0x2a2222);
      drawerOut += (drawerTarget() - drawerOut) * Math.min(1, dt * 6);
      drawer.position.z = drawerOut * 0.07;
      // the board's line LED follows the line
      const line = (m.board.port8 & 1) === 1;
      ledMat.emissiveIntensity = m.board.running ? (line ? 1.6 : 0.25) : 0.6;
      if (line !== lastLine) lastLine = line;
      // the die under the window
      if (m.chip.version !== dieVersion || (on && wall - dieAt > 0.5)) {
        if (wall - dieAt > 0.15) {
          dieVersion = m.chip.version;
          dieAt = wall;
          drawDie();
        }
      }
      // the cell view follows the word being programmed, else the banner's first word
      if (pr.busy) cellWord = pr.addr;
      else if (m.where === 'eraser' || m.where === 'board') cellWord = Math.min(255, bannerAt());
      if (cellsG.visible && wall - cellsAt > 1 / 20) {
        cellsAt = wall;
        drawCells(cellSurf.ctx, cellSurf.canvas.width, cellSurf.canvas.height, {
          chip: m.chip,
          word: cellWord,
          uv: on && m.where === 'eraser',
          pulse: pr.pulsing ? { data: pr.buffer[pr.addr] ?? 0 } : null,
          t: wall,
          where: m.where === 'hand' ? 'in the engineer’s hand' : PLACE_NAME[m.where as Place],
        });
        cellSurf.update();
      }
      // the panels' readouts
      if (wall - panelAt > 0.1) {
        panelAt = wall;
        paintProgrammer(pPanel.ctx, pPanel.canvas, m);
        pPanel.update();
        paintEraser(ePanel.ctx, ePanel.canvas, m);
        ePanel.update();
      }
      // the engineer
      const e = m.engineer;
      if (e.doing !== lastDoing) {
        lastDoing = e.doing;
        const at = e.at;
        if (at) {
          const target = at === 'programmer' ? PROG_AT : at === 'eraser' ? ERASER_AT : at === 'board' ? BOARD_AT : PAD_AT;
          const fp = fig.object.position;
          fig.face(Math.atan2(target.x - fp.x, target.z - fp.z), 4e5);
        }
        fig.do(e.doing.startsWith('presses') || e.doing.startsWith('sets') ? 'press' : e.doing.startsWith('waits') ? 'look' : e.doing ? 'carry' : 'idle');
        if (e.doing && performance.now() - lastSaid > 900 && !e.doing.startsWith('waits')) {
          lastSaid = performance.now();
          fig.say(e.doing, 1400);
        }
      }
      // the HUD
      if (performance.now() - hudAt < 150) return;
      hudAt = performance.now();
      const s = m.stats();
      rChip(m.where === 'hand' ? `being carried to ${m.goingTo ? PLACE_NAME[m.goingTo].replace(/^in |^on /, '') : '…'}` : `${PLACE_NAME[m.where as Place]} · ${m.chip.ones()} bits at 1`);
      rProg(pr.state === 'burning' ? `loop ${pr.loop} of ${PROGRAM_SPEC.loops}, word ${pr.addr.toString(16).toUpperCase().padStart(2, '0')}H` : pr.state === 'done' ? 'done: every word verified' : pr.state === 'failed' ? `verify: ${pr.errors.length} words wrong` : pr.state);
      rUv(on ? `on: ${fmtMinSec(m.eraser.remaining())} left · ${m.chip.dose().toFixed(2)} W·s/cm²` : `off (${m.eraser.lamp.id}) · ${s.uvMinutes.toFixed(1)} min so far`);
      rBoard(m.board.runner.state === 'halted' ? (m.board.cpu.haltReason === 'not started' ? 'waiting for RESET' : 'halted (HLT)') : m.board.runner.state);
      rEng(e.doing || 'idle');
      rFit(`${m.banner.fitted ? `“${m.banner.fitted.slice(0, 26)}${m.banner.fitted.length > 26 ? '…' : ''}”` : '(empty)'}${m.banner.overflow ? ` · ${[...m.banner.overflow].length} characters do not fit` : ''}`);
      doBtn.textContent = e.busy ? 'Stop the engineer' : 'Change the banner (the engineer)';
      tip.textContent = 'Click a socket (or the drawer) to move the chip there: 1 programmer, 2 eraser, 3 board. B burn, E erase, R reset. The time bar makes the UV wait pass faster.';
    },
    dispose() {
      for (const o of offs) o();
      tv.dispose();
      for (const x of owned) x.dispose();
    },
  };
}

function fmtMinSec(t: number): string {
  const s = Math.max(0, Math.round(t / 1e6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The programmer's top panel: its name, the socket's legend, the LOOP and ADDRESS readouts, the lamps' and keys' legends. */
function paintProgrammer(g: CanvasRenderingContext2D, c: HTMLCanvasElement, m: J2Model): void {
  const W = c.width;
  const H = c.height;
  const pr = m.programmer;
  g.fillStyle = '#2a2d31';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#e8e2d2';
  g.font = `bold ${H * 0.07}px Helvetica, Arial, sans-serif`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText('PROM PROGRAMMER · 1702A', W * 0.04, H * 0.1);
  g.font = `${H * 0.05}px Helvetica, Arial, sans-serif`;
  g.fillStyle = '#b9b2a0';
  g.fillText('VDD −48 V · VGG −35 V · VBB +12 V · 3 ms, 20 %', W * 0.04, H * 0.2);
  // readouts
  const seg = (label: string, value: string, x: number, y: number) => {
    g.fillStyle = '#e8e2d2';
    g.font = `${H * 0.05}px Helvetica, Arial, sans-serif`;
    g.fillText(label, x, y - H * 0.08);
    g.fillStyle = '#0c0c0c';
    g.fillRect(x, y - H * 0.05, W * 0.15, H * 0.12);
    g.fillStyle = '#ff4a2a';
    g.font = `bold ${H * 0.1}px "Courier New", monospace`;
    g.fillText(value, x + W * 0.015, y + H * 0.012);
  };
  seg('LOOP', pr.state === 'burning' ? String(pr.loop).padStart(2, '0') : pr.state === 'done' || pr.state === 'failed' ? '32' : '--', W * 0.6, H * 0.36);
  seg('ADDRESS', pr.state === 'burning' ? pr.addr.toString(16).toUpperCase().padStart(2, '0') : '--', W * 0.79, H * 0.36);
  g.fillStyle = '#e8e2d2';
  g.font = `${H * 0.045}px Helvetica, Arial, sans-serif`;
  g.textAlign = 'center';
  // lamps (at x 0.04, 0.075, 0.105 m on a 0.25 m panel: 0.66, 0.8, 0.92 of the width)
  g.fillText('PROGRAM', W * 0.66, H * 0.58);
  g.fillText('OK', W * 0.8, H * 0.58);
  g.fillText('ERROR', W * 0.92, H * 0.58);
  g.fillText('BURN', W * 0.8, H * 0.93);
  g.fillText('STOP', W * 0.92, H * 0.93);
  g.fillText('ZIF SOCKET', W * 0.22, H * 0.47);
  g.textAlign = 'left';
}

/** The eraser's top panel: the timer, the lamp, the dose. */
function paintEraser(g: CanvasRenderingContext2D, c: HTMLCanvasElement, m: J2Model): void {
  const W = c.width;
  const H = c.height;
  g.fillStyle = '#2b2f35';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#e8e2d2';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = `bold ${H * 0.09}px Helvetica, Arial, sans-serif`;
  g.fillText('UV EPROM ERASER', W * 0.04, H * 0.12);
  g.font = `${H * 0.07}px Helvetica, Arial, sans-serif`;
  g.fillStyle = '#b9b2a0';
  g.fillText(`${m.eraser.lamp.id} · 2537 Å · ${m.eraser.lamp.uwPerCm2.toLocaleString('en-GB')} µW/cm²`, W * 0.04, H * 0.27);
  // the timer
  g.fillStyle = '#0c0c0c';
  g.fillRect(W * 0.04, H * 0.4, W * 0.42, H * 0.3);
  g.fillStyle = m.eraser.on ? '#c9a2ff' : '#5a4a7a';
  g.font = `bold ${H * 0.22}px "Courier New", monospace`;
  const left = m.eraser.on ? m.eraser.remaining() : m.eraser.setFor || 0;
  g.fillText(fmtMinSec(left), W * 0.07, H * 0.56);
  g.fillStyle = '#e8e2d2';
  g.font = `${H * 0.065}px Helvetica, Arial, sans-serif`;
  g.fillText(`dose ${m.chip.dose().toFixed(2)} W·s/cm² (6 recommended)`, W * 0.04, H * 0.84);
  g.textAlign = 'center';
  g.fillText(m.eraser.on ? 'STOP' : 'START', W * 0.83, H * 0.72);
  g.textAlign = 'right';
  g.fillText('UV ON', W * 0.79, H * 0.4);
  g.textAlign = 'left';
}
