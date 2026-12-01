/**
 * A Unix machine in 3D, full size: a half-height cabinet with the
 * processor's front panel at the top (the front-panel part: lamps and
 * switches, DEC style), its disk drives below (an RK05 cartridge drive,
 * the RF11/RS11 fixed-head disk; or beside it the 11/70's RP06 pack drive),
 * and a spare disk pack. View-side (three.js); G5 uses it, and H7 or Z can
 * put one on their benches.
 *
 *   const mv = buildUnixMachineView({ stage, audio }, { kernel: unix.kernel, disks: [unix.rootDisk, unix.swapDisk] });
 *   stage.root.add(mv.object);       // origin: the middle of the cabinet's foot, facing +z
 *   // every frame: mv.update(dt);   in Inside: mv.setInside(true)
 *
 * The lamps show the processor at work: while a process runs they flicker
 * with its activity (an illustration, not its real addresses); while every
 * process sleeps they hold still at the idle loop. Inside, the casings go
 * see-through: each drive's platters turn, and the RK05's and RP06's arm
 * moves to the cylinder the simulated disk is seeking.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { AudioEngine } from '../../contracts/view';
import { LampRow, ToggleRow, MomentaryKey } from '../../parts/front-panel';
import { buildFrontPanelView, type FrontPanelView, type PanelDef } from '../../parts/front-panel/view';
import { defineMaterial, mat } from '../../parts/materials';
import type { Disk } from './disk';
import type { Kernel } from './kernel';

defineMaterial('unix-cabinet', { color: 0xc9c6bd, metalness: 0.15, roughness: 0.6 });
defineMaterial('unix-trim', { color: 0x3c3f6a, metalness: 0.2, roughness: 0.5 });
defineMaterial('unix-drive', { color: 0xd8d2c2, metalness: 0.1, roughness: 0.55 });
defineMaterial('unix-drive-dark', { color: 0x2b2c30, metalness: 0.3, roughness: 0.5 });
defineMaterial('unix-platter', { color: 0x5a3b22, metalness: 0.4, roughness: 0.35 });
defineMaterial('unix-platter-face', { color: 0x8a6a3a, metalness: 0.55, roughness: 0.3 });
defineMaterial('unix-arm', { color: 0xb8bcc2, metalness: 0.85, roughness: 0.25 });
defineMaterial('unix-window', { color: 0x1a1d22, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.55 });

export interface UnixMachineViewOptions {
  kernel: Kernel;
  /** The machine's drives (each drawn once). */
  disks: Disk[];
  name?: string;
}

