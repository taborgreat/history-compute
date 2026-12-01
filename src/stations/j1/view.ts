/**
 * J1 on the bench: the board (the chip, its memories, a crystal) at the back,
 * the adding machine's keys and display in front of it, a Teletype Model 33
 * on the left, and on the right, for the 4004, its die enlarged sixty times
 * (the bench's own labelled floorplan) with the chip's memory as bytes below.
 * Click a key (or type 0–9, +, = or Enter, C or Esc) to work the adding
 * machine; the person at the keys does it when the bench does.
 *
 * Inside: the packages open to show the dies, and the die drawing lights the
 * blocks the instruction cycle is using now (slow the clock to 1 µs/s or 10
 * µs/s to watch A1 A2 A3, M1 M2, X1 X2 X3 go by).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { StationView, ViewContext } from '../../contracts/station';
import { formatDuration } from '../../core/time';
import { buildByteStripView } from '../../parts/byte/view';
import { InputClock } from '../../parts/keyboard/view';
import { defineMaterial, mat } from '../../parts/materials';
import type { PersonFigureExt } from '../../parts/people';
import type { I4004 } from '../../systems/cpu/machines/i4004';
import type { I8008 } from '../../systems/cpu/machines/i8008';
import type { I8080 } from '../../systems/cpu/machines/i8080';
import { buildModel33View } from '../../systems/terminal/view';
import { h } from '../../ui/dom';
import { KEY_LEGENDS } from './programs';
import type { J1Model } from './model';
import './j1.css';

defineMaterial('j1-pcb', { color: 0x24603d, metalness: 0.1, roughness: 0.55 });
defineMaterial('j1-ceramic', { color: 0xe6e0d2, metalness: 0.02, roughness: 0.5 });
defineMaterial('j1-ceramic-purple', { color: 0x6f5a86, metalness: 0.05, roughness: 0.45 });
defineMaterial('j1-plastic', { color: 0x1d1d20, metalness: 0.1, roughness: 0.55 });
defineMaterial('j1-gold', { color: 0xd6ae48, metalness: 0.95, roughness: 0.25 });
defineMaterial('j1-pin', { color: 0xc9cdd2, metalness: 0.9, roughness: 0.3 });
defineMaterial('j1-can', { color: 0xc4c8cc, metalness: 0.9, roughness: 0.25 });
defineMaterial('j1-case', { color: 0xc9c2b2, metalness: 0.08, roughness: 0.5 });
defineMaterial('j1-key', { color: 0xe7e2d6, metalness: 0.05, roughness: 0.4 });
defineMaterial('j1-key-op', { color: 0x3f4752, metalness: 0.05, roughness: 0.45 });
defineMaterial('j1-key-red', { color: 0xa03a2e, metalness: 0.05, roughness: 0.4 });
defineMaterial('j1-bezel', { color: 0x141417, metalness: 0.2, roughness: 0.4 });
defineMaterial('j1-frame', { color: 0x3a2a1c, metalness: 0.05, roughness: 0.6 });
defineMaterial('j1-die', { color: 0x40524a, metalness: 0.5, roughness: 0.35 });

const BOARD_AT = new THREE.Vector3(0.0, 0, -0.13);
const PAD_AT = new THREE.Vector3(0.0, 0, 0.07);
const TTY_AT = new THREE.Vector3(-0.5, 0, -0.17);
const DIE_AT = new THREE.Vector3(0.3, 0, -0.17);
const STRIP_AT = new THREE.Vector3(0.25, 0.003, 0.1);
/** The board: 20 × 13 cm. */
const BW = 0.2;
const BD = 0.13;

/** Where each chip sits on the board (board-local x, z; its pins along x), per processor. */
interface ChipPlace {
  name: string;
  pins: number;
  wide?: boolean;
  body: string;
  lid?: boolean;
  mark: string;
  x: number;
  z: number;
  rot?: number;
  silk: string;
}

function chipsFor(chip: '4004' | '8008' | '8080'): ChipPlace[] {
  if (chip === '4004')
    return [
      { name: 'cpu-4004', pins: 16, body: 'j1-ceramic', lid: true, mark: 'C4004', x: -0.055, z: 0.005, silk: 'CPU 4004' },
      { name: '4001 ROM 0', pins: 16, body: 'j1-plastic', mark: 'P4001', x: 0.0, z: -0.03, silk: 'ROM 0' },
      { name: '4001 ROM 1', pins: 16, body: 'j1-plastic', mark: 'P4001', x: 0.04, z: -0.03, silk: 'ROM 1' },
      { name: '4002 RAM 0', pins: 16, body: 'j1-plastic', mark: 'P4002', x: 0.0, z: 0.02, silk: 'RAM 0' },
      { name: '4002 RAM 1', pins: 16, body: 'j1-plastic', mark: 'P4002', x: 0.04, z: 0.02, silk: 'RAM 1' },
      { name: '4002 RAM 2', pins: 16, body: 'j1-plastic', mark: 'P4002', x: 0.08, z: 0.02, silk: 'RAM 2' },
    ];
  if (chip === '8008')
    return [
      { name: 'cpu-8008', pins: 18, body: 'j1-ceramic-purple', lid: true, mark: 'C8008', x: -0.06, z: 0.005, silk: 'CPU 8008' },
      { name: 'ROM 0', pins: 24, wide: true, body: 'j1-plastic', mark: 'C1302', x: -0.005, z: -0.032, silk: 'ROM 0' },
      { name: 'ROM 1', pins: 24, wide: true, body: 'j1-plastic', mark: 'C1302', x: 0.05, z: -0.032, silk: 'ROM 1' },
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ name: `RAM ${i}`, pins: 16, body: 'j1-plastic', mark: 'P1101', x: -0.024 + i * 0.0135, z: 0.03, rot: Math.PI / 2, silk: i === 0 ? 'RAM 1101 × 8' : '' })),
    ];
  return [
    { name: 'cpu-8080', pins: 40, wide: true, body: 'j1-ceramic', lid: true, mark: 'C8080A', x: -0.045, z: 0.0, silk: 'CPU 8080' },
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ name: `RAM ${i}`, pins: 16, body: 'j1-plastic', mark: 'P2102', x: 0.015 + (i % 4) * 0.018, z: -0.045 + Math.floor(i / 4) * 0.026, rot: Math.PI / 2, silk: i === 0 ? 'RAM 2102' : '' })),
    { name: 'uart', pins: 40, wide: true, body: 'j1-plastic', mark: 'AY-5-1013', x: 0.045, z: 0.038, silk: 'UART' },
    { name: '8224 clock', pins: 16, body: 'j1-plastic', mark: 'P8224', x: -0.06, z: 0.042, silk: '8224' },
  ];
}

