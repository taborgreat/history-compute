/**
 * The Z1's and Z3's bench (v1, v2): the register bank (eight words of memory,
 * then R1 and R2), a row of relays a word on the Z3 or a row of pins in a
 * plate on the Z1, each bit's armature or pin posed from the model every
 * frame; the film reader with its punched 35 mm film; the console (keyboard
 * and lamps, or the Z1's input board and display); the control wheel stepping
 * once a cycle; on the Z1, one elementary gate of plates to work by hand.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import { buildRelayView, type RelayView } from '../../parts/relay/view';
import { block, WireRun, type V3 } from '../../parts/wire/view';
import type { ZuseMachine } from './machine-zuse';
import type { D4Model } from './model';
import type { RelayRegister, WordStore } from './store';
import { lampDigits } from './zuse';

defineMaterial('d4-rack', { color: 0x4a4f55, metalness: 0.5, roughness: 0.5 });
defineMaterial('d4-steel-plate', { color: 0xb8bcc2, metalness: 0.85, roughness: 0.3 });
defineMaterial('d4-film', { color: 0x2a2622, metalness: 0.1, roughness: 0.4 });

export const BANK = { x0: -0.5, z0: -0.44, rowPitch: 0.042, gap: 0.03 };

export interface ZuseBench {
  object: THREE.Group;
  /** Where the operator sits (the console's front). */
  consoleFront: THREE.Vector3;
  update(dt: number): void;
  step(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

/** The x position of bit i in a word, with gaps between sign, exponent and fraction. */
function bitX(i: number, pitch: number): number {
  const gaps = i >= 1 ? 1 : 0;
  const gaps2 = i >= 8 ? 1 : 0;
  return i * pitch + (gaps + gaps2) * pitch * 0.6;
}

export function buildZuseBench(stage: Stage, m: D4Model, label: (o: THREE.Object3D, t: string, off: [number, number, number], cls?: string, inside?: boolean) => { set(t: string): void }): ZuseBench {
  const z = m.zuse as ZuseMachine;
  const relays = z.tech.kind === 'relay';
  const g = new THREE.Group();
  g.name = 'zuse';
  const width = z.width;
  const pitch = relays ? 0.04 : 0.036;
  const rows: { store: WordStore; name: string; z: number; reg: boolean }[] = [
    ...z.memory.map((s, i) => ({ store: s, name: `word ${i + 1}`, z: BANK.z0 + i * BANK.rowPitch, reg: false })),
    { store: z.r1, name: 'R1', z: BANK.z0 + 8 * BANK.rowPitch + BANK.gap, reg: true },
    { store: z.r2, name: 'R2', z: BANK.z0 + 9 * BANK.rowPitch + BANK.gap, reg: true },
  ];
  const rowLen = bitX(width - 1, pitch) + pitch;
  // the bank's board and the registers' board
  const mem = new THREE.Group();
  mem.name = 'memory';
  const memBoard = block(rowLen + 0.16, 0.012, 8 * BANK.rowPitch + 0.02, relays ? 'd4-rack' : 'walnut');
  memBoard.position.set(BANK.x0 + rowLen / 2 + 0.02, 0.006, BANK.z0 + 3.5 * BANK.rowPitch);
  mem.add(memBoard);
  g.add(mem);
  const regs = new THREE.Group();
  regs.name = 'registers';
  const regBoard = block(rowLen + 0.16, 0.012, 2 * BANK.rowPitch + 0.02, relays ? 'd4-rack' : 'walnut');
  regBoard.position.set(BANK.x0 + rowLen / 2 + 0.02, 0.006, BANK.z0 + 8.5 * BANK.rowPitch + BANK.gap);
  regs.add(regBoard);
  g.add(regs);
  const Y = 0.012;
  const n = rows.length * width;
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const colOn = new THREE.Color(0xffe28a);
  const colOff = new THREE.Color(0x2a2a2e);
  let moving: THREE.InstancedMesh;
  let marks: THREE.InstancedMesh;
  const markMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  if (relays) {
    // a relay: a coil, and an armature that tilts against its pole; a contact that glows while the relay holds
    const coils = new THREE.InstancedMesh(new THREE.BoxGeometry(0.026, 0.013, 0.017), mat('enamel-black'), n);
    const heels = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.003, 0.012), mat('iron'), n);
    moving = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0025, 0.016, 0.014), mat('iron'), n);
    marks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0034, 8, 6), markMat, n);
    let k = 0;
    for (const r of rows)
      for (let i = 0; i < width; i++, k++) {
        const x = BANK.x0 + bitX(i, pitch);
        tmpM.compose(tmpP.set(x, Y + 0.0075, r.z), tmpQ.identity(), one);
        coils.setMatrixAt(k, tmpM);
        tmpM.compose(tmpP.set(x, Y + 0.0155, r.z), tmpQ.identity(), one);
        heels.setMatrixAt(k, tmpM);
      }
    coils.castShadow = true;
    g.add(coils, heels);
  } else {
    // a pin standing in a slot of a steel plate: across (1) or home (0)
    const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(rowLen + 0.02, 0.002, 0.024), mat('d4-steel-plate'), rows.length);
    rows.forEach((r, j) => {
      tmpM.compose(tmpP.set(BANK.x0 + rowLen / 2 - pitch / 2, Y + 0.006, r.z), tmpQ.identity(), one);
      plates.setMatrixAt(j, tmpM);
    });
    g.add(plates);
    moving = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.016, 8), mat('steel'), n);
    marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.0015, 0.004), markMat, n);
    let k = 0;
    for (const r of rows)
      for (let i = 0; i < width; i++, k++) {
        const x = BANK.x0 + bitX(i, pitch);
        tmpM.compose(tmpP.set(x, Y + 0.0078, r.z + 0.009), tmpQ.identity(), one);
        marks.setMatrixAt(k, tmpM);
      }
  }
  moving.frustumCulled = false;
  moving.castShadow = true;
  marks.frustumCulled = false;
  for (let k = 0; k < n; k++) marks.setColorAt(k, colOff);
  g.add(moving, marks);
  // labels: each row's name and value, the fields over the first row
  const values = rows.map((r) => {
    const a = new THREE.Object3D();
    a.position.set(BANK.x0 + rowLen + 0.03, Y + 0.02, r.z);
    g.add(a);
    return label(a, r.name, [0.035, 0, 0], r.reg ? 'd4-word reg' : 'd4-word');
  });
  const fieldAt = (i0: number, i1: number, text: string) => {
    const a = new THREE.Object3D();
    a.position.set(BANK.x0 + (bitX(i0, pitch) + bitX(i1, pitch)) / 2, Y + 0.03, BANK.z0 - 0.03);
    g.add(a);
    label(a, text, [0, 0, 0], 'd4-field');
  };
  fieldAt(0, 0, '±');
  fieldAt(1, 7, 'exponent (7 bits)');
  fieldAt(8, width - 1, `fraction (${width - 8} bits; the leading 1 is not kept)`);
  label(mem, relays ? 'memory: 8 of the Z3’s 64 words, 22 relays each' : 'memory: 8 of the Z1’s 16 words, 24 pins each', [BANK.x0 + rowLen / 2, 0.06, BANK.z0 - 0.06], 'd4-title');
  label(regs, 'the arithmetic unit’s registers', [BANK.x0 - 0.07, 0.04, BANK.z0 + 8.5 * BANK.rowPitch + BANK.gap], 'd4-tag');
  stage.tagPart(mem, relays ? 'relay' : 'gate', () => ({ ...Object.fromEntries(z.memory.map((w, i) => [`word ${i + 1}`, z.value(w)])) }), relays ? undefined : { name: 'The Z1’s memory', rule: 'Each bit is a steel pin standing in one of two places in a slot of a plate: one place is 0, the other 1. A control plate pushes it across; reading it lets it pass a movement on, or not. Eight plates of eight words each, in layers.' });
  stage.tagPart(regs, relays ? 'relay' : 'gate', () => ({ R1: z.value(z.r1), R2: z.value(z.r2), 'next load into': z.loadTo }), { name: relays ? 'R1 and R2' : 'R1 and R2 (plates)', rule: 'The arithmetic unit’s two registers. A load fills R1 if it is free, else R2; an arithmetic instruction leaves R1 op R2 in R1 and clears R2; a store or a display clears R1. Each register is a word of relays (pins on the Z1) that holds itself.' });

  // one bit, close up: the full relay of R1's lowest fraction bit (the Z3)
  let closeUp: RelayView | null = null;
  if (relays) {
    const reg = z.r1 as RelayRegister;
    closeUp = buildRelayView(stage, reg.relays[width - 1], { style: 'telephone', contactSets: 1, scale: 1, labels: false, name: 'one relay', coilRef: 0.06, contactRef: 0.06 });
    closeUp.object.position.set(BANK.x0 + rowLen + 0.2, 0, BANK.z0 + 9 * BANK.rowPitch + BANK.gap);
    g.add(closeUp.object);
    label(closeUp.object, 'R1’s last bit, full size', [0, 0.085, 0], 'd4-tag');
  }

  // ---- the film reader -------------------------------------------------------------------------------------------
  const reader = new THREE.Group();
  reader.name = 'reader';
  reader.position.set(0.72, 0, -0.2);
  const rBody = block(0.12, 0.05, 0.1, 'enamel-grey');
  rBody.userData.casing = true;
  reader.add(rBody);
  const film = stage.surface({ width: 0.035, height: 0.36, pxPerMetre: 4000, name: 'the program film' });
  film.mesh.rotation.x = -Math.PI / 2;
  film.mesh.position.set(0, 0.052, 0.0);
  (film.mesh.material as THREE.MeshStandardMaterial).transparent = true;
  (film.mesh.material as THREE.MeshStandardMaterial).alphaTest = 0.4;
  reader.add(film.mesh);
  const gate = block(0.05, 0.006, 0.012, 'steel');
  gate.position.set(0, 0.052, 0);
  reader.add(gate);
  g.add(reader);
  label(reader, 'the film reader', [0, 0.1, 0], 'd4-tag');
  stage.tagPart(reader, 'tape-reader', () => ({ row: z.row + 1, instruction: z.current ? `${z.current.op}${z.current.z ? ' ' + z.current.z : ''}` : '—', 'rows on the film': z.tape.length }), { name: 'The film reader', rule: 'Discarded 35 mm cinema film, punched with a row of eight holes for each instruction. Pins feel each row; the reader holds it until the instruction is done, then steps the film on one row.' });
  const drawFilm = drawFilmFn(film, z);

  // ---- the console: keyboard and lamps -------------------------------------------------------------------------------
  const console_ = new THREE.Group();
  console_.name = 'console';
  console_.position.set(-0.86, 0, -0.18);
  const desk = block(0.32, 0.06, 0.2, relays ? 'enamel-grey' : 'walnut');
  console_.add(desk);
  const panel = stage.surface({ width: 0.3, height: 0.16, pxPerMetre: 2400, name: 'keyboard and lamps', emissive: true });
  panel.mesh.position.set(0, 0.14, -0.06);
  panel.mesh.rotation.x = -0.35;
  console_.add(panel.mesh);
  const pBack = block(0.31, 0.17, 0.012, 'enamel-black');
  pBack.position.set(0, 0.06, -0.075);
  pBack.rotation.x = -0.35;
  console_.add(pBack);
  g.add(console_);
  label(console_, relays ? 'keyboard and lamps' : 'input board and display', [0, 0.27, -0.05], 'd4-tag');
  stage.tagPart(console_, relays ? 'relay' : 'gate', () => ({ keyed: z.keyed ? `${z.keyed.digits} × 10^${z.keyed.exp}` : '—', lamps: z.lamps ?? 'dark', machine: z.state }), { name: relays ? 'The keyboard and the lamps' : 'The input board and the display', rule: 'Four decimal digits and a decimal exponent in; five digits and an exponent out. The machine turns them into binary and back itself, by multiplying by ten (or a tenth) over and over: 9 to 41 cycles.' });
  const drawPanel = drawPanelFn(panel, z, relays);

  // ---- the control wheel: one step a cycle ----------------------------------------------------------------------------
  const ctrl = new THREE.Group();
  ctrl.name = 'control';
  ctrl.position.set(0.72, 0, 0.08);
  ctrl.add(block(0.12, 0.02, 0.12, relays ? 'd4-rack' : 'walnut'));
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 32), mat('bakelite'));
  dial.position.y = 0.023;
  ctrl.add(dial);
  const studs = relays ? 20 : 4;
  for (let i = 0; i < studs; i++) {
    const a = (i / studs) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.004, 8), mat('brass'));
    s.position.set(Math.cos(a) * 0.038, 0.028, Math.sin(a) * 0.038);
    ctrl.add(s);
  }
  const arm = new THREE.Group();
  arm.position.y = 0.03;
  const armBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.003, 0.006), mat('nickel'));
  armBar.position.x = 0.02;
  arm.add(armBar);
  ctrl.add(arm);
  g.add(ctrl);
  label(ctrl, relays ? 'a control wheel: one step a cycle' : 'the cycling unit: four engagements a cycle', [0, 0.08, 0], 'd4-tag');
  stage.tagPart(ctrl, relays ? 'relay' : 'gate', () => ({ cycles: z.cycles, rate: `${(1e6 / z.tech.cycle).toFixed(2)} a second` }), { name: relays ? 'The control wheel' : 'The cycling unit', rule: relays ? 'An arm steps from stud to stud, one a cycle, while a long instruction (a multiplication) runs; each stud sets the relays for that cycle’s step. The sequence is wired in, a microprogram of brass.' : 'A motor turns the cycling unit: each cycle it moves the plates in four directions in turn, the four engagements, so that four layers of logic act one after another.' });

  // ---- v1: one elementary gate of plates, worked by hand ---------------------------------------------------------------
  let plateGate: { update(): void } | null = null;
  if (m.gate) {
    const pg = new THREE.Group();
    pg.name = 'plate-gate';
    pg.position.set(0.25, 0, 0.32);
    pg.add(block(0.24, 0.01, 0.16, 'walnut'));
    const plate = (w: number, d: number, y: number, color: string) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.003, d), mat(color));
      p.position.y = y;
      p.castShadow = true;
      pg.add(p);
      return p;
    };
    const actor = plate(0.16, 0.03, 0.016, 'd4-steel-plate');
    actor.position.z = -0.03;
    const ctlA = plate(0.03, 0.1, 0.022, 'brass');
    ctlA.position.x = -0.04;
    const ctlB = plate(0.03, 0.1, 0.028, 'brass');
    ctlB.position.x = 0.0;
    const out = plate(0.03, 0.12, 0.034, 'nickel');
    out.position.x = 0.06;
    const pins = [-0.04, 0.0].map((x) => {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), mat('iron'));
      pin.position.set(x, 0.025, -0.03);
      pg.add(pin);
      return pin;
    });
    g.add(pg);
    label(pg, 'one gate of plates: AND · G, H move the control plates', [0, 0.09, 0], 'd4-tag');
    stage.tagPart(pg, 'gate', () => m.gate!.state());
    plateGate = {
      update() {
        const gt = m.gate!;
        const ins = gt.pins();
        ctlA.position.z = ins[0] ? 0.02 : -0.01;
        ctlB.position.z = ins[1] ? 0.02 : -0.01;
        pins[0].position.z = ctlA.position.z - 0.02;
        pins[1].position.z = ctlB.position.z - 0.02;
        actor.position.x = gt.actor.at() * 0.02;
        out.position.z = gt.actuated.at() * 0.035;
      },
    };
  }

  // ---- Inside: the bus, as each instruction moves a number ------------------------------------------------------------------
  // a path from the source row (or the keyboard) to the row being written, lit while that row's relays take the word
  const busRuns = new Map<string, { run: WireRun; dest: WordStore }>();
  let busOn: { run: WireRun; dest: WordStore } | null = null;
  let inside = false;
  const rowOf = (s: WordStore) => rows.find((r) => r.store === s)!;
  const bx = BANK.x0 - 0.012;
  const busY = Y + 0.02;
  const consoleAt: V3 = [-0.72, 0.09, -0.16];
  const bus = (key: string, from: V3, to: WordStore) => {
    let b = busRuns.get(key);
    if (!b) {
      const zt = rowOf(to).z;
      const pts: V3[] = [from, [bx - 0.05, busY + 0.012, from[2]], [bx - 0.05, busY + 0.012, zt], [bx, busY, zt]];
      // lit while the instruction moving this number runs (not while the machine waits for the operator)
      const run = new WireRun({ points: pts, current: () => (busOn?.run === run && z.state === 'running' ? 1 : 0), iRef: 1, material: null, color: FLOW.signal, spacing: 0.012, radius: 0.0016 });
      run.setInside(inside);
      g.add(run.object);
      b = { run, dest: to };
      busRuns.set(key, b);
    }
    return b;
  };
  const fromRow = (s: WordStore): V3 => [bx, busY, rowOf(s).z];
  z.started.on(({ ins }) => {
    if (ins.op === 'Pr') {
      const w = z.memory[(ins.z ?? 1) - 1];
      const dest = z.loadTo === 'R1' ? z.r1 : z.r2;
      busOn = bus(`${w.name}>${dest.name}`, fromRow(w), dest);
    } else if (ins.op === 'Ps') {
      const w = z.memory[(ins.z ?? 1) - 1];
      busOn = bus(`R1>${w.name}`, fromRow(z.r1), w);
    } else if (ins.op === 'Lu') busOn = bus('keyboard>R1', consoleAt, z.r1);
    else if (ins.op === 'Ld') busOn = null;
    else busOn = bus('R2>R1', fromRow(z.r2), z.r1);
  });
  z.finished.on(() => (busOn = null));

  // ---- every frame ----------------------------------------------------------------------------------------------------------
  const consoleFront = new THREE.Vector3(-0.86, 0, 0.0);
  return {
    object: g,
    consoleFront,
    update(dt) {
      // the bus's dots run at a pace you can see whatever the clock's speed: a word is in a register within a stage
      for (const b of busRuns.values()) b.run.update(dt * 4);
      let k = 0;
      for (const r of rows) {
        const bits = r.store.bits();
        for (let i = 0; i < width; i++, k++) {
          const a = r.store.motion(i);
          const x = BANK.x0 + bitX(i, pitch);
          if (relays) {
            tmpE.set(0, 0, -0.35 + 0.35 * a);
            tmpQ.setFromEuler(tmpE);
            tmpM.compose(tmpP.set(x + 0.0145 + 0.002 * (1 - a), Y + 0.0085, r.z), tmpQ, one);
            moving.setMatrixAt(k, tmpM);
            tmpM.compose(tmpP.set(x + 0.006, Y + 0.0185, r.z + 0.006), tmpQ.identity(), one);
            marks.setMatrixAt(k, tmpM);
          } else {
            tmpM.compose(tmpP.set(x, Y + 0.012, r.z - 0.006 + 0.012 * a), tmpQ.identity(), one);
            moving.setMatrixAt(k, tmpM);
          }
          marks.setColorAt(k, bits[i] ? colOn : colOff);
        }
      }
      moving.instanceMatrix.needsUpdate = true;
      marks.instanceMatrix.needsUpdate = true;
      if (marks.instanceColor) marks.instanceColor.needsUpdate = true;
      rows.forEach((r, j) => values[j].set(`${r.name} = ${formatValue(z.value(r.store))}`));
      // the control wheel turns a step a cycle while the machine runs
      const ph = z.phase();
      arm.rotation.y = relays ? -Math.floor(ph) * ((Math.PI * 2) / 20) : -ph * Math.PI * 2;
      closeUp?.update();
      plateGate?.update();
      drawFilm();
      drawPanel();
    },
    step(dt) {
      closeUp?.step(dt);
    },
    setInside(on) {
      inside = on;
      closeUp?.setInside(on);
      for (const b of busRuns.values()) b.run.setInside(on);
    },
    dispose() {
      markMat.dispose();
      closeUp?.dispose();
      for (const b of busRuns.values()) b.run.dispose();
    },
  };
}

