/**
 * The front panel's look: a panel face with its silkscreen (a canvas), rows
 * of lamps behind round lenses (incandescent bulbs) or LEDs, rows of toggle
 * switches (DEC's flat paddle handles in two colours by octal digit, or the
 * Altair's chrome bat handles), and spring-return keys. Click a switch to
 * throw it; press and hold a key (a two-way key goes the way you push it:
 * above its pivot up, below it down). Levers snap over with a little
 * overshoot and a click; keys spring back when let go.
 *
 * Inside, the face goes see-through: behind each switch its contact (lit
 * when closed), behind each lamp its filament.
 *
 *   const v = buildFrontPanelView(stage, {
 *     width: 0.6, height: 0.3, style: 'dec',
 *     lamps: [{ row: pcLamps, x: 0.1, y: 0.05, pitch: 0.025, group: 3, title: 'PROGRAM COUNTER' }],
 *     switches: [{ bank: sr, x: 0.1, y: 0.25, pitch: 0.025, group: 3 }],
 *     keys: [{ key: start, x: 0.45, y: 0.25, label: 'START' }],
 *   }, { audio });
 *   parent.add(v.object);   // the face is the group's z = 0 plane, facing +z; every frame: v.update(dt)
 *
 * Positions are metres from the panel's top-left corner (x right, y down).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { AudioEngine } from '../../contracts/view';
import { defineMaterial, FLOW, mat } from '../materials';
import type { KeyDirection, LampRow, MomentaryKey, SwitchBank } from './model';

defineMaterial('panel-plate', { color: 0x1d1e21, metalness: 0.4, roughness: 0.45 });
defineMaterial('panel-bezel', { color: 0x2a2b2e, metalness: 0.5, roughness: 0.4 });
defineMaterial('bat-chrome', { color: 0xe2e4e6, metalness: 0.95, roughness: 0.18 });

export type PanelStyle = 'dec' | 'altair';

export interface PanelLampsDef {
  row: LampRow;
  /** The first (leftmost) lamp's centre, metres from the panel's top-left, and the pitch between lamps. */
  x: number;
  y: number;
  pitch: number;
  /** An extra gap after every `group` lamps (3 for octal). */
  group?: number;
  groupGap?: number;
  /** Lit colour (default warm white for bulbs, red for LEDs). */
  color?: number;
  /** Legends under the lamps, and a title (painted above the row unless `titleAt` says left). */
  labels?: string[];
  title?: string;
  titleAt?: 'above' | 'left';
  name?: string;
  /** For the Inside card. */
  state?: () => Record<string, unknown>;
}

export interface PanelSwitchesDef {
  bank: SwitchBank;
  x: number;
  y: number;
  pitch: number;
  group?: number;
  groupGap?: number;
  /** Handle colours, alternating by group (DEC); ignored for bat handles. */
  colors?: [number, number];
  labels?: string[];
  title?: string;
  name?: string;
  state?: () => Record<string, unknown>;
}

export interface PanelKeyDef {
  key: MomentaryKey;
  x: number;
  y: number;
  color?: number;
  /** Painted under it (and above it for a two-way key's up legend). */
  label?: string;
  labelDown?: string;
  /** Paint a one-way key's label above it instead (DEC's PDP-8). */
  labelAbove?: boolean;
  name?: string;
}

export interface PanelLegend {
  text: string;
  x: number;
  y: number;
  /** Cap height in metres (default 4 mm). */
  size?: number;
  color?: string;
  align?: CanvasTextAlign;
  bold?: boolean;
  font?: string;
}

export interface PanelDef {
  width: number;
  height: number;
  /** The plate's thickness (default 1 cm). */
  depth?: number;
  style: PanelStyle;
  /** The face's background, then painted areas (metres from the top-left). */
  background?: string;
  regions?: { x: number; y: number; w: number; h: number; color: string; radius?: number }[];
  legends?: PanelLegend[];
  rules?: { x0: number; y0: number; x1: number; y1: number; color?: string; width?: number }[];
  lamps?: PanelLampsDef[];
  switches?: PanelSwitchesDef[];
  keys?: PanelKeyDef[];
  name?: string;
}

