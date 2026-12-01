/**
 * The PDP-8 table model (1965) in 3D, at full size: a walnut-sided base with
 * the operator console in front (built from the front-panel part) and the
 * core memory inside, and above it the clear plexiglass case over the two
 * swinging "palets" of FLIP CHIP modules, as in DEC's brochure F-81. About
 * 0.56 m wide and deep and 0.84 m high (33 × 21½ × 22 in).
 *
 *   const v = buildPdp8View({ stage, audio, sim }, rig);
 *   stage.root.add(v.object);           // origin: the middle of its foot; it faces +z
 *   // every frame: v.update(dt);  on mode change: v.setInside(on)
 *
 * The console, left to right: POWER; the DATA FIELD and INST FIELD switches
 * (for the memory extension control, not fitted: they do nothing here); the
 * twelve SWITCH REGISTER switches, two colours by octal digit; the keys
 * START, LOAD ADD, DEP (lifted), EXAM, CONT, STOP; the SING STEP and SING INST
 * switches; PANEL LOCK. Above them the lamps: DATA FIELD, INST FIELD and the
 * PROGRAM COUNTER; MEMORY ADDRESS; MEMORY BUFFER; LINK and ACCUMULATOR;
 * MULTIPLIER QUOTIENT (the EAE, not fitted: dark); the instruction lamps AND
 * … OPR; FETCH, DEFER, EXECUTE, WORD COUNT, CUR ADDR, BREAK; ION, PAUSE, RUN.
 *
 * Inside, the base goes see-through: the core stack (twelve planes, one per
 * bit) and the backs of the switches and lamps; a label follows the cycle
 * under way (FETCH, DEFER, EXECUTE and what each does).
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { AudioEngine } from '../../../contracts/view';
import type { Sim } from '../../../core/sim';
import { bindToggles, LampRow, MomentaryKey, ToggleRow, type SwitchBank } from '../../../parts/front-panel/model';
import { buildFrontPanelView, type FrontPanelView, type PanelDef, type PanelLampsDef } from '../../../parts/front-panel/view';
import { defineMaterial, glowMaterial, mat } from '../../../parts/materials';
import type { CpuRunner } from '../runner';
import { oct, PDP8_KEY_LABELS, PDP8_KEY_RULES, PDP8_OPS, STATE_NAMES, type Pdp8, type Pdp8Console, type Pdp8Key, type Pdp8Lamps } from './pdp8';

defineMaterial('pdp8-walnut', { color: 0x4e2f1c, metalness: 0, roughness: 0.55 });
defineMaterial('pdp8-frame', { color: 0x26282b, metalness: 0.5, roughness: 0.45 });
defineMaterial('pdp8-lid', { color: 0x6d7074, metalness: 0.35, roughness: 0.5 });
defineMaterial('pdp8-plexi', { color: 0xdfe8ee, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.14, physical: true });
defineMaterial('pdp8-card', { color: 0x2f6a3e, metalness: 0.1, roughness: 0.6 });
defineMaterial('pdp8-core', { color: 0x8a6a2c, metalness: 0.6, roughness: 0.45 });

export const PDP8_SIZE = { width: 0.56, depth: 0.56, height: 0.84, base: 0.3 };

/** Panel layout, metres from the panel's top-left. */
const PW = 0.53;
const PH = 0.215;
const PITCH = 0.0165;
const GG = 0.0035;
const X0 = 0.062;
const col = (i: number) => X0 + i * PITCH + Math.floor(i / 3) * GG;
const ROW = { PC: 0.05, MA: 0.072, MB: 0.094, AC: 0.116, MQ: 0.138 };
const SW_Y = 0.188;
const KEY_X0 = col(17) + 0.026;
const keyX = (k: number) => KEY_X0 + k * PITCH + (k >= 6 ? 0.004 : 0);

export interface Pdp8ViewOptions {
  name?: string;
  /** Let the pointer work the console (default true). */
  interactive?: boolean;
}

