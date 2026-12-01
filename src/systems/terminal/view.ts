/**
 * The Model 33 in 3D, reusable by every Bench that has one (A7, G3, G5…).
 *
 *   const v = buildModel33View({ stage, audio }, tty, { name: 'tty1' });
 *   stage.root.add(v.object);  v.object.position.set(…);
 *   const keys = bindModel33Keys(stage, sim, tty, typist);   // the computer's keyboard types on it
 *   // every frame:  keys.frame(); v.update(dt);
 *
 * What is drawn (the group's origin is the middle of the machine's foot, on
 * the table; it faces +z): the base and the beige cover with its clear copy
 * lid; the keyboard (the carried part, REPT and BREAK included); the platen,
 * the paper fed up round it and growing upward out of the
 * machine (view-paper.ts); the print carriage with its typewheel, hammer and
 * ribbon spools, moving along the line (the Model 33's head moves, the paper
 * doesn't); the paper roll behind; the LINE · OFF · LOCAL knob; and on an ASR
 * the tape unit at the left: the punch with its ON, OFF, REL. and B.SP.
 * buttons and the punched tape coming out of it, and the reader with its lid
 * and its START · STOP · FREE lever.
 *
 * Inside (the cover goes see-through): the selector magnet following the
 * line, the selector cam sleeve turning once a character, the eight blocking
 * levers it sets, the codebars sliding to the code, the typewheel turning and
 * lifting, the hammer striking; on the sending side the keyboard contacts and
 * the distributor's brush sweeping its segments.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { AudioEngine } from '../../contracts/view';
import { unitTime } from '../../core/serial';
import type { Sim } from '../../core/sim';
import { bindCtrlKeys, buildKeyboardView, InputClock, type KeyboardView } from '../../parts/keyboard/view';
import { defineMaterial, FLOW, mat } from '../../parts/materials';
import { TapeStrip } from '../../parts/paper-tape/view';
import { MODEL33_LINE } from './line';
import type { Model33, Model33Mode, ReaderLever } from './model33';
import { model33Name, typewheelChart } from './typewheel';
import type { NewlineKeys, Stroke, Typist } from './typist';
import { PaperView } from './view-paper';

defineMaterial('tty33-cover', { color: 0xddd4b8, metalness: 0.04, roughness: 0.5 });
defineMaterial('tty33-base', { color: 0xb3a780, metalness: 0.05, roughness: 0.6 });
defineMaterial('tty33-deck', { color: 0xcfc4a2, metalness: 0.04, roughness: 0.6 });
defineMaterial('tty33-window', { color: 0xf4f6f8, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.16, physical: true });
defineMaterial('tty33-knob', { color: 0xeae3cf, metalness: 0, roughness: 0.35 });
defineMaterial('tty33-ribbon', { color: 0x2b2130, metalness: 0, roughness: 0.85 });
defineMaterial('tty33-frame', { color: 0x3a3c40, metalness: 0.6, roughness: 0.5 });

export interface Model33ViewOptions {
  /** Object name (version glow, the tour). Default 'model 33'. */
  name?: string;
  /** Let the pointer work the keys and controls (default true). */
  interactive?: boolean;
  /** Labels on the machine (default true). */
  labels?: boolean;
  /** Sound volume, 0–1 (default 1; 0 for silent machines). */
  volume?: number;
  /** Called when the pointer clicks the reader (to load a tape). */
  onReaderClick?: () => void;
  /** Called when the pointer clicks REL. (default: tear the tape off). */
  onRelease?: () => void;
}

export interface Model33View {
  readonly object: THREE.Group;
  readonly keyboard: KeyboardView;
  readonly paper: PaperView;
  /** Named spots in the machine's frame, for camera views: the keyboard, the paper, the typing unit, the tape. */
  readonly spots: Record<'keyboard' | 'paper' | 'typewheel' | 'tape' | 'selector', THREE.Vector3>;
  /** Pose from the model; dt is wall seconds since the last frame. */
  update(dt?: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

// ---- dimensions (metres) -------------------------------------------------------------------------------------
const BASE_TOP = 0.078;
const COVER_FRONT = 0.082;
const COVER_BACK = -0.245;
const COVER_TOP = 0.232;
const HALF_W = 0.232;
const PLATEN = new THREE.Vector3(0, 0.168, -0.165);
const PLATEN_R = 0.018;
const WHEEL_R = 0.0125;
const TIER = 0.0052;
const WHEEL_H = TIER * 4;
const PRINT_Y = PLATEN.y;
const WHEEL_Z = PLATEN.z + PLATEN_R + 0.0012 + WHEEL_R;
const TAPE_X0 = -0.372;
const TAPE_X1 = -0.236;

function box(w: number, h: number, d: number, m: string | THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof m === 'string' ? mat(m) : m);
  b.position.set(x, y, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function cyl(r: number, h: number, m: string | THREE.Material, axis: 'x' | 'y' | 'z' = 'y', seg = 24): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), typeof m === 'string' ? mat(m) : m);
  if (axis === 'x') c.rotation.z = Math.PI / 2;
  if (axis === 'z') c.rotation.x = Math.PI / 2;
  c.castShadow = true;
  return c;
}