export interface FrontPanelViewOptions {
  audio?: AudioEngine | null;
  /** Let the pointer work the switches and keys (default true). */
  interactive?: boolean;
  /** Canvas resolution of the face (default 2600 px a metre). */
  pxPerMetre?: number;
  /** Called after a switch is thrown or a key worked from the pointer. */
  onUse?: (what: { kind: 'switch'; bank: number; i: number } | { kind: 'key'; id: string; dir: KeyDirection }) => void;
}

export interface FrontPanelView {
  readonly object: THREE.Group;
  /** Every frame: lamps follow their bits, levers move. dt in wall seconds. */
  update(dt: number, lampSamples?: (row: LampRow) => readonly number[] | undefined): void;
  setInside(on: boolean): void;
  /** A switch's handle (for camera views and a person's hand). */
  switchHandle(bank: number, i: number): THREE.Object3D | null;
  keyHandle(id: string): THREE.Object3D | null;
  lamp(row: number, i: number): THREE.Object3D | null;
  dispose(): void;
}

interface Lever {
  pivot: THREE.Group;
  angle: number;
  vel: number;
  target: () => number;
}

const UP = -0.36;
const DOWN = 0.36;

function lampPos(d: { x: number; y: number; pitch: number; group?: number; groupGap?: number }, i: number): number {
  return d.x + i * d.pitch + (d.group ? Math.floor(i / d.group) * (d.groupGap ?? d.pitch * 0.35) : 0);
}