function formatValue(v: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  return Number.isInteger(v) ? String(v) : v.toPrecision(5);
}

/** The film: dark celluloid, sprocket holes down both edges, a row of eight holes for each instruction; the row in the gate lit. */
function drawFilmFn(s: CanvasSurface, z: ZuseMachine): () => void {
  let sig = '';
  return () => {
    const row = Math.max(0, z.reader.travel.at());
    const key = `${row.toFixed(3)}|${z.tape.version}`;
    if (key === sig) return;
    sig = key;
    const { ctx: c, canvas } = s;
    const W = canvas.width;
    const H = canvas.height;
    c.clearRect(0, 0, W, H);
    const pitchPx = H / 60; // 60 rows shown
    c.fillStyle = 'rgba(52, 46, 40, 0.97)';
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-out';
    // sprocket holes: four a frame down each edge
    const perf = pitchPx * 0.95;
    const off = (row * pitchPx) % perf;
    for (let y = -perf + off; y < H + perf; y += perf) {
      c.fillRect(W * 0.04, y, W * 0.07, perf * 0.5);
      c.fillRect(W * 0.89, y, W * 0.07, perf * 0.5);
    }
    // the code holes: row r sits at the middle when it is in the gate
    const mid = H / 2;
    for (let r = Math.floor(row) - 32; r <= Math.floor(row) + 32; r++) {
      if (r < 0 || r >= z.tape.length) continue;
      const y = mid + (r - row) * pitchPx;
      const code = z.tape.row(r);
      for (let k = 0; k < 8; k++) {
        if (!((code >> k) & 1)) continue;
        c.beginPath();
        c.arc(W * (0.2 + (k * 0.6) / 7), y, pitchPx * 0.28, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = 'rgba(111, 211, 255, 0.95)';
    c.lineWidth = 3;
    c.strokeRect(W * 0.14, mid - pitchPx / 2, W * 0.72, pitchPx);
    s.update();
  };
}

/** The keyboard (four digit columns and the exponent) and the lamps (five digits and the exponent), as the operator sees them. */
function drawPanelFn(s: CanvasSurface, z: ZuseMachine, relays: boolean): () => void {
  let sig = '';
  return () => {
    const key = `${z.keyed?.digits}|${z.keyed?.exp}|${z.lamps}|${z.state}`;
    if (key === sig) return;
    sig = key;
    const { ctx: c, canvas } = s;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = relays ? '#1b1d20' : '#2a2116';
    c.fillRect(0, 0, W, H);
    c.font = `${Math.round(H * 0.07)}px sans-serif`;
    c.fillStyle = '#d8d2c4';
    c.fillText(relays ? 'KEYBOARD' : 'INPUT', W * 0.03, H * 0.09);
    c.fillText(relays ? 'LAMPS' : 'DISPLAY', W * 0.53, H * 0.09);
    const grid = (x0: number, cols: number, lit: (col: number, d: number) => boolean, lamps: boolean) => {
      const cw = (W * 0.42) / cols;
      for (let col = 0; col < cols; col++)
        for (let d = 0; d <= 9; d++) {
          const x = x0 + col * cw + cw / 2;
          const y = H * 0.16 + (9 - d) * H * 0.068 + H * 0.03;
          const on = lit(col, d);
          c.beginPath();
          c.arc(x, y, Math.min(cw, H * 0.068) * 0.36, 0, Math.PI * 2);
          c.fillStyle = on ? (lamps ? '#ffd27a' : '#7ee081') : lamps ? '#3b3226' : '#3a3f44';
          c.fill();
          c.fillStyle = on ? '#1a1a1a' : '#8a8478';
          c.font = `${Math.round(H * 0.04)}px sans-serif`;
          c.textAlign = 'center';
          c.fillText(String(d), x, y + H * 0.014);
          c.textAlign = 'left';
        }
    };
    const kd = z.keyed ? String(z.keyed.digits).padStart(4, '0') : null;
    grid(W * 0.03, 4, (col, d) => kd !== null && Number(kd[col]) === d && z.state !== 'waiting for a number', false);
    const ld = z.lamps !== null ? lampDigits(z.lamps) : null;
    grid(W * 0.53, 5, (col, d) => ld !== null && Number(ld.digits[col]) === d, true);
    c.font = `${Math.round(H * 0.06)}px sans-serif`;
    c.fillStyle = '#d8d2c4';
    c.fillText(`× 10^${z.keyed ? z.keyed.exp : 0}`, W * 0.03, H * 0.95);
    c.fillText(ld ? `${ld.sign} × 10^${ld.exp}` : '', W * 0.53, H * 0.95);
    if (z.state === 'waiting for a number') {
      c.fillStyle = '#ffb347';
      c.fillText('waiting for a number', W * 0.2, H * 0.95);
    }
    s.update();
  };
}

