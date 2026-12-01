/**
 * The lab's furniture and machines that are not parts, in real metres (the
 * view scales the whole room to 1:6): the floor and walls, the glass of the
 * machine room, desks, the VAX's cabinets with their boards inside, a
 * coffee machine, a wall clock and a window. (pat's Sun is I5's own view,
 * systems/sun/view.)
 */
import * as THREE from 'three';
import { defineMaterial, mat } from '../../parts/materials';

defineMaterial('z-floor', { color: 0x9c9686, metalness: 0, roughness: 0.92 });
defineMaterial('z-wall', { color: 0xd9d3c4, metalness: 0, roughness: 0.95 });
defineMaterial('z-desk', { color: 0xb59a72, metalness: 0.02, roughness: 0.7 });
defineMaterial('z-steel', { color: 0x5d6166, metalness: 0.6, roughness: 0.45 });
defineMaterial('z-glass', { color: 0xcfe2ea, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.18, physical: true });
defineMaterial('z-dec-white', { color: 0xe3e0d6, metalness: 0.08, roughness: 0.55 });
defineMaterial('z-dec-dark', { color: 0x2d2a3a, metalness: 0.2, roughness: 0.5 });
defineMaterial('z-board', { color: 0x2f6b3c, metalness: 0.1, roughness: 0.6 });
defineMaterial('z-chip', { color: 0x1c1c1f, metalness: 0.2, roughness: 0.45 });
defineMaterial('z-sun-dark', { color: 0x1b1c1f, metalness: 0.2, roughness: 0.45 });
defineMaterial('z-coffee', { color: 0x2b2b2b, metalness: 0.3, roughness: 0.5 });
defineMaterial('z-cable', { color: 0x30343a, metalness: 0.1, roughness: 0.7 });
defineMaterial('z-ether', { color: 0xe7c21f, metalness: 0.1, roughness: 0.5 });

export function box(w: number, h: number, d: number, m: string | THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof m === 'string' ? mat(m) : m);
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

/** The room's size, m: x from −W/2 to W/2, z from −D/2 (the back wall) to D/2. */
export const ROOM = { W: 9, D: 7, H: 2.7 };

export function buildShell(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'room';
  const floor = box(ROOM.W, 0.04, ROOM.D, 'z-floor', 0, -0.04, 0);
  floor.castShadow = false;
  g.add(floor);
  // the back wall full height; the side walls low, so the room can be seen into
  g.add(box(ROOM.W, ROOM.H, 0.12, 'z-wall', 0, 0, -ROOM.D / 2 - 0.06));
  g.add(box(0.12, 1.0, ROOM.D, 'z-wall', -ROOM.W / 2 - 0.06, 0, 0));
  const right = box(0.12, 1.0, ROOM.D - 1.2, 'z-wall', ROOM.W / 2 + 0.06, 0, -0.6);
  g.add(right);
  return g;
}

/** The machine room's glass partition, from the left wall to near the middle, with a door gap. */
export function buildPartition(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'machine room';
  const z = -1.0;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.2, 0.03), mat('z-glass'));
  glass.position.set(-2.7, 1.1, z);
  g.add(glass);
  for (const x of [-4.5, -2.7, -0.9]) g.add(box(0.05, 2.2, 0.06, 'z-steel', x, 0, z));
  g.add(box(3.65, 0.05, 0.06, 'z-steel', -2.7, 2.2, z));
  return g;
}

/** A desk: a top on four legs, 0.74 m high. */
export function buildDesk(w = 1.4, d = 0.75): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, 0.035, d, 'z-desk', 0, 0.705, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.04, 0.705, 0.04, 'z-steel', sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)));
  return g;
}

export interface VaxCabinets {
  object: THREE.Group;
  /** The boards inside the CPU cabinet (seen in Inside), and the memory. */
  cpuBoards: THREE.Object3D;
  registers: THREE.Object3D;
  memory: THREE.Object3D;
  /** The console's lamps: RUN, ATTN. */
  run: THREE.MeshStandardMaterial;
  casings: THREE.Object3D[];
}

/**
 * The VAX-11/780's row of cabinets, about 1.5 m high: the CPU cabinet (the
 * KA780 processor's boards, the cache, the floating point), the memory
 * (MS780), and the UNIBUS cabinet where the terminal lines and the printer
 * come in. Off-white with a dark band, as DEC's of 1977.
 */