/** Build a panel. The group's origin is the centre of the face; the face is its z = 0 plane, facing +z. */
export function buildFrontPanelView(stage: Stage, def: PanelDef, opts: FrontPanelViewOptions = {}): FrontPanelView {
  const audio = opts.audio ?? null;
  const interactive = opts.interactive !== false;
  const W = def.width;
  const H = def.height;
  const D = def.depth ?? 0.01;
  const dec = def.style === 'dec';
  const g = new THREE.Group();
  g.name = def.name ?? 'front panel';
  const owned: THREE.Material[] = [];
  const offs: (() => void)[] = [];
  const X = (x: number) => x - W / 2;
  const Y = (y: number) => H / 2 - y;

  // ---- the plate and its face (the silkscreen) -----------------------------------------------------------
  const plate = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat('panel-plate'));
  plate.position.z = -D / 2 - 0.0004;
  plate.castShadow = true;
  plate.receiveShadow = true;
  plate.userData.casing = true;
  g.add(plate);
  const face = stage.surface({ width: W, height: H, pxPerMetre: opts.pxPerMetre ?? 2600, name: `${g.name} face` });
  face.mesh.userData.casing = true;
  const fm = face.mesh.material as THREE.MeshStandardMaterial;
  if ('roughness' in fm) fm.roughness = dec ? 0.28 : 0.5;
  g.add(face.mesh);
  paintFace(face.ctx, face.canvas, def);
  face.update();

  // ---- lamps ---------------------------------------------------------------------------------------------------
  const lampMeshes: THREE.Mesh[][] = [];
  const lampMats: THREE.MeshStandardMaterial[][] = [];
  const filaments: THREE.Mesh[] = [];
  const lensGeo = dec ? new THREE.CylinderGeometry(0.0034, 0.0038, 0.003, 16) : new THREE.CylinderGeometry(0.0024, 0.0024, 0.004, 12);
  const domeGeo = dec ? new THREE.SphereGeometry(0.0034, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(0.0024, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const filGeo = new THREE.SphereGeometry(0.0012, 8, 6);
  (def.lamps ?? []).forEach((ld, r) => {
    const rowG = new THREE.Group();
    rowG.name = ld.name ?? `lamps ${r}`;
    g.add(rowG);
    const meshes: THREE.Mesh[] = [];
    const mats: THREE.MeshStandardMaterial[] = [];
    const lit = ld.color ?? (dec ? 0xffd9a0 : 0xff2a1a);
    for (let i = 0; i < ld.row.count; i++) {
      const m = new THREE.MeshStandardMaterial({ color: dec ? 0x4a4036 : 0x3a0d0a, emissive: new THREE.Color(lit), emissiveIntensity: 0, roughness: 0.25, metalness: 0 });
      owned.push(m);
      const lens = new THREE.Group();
      const body = new THREE.Mesh(lensGeo, m);
      body.rotation.x = Math.PI / 2;
      body.position.z = 0.0015;
      const dome = new THREE.Mesh(domeGeo, m);
      dome.rotation.x = Math.PI / 2;
      dome.position.z = 0.003;
      lens.add(body, dome);
      lens.position.set(X(lampPos(ld, i)), Y(ld.y), 0);
      rowG.add(lens);
      meshes.push(body);
      mats.push(m);
      // Inside: the filament behind the panel
      const fm2 = new THREE.MeshStandardMaterial({ color: 0x2a2018, emissive: new THREE.Color(lit), emissiveIntensity: 0, roughness: 0.5 });
      owned.push(fm2);
      const fil = new THREE.Mesh(filGeo, fm2);
      fil.position.set(X(lampPos(ld, i)), Y(ld.y), -D - 0.004);
      fil.visible = false;
      rowG.add(fil);
      filaments.push(fil);
      fil.userData.mat = fm2;
      fil.userData.row = r;
      fil.userData.i = i;
    }
    lampMeshes.push(meshes);
    lampMats.push(mats);
    stage.tagPart(rowG, 'front-panel', ld.state ?? (() => ({ lamps: ld.title ?? rowG.name, lit: litBits(ld.row) })));
  });

  // ---- switches --------------------------------------------------------------------------------------------------
  const levers: Lever[] = [];
  const switchHandles: THREE.Object3D[][] = [];
  const contacts: { mesh: THREE.Mesh; on: () => boolean }[] = [];
  const contactOn = new THREE.MeshStandardMaterial({ color: FLOW.mark, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0.9, roughness: 0.4 });
  const contactOff = new THREE.MeshStandardMaterial({ color: 0x50555c, roughness: 0.6 });
  owned.push(contactOn, contactOff);
  const handleMats = new Map<number, THREE.MeshStandardMaterial>();
  const handleMat = (c: number) => {
    let m = handleMats.get(c);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.05 });
      handleMats.set(c, m);
      owned.push(m);
    }
    return m;
  };
  const makeHandle = (color: number): { pivot: THREE.Group; grip: THREE.Object3D } => {
    const pivot = new THREE.Group();
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(dec ? 0.0105 : 0.009, dec ? 0.016 : 0.009, 0.002), mat('panel-bezel'));
    bezel.position.z = 0.001;
    const arm = new THREE.Group();
    let grip: THREE.Object3D;
    if (dec) {
      // a flat paddle standing out of the panel
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.0082, 0.0032, 0.021), handleMat(color));
      paddle.position.z = 0.0125;
      paddle.castShadow = true;
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.0082, 0.0042, 0.003), handleMat(color));
      tip.position.z = 0.0225;
      arm.add(paddle, tip);
      grip = paddle;
    } else {
      // a chrome bat handle on a nut
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 6), mat('bat-chrome'));
      nut.rotation.x = Math.PI / 2;
      nut.position.z = 0.0025;
      const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.0017, 0.0011, 0.019, 10), mat('bat-chrome'));
      bat.rotation.x = Math.PI / 2;
      bat.position.z = 0.0135;
      bat.castShadow = true;
      const end = new THREE.Mesh(new THREE.SphereGeometry(0.0019, 10, 8), mat('bat-chrome'));
      end.position.z = 0.023;
      arm.add(bat, end);
      pivot.add(nut);
      grip = bat;
    }
    pivot.add(bezel, arm);
    pivot.userData.arm = arm;
    return { pivot, grip };
  };
  const addLever = (pivot: THREE.Group, target: () => number) => {
    const arm = pivot.userData.arm as THREE.Group;
    const lv: Lever = { pivot: arm as unknown as THREE.Group, angle: target(), vel: 0, target };
    arm.rotation.x = lv.angle;
    levers.push(lv);
  };

  (def.switches ?? []).forEach((sd, b) => {
    const rowG = new THREE.Group();
    rowG.name = sd.name ?? `switches ${b}`;
    g.add(rowG);
    const handles: THREE.Object3D[] = [];
    for (let i = 0; i < sd.bank.count; i++) {
      const groupIndex = sd.group ? Math.floor(i / sd.group) : 0;
      const color = (sd.colors ?? [0xe9dcc0, 0x6b3f26])[groupIndex % 2];
      const { pivot } = makeHandle(color);
      pivot.name = `${rowG.name} ${i}`;
      pivot.position.set(X(lampPos(sd, i)), Y(sd.y), 0);
      rowG.add(pivot);
      handles.push(pivot);
      addLever(pivot, () => (sd.bank.isUp(i) ? UP : DOWN));
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.004), contactOff);
      c.position.set(X(lampPos(sd, i)), Y(sd.y), -D - 0.004);
      c.visible = false;
      rowG.add(c);
      contacts.push({ mesh: c, on: () => sd.bank.isUp(i) });
      if (interactive)
        offs.push(
          stage.interact(pivot, {
            cursor: 'pointer',
            onClick: () => {
              sd.bank.set(i, !sd.bank.isUp(i));
              audio?.play('click', { volume: 0.35, pitch: 1.6 });
              opts.onUse?.({ kind: 'switch', bank: b, i });
            },
          }),
        );
    }
    switchHandles.push(handles);
    stage.tagPart(rowG, 'front-panel', sd.state ?? (() => ({ switches: sd.title ?? rowG.name, up: upBits(sd.bank) })));
  });

  // ---- keys ------------------------------------------------------------------------------------------------------
  const keyHandles = new Map<string, THREE.Object3D>();
  for (const kd of def.keys ?? []) {
    const key = kd.key;
    const both = key.directions.length > 1;
    const restAngle = both ? 0 : key.directions[0] === 'down' ? UP * 0.55 : DOWN * 0.55;
    const { pivot } = makeHandle(kd.color ?? (dec ? 0x9a9c9e : 0xe2e4e6));
    pivot.name = kd.name ?? key.id;
    pivot.position.set(X(kd.x), Y(kd.y), 0);
    g.add(pivot);
    keyHandles.set(key.id, pivot);
    addLever(pivot, () => (key.position === 'rest' ? restAngle : key.position === 'up' ? UP : DOWN));
    if (interactive)
      offs.push(
        stage.interact(pivot, {
          cursor: 'pointer',
          onDown: (e) => {
            let dir = key.directions[0];
            if (both) {
              const world = pivot.getWorldPosition(new THREE.Vector3());
              dir = e.point.y >= world.y ? 'up' : 'down';
            }
            if (key.press(dir)) {
              audio?.play('key-down', { volume: 0.4 });
              opts.onUse?.({ kind: 'key', id: key.id, dir });
            }
          },
          onUp: () => {
            if (key.position !== 'rest') audio?.play('key-up', { volume: 0.3 });
            key.release();
          },
        }),
      );
    stage.tagPart(pivot, 'front-panel', () => ({ key: kd.label ?? key.id, position: key.position, 'times worked': key.presses }));
  }
  // a key let go while the machine or a person works it from elsewhere still springs back: levers read the model every frame

  let inside = false;
  return {
    object: g,
    update(dt, lampSamples) {
      (def.lamps ?? []).forEach((ld, r) => {
        ld.row.update(dt, lampSamples?.(ld.row));
        const mats = lampMats[r];
        for (let i = 0; i < ld.row.count; i++) {
          const b = ld.row.brightness(i);
          mats[i].emissiveIntensity = b * (dec ? 2.6 : 3.2);
          mats[i].color.setHex(b > 0.02 ? (dec ? 0x8a7a5e : 0x8a1a10) : dec ? 0x3a332b : 0x2e0c09);
        }
      });
      if (inside) {
        for (const f of filaments) {
          const ld = def.lamps![f.userData.row as number];
          (f.userData.mat as THREE.MeshStandardMaterial).emissiveIntensity = ld.row.brightness(f.userData.i as number) * 3;
        }
        for (const c of contacts) c.mesh.material = c.on() ? contactOn : contactOff;
      }
      // levers snap over: a stiff spring with a little overshoot, in wall time (the throw itself takes milliseconds)
      const steps = 4;
      const h = Math.min(0.05, Math.max(0, dt)) / steps;
      for (const lv of levers) {
        const target = lv.target();
        if (Math.abs(target - lv.angle) < 1e-4 && Math.abs(lv.vel) < 1e-3) {
          lv.angle = target;
          lv.vel = 0;
        } else
          for (let s = 0; s < steps; s++) {
            lv.vel += (6400 * (target - lv.angle) - 96 * lv.vel) * h;
            lv.angle += lv.vel * h;
          }
        lv.pivot.rotation.x = lv.angle;
      }
    },
    setInside(on) {
      inside = on;
      for (const f of filaments) f.visible = on;
      for (const c of contacts) c.mesh.visible = on;
    },
    switchHandle: (b, i) => switchHandles[b]?.[i] ?? null,
    keyHandle: (id) => keyHandles.get(id) ?? null,
    lamp: (r, i) => lampMeshes[r]?.[i]?.parent ?? null,
    dispose() {
      for (const off of offs) off();
      for (const m of owned) m.dispose();
      lensGeo.dispose();
      domeGeo.dispose();
      filGeo.dispose();
    },
  };
}