/** The board's top: solder mask, copper pads and traces, the silkscreen, the edge connector. */
function paintBoard(c: CanvasRenderingContext2D, W: number, H: number, chips: ChipPlace[], title: string): void {
  const P = (m: number) => m * (W / BW);
  const X = (x: number) => P(x + BW / 2);
  const Z = (z: number) => P(z + BD / 2);
  c.fillStyle = '#1f5a37';
  c.fillRect(0, 0, W, H);
  // the edge connector's gold fingers along the back
  c.fillStyle = '#d6ae48';
  for (let i = 0; i < 36; i++) c.fillRect(X(-0.085 + i * 0.0048), 0, P(0.0026), P(0.008));
  // buses: bundles of traces across the board, front and back
  const copper = 'rgba(214, 174, 86, 0.55)';
  c.strokeStyle = copper;
  c.lineWidth = Math.max(1.2, P(0.0005));
  for (const zb of [-0.052, 0.052]) {
    for (let k = 0; k < 8; k++) {
      c.beginPath();
      c.moveTo(X(-0.09), Z(zb + (k - 3.5) * 0.0016));
      c.lineTo(X(0.09), Z(zb + (k - 3.5) * 0.0016));
      c.stroke();
    }
  }
  for (const ch of chips) {
    const n = ch.pins / 2;
    const L = n * 0.00254;
    const Wd = ch.wide ? 0.0152 : 0.0076;
    const rot = ch.rot ?? 0;
    for (let i = 0; i < n; i++)
      for (const side of [-1, 1]) {
        // a pad under each pin, and a trace from it to the nearer bus
        const lx = -L / 2 + 0.00127 + i * 0.00254;
        const lz = side * (Wd / 2 + 0.0004);
        const x = ch.x + (rot ? -lz : lx);
        const z = ch.z + (rot ? lx : lz);
        c.fillStyle = '#d6ae48';
        c.fillRect(X(x) - P(0.0008), Z(z) - P(0.0008), P(0.0016), P(0.0016));
        if (i % 2 === 0) {
          const busZ = z < 0 ? -0.052 + ((i + (side > 0 ? 1 : 0)) % 8 - 3.5) * 0.0016 : 0.052 + ((i + (side > 0 ? 1 : 0)) % 8 - 3.5) * 0.0016;
          c.strokeStyle = copper;
          c.beginPath();
          c.moveTo(X(x), Z(z));
          c.lineTo(X(x), Z(busZ));
          c.stroke();
        }
      }
    if (ch.silk) {
      c.fillStyle = 'rgba(240, 240, 230, 0.85)';
      c.font = `${Math.floor(P(0.0042))}px Arial`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(ch.silk, X(ch.x), Z(ch.z + (rot ? 0 : Wd / 2 + 0.0055)));
    }
  }
  c.fillStyle = 'rgba(240, 240, 230, 0.8)';
  c.font = `bold ${Math.floor(P(0.0045))}px Arial`;
  c.textAlign = 'left';
  c.fillText(title, X(-0.095), Z(0.06));
}


const CHIP_INFO = {
  '4004': { name: 'Intel 4004 (1971)', year: '1971', rule: 'A whole processor on one chip: four bits, 46 instructions, 740 kHz. Each instruction cycle is eight clock periods (10.8 µs): A1 A2 A3 send the 12-bit address out on the 4-bit bus a nibble at a time, M1 M2 bring the instruction back from a 4001 ROM, X1 X2 X3 do it. Sixteen 4-bit index registers, a stack of three return addresses; DAA adds in decimal, KBP reads a keyboard row.' },
  '8008': { name: 'Intel 8008 (1972)', year: '1972', rule: 'Eight bits on one chip: seven registers (M is memory at H and L), 14-bit addresses, a stack of seven return addresses on the chip. A 500 kHz clock, two clock periods to a state: 5 states (20 µs) for the simplest instruction, 11 for a jump. No decimal adjust: decimal digits are corrected by hand.' },
  '8080': { name: 'Intel 8080 (1974)', year: '1974', rule: 'The 8008 made fast and complete: 16 address lines and 8 data lines of its own, a 2 MHz clock, 4 to 18 states (2 to 9 µs) an instruction, the flags S Z AC P CY, DAA for two decimal digits a byte, 256 ports. At the start of every machine cycle it puts a status byte on the data bus: an Altair shows it on its lights (J3).' },
} as const;

const SEG: Record<string, string> = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '' };

/** The keypad's layout: the legend at each place, left to right, top to bottom (the wires decide the codes). */
const PAD = [
  ['7', '8', '9', 'C'],
  ['4', '5', '6', '+'],
  ['1', '2', '3', '='],
  ['0', '', '', ''],
];