export function buildVax(): VaxCabinets {
  const g = new THREE.Group();
  g.name = 'vax';
  const casings: THREE.Object3D[] = [];
  const widths = [0.75, 0.6, 0.6];
  let x = -(widths.reduce((a, b) => a + b, 0) / 2);
  const run = new THREE.MeshStandardMaterial({ color: 0x3a2a10, emissive: 0x000000, roughness: 0.4 });
  const cabinets: THREE.Group[] = [];
  for (const w of widths) {
    const c = new THREE.Group();
    c.position.x = x + w / 2;
    const shell = box(w - 0.01, 1.52, 0.76, 'z-dec-white', 0, 0, 0);
    shell.userData.casing = true;
    casings.push(shell);
    c.add(shell);
    const band = box(w - 0.01, 0.16, 0.012, 'z-dec-dark', 0, 1.22, 0.385);
    band.userData.casing = true;
    casings.push(band);
    c.add(band);
    g.add(c);
    cabinets.push(c);
    x += w;
  }
  // the console panel on the CPU cabinet: lamps and the key switch
  const panel = box(0.3, 0.08, 0.012, 'z-dec-dark', 0, 1.02, 0.39);
  cabinets[0].add(panel);
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.01, 10), i === 0 ? run : mat('z-steel'));
    l.rotation.x = Math.PI / 2;
    l.position.set(-0.09 + i * 0.06, 1.06, 0.4);
    cabinets[0].add(l);
  }
  const boards = (n: number, w: number, label: string) => {
    const b = new THREE.Group();
    b.name = label;
    for (let i = 0; i < n; i++) {
      const pcb = box(0.012, 0.5, 0.55, 'z-board', -w / 2 + 0.08 + i * ((w - 0.16) / Math.max(1, n - 1)), 0.45, 0);
      b.add(pcb);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) b.add(box(0.018, 0.04, 0.07, 'z-chip', pcb.position.x + 0.012, 0.52 + r * 0.1, -0.18 + k * 0.17));
    }
    return b;
  };
  const cpuBoards = boards(7, widths[0] - 0.05, 'the KA780’s boards');
  cabinets[0].add(cpuBoards);
  const registers = boards(2, 0.2, 'registers');
  registers.position.set(0.18, 0.62, 0);
  registers.scale.setScalar(0.6);
  cabinets[0].add(registers);
  const memory = boards(6, widths[1] - 0.05, 'MS780 memory');
  cabinets[1].add(memory);
  return { object: g, cpuBoards, registers, memory, run, casings };
}

export function buildCoffee(): { object: THREE.Group; lamp: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  g.name = 'coffee machine';
  g.add(box(0.9, 0.035, 0.5, 'z-desk', 0, 0.86, 0));
  for (const sx of [-1, 1]) g.add(box(0.04, 0.86, 0.45, 'z-steel', sx * 0.42, 0, 0));
  g.add(box(0.24, 0.36, 0.26, 'z-coffee', 0, 0.895, -0.05));
  const carafe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.16, 16), mat('z-glass'));
  carafe.position.set(0, 0.98, 0.06);
  g.add(carafe);
  const brew = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.08, 16), new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.4 }));
  brew.position.set(0, 0.94, 0.06);
  g.add(brew);
  const lamp = new THREE.MeshStandardMaterial({ color: 0x551111, emissive: 0xff2a1a, emissiveIntensity: 1.2 });
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), lamp);
  l.position.set(0.08, 1.18, 0.085);
  g.add(l);
  for (let i = 0; i < 3; i++) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 12), mat('paper'));
    cup.position.set(-0.3 + i * 0.08, 0.94, 0.12);
    g.add(cup);
  }
  return { object: g, lamp };
}

/** A wall clock: its face, the hour and minute hands (turned by the view from the sim's time of day). */
export function buildClock(): { object: THREE.Group; hour: THREE.Object3D; minute: THREE.Object3D } {
  const g = new THREE.Group();
  g.name = 'wall clock';
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 40), mat('paper'));
  face.rotation.x = Math.PI / 2;
  g.add(face);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.015, 8, 40), mat('z-steel'));
  g.add(rim);
  for (let i = 0; i < 12; i++) {
    const t = box(0.012, 0.03, 0.005, 'z-sun-dark', 0, 0, 0);
    const a = (i / 12) * Math.PI * 2;
    t.position.set(Math.sin(a) * 0.14, Math.cos(a) * 0.14 - 0.015, 0.022);
    t.rotation.z = -a;
    g.add(t);
  }
  const hand = (len: number, w: number) => {
    const p = new THREE.Group();
    const m = box(w, len, 0.006, 'z-sun-dark', 0, 0, 0);
    m.position.y = len / 2 - 0.01;
    p.add(m);
    p.position.z = 0.03;
    g.add(p);
    return p;
  };
  return { object: g, hour: hand(0.09, 0.018), minute: hand(0.14, 0.011) };
}

/** The sky in the window by the hour: day, dusk, night, dawn. */
export function skyColor(hour: number): THREE.Color {
  const day = new THREE.Color(0x9cc8e8);
  const dusk = new THREE.Color(0xe39b5e);
  const night = new THREE.Color(0x0d1424);
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7.5 && h < 17.5) return day;
  if (h >= 17.5 && h < 19) return day.clone().lerp(dusk, (h - 17.5) / 1.5);
  if (h >= 19 && h < 20) return dusk.clone().lerp(night, h - 19);
  if (h >= 6 && h < 7.5) return night.clone().lerp(day, (h - 6) / 1.5);
  return night;
}