/** A small canvas-textured label plate (key caps, button legends). */
function legendMaterial(text: string, o: { bg: string; ink: string; size?: number; w?: number; h?: number }): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = o.w ?? 128;
  c.height = o.h ?? 128;
  const g = c.getContext('2d')!;
  g.fillStyle = o.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = o.ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = text.split('\n');
  const size = o.size ?? 34;
  g.font = `bold ${size}px Arial, Helvetica, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * size * 1.05));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 });
}

/** The typewheel's face: 16 rows of 4 characters round the cylinder, the borderline facing the paper at rest. */
function typewheelTexture(ascii: 1963 | 1967): THREE.CanvasTexture {
  const chart = typewheelChart(ascii);
  const cell = 64;
  const c = document.createElement('canvas');
  c.width = cell * 16;
  c.height = cell * 4;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, c.height);
  grd.addColorStop(0, '#c9ccd0');
  grd.addColorStop(0.5, '#eef0f2');
  grd.addColorStop(1, '#aeb2b7');
  g.fillStyle = grd;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1d1f22';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${cell * 0.62}px "Lucida Console", Menlo, "Courier New", monospace`;
  // u = θ/2π round the cylinder; θ = π faces the paper (−z) at rest. A counterclockwise row r stands at θ = π − (r − ½)·22.5°.
  for (let r = 1; r <= 8; r++) {
    for (const field of ['cw', 'ccw'] as const) {
      const theta = Math.PI + (field === 'cw' ? 1 : -1) * (r - 0.5) * (Math.PI / 8);
      const u = theta / (Math.PI * 2);
      const x = u * c.width;
      for (let k = 0; k < 4; k++) {
        const ch = chart[field][r - 1][k];
        if (ch.trim()) g.fillText(ch, x, (k + 0.5) * cell);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildModel33View(ctx: { stage: Stage; audio?: AudioEngine | null }, tty: Model33, o: Model33ViewOptions = {}): Model33View {
  const { stage } = ctx;
  const audio = ctx.audio ?? null;
  const volume = o.volume ?? 1;
  const interactive = o.interactive !== false;
  const labels = o.labels !== false;
  const asr = tty.set === 'ASR';
  const u = unitTime(MODEL33_LINE);
  const owned: { dispose(): void }[] = [];
  const offs: (() => void)[] = [];

  const g = new THREE.Group();
  g.name = o.name ?? 'model 33';

  // ---- the base and the keyboard deck ---------------------------------------------------------------------------
  const base = new THREE.Group();
  base.name = 'base';
  base.add(box(HALF_W * 2, BASE_TOP, 0.47, 'tty33-base', 0, BASE_TOP / 2, -0.02));
  const deck = box(0.36, 0.004, 0.13, 'tty33-deck', 0.035, BASE_TOP + 0.002, 0.145);
  base.add(deck);
  g.add(base);

  // ---- the keyboard (the carried part, REPT and BREAK at the right of the A row) ------------------------------
  const kb = buildKeyboardView(stage, tty.keyboard, { name: `${g.name} keyboard`, clickable: interactive });
  // the part centres its keys between ALT MODE and BREAK; this puts the main block where it has always stood on the deck
  kb.object.position.set(0.0405, BASE_TOP + 0.004, 0.172);
  g.add(kb.object);
  owned.push(kb);
  for (const [id, state] of [
    ['rept', () => ({ ...tty.keyboard.state(), REPT: tty.repeatDown ? 'down' : 'up' })],
    ['break', () => ({ ...tty.keyboard.state(), BREAK: tty.breakDown ? 'down: the line is open' : 'up' })],
  ] as const) {
    const key = kb.keyObject(id);
    if (key) stage.tagPart(key, 'keyboard-qwerty', state);
  }

  // ---- the cover: base sides, front, back, the top round the copy lid (casings) -------------------------------------
  const cover = new THREE.Group();
  cover.name = 'cover';
  cover.userData.casing = true;
  const coverH = COVER_TOP - BASE_TOP;
  const cy = BASE_TOP + coverH / 2;
  const depth = COVER_FRONT - COVER_BACK;
  const cz = (COVER_FRONT + COVER_BACK) / 2;
  cover.add(box(0.012, coverH, depth, 'tty33-cover', -HALF_W + 0.006, cy, cz));
  cover.add(box(0.012, coverH, depth, 'tty33-cover', HALF_W - 0.006, cy, cz));
  cover.add(box(HALF_W * 2, coverH * 0.72, 0.012, 'tty33-cover', 0, BASE_TOP + coverH * 0.36, COVER_FRONT - 0.006));
  // the sloping top front, from the front panel's top back to the copy lid
  const slope = box(HALF_W * 2, 0.012, 0.075, 'tty33-cover', 0, 0, 0);
  slope.position.set(0, BASE_TOP + coverH * 0.72 + 0.018, COVER_FRONT - 0.03);
  slope.rotation.x = 0.55;
  cover.add(slope);
  cover.add(box(HALF_W * 2, coverH, 0.012, 'tty33-cover', 0, cy, COVER_BACK + 0.006));
  // the top: strips round the window, and the opening at the back where the paper comes up
  const winZ0 = -0.03;
  const winZ1 = -0.15;
  const winX = 0.175;
  cover.add(box(HALF_W * 2, 0.012, 0.04, 'tty33-cover', 0, COVER_TOP - 0.006, winZ0 + 0.017));
  cover.add(box(HALF_W - winX, 0.012, COVER_FRONT - COVER_BACK - 0.08, 'tty33-cover', -(winX + (HALF_W - winX) / 2), COVER_TOP - 0.006, -0.1));
  cover.add(box(HALF_W - winX, 0.012, COVER_FRONT - COVER_BACK - 0.08, 'tty33-cover', winX + (HALF_W - winX) / 2, COVER_TOP - 0.006, -0.1));
  cover.add(box(HALF_W * 2, 0.012, 0.055, 'tty33-cover', 0, COVER_TOP - 0.006, COVER_BACK + 0.028));
  g.add(cover);
  const lid = box(winX * 2, 0.004, winZ0 - winZ1, 'tty33-window', 0, COVER_TOP + 0.002, (winZ0 + winZ1) / 2);
  lid.name = 'copy lid';
  lid.castShadow = false;
  lid.userData.casing = true;
  g.add(lid);

  // the paper roll behind, in its cradle
  const roll = cyl(0.055, 0.216, 'paper', 'x', 32);
  roll.position.set(0, 0.2, COVER_BACK - 0.06);
  roll.name = 'paper roll';
  g.add(roll);
  for (const s of [-1, 1]) {
    const arm = box(0.008, 0.16, 0.03, 'tty33-base', s * 0.118, 0.12, COVER_BACK - 0.06);
    g.add(arm);
  }
  const spindle = cyl(0.004, 0.25, 'steel', 'x', 8);
  spindle.position.copy(roll.position);
  g.add(spindle);

  // ---- the typing unit: frame, platen, paper, print carriage -----------------------------------------------------------
  const unit = new THREE.Group();
  unit.name = 'typing unit';
  for (const s of [-1, 1]) unit.add(box(0.008, 0.13, 0.2, 'tty33-frame', s * 0.19, BASE_TOP + 0.065, -0.14));
  const mainShaft = cyl(0.004, 0.36, 'steel', 'x', 10);
  mainShaft.position.set(0, BASE_TOP + 0.02, -0.2);
  unit.add(mainShaft);
  const motor = cyl(0.03, 0.06, 'tty33-frame', 'x', 20);
  motor.position.set(-0.1, BASE_TOP + 0.034, -0.205);
  motor.name = 'motor';
  unit.add(motor);
  g.add(unit);

  const platen = new THREE.Group();
  platen.name = 'platen';
  const roller = cyl(PLATEN_R, 0.25, 'rubber', 'x', 32);
  platen.add(roller);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const mark = box(0.246, 0.0006, 0.0012, 'iron', 0, Math.sin(a) * PLATEN_R * 1.002, Math.cos(a) * PLATEN_R * 1.002);
    mark.rotation.x = -a;
    platen.add(mark);
  }
  const axle = cyl(0.003, HALF_W * 2 + 0.03, 'steel', 'x', 8);
  platen.add(axle);
  platen.position.copy(PLATEN);
  g.add(platen);
  // the platen knob, out through the left side
  const knob = cyl(0.014, 0.016, 'tty33-knob', 'x', 20);
  knob.position.set(-HALF_W - 0.006, PLATEN.y, PLATEN.z);
  knob.name = 'platen knob';
  g.add(knob);

  // the paper wrapped round the front of the platen, then rising out of the machine
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(PLATEN_R * 1.015, PLATEN_R * 1.015, 0.2159, 32, 1, true, Math.PI * 0.05, Math.PI * 1.0), mat('paper'));
  wrap.rotation.z = Math.PI / 2;
  wrap.position.copy(PLATEN);
  g.add(wrap);
  const paper = new PaperView(stage, tty.carriage);
  paper.object.position.set(0, PLATEN.y + PLATEN_R * 0.55, PLATEN.z + PLATEN_R * 0.84);
  g.add(paper.object);
  owned.push(paper);
  stage.tagPart(paper.object, 'teletype-33', () => ({ 'lines on the roll': tty.carriage.line + 1, 'characters printed': tty.printedCount, 'can it be changed?': 'no: every strike stays' }));

  // the print carriage: rails, a moving head with the typewheel, hammer and ribbon spools
  for (const dy of [0.0, 0.028]) {
    const rail = cyl(0.0035, 0.36, 'steel', 'x', 10);
    rail.position.set(0, PRINT_Y - 0.05 + dy, WHEEL_Z + 0.012);
    g.add(rail);
  }
  const head = new THREE.Group();
  head.name = 'print head';
  const sled = box(0.05, 0.016, 0.03, 'tty33-frame', 0, PRINT_Y - 0.048, WHEEL_Z + 0.008);
  head.add(sled);
  // the typewheel on its shaft: turned and lifted by the racks and the vertical drive
  const wheelTex = typewheelTexture(tty.ascii);
  owned.push({ dispose: () => wheelTex.dispose() });
  const wheelMat = new THREE.MeshStandardMaterial({ map: wheelTex, metalness: 0.55, roughness: 0.28 });
  owned.push({ dispose: () => wheelMat.dispose() });
  const wheel = new THREE.Group();
  wheel.name = 'typewheel';
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, WHEEL_H, 48, 1, true), wheelMat);
  const capTop = new THREE.Mesh(new THREE.CircleGeometry(WHEEL_R, 32), mat('steel'));
  capTop.rotation.x = -Math.PI / 2;
  capTop.position.y = WHEEL_H / 2;
  const wheelShaft = cyl(0.0022, 0.05, 'steel', 'y', 8);
  wheelShaft.position.y = -0.026;
  wheel.add(drum, capTop, wheelShaft);
  wheel.position.set(0, 0, WHEEL_Z);
  head.add(wheel);
  // the print hammer, in front of the wheel, and the ribbon spools either side
  const hammerPivot = new THREE.Group();
  hammerPivot.position.set(0, PRINT_Y - 0.03, WHEEL_Z + WHEEL_R + 0.012);
  const hammerArm = box(0.004, 0.032, 0.004, 'iron-dark', 0, 0.016, 0);
  const hammerHead = box(0.008, 0.008, 0.007, 'rubber', 0, 0.03, -0.004);
  hammerPivot.add(hammerArm, hammerHead);
  hammerPivot.name = 'print hammer';
  head.add(hammerPivot);
  for (const s of [-1, 1]) {
    const spool = cyl(0.016, 0.012, 'tty33-ribbon', 'y', 20);
    spool.position.set(s * 0.034, PRINT_Y - 0.004, WHEEL_Z + 0.004);
    const hub = cyl(0.005, 0.014, 'iron-dark', 'y', 10);
    hub.position.copy(spool.position);
    head.add(spool, hub);
  }
  const ribbon = box(0.07, 0.006, 0.0008, 'tty33-ribbon', 0, PRINT_Y - 0.0015, WHEEL_Z - WHEEL_R - 0.0006);
  ribbon.name = 'ribbon';
  head.add(ribbon);
  g.add(head);

  // ---- Inside: the selector, its cams and blocking levers; the codebars; the distributor ---------------------------------
  const insideOnly: THREE.Object3D[] = [];
  const selector = new THREE.Group();
  selector.name = 'selector';
  for (const dz of [-0.011, 0.011]) {
    const coil = cyl(0.008, 0.026, 'copper-coil', 'y', 16);
    coil.position.set(0, 0.013, dz);
    selector.add(coil);
  }
  const armature = box(0.028, 0.004, 0.034, 'iron', 0, 0.03, 0);
  selector.add(armature);
  const field = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0012, 6, 24), new THREE.MeshBasicMaterial({ color: FLOW.magnet, transparent: true, opacity: 0.8, toneMapped: false }));
  owned.push({ dispose: () => (field.material as THREE.Material).dispose() });
  field.rotation.y = Math.PI / 2;
  field.position.y = 0.016;
  selector.add(field);
  insideOnly.push(field);
  selector.position.set(-0.165, BASE_TOP + 0.004, -0.07);
  g.add(selector);
  // the selector cam sleeve: twelve cams on one sleeve, one turn a character
  const sleeve = new THREE.Group();
  sleeve.name = 'selector cams';
  const sleeveShaft = cyl(0.0035, 0.1, 'steel', 'x', 10);
  sleeve.add(sleeveShaft);
  for (let k = 0; k < 12; k++) {
    const cam = cyl(0.01, 0.004, k >= 2 && k <= 10 ? 'brass' : 'brass-dark', 'x', 3);
    cam.position.x = -0.046 + k * 0.0084;
    cam.rotation.x = (k * Math.PI * 2) / 12;
    sleeve.add(cam);
  }
  sleeve.position.set(-0.09, BASE_TOP + 0.03, -0.075);
  g.add(sleeve);
  // the eight blocking levers above the intelligence cams: up when their pulse was marking
  const levers: THREE.Mesh[] = [];
  const leverOn = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.7, roughness: 0.35, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0 });
  owned.push({ dispose: () => leverOn.dispose() });
  for (let i = 0; i < 8; i++) {
    const lv = box(0.003, 0.02, 0.003, 'iron', -0.09 - 0.046 + (i + 3) * 0.0084, BASE_TOP + 0.05, -0.075);
    levers.push(lv);
    g.add(lv);
  }
  // the codebars: eight and the print-suppression bar, across the unit
  const codebars: THREE.Mesh[] = [];
  const barOn = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0 });
  owned.push({ dispose: () => barOn.dispose() });
  for (let k = 0; k < 9; k++) {
    const b = box(0.3, 0.0025, 0.005, 'brass-dark', 0.03, BASE_TOP + 0.012 + k * 0.0042, -0.1 + k * 0.0012);
    b.name = k < 8 ? `codebar ${k + 1}` : 'print suppression codebar';
    codebars.push(b);
    g.add(b);
  }
  // the distributor: a disc of eleven segments (start, 1–8, stop) and the brush that sweeps it, one turn a character
  const dist = new THREE.Group();
  dist.name = 'distributor';
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 33), mat('bakelite'));
  disc.rotation.x = Math.PI / 2;
  dist.add(disc);
  const segs: THREE.Mesh[] = [];
  const segOn = new THREE.MeshStandardMaterial({ color: 0xd4b04c, metalness: 0.8, roughness: 0.3, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0.9 });
  owned.push({ dispose: () => segOn.dispose() });
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2;
    const s = box(0.011, 0.006, 0.0015, 'copper', Math.sin(a) * 0.022, Math.cos(a) * 0.022, 0.0025);
    s.rotation.z = -a;
    segs.push(s);
    dist.add(s);
  }
  const brush = new THREE.Group();
  const brushArm = box(0.003, 0.026, 0.002, 'steel', 0, 0.013, 0.0045);
  brush.add(brushArm);
  dist.add(brush);
  dist.position.set(0.175, BASE_TOP + 0.05, -0.07);
  g.add(dist);
  // the keyboard's eight contact wires (with the code the keyboard codebars hold)
  const contacts: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const w = box(0.0012, 0.0012, 0.03, 'steel', 0.06 + i * 0.008, BASE_TOP + 0.002, 0.07);
    contacts.push(w);
    g.add(w);
  }

  // ---- the ASR tape unit: punch above, reader below ---------------------------------------------------------------------
  let punchStrip: TapeStrip | null = null;
  let readerStrip: TapeStrip | null = null;
  const punchPins: THREE.Mesh[] = [];
  const readerPins: THREE.Mesh[] = [];
  const pinOn = new THREE.MeshStandardMaterial({ color: 0xd4d6d8, metalness: 0.8, roughness: 0.3, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0.9 });
  owned.push({ dispose: () => pinOn.dispose() });
  let lever: THREE.Object3D | null = null;
  const buttons: Record<string, THREE.Mesh> = {};
  const tapeUnit = new THREE.Group();
  tapeUnit.name = 'tape unit';
  const tw = TAPE_X1 - TAPE_X0;
  const tx = (TAPE_X0 + TAPE_X1) / 2;
  const READER_TOP = 0.096;
  const PUNCH_TOP = 0.214;
  const readerZ = 0.09;
  const punchZ = -0.115;
  const dieX = TAPE_X1 - 0.018;
  const readX = tx;
  if (asr && tty.punch && tty.reader) {
    const housing = new THREE.Group();
    housing.userData.casing = true;
    housing.add(box(tw, READER_TOP, 0.22, 'tty33-base', tx, READER_TOP / 2, 0.09));
    housing.add(box(tw, PUNCH_TOP, 0.24, 'tty33-cover', tx, PUNCH_TOP / 2, -0.12));
    tapeUnit.add(housing);
    // the reader's tape and its sensing pins, under a clear lid
    const pitch = 0.00254;
    readerStrip = new TapeStrip(tty.reader.tape ?? tty.punch.tape, { rows: 46, name: 'tape in the reader', highlight: () => (tty.reader!.running || tty.reader!.current !== null ? tty.reader!.position : null) });
    readerStrip.object.position.set(readX, READER_TOP + 0.0012, readerZ);
    tapeUnit.add(readerStrip.object);
    owned.push(readerStrip);
    for (let k = 0; k < 8; k++) {
      const pin = cyl(0.0008, 0.008, 'nickel', 'y', 8);
      pin.position.set(readX, READER_TOP - 0.003, readerZ + (k + (k >= 3 ? 1 : 0) - 4) * pitch);
      readerPins.push(pin);
      tapeUnit.add(pin);
    }
    const tapeLid = box(0.036, 0.006, 0.04, 'tty33-window', readX, READER_TOP + 0.006, readerZ);
    tapeLid.castShadow = false;
    tapeLid.name = 'tape lid';
    tapeUnit.add(tapeLid);
    const sprocket = cyl(0.006, 0.004, 'brass', 'z', 16);
    sprocket.position.set(readX + 0.012, READER_TOP + 0.001, readerZ - 0.002);
    tapeUnit.add(sprocket);
    sprocket.name = 'reader sprocket';
    // the reader's control lever, on its front face
    const slot = box(0.006, 0.07, 0.002, 'iron-dark', TAPE_X0 + 0.03, 0.05, 0.2 + 0.001);
    tapeUnit.add(slot);
    lever = box(0.016, 0.008, 0.012, 'bakelite', TAPE_X0 + 0.03, 0.05, 0.207);
    lever.name = 'reader lever';
    tapeUnit.add(lever);
    // the punch: its die at the front of the punch block's top; the punched tape lies out to the left
    punchStrip = new TapeStrip(tty.punch.tape, { rows: 44, name: 'punched tape' });
    punchStrip.object.position.set(dieX - punchStrip.length / 2, PUNCH_TOP + 0.0012, punchZ);
    tapeUnit.add(punchStrip.object);
    owned.push(punchStrip);
    const die = box(0.012, 0.008, 0.032, 'steel', dieX + 0.004, PUNCH_TOP + 0.004, punchZ);
    die.name = 'punch die';
    tapeUnit.add(die);
    for (let k = 0; k < 9; k++) {
      // eight code pins and the feed pin (always punched), between channels 3 and 4
      const pin = cyl(0.0009, 0.01, 'nickel', 'y', 8);
      pin.position.set(dieX + 0.004, PUNCH_TOP + 0.012, punchZ + (k - 4) * pitch);
      punchPins.push(pin);
      tapeUnit.add(pin);
    }
    // the tape supply, a small roll at the back of the punch block
    const supply = cyl(0.032, 0.026, 'paper-tape', 'y', 28);
    supply.position.set(tx, PUNCH_TOP + 0.013, -0.205);
    tapeUnit.add(supply);
    // ON, OFF, REL., B.SP. on the punch block's front, as on the machine
    const btnMat = mat('tty33-window');
    const place: [string, number, number][] = [
      ['REL.', -1, 1],
      ['OFF', 1, 1],
      ['B.SP.', -1, -1],
      ['ON', 1, -1],
    ];
    for (const [name, sx, sy] of place) {
      const b = cyl(0.0065, 0.012, btnMat, 'z', 18);
      b.position.set(tx + sx * 0.026, 0.165 + sy * 0.019, 0.0 + 0.006);
      b.name = `punch ${name}`;
      const stemMat = new THREE.MeshStandardMaterial({ color: name === 'ON' || name === 'OFF' ? 0x8a8f94 : 0x6a6e72, metalness: 0.6, roughness: 0.4 });
      owned.push({ dispose: () => stemMat.dispose() });
      const inner = cyl(0.004, 0.012, stemMat, 'z', 14);
      inner.position.copy(b.position);
      tapeUnit.add(inner, b);
      buttons[name] = b;
      if (interactive)
        stage.interact(b, {
          cursor: 'pointer',
          onDown: () => {
            b.position.z = 0.003;
            inner.position.z = 0.003;
            if (name === 'ON') tty.setPunch(true);
            else if (name === 'OFF') tty.setPunch(false);
            else if (name === 'B.SP.') tty.punchBackspace();
            else (o.onRelease ?? (() => tty.tearOffTape()))();
          },
          onUp: () => {
            b.position.z = 0.006;
            inner.position.z = 0.006;
          },
        });
      const legend = legendMaterial(name, { bg: '#ddd4b8', ink: '#2a2620', size: 44, w: 160, h: 64 });
      owned.push({ dispose: () => (legend.map?.dispose(), legend.dispose()) });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.008), legend);
      plate.position.set(b.position.x, b.position.y - 0.0115, 0.0005);
      tapeUnit.add(plate);
    }
    if (interactive) {
      // a click moves the lever to START, or from START back to STOP (FREE and AUTO are in the Code lens)
      stage.interact(lever, { cursor: 'pointer', onClick: () => tty.setReaderLever(tty.readerLever === 'start' ? 'stop' : 'start') });
      stage.interact(tapeLid, { cursor: 'pointer', onClick: () => o.onReaderClick?.() });
    }
    tapeUnit.position.set(0, 0, 0);
    g.add(tapeUnit);
    stage.tagPart(punchStrip.object, 'paper-tape', () => ({ rows: tty.tape?.length ?? 0, 'last row': tty.tape?.length ? tty.tape.rowText(tty.tape.length - 1) : '—' }));
    stage.tagPart(die, 'tape-punch', () => ({
      punch: tty.punchOn ? 'ON' : 'OFF',
      'rows punched': tty.punch!.count,
      'last row': tty.tape?.length ? `${tty.tape.rowText(tty.tape.length - 1)}  ${model33Name(tty.tape.row(tty.tape.length - 1), tty.ascii)}` : '—',
      'what it punches': 'everything the typing unit receives',
    }));
    stage.tagPart(tapeLid, 'tape-reader', () => ({
      lever: tty.readerLever.toUpperCase(),
      reading: tty.readerRunning ? 'yes, 10 rows a second' : 'no',
      'under the pins': tty.reader!.tape ? tty.reader!.tape.rowText(tty.reader!.position) : 'no tape',
      'rows left': tty.reader!.remaining,
    }));
  }

  // ---- the line switch: LINE · OFF · LOCAL --------------------------------------------------------------------------
  const switchG = new THREE.Group();
  switchG.name = 'line switch';
  const plate = cyl(0.02, 0.003, 'tty33-deck', 'y', 28);
  const knobS = cyl(0.011, 0.012, 'bakelite', 'y', 20);
  knobS.position.y = 0.007;
  const pointer = box(0.003, 0.004, 0.012, 'tty33-knob', 0, 0.0145, 0.004);
  const dial = new THREE.Group();
  dial.add(knobS, pointer);
  switchG.add(plate, dial);
  switchG.position.set(HALF_W - 0.04, BASE_TOP + 0.004, 0.16);
  g.add(switchG);
  const modeAngle: Record<Model33Mode, number> = { line: 0.7, off: 0, local: -0.7 };
  if (interactive) {
    stage.interact(switchG, {
      cursor: 'pointer',
      onClick: () => {
        const order: Model33Mode[] = ['line', 'off', 'local'];
        tty.setMode(order[(order.indexOf(tty.mode) + 1) % 3]);
      },
    });
  }
  const switchLabel = labels ? stage.label(switchG, '', { offset: [0, 0.035, 0], className: 'small' }) : null;
  const leverLabel = labels && lever ? stage.label(lever, '', { offset: [0, 0.022, 0.004], className: 'small' }) : null;

  // ---- part cards (Inside) -----------------------------------------------------------------------------------------------
  stage.tagPart(g, 'teletype-33', () => tty.state());
  stage.tagPart(head, 'carriage', () => ({ ...tty.carriage.state(), 'what moves': 'the print head (the paper stays)' }));
  stage.tagPart(wheel, 'typewheel-33', () => {
    const c = tty.cycles[tty.cycles.length - 1];
    return {
      'last code': c ? `${model33Name(c.code, tty.ascii)} (${c.code.toString(2).padStart(7, '0')})` : '—',
      field: c ? (c.slot.field === 'cw' ? 'clockwise (b4 spacing)' : 'counterclockwise (b4 marking)') : '—',
      row: c ? `${c.slot.row} (from b1 b2 b3)` : '—',
      'in the row': c ? `${c.slot.tier}${['st', 'nd', 'rd', 'th'][c.slot.tier - 1]} (from b5 and b7)` : '—',
      printed: c ? (c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'none' ? 'nothing' : c.action.kind.toUpperCase()) : '—',
    };
  }, {
    name: 'Typewheel',
    rule: 'A cylinder with the 64 characters embossed in 16 rows of 4. For each character the no. 4 codebar picks which way it turns, codebars 1–3 how many rows, codebars 5 and 7 how high it is lifted; then the hammer drives it against the ribbon and paper. Bit 6 plays no part: with bits 6 and 7 alike the code is a function, and the hammer is held back.',
  });
  // start and stop units: the selector magnet follows the line in (the start unit trips the cams, each code unit is
  // sampled in turn, the stop units let them latch); the distributor sends the same frame out
  const framing = {
    speed: `${MODEL33_LINE.baud} baud: ${(u / 1000).toFixed(2)} ms a unit`,
    'a character': `11 units in ${Math.round((11 * u) / 1000)} ms: 1 start, 7 code units, the even-parity unit, 2 stop units`,
  };
  /** Which unit of a character is on the line now, for a frame whose start unit began at `start`. */
  const unitNow = (start: number | null): string => {
    const k = start === null ? -1 : Math.floor((sim.now - start) / u);
    if (k < 0 || k > 10) return 'none: between characters the line rests at mark';
    return k === 0 ? 'the start unit (space)' : k <= 7 ? `code unit ${k} (b${k})` : k === 8 ? 'the eighth unit (even parity)' : `stop unit ${k - 8} of 2 (mark)`;
  };
  stage.tagPart(selector, 'start-stop', () => ({
    'unit on the line now': unitNow(tty.selectorStart),
    line: tty.selectorInput.value ? 'mark' : 'space',
    armature: tty.selectorInput.value ? 'attracted (mark)' : 'released (space)',
    'blocking levers': tty.blocking.map((b) => (b ? '1' : '0')).join(' '),
    ...framing,
  }));
  stage.tagPart(sleeve, 'start-stop', () => ({ cams: selectorTurn() === null ? 'at rest, latched' : 'turning: one turn a character', 'unit on the line now': unitNow(tty.selectorStart), ...framing }));
  for (const b of codebars)
    stage.tagPart(b, 'codebars-33', () => ({ codebars: tty.codebarCode === null ? '—' : tty.codebarCode.toString(2).padStart(8, '0').split('').reverse().join(' ') }), {
      name: 'Codebars',
      rule: 'Long bars across the typing unit, one for each of the eight units and one for print suppression. Near the end of each character the codebar clutch moves them to sense the blocking levers: a marking unit lets its bar move up and to the left. Their notches select the function levers; their slides set the typewheel; their extensions set the punch pins.',
    });
  stage.tagPart(dist, 'distributor-33', () => ({ sending: tty.distributorByte === null ? 'at rest' : `${model33Name(tty.distributorByte, tty.ascii)}: ${tty.distributorByte.toString(2).padStart(8, '0')}`, 'unit going out now': unitNow(tty.distributorStart), ...framing }), {
    name: 'Distributor',
    rule: 'The keyboard contacts, the tape reader contacts and the answer-back drum are wired in parallel to the segments of one disc. When a key trips its clutch, a brush sweeps the disc once: start, the eight units, the stop: the character goes out in series, eleven units in 100 ms. The keys lock until it has gone round.',
  });

  // ---- labels ---------------------------------------------------------------------------------------------------------
  if (labels) {
    stage.label(selector, 'Selector magnet', { offset: [0, 0.05, 0], inside: true });
    stage.label(sleeve, 'Selector cams', { offset: [0, 0.03, 0], inside: true });
    stage.label(codebars[8], 'Codebars', { offset: [0.16, 0.012, 0], inside: true });
    stage.label(dist, 'Distributor', { offset: [0, 0.045, 0], inside: true });
    stage.label(wheel, 'Typewheel', { offset: [0, 0.03, 0], inside: true });
    stage.label(contacts[0], 'Keyboard contacts', { offset: [0.03, 0.012, 0], inside: true });
    if (asr) {
      stage.label(tapeUnit, 'Tape punch', { offset: [tx, PUNCH_TOP + 0.04, -0.16] });
      stage.label(tapeUnit, 'Tape reader', { offset: [tx, READER_TOP + 0.03, 0.15] });
    }
  }

  // ---- sounds ----------------------------------------------------------------------------------------------------------
  if (audio && volume > 0) {
    offs.push(
      tty.acted.on((c) => {
        const k = c.action.kind;
        if (k === 'print') audio.play('typebar', { volume: 0.5 * volume });
        else if (k === 'space') audio.play('clack', { volume: 0.25 * volume });
        else if (k === 'cr') audio.play('carriage', { volume: 0.5 * volume });
        else if (k === 'lf') audio.play('ratchet', { volume: 0.3 * volume });
      }),
    );
    offs.push(tty.bell.on(() => audio.play('bell', { volume: 0.7 * volume })));
    offs.push(tty.keyboard.pressed.on((e) => e.key.kind !== 'shift' && audio.play('key-down', { volume: 0.25 * volume })));
    offs.push(tty.keyboard.refused.on(() => audio.play('thunk', { volume: 0.2 * volume })));
    if (tty.punch) offs.push(tty.punch.punched.on(() => audio.play('punch', { volume: 0.3 * volume })));
  }

  // ---- posing ----------------------------------------------------------------------------------------------------------
  const sim = tty.sim;
  const selectorTurn = (): number | null => {
    const s = tty.selectorStart;
    if (s === null) return null;
    const f = (sim.now - s) / (10 * u);
    return f >= 0 && f < 1 ? f : null;
  };
  let inside = false;
  const setInside = (on: boolean) => {
    inside = on;
    kb.setInside(on);
    for (const obj of insideOnly) obj.visible = on;
  };
  setInside(false);

  const leverY: Record<ReaderLever, number> = { start: 0.076, auto: 0.062, stop: 0.048, free: 0.026 };
  const update = () => {
    const now = sim.now;
    kb.update();
    // the head along the line, the platen's turn, the paper
    head.position.x = paper.columnX(tty.carriage.position());
    platen.rotation.x = -(tty.carriage.feed.at() * (tty.carriage.spec.lineMm / 1000)) / PLATEN_R;
    paper.update();
    // the typewheel: turned (counterclockwise positive) and lifted so the selected character stands at the print line
    wheel.rotation.y = tty.wheelTurn.at() * (Math.PI / 8);
    wheel.position.y = PRINT_Y - WHEEL_H / 2 + (tty.wheelLift.at() - 0.5) * TIER;
    hammerPivot.rotation.x = -tty.hammer.at() * 0.32;
    // the selector armature, the field, the cam sleeve, the blocking levers
    armature.position.y = 0.03 - tty.armature.at() * 0.004;
    field.visible = inside && tty.selectorInput.value && tty.motorOn;
    const turn = selectorTurn();
    sleeve.rotation.x = turn === null ? 0 : -turn * Math.PI * 2;
    levers.forEach((lv, i) => {
      const on = tty.blocking[i] && (turn !== null || (tty.codebarSlide.at() > 0.05));
      lv.position.y = BASE_TOP + 0.05 + (on ? 0.006 : 0);
      lv.material = inside && on ? leverOn : mat('iron');
    });
    leverOn.emissiveIntensity = inside ? 0.8 : 0;
    // the codebars: the marking ones slide up and to the left while they sense
    const slide = tty.codebarSlide.at();
    const code = tty.codebarCode ?? 0;
    codebars.forEach((b, k) => {
      const marking = k < 8 ? ((code >> k) & 1) === 1 : (code & 0x60) !== 0 && (code & 0x60) !== 0x60;
      b.position.x = 0.03 - (marking ? slide * 0.004 : 0);
      b.position.y = BASE_TOP + 0.012 + k * 0.0042 + (marking ? slide * 0.0012 : 0);
      b.material = inside && marking && slide > 0.1 ? barOn : mat('brass-dark');
    });
    barOn.emissiveIntensity = inside ? 0.7 : 0;
    // the distributor's brush: one turn per character while it sends
    const ds = tty.distributorStart;
    const df = ds === null ? null : (now - ds) / (11 * u);
    brush.rotation.z = df === null || df >= 1 ? 0 : -df * Math.PI * 2;
    const byte = tty.distributorByte;
    segs.forEach((s, k) => {
      let on = false;
      if (byte !== null && inside) on = k === 0 ? false : k <= 8 ? ((byte >> (k - 1)) & 1) === 1 : true;
      s.material = on ? segOn : mat('copper');
    });
    const kc = tty.keyboardCode;
    contacts.forEach((w, i) => {
      w.material = inside && kc !== null && ((kc >> i) & 1) === 1 ? segOn : mat('steel');
    });
    // the tape unit
    if (asr && tty.punch && tty.reader && punchStrip && readerStrip && lever) {
      const p = tty.punch;
      if (punchStrip.tape !== p.tape) punchStrip.setTape(p.tape);
      const fed = p.feed.at();
      const whole = Math.floor(fed);
      punchStrip.show(whole - 44, fed - whole);
      const pp = p.pins.at();
      const pc = p.current ?? 0;
      punchPins.forEach((pin, k) => {
        const on = k === 8 ? pp > 0.05 : ((pc >> k) & 1) === 1;
        pin.position.y = PUNCH_TOP + 0.012 - (on ? pp * 0.009 : 0);
        pin.material = inside && on && pp > 0.1 ? pinOn : mat('nickel');
      });
      const r = tty.reader;
      const rt = r.tape;
      if (rt) {
        readerStrip.object.visible = true;
        if (readerStrip.tape !== rt) readerStrip.setTape(rt);
        const travel = r.travel.at();
        const w2 = Math.floor(travel);
        readerStrip.show(w2 - 23, travel - w2);
      } else readerStrip.object.visible = false;
      const rp = r.pins.at();
      const rc = r.current ?? 0;
      readerPins.forEach((pin, k) => {
        const through = ((rc >> k) & 1) === 1;
        pin.position.y = READER_TOP - 0.003 + rp * (through ? 0.006 : 0.002);
        pin.material = inside && through && rp > 0.5 ? pinOn : mat('nickel');
      });
      lever.position.y = leverY[tty.readerLever];
      leverLabel?.set(tty.readerLever.toUpperCase());
    }
    // the line switch
    dial.rotation.y = modeAngle[tty.mode];
    switchLabel?.set(tty.mode === 'line' ? 'LINE' : tty.mode === 'off' ? 'OFF' : 'LOCAL');
  };
  update();

  const spots = {
    keyboard: new THREE.Vector3(0.03, BASE_TOP + 0.02, 0.13),
    paper: new THREE.Vector3(0, PLATEN.y + 0.08, PLATEN.z - 0.02),
    typewheel: new THREE.Vector3(0, PRINT_Y, WHEEL_Z),
    tape: new THREE.Vector3(tx, READER_TOP, 0.0),
    selector: new THREE.Vector3(-0.12, BASE_TOP + 0.04, -0.07),
  };
  return {
    object: g,
    keyboard: kb,
    paper,
    spots,
    update,
    setInside,
    dispose() {
      for (const off of offs) off();
      for (const d of owned) d.dispose();
    },
  };
}