interface DieBlock {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The bench's own floorplan of the 4004's blocks (not a die photograph; places and sizes approximate). */
const DIE_BLOCKS: DieBlock[] = [
  { id: 'stack', label: 'ADDRESS STACK\n4 × 12 bits:\nthe PC and 3 returns', x: 0.05, y: 0.1, w: 0.25, h: 0.5 },
  { id: 'decode', label: 'INSTRUCTION\nREGISTER\nAND DECODER', x: 0.33, y: 0.1, w: 0.27, h: 0.4 },
  { id: 'index', label: 'INDEX REGISTERS\n16 × 4 bits\n(8 pairs)', x: 0.63, y: 0.1, w: 0.32, h: 0.36 },
  { id: 'bus', label: 'INTERNAL 4-BIT BUS', x: 0.05, y: 0.525, w: 0.9, h: 0.05 },
  { id: 'io', label: 'DATA BUS\nBUFFERS D0–D3', x: 0.05, y: 0.62, w: 0.25, h: 0.26 },
  { id: 'alu', label: 'ALU · ACCUMULATOR\nTEMP · CARRY\n(binary and decimal)', x: 0.33, y: 0.62, w: 0.36, h: 0.26 },
  { id: 'timing', label: 'TIMING AND\nCONTROL\nA1 A2 A3 M1 M2\nX1 X2 X3', x: 0.72, y: 0.5, w: 0.23, h: 0.38 },
];
const DIE_PADS = ['D0', 'D1', 'D2', 'D3', 'VSS', 'φ1', 'φ2', 'SYNC', 'RESET', 'TEST', 'CM-ROM', 'VDD', 'CM-RAM3', 'CM-RAM2', 'CM-RAM1', 'CM-RAM0'];

function dieBlocksFor(op: string): string[] {
  if (['JUN', 'JMS', 'JCN', 'BBL', 'JIN'].includes(op)) return ['stack', 'alu'];
  if (['ISZ', 'INC', 'FIM', 'FIN', 'XCH', 'LD'].includes(op)) return ['index', 'alu'];
  if (['SRC', 'WRM', 'RDM', 'WMP', 'WRR', 'RDR', 'WPM', 'WR0', 'WR1', 'WR2', 'WR3', 'RD0', 'RD1', 'RD2', 'RD3'].includes(op)) return ['io', 'alu'];
  if (['ADD', 'SUB', 'ADM', 'SBM'].includes(op)) return ['alu', 'index', 'io'];
  return ['alu'];
}

function box(w: number, hgt: number, d: number, m: THREE.Material): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), m);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

/** A dual-in-line package lying on the board: its body, its pins, a lid, and its marking. */
function dip(stage: Stage, opts: { pins: number; wide?: boolean; body: string; lid?: boolean; mark: string; name: string }): THREE.Group {
  const g = new THREE.Group();
  g.name = opts.name;
  const n = opts.pins / 2;
  const L = n * 0.00254 + 0.0012;
  const W = opts.wide ? 0.0152 : 0.0076;
  const bodyH = 0.0034;
  const body = box(L, bodyH, W, mat(opts.body));
  body.position.y = 0.0012 + bodyH / 2;
  body.userData.casing = true;
  g.add(body);
  const pinGeo = new THREE.BoxGeometry(0.0006, 0.0034, 0.0012);
  for (let i = 0; i < n; i++)
    for (const side of [-1, 1]) {
      const pin = new THREE.Mesh(pinGeo, mat('j1-pin'));
      pin.position.set(-L / 2 + 0.0019 + i * 0.00254, 0.0017, side * (W / 2 + 0.0004));
      g.add(pin);
    }
  if (opts.lid) {
    const lid = box(Math.min(L * 0.42, 0.012), 0.0003, W * 0.62, mat('j1-gold'));
    lid.position.set(-L * 0.08, 0.0012 + bodyH + 0.00015, 0);
    lid.userData.casing = true;
    g.add(lid);
  }
  const s = stage.surface({ width: L * 0.9, height: W * 0.8, pxPerMetre: 9000, name: `${opts.name} marking` });
  const c = s.ctx;
  c.fillStyle = 'rgba(0,0,0,0)';
  c.clearRect(0, 0, s.canvas.width, s.canvas.height);
  const dark = opts.body !== 'j1-plastic';
  c.fillStyle = dark ? '#3a3632' : '#d8d4cc';
  c.font = `bold ${Math.floor(s.canvas.height * 0.28)}px Arial`;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  c.fillText(opts.mark, s.canvas.width * 0.97, s.canvas.height * 0.5);
  c.font = `italic ${Math.floor(s.canvas.height * 0.22)}px Arial`;
  c.fillText('intel', s.canvas.width * 0.97, s.canvas.height * 0.18);
  s.update();
  const sm = s.mesh.material as THREE.MeshStandardMaterial;
  sm.transparent = true;
  s.mesh.rotation.x = -Math.PI / 2;
  s.mesh.position.y = 0.0012 + bodyH + 0.0002;
  s.mesh.userData.casing = true;
  g.add(s.mesh);
  return g;
}