export interface Pdp8View {
  readonly object: THREE.Group;
  readonly panel: FrontPanelView;
  /** The panel's group (its face is its z = 0 plane), for camera views. */
  readonly panelObject: THREE.Object3D;
  /** Where a switch-register switch or a key's handle is, in world space (for a person's hand). */
  switchWorld(i: number): THREE.Vector3 | null;
  keyWorld(k: Pdp8Key | 'sing-step' | 'sing-inst'): THREE.Vector3 | null;
  /** Points in the cabinet's own frame, for camera views. */
  readonly spots: { console: THREE.Vector3; logic: THREE.Vector3; core: THREE.Vector3 };
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export interface Pdp8ViewRig {
  m: Pdp8;
  console: Pdp8Console;
  runner: CpuRunner<Pdp8>;
}

export function buildPdp8View(ctx: { stage: Stage; audio?: AudioEngine | null; sim: Sim }, rig: Pdp8ViewRig, opts: Pdp8ViewOptions = {}): Pdp8View {
  const { stage, sim } = ctx;
  const { m, console: con, runner } = rig;
  const g = new THREE.Group();
  g.name = opts.name ?? 'pdp-8';
  const S = PDP8_SIZE;
  const owned: { dispose(): void }[] = [];

  // ---- the lamps, from the machine (several readings a frame, so a wait loop's two instructions blend) ----------
  let snaps: Pdp8Lamps[] = [m.lampsAt(sim.now, runner.current)];
  let lastNow = sim.now;
  const cur = () => snaps[snaps.length - 1];
  const sampled = new Map<LampRow, (l: Pdp8Lamps) => number>();
  const reg = (count: number, f: (l: Pdp8Lamps) => number) => {
    const row = new LampRow(count, () => f(cur()), { kind: 'incandescent' });
    sampled.set(row, f);
    return row;
  };
  const one = (f: (l: Pdp8Lamps) => boolean) => reg(1, (l) => (f(l) ? 1 : 0));
  const dark = () => reg(12, () => 0);

  const lampDefs: PanelLampsDef[] = [
    { row: reg(3, (l) => l.DF), x: col(0), y: ROW.PC, pitch: PITCH, title: 'DATA FIELD', name: 'data field lamps' },
    { row: reg(3, (l) => l.IF), x: col(3), y: ROW.PC, pitch: PITCH, title: 'INST FIELD', name: 'inst field lamps' },
    { row: reg(12, (l) => l.PC), x: col(6), y: ROW.PC, pitch: PITCH, group: 3, groupGap: GG, title: 'PROGRAM COUNTER', name: 'pc lamps', state: () => ({ 'program counter': oct(m.PC) }) },
    { row: reg(12, (l) => l.MA), x: col(6), y: ROW.MA, pitch: PITCH, group: 3, groupGap: GG, title: 'MEMORY ADDRESS', name: 'ma lamps', state: () => ({ 'memory address': oct(m.MA) }) },
    { row: reg(12, (l) => l.MB), x: col(6), y: ROW.MB, pitch: PITCH, group: 3, groupGap: GG, title: 'MEMORY BUFFER', name: 'mb lamps', state: () => ({ 'memory buffer': oct(m.MB) }) },
    { row: one((l) => l.L === 1), x: col(5), y: ROW.AC, pitch: PITCH, title: 'LINK', name: 'link lamp', state: () => ({ link: m.L }) },
    { row: reg(12, (l) => l.AC), x: col(6), y: ROW.AC, pitch: PITCH, group: 3, groupGap: GG, title: 'ACCUMULATOR', name: 'ac lamps', state: () => ({ accumulator: oct(m.AC) }) },
    { row: dark(), x: col(6), y: ROW.MQ, pitch: PITCH, group: 3, groupGap: GG, title: 'MULTIPLIER QUOTIENT', name: 'mq lamps', state: () => ({ 'multiplier quotient': 'the extended arithmetic element is not fitted' }) },
  ];
  const IND_X1 = KEY_X0 + 0.04;
  const IND_X2 = PW - 0.018;
  PDP8_OPS.forEach((op, k) => lampDefs.push({ row: one((l) => l.IR === k), x: IND_X1, y: 0.045 + k * 0.0118, pitch: PITCH, title: op, titleAt: 'left', name: `${op} lamp` }));
  const states: [string, (l: Pdp8Lamps) => boolean][] = [
    ['FETCH', (l) => l.state === 'F'],
    ['DEFER', (l) => l.state === 'D'],
    ['EXECUTE', (l) => l.state === 'E'],
    ['WORD COUNT', () => false],
    ['CUR ADDR', () => false],
    ['BREAK', () => false],
    ['ION', (l) => l.ion],
    ['PAUSE', (l) => l.pause],
    ['RUN', (l) => l.run],
  ];
  states.forEach(([name, f], k) => lampDefs.push({ row: one(f), x: IND_X2, y: 0.045 + k * 0.0105, pitch: PITCH, title: name, titleAt: 'left', name: `${name.toLowerCase()} lamp` }));

  // ---- switches and keys ---------------------------------------------------------------------------------------------
  const sr: SwitchBank = bindToggles(12, (i) => con.isUp(i), (i, up) => con.setSwitch(i, up), con.changed);
  const df = new ToggleRow(3);
  const ifs = new ToggleRow(3);
  const single: SwitchBank = bindToggles(
    2,
    (i) => (i === 0 ? m.singleStep : m.singleInst),
    (i, up) => (i === 0 ? con.setSingleStep(up) : con.setSingleInst(up)),
    con.changed,
  );
  const lock: SwitchBank = bindToggles(1, () => con.panelLock, (_i, up) => con.setPanelLock(up), con.changed);
  const keyOrder: Pdp8Key[] = ['start', 'load-add', 'dep', 'exam', 'cont', 'stop'];
  const keys = keyOrder.map((k) => new MomentaryKey(k, { directions: [k === 'dep' ? 'up' : 'down'], label: PDP8_KEY_LABELS[k] }));
  keys.forEach((key) => key.pressed.on(() => con.key(key.id as Pdp8Key)));

  const def: PanelDef = {
    width: PW,
    height: PH,
    depth: 0.012,
    style: 'dec',
    background: '#121315',
    regions: [
      { x: 0, y: 0, w: PW, h: 0.03, color: '#c8c5be' },
      { x: PW - 0.15, y: 0.004, w: 0.142, h: 0.022, color: '#1a1b1d', radius: 0.002 },
      { x: 0.012, y: 0.033, w: PW - 0.024, h: 0.124, color: '#070808', radius: 0.003 },
    ],
    legends: [
      { text: 'D I G I T A L    E Q U I P M E N T    C O R P O R A T I O N', x: 0.018, y: 0.015, size: 0.0042, color: '#2a2a2a', align: 'left', bold: true },
      { text: 'PDP-8', x: PW - 0.079, y: 0.0115, size: 0.0062, color: '#e8e2d2', bold: true },
      { text: 'PROGRAMMED DATA PROCESSOR', x: PW - 0.079, y: 0.021, size: 0.0019, color: '#bdb6a4' },
      { text: 'SWITCH REGISTER', x: (col(6) + col(17)) / 2, y: SW_Y - 0.0145, size: 0.0026 },
      { text: 'POWER', x: 0.03, y: SW_Y - 0.0145, size: 0.0022 },
      { text: 'PANEL LOCK', x: PW - 0.028, y: SW_Y - 0.0145, size: 0.0022 },
    ],
    rules: [
      { x0: col(6) - 0.006, y0: ROW.PC - 0.0045, x1: col(6) - 0.006, y1: ROW.MQ + 0.006, color: '#3a3a3a', width: 0.0005 },
      { x0: IND_X1 - 0.032, y0: 0.037, x1: IND_X1 - 0.032, y1: 0.152, color: '#3a3a3a', width: 0.0005 },
    ],
    lamps: lampDefs,
    switches: [
      { bank: df, x: col(0), y: SW_Y, pitch: PITCH, colors: [0xe9dcc0, 0xe9dcc0], title: 'DATA FIELD', name: 'data field switches', state: () => ({ 'data field switches': 'for the memory extension control (not fitted)' }) },
      { bank: ifs, x: col(3), y: SW_Y, pitch: PITCH, colors: [0x6b3f26, 0x6b3f26], title: 'INST FIELD', name: 'inst field switches', state: () => ({ 'inst field switches': 'for the memory extension control (not fitted)' }) },
      {
        bank: sr,
        x: col(6),
        y: SW_Y,
        pitch: PITCH,
        group: 3,
        groupGap: GG,
        colors: [0xe9dcc0, 0x6b3f26],
        labels: [...Array(12)].map((_, i) => String(i)),
        name: 'switch register',
        state: () => ({ 'switch register': oct(m.switches), 'as a word': `${oct(m.switches)} (${(m.switches >> 9) & 7} ${(m.switches >> 6) & 7} ${(m.switches >> 3) & 7} ${m.switches & 7})` }),
      },
      { bank: single, x: keyX(6), y: SW_Y, pitch: PITCH, colors: [0x9a9c9e, 0x9a9c9e], labels: ['SING\nSTEP', 'SING\nINST'], name: 'single step switches', state: () => ({ 'SING STEP': m.singleStep ? 'up: stop after every cycle' : 'down', 'SING INST': m.singleInst ? 'up: stop after every instruction' : 'down' }) },
      { bank: lock, x: PW - 0.028, y: SW_Y, pitch: PITCH, colors: [0x3a3c3e, 0x3a3c3e], name: 'panel lock', state: () => ({ 'PANEL LOCK': con.panelLock ? 'on: only the switch register works' : 'off' }) },
    ],
    keys: keys.map((key, k) => ({ key, x: keyX(k), y: SW_Y, color: 0x9a9c9e, label: PDP8_KEY_LABELS[key.id as Pdp8Key].replace(' ', '\n'), labelAbove: true, name: `${key.id} key` })),
    name: 'pdp-8 console',
  };
  const panel = buildFrontPanelView(stage, def, { audio: ctx.audio, interactive: opts.interactive });
  owned.push(panel);
  for (const k of keyOrder) {
    const h = panel.keyHandle(k);
    if (h) stage.tagPart(h, 'front-panel', () => ({ key: PDP8_KEY_LABELS[k], ...(con.blocked(k) ? { now: con.blocked(k)! } : {}) }), { name: `${PDP8_KEY_LABELS[k]} key`, rule: PDP8_KEY_RULES[k] });
  }

  // ---- the cabinet ------------------------------------------------------------------------------------------------------
  const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number, name?: string) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    if (name) b.name = name;
    return b;
  };
  const base = new THREE.Group();
  base.name = 'pdp-8 base';
  base.userData.casing = true;
  g.add(base);
  base.add(box(0.03, S.base, S.depth, mat('pdp8-walnut'), -S.width / 2 + 0.015, S.base / 2, 0));
  base.add(box(0.03, S.base, S.depth, mat('pdp8-walnut'), S.width / 2 - 0.015, S.base / 2, 0));
  base.add(box(S.width - 0.06, 0.04, S.depth, mat('pdp8-frame'), 0, 0.02, 0));
  base.add(box(S.width - 0.06, S.base - 0.26, 0.02, mat('pdp8-frame'), 0, 0.26 + (S.base - 0.26) / 2, S.depth / 2 - 0.01));
  base.add(box(S.width - 0.06, 0.02, S.depth, mat('pdp8-frame'), 0, S.base - 0.01, 0));
  base.add(box(S.width - 0.06, S.base, 0.02, mat('pdp8-frame'), 0, S.base / 2, -S.depth / 2 + 0.01));

  const panelHolder = new THREE.Group();
  panelHolder.position.set(0, 0.04 + PH / 2 + 0.002, S.depth / 2 + 0.001);
  panelHolder.add(panel.object);
  g.add(panelHolder);

  // the core memory stack inside the base: twelve planes, one per bit, 64 × 64 cores each
  const core = new THREE.Group();
  core.name = 'core memory';
  core.position.set(0.1, 0.06, -0.05);
  for (let k = 0; k < 12; k++) {
    const plane = box(0.13, 0.004, 0.13, mat('pdp8-core'), 0, k * 0.011, 0);
    core.add(plane);
  }
  const coreFrame = box(0.15, 0.14, 0.006, mat('pdp8-frame'), 0, 0.06, -0.072);
  core.add(coreFrame);
  g.add(core);
  stage.tagPart(core, 'core-memory', () => ({ 'memory address': oct(m.MA), 'memory buffer': oct(m.MB), 'words fitted': 4096 }), {
    name: 'Core memory (4096 words)',
    rule: 'Twelve planes of 64 × 64 ferrite cores, one plane for each bit of a word. A word is read by driving half the current needed down one X and one Y wire in every plane: only the cores at the crossing flip, and those that held a 1 put a pulse on the sense wire. Reading leaves them at 0, so the word is written straight back, all inside one 1.5 µs memory cycle.',
  });

  // the logic: two swinging palets of FLIP CHIP modules, under the plexiglass
  const logic = new THREE.Group();
  logic.name = 'pdp-8 logic';
  logic.position.set(0, S.base, 0);
  g.add(logic);
  const cardGeo = new THREE.BoxGeometry(0.0022, 0.055, 0.15);
  const handleGeo = new THREE.BoxGeometry(0.004, 0.012, 0.006);
  const perRow = 26;
  const rows = 7;
  const cards = new THREE.InstancedMesh(cardGeo, mat('pdp8-card'), perRow * rows * 2);
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  owned.push(handleMat, cardGeo, handleGeo);
  const handles = new THREE.InstancedMesh(handleGeo, handleMat, perRow * rows * 2);
  const m4 = new THREE.Matrix4();
  const colors = [0xb8352c, 0xe8e4da, 0x2f55a4, 0xb8352c, 0xe8e4da];
  let n = 0;
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < perRow; c++) {
        const x = side * 0.135 + (c - (perRow - 1) / 2) * 0.0085;
        const y = 0.04 + r * 0.062;
        m4.makeTranslation(x, y, 0.01);
        cards.setMatrixAt(n, m4);
        m4.makeTranslation(x, y, 0.09);
        handles.setMatrixAt(n, m4);
        handles.setColorAt(n, new THREE.Color(colors[(c * 7 + r * 3) % colors.length]));
        n++;
      }
    }
  }
  logic.add(cards, handles);
  for (const side of [-1, 1]) {
    const frame = box(0.23, 0.46, 0.012, mat('pdp8-frame'), side * 0.135, 0.23, -0.07);
    logic.add(frame);
  }
  const plexi = new THREE.Group();
  plexi.name = 'pdp-8 cover';
  const ph = S.height - S.base - 0.04;
  plexi.add(box(S.width, ph, 0.004, mat('pdp8-plexi'), 0, ph / 2, S.depth / 2));
  plexi.add(box(S.width, ph, 0.004, mat('pdp8-plexi'), 0, ph / 2, -S.depth / 2));
  plexi.add(box(0.004, ph, S.depth, mat('pdp8-plexi'), -S.width / 2, ph / 2, 0));
  plexi.add(box(0.004, ph, S.depth, mat('pdp8-plexi'), S.width / 2, ph / 2, 0));
  for (const m0 of plexi.children) (m0 as THREE.Mesh).castShadow = false;
  logic.add(plexi);
  const lid = box(S.width + 0.01, 0.04, S.depth + 0.01, mat('pdp8-lid'), 0, ph + 0.02, 0, 'pdp-8 lid');
  logic.add(lid);
  for (let k = 0; k < 9; k++) logic.add(box(0.3, 0.003, 0.012, mat('pdp8-frame'), 0, ph + 0.041, -0.2 + k * 0.05));
  stage.tagPart(logic, 'pdp8-logic', () => ({ cycle: runner.current ? (runner.phaseAt().phase?.name ?? '') : m.run ? 'running' : `stopped (${m.haltReason ?? ''})`, instructions: m.instructions, 'memory cycles': m.cycles }), {
    name: 'The processor: FLIP CHIP modules',
    rule: 'The processor is some 230 small FLIP CHIP cards of transistors, diodes and resistors (no integrated circuits yet), plugged into two swinging palets. They hold the registers as flip-flops and step the machine through its major states: FETCH reads the instruction, DEFER reads an address when it is indirect, EXECUTE does the work. Each state lasts one 1.5 µs memory cycle.',
  });

  // ---- Inside: the cycle under way ------------------------------------------------------------------------------------------
  const phaseAnchor = new THREE.Object3D();
  phaseAnchor.position.set(0, S.base + 0.06, S.depth / 2 + 0.05);
  g.add(phaseAnchor);
  const phaseLabel = stage.label(phaseAnchor, '', { offset: [0, 0, 0], inside: true, className: 'pdp8-phase' });
  const coreGlow = glowMaterial(0xffb347, 0);
  owned.push(coreGlow);
  const coreLight = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.003, 0.135), coreGlow);
  coreLight.position.set(0.1, 0.06 + 11 * 0.011 + 0.004, -0.05);
  coreLight.visible = false;
  g.add(coreLight);

  const switchWorld = (i: number) => panel.switchHandle(2, i)?.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 0.02)) ?? null;
  const keyWorld = (k: Pdp8Key | 'sing-step' | 'sing-inst') => {
    const h = k === 'sing-step' ? panel.switchHandle(3, 0) : k === 'sing-inst' ? panel.switchHandle(3, 1) : panel.keyHandle(k);
    return h?.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 0.02)) ?? null;
  };

  let inside = false;
  return {
    object: g,
    panel,
    panelObject: panel.object,
    switchWorld,
    keyWorld,
    spots: {
      console: new THREE.Vector3(0, panelHolder.position.y, S.depth / 2),
      logic: new THREE.Vector3(0, S.base + 0.25, 0),
      core: new THREE.Vector3(0.1, 0.12, -0.05),
    },
    update(dt) {
      // read the lamps at several moments across the time the clock moved this frame
      const now = sim.now;
      const k = now > lastNow ? 6 : 1;
      const fresh: Pdp8Lamps[] = [];
      for (let j = 1; j <= k; j++) fresh.push(m.lampsAt(lastNow + ((now - lastNow) * j) / k, runner.current));
      snaps = fresh;
      lastNow = now;
      panel.update(dt, (row) => {
        const f = sampled.get(row);
        return f ? snaps.map(f) : undefined;
      });
      if (inside) {
        const c = runner.current;
        const ph = runner.phaseAt();
        const reading = c && ph.phase && (ph.phase.kind === 'fetch' || ph.phase.name === 'EXECUTE' || ph.phase.name === 'DEFER');
        coreGlow.emissiveIntensity = reading ? 1.6 : 0;
        if (c && ph.phase) phaseLabel.set(`${STATE_NAMES[m.state] ?? ''} · ${ph.phase.name}: ${ph.phase.label ?? ''}`);
        else if (con.atBreakpoint) phaseLabel.set(`stopped at a breakpoint: ${STATE_NAMES[m.state]} next, at ${oct(m.PC)} (CONT goes on)`);
        else phaseLabel.set(m.run ? 'running' : `${m.haltReason === 'not started' ? 'not started yet' : `stopped${m.haltReason ? ` (${m.haltReason})` : ''}`}: the lamps show ${STATE_NAMES[m.state]} next, at ${oct(m.PC)}`);
      }
    },
    setInside(on) {
      inside = on;
      panel.setInside(on);
      coreLight.visible = on;
      phaseLabel.setVisible(on);
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}