export interface UnixMachineView {
  readonly object: THREE.Group;
  readonly panel: FrontPanelView;
  /** Points for camera views: the panel, the drives. */
  readonly spots: { panel: THREE.Vector3; drive: THREE.Vector3; pack: THREE.Vector3 };
  /** The drive objects by disk (for labels and tags). */
  readonly drives: Map<Disk, THREE.Group>;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

const CAB_W = 0.56;
const CAB_D = 0.62;
const UNIT = 0.27;

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

/** The panel colours and layout of each processor (approximate: the 11/20's magenta and purple, the 11/45's purples, the 11/70's reds). */
function panelStyle(model: string): { colors: [number, number]; addrBits: number; title: string } {
  if (model.includes('11/70')) return { colors: [0x7a2430, 0xc85a4e], addrBits: 22, title: 'pdp11/70' };
  if (model.includes('11/45')) return { colors: [0x4b3a7a, 0x9a7cc8], addrBits: 18, title: 'pdp11/45' };
  if (model.includes('VAX')) return { colors: [0x2a4f7a, 0x7aa8d8], addrBits: 18, title: 'VAX-11/780' };
  return { colors: [0x6d2c7c, 0xc0509a], addrBits: 18, title: 'pdp11/20' };
}

export function buildUnixMachineView(ctx: { stage: Stage; audio?: AudioEngine | null }, o: UnixMachineViewOptions): UnixMachineView {
  const { stage } = ctx;
  const k = o.kernel;
  const sim = k.sim;
  const g = new THREE.Group();
  g.name = o.name ?? 'pdp-11';
  const owned: { dispose(): void }[] = [];
  const casings: THREE.Mesh[] = [];
  const casing = (m: THREE.Mesh) => {
    m.userData.casing = true;
    casings.push(m);
    return m;
  };

  // ---- the cabinet -------------------------------------------------------------------------------------------------
  const rp = o.disks.find((d) => d.spec.id === 'hp0');
  const stack = o.disks.filter((d) => d !== rp);
  const units = 1 + stack.length;
  const cabH = UNIT * units + 0.08;
  const frame = new THREE.Group();
  frame.name = 'cabinet';
  frame.add(casing(box(0.02, cabH, CAB_D, mat('unix-cabinet'), -CAB_W / 2 + 0.01, 0, 0)));
  frame.add(casing(box(0.02, cabH, CAB_D, mat('unix-cabinet'), CAB_W / 2 - 0.01, 0, 0)));
  frame.add(box(CAB_W, 0.03, CAB_D, mat('unix-trim'), 0, cabH - 0.03, 0));
  frame.add(box(CAB_W, 0.05, CAB_D, mat('unix-drive-dark'), 0, 0, 0));
  frame.add(casing(box(CAB_W - 0.04, cabH - 0.08, 0.01, mat('unix-cabinet'), 0, 0.05, -CAB_D / 2 + 0.005)));
  g.add(frame);

  // ---- the processor and its front panel (top unit) ---------------------------------------------------------------
  const style = panelStyle(k.machine.name);
  const PW = 0.48;
  const PH = 0.2;
  const tick = () => Math.floor(sim.now / 1e3);
  const running = () => k.running;
  // the address lamps: the running process's place in core moving as it computes; the idle loop when nothing runs
  const addrRow = new LampRow(style.addrBits, () => {
    const p = running();
    if (!p) return 0o1270;
    return ((p.pid * 0o1043 + ((tick() * 7) % 0o3777) * 2) & 0o177777) | 0o40000;
  });
  const dataRow = new LampRow(16, () => {
    const p = running();
    if (!p) return 0o000001;
    return (p.pid * 0o4561 + tick() * 0o173) & 0o177777;
  });
  const runLamp = new LampRow(1, () => 1);
  const busLamp = new LampRow(1, () => (running() ? 1 : 0));
  const sr = new ToggleRow(18, 0o173030);
  const keys = ['LOAD\nADRS', 'EXAM', 'CONT', 'ENABLE\nHALT', 'START', 'DEP'].map((label, i) => new MomentaryKey(`k${i}`, { directions: [i === 5 ? 'up' : 'down'], label }));
  const PITCH = 0.0175;
  const col = (i: number) => 0.06 + i * PITCH + Math.floor(i / 3) * 0.004;
  const def: PanelDef = {
    width: PW,
    height: PH,
    depth: 0.012,
    style: 'dec',
    background: '#141417',
    regions: [
      { x: 0, y: 0, w: PW, h: 0.034, color: '#d6d0c4' },
      { x: 0.012, y: 0.04, w: PW - 0.024, h: 0.1, color: '#0a0a0c', radius: 0.003 },
    ],
    legends: [
      { text: 'd i g i t a l', x: 0.02, y: 0.02, size: 0.006, color: '#2a2a2a', align: 'left', bold: true },
      { text: style.title, x: PW - 0.07, y: 0.021, size: 0.009, color: '#5a2a5e', bold: true },
      { text: 'ADDRESS REGISTER', x: col(9), y: 0.05, size: 0.0028 },
      { text: 'DATA', x: col(10), y: 0.094, size: 0.0028 },
      { text: 'RUN', x: 0.03, y: 0.05, size: 0.0024 },
      { text: 'BUS', x: 0.03, y: 0.094, size: 0.0024 },
      { text: 'SWITCH REGISTER', x: col(9), y: 0.148, size: 0.0028 },
    ],
    lamps: [
      { row: addrRow, x: col(18 - style.addrBits + (style.addrBits > 18 ? 0 : 0)), y: 0.062, pitch: PITCH, group: 3, groupGap: 0.004, name: 'address lamps', state: () => ({ running: k.running ? `${k.running.pid} ${k.running.name}` : 'idle (the wait loop)' }) },
      { row: dataRow, x: col(2), y: 0.106, pitch: PITCH, group: 3, groupGap: 0.004, name: 'data lamps' },
      { row: runLamp, x: 0.03, y: 0.062, pitch: PITCH, name: 'run lamp' },
      { row: busLamp, x: 0.03, y: 0.106, pitch: PITCH, name: 'bus lamp' },
    ],
    switches: [{ bank: sr, x: col(0), y: 0.168, pitch: PITCH, group: 3, groupGap: 0.004, colors: style.colors, name: 'switch register' }],
    keys: keys.map((key, i) => ({ key, x: col(18) + 0.012 + i * 0.017, y: 0.168, color: style.colors[i % 2], label: key.opts.label ?? '', labelAbove: true, name: `${key.id} key` })),
    name: 'front panel',
  };
  const panel = buildFrontPanelView(stage, def, { audio: ctx.audio, interactive: false });
  owned.push(panel);
  const procUnit = new THREE.Group();
  procUnit.name = 'processor';
  procUnit.add(casing(box(CAB_W - 0.04, UNIT - 0.01, CAB_D - 0.04, mat('unix-drive-dark'), 0, 0, 0)));
  // the panel's origin is its centre: on the processor unit's front face
  panel.object.position.set(0, (UNIT - 0.01) / 2, (CAB_D - 0.04) / 2 + 0.002);
  procUnit.add(panel.object);
  // the processor's boards, seen Inside
  for (let i = 0; i < 6; i++) procUnit.add(box(0.005, UNIT - 0.06, CAB_D - 0.12, mat('unix-trim'), -0.2 + i * 0.08, 0.02, -0.02));
  procUnit.position.y = 0.05 + UNIT * stack.length;
  g.add(procUnit);
  stage.tagPart(procUnit, 'unix-processor', () => ({ machine: k.machine.name, running: k.running ? `${k.running.pid} ${k.running.args.join(' ')}` : 'idle', ready: k.procs.filter((p) => p.stat === 'SRUN' && p.alive && !p.system).length }), {
    name: `${k.machine.name} processor`,
    rule: `${k.machine.describe}. It runs one process at a time; the clock interrupts it ${k.machine.hz} times a second, and the kernel decides who runs next.`,
  });

  // ---- the drives ------------------------------------------------------------------------------------------------
  const drives = new Map<Disk, THREE.Group>();
  interface DriveAnim {
    disk: Disk;
    platters: THREE.Object3D[];
    arm: THREE.Object3D | null;
    armR: [number, number];
    lamp: THREE.MeshStandardMaterial;
    spin: number;
  }
  const anims: DriveAnim[] = [];
  const lampMat = () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x3a2a18, emissive: new THREE.Color(0xffb347), emissiveIntensity: 0, roughness: 0.4 });
    owned.push({ dispose: () => m.dispose() });
    return m;
  };
  stack.forEach((d, i) => {
    const unit = new THREE.Group();
    unit.name = d.spec.id === 'rf0' ? 'fixed-head disk' : 'disk drive';
    unit.position.y = 0.05 + UNIT * (stack.length - 1 - i);
    unit.add(casing(box(CAB_W - 0.04, UNIT - 0.01, CAB_D - 0.04, mat('unix-drive'), 0, 0, 0)));
    const front = new THREE.Mesh(new THREE.BoxGeometry(CAB_W - 0.05, UNIT - 0.03, 0.012), mat('unix-drive'));
    front.position.set(0, UNIT / 2, CAB_D / 2 - 0.01);
    front.userData.casing = true;
    casings.push(front);
    unit.add(front);
    const lamp = lampMat();
    const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), lamp);
    lampMesh.position.set(CAB_W / 2 - 0.06, UNIT - 0.05, CAB_D / 2);
    unit.add(lampMesh);
    const platters: THREE.Object3D[] = [];
    let arm: THREE.Object3D | null = null;
    const R = 0.17;
    if (d.spec.id === 'rf0') {
      // a head over every track: one platter, a row of heads that never move
      const p = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.006, 40), mat('unix-platter-face'));
      p.position.set(0, UNIT / 2, 0);
      unit.add(p);
      platters.push(p);
      for (let h = 0; h < 8; h++) unit.add(box(0.012, 0.01, 0.02, mat('unix-arm'), -R + 0.03 + h * 0.035, UNIT / 2 + 0.005, 0.02));
    } else {
      // the cartridge behind a window, its arm swinging in from the back
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.09), mat('unix-window'));
      win.position.set(-0.05, UNIT / 2, CAB_D / 2 - 0.003);
      unit.add(win);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.012, 40), mat('unix-platter'));
      p.position.set(0, UNIT / 2, 0);
      unit.add(p);
      platters.push(p);
      const a = new THREE.Group();
      a.add(box(0.012, 0.008, 0.2, mat('unix-arm'), 0, UNIT / 2 - 0.004, -0.1));
      a.position.set(0, 0, 0);
      unit.add(a);
      arm = a;
    }
    g.add(unit);
    drives.set(d, unit);
    anims.push({ disk: d, platters, arm, armR: [0.03, R - 0.01], lamp, spin: 0 });
    stage.tagPart(unit, 'unix-disk', () => ({ drive: d.spec.name, cylinder: d.head, busy: d.current ? d.current.what : 'idle', queue: d.queue.length, transfers: d.ops }), { name: d.spec.name, rule: d.spec.describe });
  });
  if (rp) {
    // the 11/70's RP06: a pack drive of its own beside the cabinet, loaded from the top
    const unit = new THREE.Group();
    unit.name = 'disk drive';
    unit.position.set(CAB_W / 2 + 0.38, 0, 0);
    unit.add(casing(box(0.62, 0.86, 0.7, mat('unix-drive'), 0, 0, 0)));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 36), mat('unix-window'));
    lid.position.set(0, 0.87, 0);
    unit.add(lid);
    const platters: THREE.Object3D[] = [];
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.006, 36), mat('unix-platter-face'));
      p.position.set(0, 0.55 + i * 0.03, 0);
      unit.add(p);
      platters.push(p);
    }
    const a = new THREE.Group();
    for (let i = 0; i < 6; i++) a.add(box(0.01, 0.004, 0.22, mat('unix-arm'), 0, 0.565 + i * 0.03, -0.12));
    unit.add(a);
    const lamp = lampMat();
    const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.007, 12, 8), lamp);
    lampMesh.position.set(0.24, 0.8, 0.35);
    unit.add(lampMesh);
    g.add(unit);
    drives.set(rp, unit);
    anims.push({ disk: rp, platters, arm: a, armR: [0.04, 0.17], lamp, spin: 0 });
    stage.tagPart(unit, 'unix-disk', () => ({ drive: rp.spec.name, cylinder: rp.head, busy: rp.current ? rp.current.what : 'idle', queue: rp.queue.length }), { name: rp.spec.name, rule: rp.spec.describe });
  }

  // ---- a spare disk pack on the table -------------------------------------------------------------------------------
  const pack = new THREE.Group();
  pack.name = 'disk pack';
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.045, 40), mat('unix-drive-dark'));
  shell.position.y = 0.0225;
  pack.add(shell);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 24), mat('unix-arm'));
  hub.position.y = 0.025;
  pack.add(hub);
  const handle = box(0.12, 0.012, 0.02, mat('unix-trim'), 0, 0.045, 0);
  pack.add(handle);
  pack.position.set(rp ? -CAB_W / 2 - 0.3 : CAB_W / 2 + 0.28, 0, 0.18);
  g.add(pack);
  stage.tagPart(pack, 'unix-disk', () => ({ pack: rp ? 'an RP06 disk pack (176 Mbytes formatted)' : 'an RK05 cartridge: 2.5 Mbytes, 4,872 blocks of 512 bytes' }), {
    name: rp ? 'A disk pack' : 'A disk cartridge',
    rule: 'The removable disk: platters in a case, carried from drive to drive. A user could keep a whole file system on one and take it away.',
  });

  const spots = {
    panel: new THREE.Vector3(0, procUnit.position.y + UNIT - 0.06, CAB_D / 2),
    drive: new THREE.Vector3(0, 0.05 + UNIT * 0.5, CAB_D / 2),
    pack: pack.position.clone(),
  };

  let inside = false;
  return {
    object: g,
    panel,
    spots,
    drives,
    update(dt: number) {
      panel.update(dt);
      const now = sim.now;
      for (const a of anims) {
        const d = a.disk;
        // turning: the platters always spin (drawn slower than the real 1500–3600 rpm)
        a.spin += dt * 6;
        for (const p of a.platters) p.rotation.y = a.spin;
        a.lamp.emissiveIntensity = d.current ? 1.6 : 0.05;
        if (a.arm) {
          const op = d.current;
          let cyl = d.head;
          if (op) {
            const seek = d.spec.seek(Math.abs(d.head - d.headFrom));
            const f = seek > 0 ? Math.min(1, (now - op.t0) / seek) : 1;
            cyl = d.headFrom + (d.head - d.headFrom) * f;
          }
          const frac = cyl / Math.max(1, d.spec.cylinders - 1);
          // the arm reaches in from the back to a radius: the outer cylinders first
          a.arm.position.z = -(a.armR[1] - frac * (a.armR[1] - a.armR[0])) + 0.2;
        }
      }
    },
    /** The stage ghosts the casings itself (userData.casing); this only records the mode. */
    setInside(on: boolean) {
      inside = on;
      void inside;
    },
    dispose() {
      for (const o2 of owned) o2.dispose();
    },
  };
}