export interface Model33Keys {
  /** Call once per frame (keeps keystrokes' real spacing on the sim clock). */
  frame(): void;
  dispose(): void;
}

/**
 * The computer's keyboard types on a Model 33, through a person at its keys
 * (a Typist): letters go as capitals, shifted signs with SHIFT held, Enter as
 * RETURN then LINE FEED, ↓ as LINE FEED alone, Escape as ALT MODE, Backspace
 * and Delete as RUB OUT, Ctrl with a letter as CTRL and that key (its control
 * code: ^D EOT, ^S X-OFF, ^Q X-ON, ^C, ^U; `ctrl: false` leaves Ctrl keys to
 * the browser). Strokes typed faster than the machine takes them wait their
 * turn, ten characters a second, in the order typed. Returns a handle to drop it.
 * `newline: 'cr'` makes Enter RETURN alone (a half-duplex console whose system
 * feeds the line itself); 'crlf' RETURN then LINE FEED; left out, Enter types a
 * new line the typist's way (RETURN then LINE FEED unless its `newline` says).
 */
export function bindModel33Keys(stage: Stage, sim: Sim, tty: Model33, typist: Typist, opts: { enabled?: () => boolean; ctrl?: boolean; newline?: NewlineKeys } = {}): Model33Keys {
  const input = new InputClock(sim);
  const offs: (() => void)[] = [];
  const chars = new Set<string>();
  for (const k of tty.keyboard.defs) {
    for (const c of [k.char, k.alt]) {
      if (!c || c.length !== 1 || c < ' ') continue;
      chars.add(c);
      chars.add(c.toLowerCase());
    }
  }
  // the stage takes '*' as "every key": the asterisk (SHIFT and the : key) can't be bound by name, only typed on the machine's keys
  chars.delete('*');
  const go = (what: string | Stroke[], e: KeyboardEvent) => {
    if (e.repeat) return;
    if (opts.enabled && !opts.enabled()) return;
    const at = input.now(e.timeStamp || performance.now());
    const act = () => (typeof what === 'string' ? typist.type(what) : typist.strokes(what));
    if (at > sim.now) sim.at(at, act, 'a key from your keyboard');
    else act();
  };
  for (const c of chars) offs.push(stage.keys.on(c, { down: (e) => go(e.key.length === 1 ? e.key : c, e) }));
  const NL = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const RUBOUT = String.fromCharCode(0x7f);
  const enter: string | Stroke[] = opts.newline === 'cr' ? [{ key: 'cr', ch: CR }] : opts.newline === 'crlf' ? [{ key: 'cr', ch: CR }, { key: 'lf', ch: NL }] : NL;
  offs.push(stage.keys.on('Enter', { down: (e) => go(enter, e) }));
  offs.push(stage.keys.on('ArrowDown', { down: (e) => go([{ key: 'lf', ch: NL }], e) }));
  offs.push(stage.keys.on('Escape', { down: (e) => go([{ key: 'esc', ch: String.fromCharCode(0x1b) }], e) }));
  offs.push(stage.keys.on('Backspace', { down: (e) => go(RUBOUT, e) }));
  offs.push(stage.keys.on('Delete', { down: (e) => go(RUBOUT, e) }));
  // Ctrl with a letter: the Model 33's CTRL held with that key sends the letter's code & 0x1f
  if (opts.ctrl !== false) offs.push(bindCtrlKeys(stage, (code, e) => go(String.fromCharCode(code), e)));
  return {
    frame: () => input.frame(),
    dispose() {
      for (const off of offs) off();
    },
  };
}