export function buildJ1View(ctx: ViewContext, model: J1Model): StationView {
  const { stage, hud, audio, people, sim } = ctx;
  const { board, chip } = model;
  const { keypad, display, tty, runner } = board;
  const info = CHIP_INFO[chip];
  const root = new THREE.Group();
  root.name = 'j1';
  stage.root.add(root);
  const owned: { dispose(): void }[] = [];

  // ---- the board ---------------------------------------------------------------------------------------------
  const brd = new THREE.Group();
  brd.name = 'board';
  brd.position.copy(BOARD_AT);
  root.add(brd);
  const pcb = box(BW, 0.0016, BD, mat('j1-pcb'));
  pcb.position.y = 0.0088;
  brd.add(pcb);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const post = box(0.005, 0.008, 0.005, mat('j1-pin'));
    post.position.set((x * BW) / 2.15, 0.004, (z * BD) / 2.15);
    brd.add(post);
  }
  const places = chipsFor(chip);
  const top = stage.surface({ width: BW, height: BD, pxPerMetre: 5000, name: 'board top' });
  paintBoard(top.ctx, top.canvas.width, top.canvas.height, places, chip === '4004' ? 'MCS-4 · THE BENCH’S BOARD' : chip === '8008' ? 'MCS-8 · THE BENCH’S BOARD' : '8080 · THE BENCH’S BOARD');
  top.update();
  top.mesh.rotation.x = -Math.PI / 2;
  top.mesh.position.y = 0.0097;
  brd.add(top.mesh);
  const on = new THREE.Group();
  on.position.y = 0.0097;
  brd.add(on);
  const mem = new THREE.Group();
  mem.name = 'memory-chips';
  on.add(mem);
  let cpuChip: THREE.Group = new THREE.Group();
  let uartChip: THREE.Group | null = null;
  for (const pl of places) {
    const g = dip(stage, { pins: pl.pins, wide: pl.wide, body: pl.body, lid: pl.lid, mark: pl.mark, name: pl.name });
    g.position.set(pl.x, 0, pl.z);
    g.rotation.y = pl.rot ?? 0;
    if (pl.name.startsWith('cpu-')) {
      cpuChip = g;
      on.add(g);
    } else if (pl.name === 'uart') {
      uartChip = g;
      on.add(g);
    } else if (pl.name.includes('clock')) on.add(g);
    else mem.add(g);
  }
  stage.tagPart(cpuChip, 'cpu-chip', () => cpuState(), { name: info.name, rule: info.rule });
  stage.label(cpuChip, info.name, { offset: [0, 0.028, 0], className: 'j1-tag' });
  // its die, seen through the lid in Inside
  const smallDie = new THREE.Mesh(new THREE.PlaneGeometry(0.004, 0.003), new THREE.MeshBasicMaterial({ color: 0x8aa08e }));
  smallDie.rotation.x = -Math.PI / 2;
  smallDie.position.set(cpuChip.position.x - 0.002, 0.0048, cpuChip.position.z);
  smallDie.visible = false;
  on.add(smallDie);
  owned.push(smallDie.geometry, smallDie.material as THREE.Material);
  if (uartChip) {
    stage.tagPart(uartChip, 'uart', () => ({ 'status (port 0)': board.sio ? board.sio.status().toString(2).padStart(8, '0') : '', 'waiting to be read': board.sio?.rx !== null ? 'a character' : 'nothing', 'can send': board.sio?.txReady ? 'yes' : 'not yet' }), {
      name: 'UART (wired as the Altair’s 88-SIO)',
      rule: 'A universal asynchronous receiver/transmitter turns a byte into the start, eight bits and stop units on the Teletype’s line, and back. The program reads its status at port 0 (bit 0 low: a character has come in; bit 7 low: it can take one to send) and the character at port 1.',
    });
    stage.label(uartChip, 'UART: ports 0 and 1', { offset: [0, 0.026, 0], className: 'j1-tag dim', inside: true });
  }
  const memState = () => memoryState();
  stage.tagPart(mem, 'memory-chips', memState, { name: chip === '4004' ? '4001 ROMs and 4002 RAMs' : 'ROM and RAM', rule: chip === '4004' ? 'A 4001 holds 256 bytes of program, set when the chip is made, and has four I/O lines; a 4002 holds four registers of sixteen 4-bit characters (and four status characters each), and has four output lines. SRC sends the address: chip, register, character.' : 'The program sits in memory from 0000; the numbers and the message from 0800H. Each byte has its own address.' });
  stage.label(mem, chip === '4004' ? '4001 ROMs: the program · 4002 RAMs: numbers, message' : 'ROM: the program · RAM: numbers, message', { offset: [0.03, 0.03, 0], className: 'j1-tag dim', inside: true });
  const crystal = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.011, 16), mat('j1-can'));
  crystal.rotation.z = Math.PI / 2;
  crystal.position.set(-0.085, 0.004, -0.035);
  on.add(crystal);
  owned.push(crystal.geometry);
  stage.label(crystal, chip === '4004' ? 'clock: 740 kHz' : chip === '8008' ? 'clock: 500 kHz' : 'clock: 2 MHz', { offset: [0, 0.016, 0], className: 'j1-tag dim', inside: true });
  // cables: the 20 mA line to the Teletype, a ribbon to the keys and display
  const cable = (pts: [number, number, number][], r: number, m: string) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, r, 6, false), mat(m));
    tube.castShadow = true;
    root.add(tube);
    owned.push(tube.geometry);
  };
  cable([[BOARD_AT.x - BW / 2 + 0.01, 0.01, BOARD_AT.z - BD / 2], [BOARD_AT.x - 0.16, 0.004, BOARD_AT.z - 0.1], [TTY_AT.x + 0.16, 0.004, TTY_AT.z - 0.12], [TTY_AT.x + 0.12, 0.02, TTY_AT.z - 0.2]], 0.0022, 'wire-insulated');
  cable([[BOARD_AT.x, 0.01, BOARD_AT.z + BD / 2], [BOARD_AT.x + 0.005, 0.003, BOARD_AT.z + BD / 2 + 0.04], [PAD_AT.x, 0.006, PAD_AT.z - 0.06]], 0.0016, 'enamel-grey');

  // the phase under way, over the board (Inside)
  const phaseTag = stage.label(brd, '', { offset: [-0.05, 0.075, 0], className: 'j1-tag phase', inside: true });

  // a key goes down and up at the sim time it really happened, even when both fall between two frames
  const input = new InputClock(sim);
  const pressAt = (code: number, down: boolean, wallMs?: number) => {
    const t = input.now(wallMs);
    if (t <= sim.now) model.press(code, down);
    else sim.at(t, () => model.press(code, down), `you press a key`);
  };

  // ---- the keys and the display ------------------------------------------------------------------------------
  const pad = new THREE.Group();
  pad.name = 'keys-and-display';
  pad.position.copy(PAD_AT);
  root.add(pad);
  const panel = new THREE.Group();
  panel.rotation.x = -0.32;
  panel.position.y = 0.016;
  pad.add(panel);
  const caseMesh = box(0.11, 0.014, 0.13, mat('j1-case'));
  caseMesh.position.set(0, -0.004, -0.005);
  caseMesh.userData.casing = true;
  panel.add(caseMesh);
  // the display: eight seven-segment digits behind a red window
  const disp = stage.surface({ width: 0.09, height: 0.022, pxPerMetre: 9000, emissive: true, name: 'display' });
  disp.mesh.rotation.x = -Math.PI / 2;
  disp.mesh.position.set(0, 0.0032, -0.048);
  panel.add(disp.mesh);
  const bezel = box(0.097, 0.003, 0.028, mat('j1-bezel'));
  bezel.position.set(0, 0.0016, -0.048);
  panel.add(bezel);
  stage.tagPart(disp.mesh, 'display', () => ({ shows: display.text().trim() || '0', 'digit latches': display.digits.slice().reverse().join(' '), 'writes so far': display.writes }), {
    name: 'The display: eight digits, a latch each',
    rule: 'Writing a position loads that digit’s latch with the four bits on the data lines; a decoder lights the seven segments for it, and blanks leading zeros (each digit’s blanking passes to the next, as the 7447’s ripple blanking did). The digits hold what they were given until written again.',
  });
  // the keys
  const keyMeshes = new Map<number, THREE.Mesh>();
  const keyGeo = new THREE.BoxGeometry(0.017, 0.006, 0.017);
  owned.push(keyGeo);
  const legendSurf = stage.surface({ width: 0.09, height: 0.09, pxPerMetre: 4000, name: 'key legends' });
  legendSurf.ctx.clearRect(0, 0, legendSurf.canvas.width, legendSurf.canvas.height);
  (legendSurf.mesh.material as THREE.MeshStandardMaterial).transparent = true;
  const codeOf = (legend: string) => KEY_LEGENDS.indexOf(legend);
  PAD.forEach((row, r) =>
    row.forEach((legend, c) => {
      if (!legend) return;
      const code = codeOf(legend);
      const m = new THREE.Mesh(keyGeo, legend === 'C' ? mat('j1-key-red') : /[+=]/.test(legend) ? mat('j1-key-op') : mat('j1-key'));
      m.castShadow = true;
      m.name = `key ${legend}`;
      const x = -0.0315 + c * 0.021;
      const z = -0.017 + r * 0.021;
      m.position.set(x, 0.003, z);
      panel.add(m);
      keyMeshes.set(code, m);
      // the legend, drawn on one sheet over the keys
      const lc = legendSurf.ctx;
      const px = (x + 0.045) * 4000;
      const pz = (z - 0.0145 + 0.045) * 4000;
      lc.fillStyle = /[C+=]/.test(legend) ? '#f4efe4' : '#1d1a16';
      lc.font = `bold ${Math.floor(0.0095 * 4000)}px Arial`;
      lc.textAlign = 'center';
      lc.textBaseline = 'middle';
      lc.fillText(legend, px, pz);
      stage.interact(m, {
        cursor: 'pointer',
        onDown: (e) => {
          pressAt(code, true, e.native.timeStamp);
          audio.play('key-down', { volume: 0.4, pitch: 1.4 });
        },
        onUp: (e) => {
          pressAt(code, false, e.native.timeStamp);
          audio.play('key-up', { volume: 0.25, pitch: 1.4 });
        },
      });
    }),
  );
  legendSurf.update();
  legendSurf.mesh.rotation.x = -Math.PI / 2;
  legendSurf.mesh.position.set(0, 0.0062, 0.0145);
  panel.add(legendSurf.mesh);
  stage.tagPart(pad, 'keys', () => ({ down: [...keypad.down].map((k) => KEY_LEGENDS[k]).join(' ') || 'none', 'columns driven': board.columns().toString(2).padStart(4, '0'), 'strokes so far': keypad.strokes }), {
    name: 'The keys: a 4 × 4 matrix',
    rule: 'Sixteen places in four columns and four rows; a key joins its column to its row. The program drives one column at a time and reads which rows answer: column × 4 + row is the key’s code (0–9 the digits, 10 +, 11 =, 12 C). On the 4004 the column goes out on a 4002’s output port and the rows come in on a 4001’s port, and KBP turns a row’s one line of four into its number.',
  });
  stage.label(pad, 'the adding machine: keys and display', { offset: [0, 0.07, -0.05], className: 'j1-tag' });

  // keyboard shortcuts
  const bindKey = (k: string, code: number) =>
    stage.keys.on(k, {
      down: (e) => {
        if (e.repeat) return;
        pressAt(code, true, e.timeStamp);
      },
      up: (e) => pressAt(code, false, e.timeStamp),
    });
  for (let d = 0; d <= 9; d++) bindKey(String(d), d);
  bindKey('+', 10);
  bindKey('=', 11);
  bindKey('Enter', 11);
  bindKey('c', 12);
  bindKey('C', 12);
  bindKey('Escape', 12);

  // ---- the Teletype -----------------------------------------------------------------------------------------------
  const tv = buildModel33View({ stage, audio }, tty, { name: 'teletype', volume: 0.6, interactive: false });
  tv.object.position.copy(TTY_AT);
  tv.object.rotation.y = 0.55;
  root.add(tv.object);
  stage.label(tv.object, 'Teletype Model 33', { offset: [0, 0.52, -0.2], className: 'j1-tag' });

  // ---- the 4004's die, enlarged (v1) ---------------------------------------------------------------------------------
  let dieSurf: ReturnType<typeof stage.surface> | null = null;
  const dieGroup = new THREE.Group();
  dieGroup.name = 'die';
  dieGroup.position.copy(DIE_AT);
  if (chip === '4004') {
    root.add(dieGroup);
    const frame = box(0.262, 0.2, 0.012, mat('j1-frame'));
    frame.position.set(0, 0.16, -0.004);
    dieGroup.add(frame);
    const leg = box(0.012, 0.16, 0.012, mat('j1-frame'));
    leg.position.set(0, 0.06, -0.03);
    leg.rotation.x = 0.35;
    dieGroup.add(leg);
    dieSurf = stage.surface({ width: 0.24, height: 0.18, pxPerMetre: 4200, emissive: true, name: '4004 die drawing' });
    dieSurf.mesh.position.set(0, 0.16, 0.0025);
    dieGroup.add(dieSurf.mesh);
    dieGroup.rotation.x = -0.12;
    dieGroup.rotation.y = -0.35;
    stage.tagPart(dieGroup, 'die', () => ({ 'phase now': phaseNow().name || '—', blocks: phaseNow().blocks.join(', ') || '—' }), {
      name: 'The 4004’s die, enlarged about 60 times',
      rule: 'The bench’s own floorplan of what each part of the chip does (not a photograph; places approximate): the address stack, the instruction register and decoder, sixteen 4-bit index registers, the ALU with the accumulator and carry, timing and control, and the buffers to the 4-bit bus, joined by one internal 4-bit bus. Inside, the blocks the cycle is using light up.',
    });
    stage.label(dieGroup, 'the 4004’s die, enlarged ×60 (the bench’s floorplan)', { offset: [0, 0.275, 0], className: 'j1-tag' });
    smallDie.material = new THREE.MeshBasicMaterial({ map: dieSurf.texture });
    owned.push(smallDie.material);
  }

  // ---- the memory as bytes (the carried byte part) ---------------------------------------------------------------------
  const memBytes = chip === '4004' ? (board.cpu as I4004).rom : (board.cpu as I8008 | I8080).memory;
  const strip = buildByteStripView(stage, {
    source: memBytes,
    count: 8,
    width: 0.3,
    height: 0.06,
    pxPerMetre: 2400,
    name: 'memory bytes',
    addressDigits: chip === '4004' ? 3 : 4,
    group: 0,
    state: () => ({ at: strip.at.toString(16).toUpperCase(), what: chip === '4004' ? 'the program in the 4001 ROMs, a byte at each address' : 'the program and data in memory, a byte at each address', bytes: [...Array(8)].map((_, i) => memBytes.read(strip.at + i).toString(16).toUpperCase().padStart(2, '0')).join(' ') }),
  });
  strip.object.position.copy(STRIP_AT);
  strip.mesh.rotation.x = -1.15;
  root.add(strip.object);
  stage.label(strip.object, chip === '4004' ? 'the program in ROM, a byte at each address' : 'memory, a byte at each address', { offset: [0, 0.05, -0.03], className: 'j1-tag dim' });

  // ---- the person at the keys --------------------------------------------------------------------------------------------
  const fig = people.figure({ name: 'you, at the keys', role: 'clerk', position: [PAD_AT.x - 0.13, 0, PAD_AT.z + 0.06], scale: 1.15 }) as PersonFigureExt;
  fig.setSeated(true, 'stool');
  fig.face(1.96, 0);
  fig.do('idle');
  const keyWorld = (code: number) => {
    const m = keyMeshes.get(code);
    return m ? m.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.004, 0)) : null;
  };
  let reaching: number | null = null;

  // ---- camera views ---------------------------------------------------------------------------------------------------------
  stage.addView('The bench', { position: [-0.04, 0.6, 0.72], target: [-0.05, 0.04, -0.09] });
  stage.addView('The board', { position: [BOARD_AT.x + 0.01, 0.17, BOARD_AT.z + 0.15], target: [BOARD_AT.x, 0.0, BOARD_AT.z - 0.005] });
  stage.addView('The keys and display', { position: [PAD_AT.x, 0.14, PAD_AT.z + 0.14], target: [PAD_AT.x, 0.012, PAD_AT.z - 0.012] });
  if (chip === '4004') stage.addView('The 4004’s die', { position: [DIE_AT.x - 0.12, 0.2, DIE_AT.z + 0.32], target: [DIE_AT.x, 0.15, DIE_AT.z] });
  stage.addView('The memory, byte by byte', { position: [STRIP_AT.x - 0.02, 0.2, STRIP_AT.z + 0.24], target: [STRIP_AT.x, 0.01, STRIP_AT.z] });
  const paperW = tv.object.localToWorld(tv.spots.paper.clone());
  stage.addView('The Teletype’s paper', { position: [paperW.x + 0.12, paperW.y + 0.2, paperW.z + 0.46], target: [paperW.x, paperW.y + 0.02, paperW.z] });
  stage.setView('The bench', false);

  // ---- the HUD ----------------------------------------------------------------------------------------------------------------
  const p = hud.panel({ title: `${info.name}`, corner: 'tr', className: 'j1-hud' });
  const rProg = hud.readout(p, 'program', '');
  const rRegs = hud.readout(p, chip === '4004' ? 'PC · A · carry' : 'PC · A', '');
  const rNow = hud.readout(p, 'now', '');
  const rCount = hud.readout(p, 'instructions', '0');
  const rAdd = hud.readout(p, 'last addition', '—');
  const rShow = hud.readout(p, 'display', '');
  const row = h('div', { class: 'hud-row' });
  p.append(row);
  hud.button(row, 'Adding machine', () => model.load('calculator'), { title: 'Put the adding machine in and start it' });
  const printBtn = hud.button(row, 'Print the message', () => model.adapter.carry?.(), { primary: true, title: 'The message program, with the message as its data, put in by the bench; the chip prints it on the Teletype' });
  hud.button(row, 'Restart', () => model.restart(), { title: 'RESET: the chip starts again at 0000' });
  const tip = h('div', { class: 'j1-tip' });
  p.append(tip);

  // ---- drawing ----------------------------------------------------------------------------------------------------------------
  let shown = '';
  const drawDisplay = () => {
    const text = display.text();
    if (text === shown) return;
    shown = text;
    const { ctx: c, canvas } = disp;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = '#1a0605';
    c.fillRect(0, 0, W, H);
    const cw = W / 8;
    for (let i = 0; i < 8; i++) {
      const ch = text[i] ?? ' ';
      const lit = SEG[ch] ?? '';
      const x0 = i * cw + cw * 0.22;
      const y0 = H * 0.16;
      const w = cw * 0.52;
      const hh = H * 0.68;
      const t = Math.max(2, cw * 0.09);
      const seg = (s: string, x: number, y: number, sw: number, sh: number) => {
        c.fillStyle = lit.includes(s) ? '#ff3b22' : 'rgba(255,59,34,0.035)';
        c.fillRect(x, y, sw, sh);
      };
      seg('a', x0 + t, y0, w - 2 * t, t);
      seg('g', x0 + t, y0 + hh / 2 - t / 2, w - 2 * t, t);
      seg('d', x0 + t, y0 + hh - t, w - 2 * t, t);
      seg('f', x0, y0 + t, t, hh / 2 - t * 1.5);
      seg('b', x0 + w - t, y0 + t, t, hh / 2 - t * 1.5);
      seg('e', x0, y0 + hh / 2 + t / 2, t, hh / 2 - t * 1.5);
      seg('c', x0 + w - t, y0 + hh / 2 + t / 2, t, hh / 2 - t * 1.5);
    }
    disp.update();
  };

  const phaseNow = (): { name: string; blocks: string[] } => {
    const cur = runner.current;
    if (!cur) return { name: '', blocks: [] };
    const ph = runner.phaseAt();
    if (!ph.phase) return { name: '', blocks: [] };
    const nm = ph.phase.name;
    let blocks: string[];
    if (nm.startsWith('A')) blocks = ['stack', 'io', 'bus'];
    else if (nm.startsWith('M')) blocks = ['io', 'decode', 'bus'];
    else blocks = ph.phase.kind === 'decode' ? ['decode'] : [...dieBlocksFor(cur.preview.decoded.op), 'bus'];
    return { name: `${nm}: ${cur.preview.decoded.text}`, blocks };
  };

  let dieKey = '';
  const drawDie = (inside: boolean) => {
    if (!dieSurf) return;
    const pn = inside ? phaseNow() : { name: '', blocks: [] as string[] };
    const k = `${inside}|${pn.blocks.join(',')}|${pn.name}`;
    if (k === dieKey) return;
    dieKey = k;
    const { ctx: c, canvas } = dieSurf;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = '#2c3a33';
    c.fillRect(0, 0, W, H);
    // a faint metal grain, like aluminium lines over the silicon
    c.strokeStyle = 'rgba(200,210,200,0.06)';
    c.lineWidth = 2;
    for (let y = 0; y < H; y += 14) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y + 6);
      c.stroke();
    }
    for (const b of DIE_BLOCKS) {
      const lit = pn.blocks.includes(b.id) || (inside && b.id === 'timing' && pn.name !== '');
      c.fillStyle = lit ? (b.id === 'timing' ? 'rgba(126,224,129,0.35)' : 'rgba(255,179,71,0.55)') : b.id === 'bus' ? 'rgba(180,170,140,0.35)' : 'rgba(130,150,140,0.28)';
      c.fillRect(b.x * W, b.y * H, b.w * W, b.h * H);
      c.strokeStyle = lit ? '#ffcf7a' : 'rgba(220,230,220,0.5)';
      c.lineWidth = 3;
      c.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
      c.fillStyle = '#eef2ea';
      const lines = b.label.split('\n');
      const longest = Math.max(...lines.map((l) => l.length));
      const fs = Math.floor(Math.min(H * (b.id === 'bus' ? 0.03 : 0.036), (b.w * W * 0.92) / (longest * 0.62)));
      c.font = `bold ${fs}px Arial`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      lines.forEach((ln, i) => c.fillText(ln, (b.x + b.w / 2) * W, (b.y + b.h / 2) * H + (i - (lines.length - 1) / 2) * fs * 1.15));
    }
    // the sixteen pads around the edge, with their pins' names (the bench's arrangement)
    c.font = `${Math.floor(H * 0.022)}px Arial`;
    DIE_PADS.forEach((nm, i) => {
      const top = i < 8;
      const k2 = top ? i : 15 - i;
      const x = (0.06 + k2 * 0.12) * W;
      const y = top ? H * 0.035 : H * 0.955;
      c.fillStyle = '#c9c2a8';
      c.fillRect(x - W * 0.018, y - H * 0.018, W * 0.036, H * 0.036);
      c.fillStyle = '#eef2ea';
      c.fillText(nm, x + W * 0.04, y);
    });
    dieSurf.update();
  };

  // ---- speed decides how much is written down ---------------------------------------------------------------------------------
  // at a fast clock the chip runs up to 2 ms ahead between events; when the clock is slowed, the clock
  // catches up with it at once (or a slowed clock would take minutes to reach where the chip already is)
  let lastSpeed = ctx.clock.speed;
  const watch = (_dt: number) => {
    const sp = ctx.clock.speed;
    if (sp < lastSpeed && runner.time > sim.now) sim.runUntil(runner.time);
    lastSpeed = sp;
    model.setDetail(ctx.clock.running && sp > 0.001 ? 'quiet' : 'full');
  };

  // ---- Inside ---------------------------------------------------------------------------------------------------------------------
  let inside = false;
  const applyMode = (m: 'use' | 'inside') => {
    inside = m === 'inside';
    tv.setInside(inside);
    smallDie.visible = inside;
    dieKey = '';
  };
  stage.onMode(applyMode);
  applyMode(stage.mode);

  const cpuState = (): Record<string, unknown> => {
    const c = board.cpu;
    if (chip === '4004') {
      const k = c as I4004;
      return { PC: hx(k.PC, 3), A: k.A, carry: k.C, 'index registers': k.R.join(' '), 'return addresses': k.returns.map((a) => hx(a, 3)).join(' '), 'SRC address': hx(k.srcAddr, 2), instructions: runner.count };
    }
    if (chip === '8008') {
      const k = c as I8008;
      return { PC: hx(k.PC, 4), 'A B C D E H L': k.r.map((v) => hx(v, 2)).join(' '), 'C Z S P': `${k.fC} ${k.fZ} ${k.fS} ${k.fP}`, instructions: runner.count };
    }
    const k = c as I8080;
    return { PC: hx(k.PC, 4), SP: hx(k.SP, 4), 'A B C D E H L': [k.A, k.B, k.C, k.D, k.E, k.H, k.L].map((v) => hx(v, 2)).join(' '), 'S Z AC P CY': `${k.fS} ${k.fZ} ${k.fAC} ${k.fP} ${k.fCY}`, instructions: runner.count };
  };
  const memoryState = (): Record<string, unknown> => {
    if (chip === '4004') {
      const k = board.cpu as I4004;
      const reg = (n: number) => [...Array(8)].map((_, i) => k.ram.read(n * 16 + 7 - i)).join('');
      return { 'total (RAM 0, register 0)': reg(0), 'entry (register 1)': reg(1), 'ROM bytes in use': board.asm?.image.length ?? 0 };
    }
    const m = (board.cpu as I8008 | I8080).memory;
    const at = (a: number, n: number) => [...Array(n)].map((_, i) => hx(m.read(a + i), 2)).join(' ');
    return { 'program bytes': board.asm?.image.length ?? 0, '0800H (total)': at(0x800, chip === '8080' ? 4 : 8), '0810H (entry)': at(0x810, chip === '8080' ? 4 : 8) };
  };

  let hudAt = 0;
  return {
    frame(dt) {
      input.frame();
      watch(dt);
      tv.update(dt);
      drawDisplay();
      drawDie(inside);
      // the strip follows the program counter (or the message's bytes while it prints)
      const pc = board.cpu.PC;
      const at = Math.max(0, pc - 2);
      const len = runner.current ? (chip === '4004' ? (runner.current.preview.word & 0xff ? 2 : 1) : 1) : 1;
      strip.show(at, { from: pc, to: pc + len });
      // keys move down when pressed
      for (const [code, m] of keyMeshes) m.position.y = keypad.down.has(code) ? 0.0014 : 0.003;
      // the person's hand on the key being pressed
      const down = [...keypad.down][0];
      if (down !== undefined && down !== reaching) {
        reaching = down;
        fig.reach(() => keyWorld(down), 'right');
        fig.do('press');
      } else if (down === undefined && reaching !== null) {
        reaching = null;
        fig.reach(null);
        fig.do('idle');
      }
      if (inside) {
        const pn = phaseNow();
        phaseTag.set(pn.name ? `${pn.name.split(':')[0]} · ${runner.current?.preview.decoded.text ?? ''}` : runner.running ? '' : 'stopped');
      }
      if (performance.now() - hudAt < 120) return;
      hudAt = performance.now();
      rProg(board.program ? board.program.title : '—');
      const c = board.cpu;
      rRegs(chip === '4004' ? `${hx(c.PC, 3)} · ${(c as I4004).A} · ${(c as I4004).C}` : chip === '8008' ? `${hx(c.PC, 4)} · ${hx((c as I8008).r[0], 2)}` : `${hx(c.PC, 4)} · ${hx((c as I8080).A, 2)}`);
      const cur = runner.current;
      rNow(cur ? cur.preview.decoded.text : runner.state);
      rCount(runner.count.toLocaleString('en-GB'));
      const la = model.lastAdd;
      rAdd(la ? `${formatDuration(la.us)}: ${la.instructions} instructions for 8 digits` : '—');
      rShow(display.text().trim() || '0');
      printBtn.disabled = model.state().carrying === true;
      tip.textContent =
        board.program?.id === 'message'
          ? model.status || 'The message program: it sends each letter to the Teletype.'
          : `Click the keys (or type 0–9, +, =, C): ${chip === '4004' ? 'each instruction cycle is 10.8 µs' : chip === '8008' ? 'the simplest instruction is 20 µs' : 'the simplest instruction is 2 µs'}.`;
    },
    dispose() {
      tv.dispose();
      strip.dispose();
      for (const o of owned) o.dispose();
    },
  };
}

function hx(v: number, d: number): string {
  return v.toString(16).toUpperCase().padStart(d, '0');
}