function litBits(row: LampRow): string {
  let s = '';
  for (let i = 0; i < row.count; i++) s += row.on(i) ? '●' : '○';
  return s;
}

function upBits(bank: SwitchBank): string {
  let s = '';
  for (let i = 0; i < bank.count; i++) s += bank.isUp(i) ? '1' : '0';
  return s;
}

/** Paint the silkscreen: background, areas, rules, legends, and the lamp and switch titles and labels. */
function paintFace(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, def: PanelDef): void {
  const ppm = canvas.width / def.width;
  const P = (m: number) => m * ppm;
  const dec = def.style === 'dec';
  ctx.fillStyle = def.background ?? (dec ? '#141517' : '#2f3a4c');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const r of def.regions ?? []) {
    ctx.fillStyle = r.color;
    if (r.radius) {
      const rad = P(r.radius);
      ctx.beginPath();
      ctx.roundRect(P(r.x), P(r.y), P(r.w), P(r.h), rad);
      ctx.fill();
    } else ctx.fillRect(P(r.x), P(r.y), P(r.w), P(r.h));
  }
  for (const l of def.rules ?? []) {
    ctx.strokeStyle = l.color ?? (dec ? '#cfc8b8' : '#e8e8e8');
    ctx.lineWidth = P(l.width ?? 0.0006);
    ctx.beginPath();
    ctx.moveTo(P(l.x0), P(l.y0));
    ctx.lineTo(P(l.x1), P(l.y1));
    ctx.stroke();
  }
  const text = (t: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', bold = false, font?: string) => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `${bold ? 'bold ' : ''}${Math.max(6, P(size) * 1.35)}px ${font ?? 'Helvetica, Arial, sans-serif'}`;
    ctx.fillText(t, P(x), P(y));
  };
  const ink = dec ? '#e6e0d2' : '#f2f2f2';
  for (const ld of def.lamps ?? []) {
    const n = ld.row.count;
    const x0 = lampPos(ld, 0);
    const x1 = lampPos(ld, n - 1);
    if (ld.title) {
      if (ld.titleAt === 'left') text(ld.title, x0 - ld.pitch * 0.8, ld.y, 0.0026, ink, 'right');
      else text(ld.title, (x0 + x1) / 2, ld.y - 0.0085, 0.0026, ink);
    }
    ld.labels?.forEach((lab, i) => lab && text(lab, lampPos(ld, i), ld.y + 0.0075, 0.0021, ink));
  }
  for (const sd of def.switches ?? []) {
    const n = sd.bank.count;
    const x0 = lampPos(sd, 0);
    const x1 = lampPos(sd, n - 1);
    if (sd.title) text(sd.title, (x0 + x1) / 2, sd.y - 0.0145, 0.0026, ink);
    sd.labels?.forEach((lab, i) => lab && lab.split('\n').forEach((line, j) => text(line, lampPos(sd, i), sd.y + 0.0135 + j * 0.0032, 0.0021, ink)));
  }
  for (const kd of def.keys ?? []) {
    if (kd.label && kd.labelDown) {
      text(kd.label, kd.x, kd.y - 0.0135, 0.0021, ink);
      text(kd.labelDown, kd.x, kd.y + 0.0135, 0.0021, ink);
    } else if (kd.label) {
      const lines = kd.label.split('\n');
      const step = 0.0032;
      lines.forEach((line, j) => {
        const y = kd.labelAbove ? kd.y - 0.0135 - (lines.length - 1 - j) * step : kd.y + 0.0135 + j * step;
        text(line, kd.x, y, 0.0021, ink);
      });
    }
  }
  for (const l of def.legends ?? []) text(l.text, l.x, l.y, l.size ?? 0.004, l.color ?? ink, l.align ?? 'center', l.bold, l.font);
}
