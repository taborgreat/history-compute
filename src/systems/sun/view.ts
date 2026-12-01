/**
 * A Sun workstation in 3D, for any bench (I5's desks, Z's lab):
 *
 *   const v = buildSunView(stage, sun, { name: 'sun1', at: [-0.5, 0] });
 *   stage.root.add(v.group);                 // the monitor on its base, the keyboard, the mouse on its pad
 *   every frame: v.frame(); on a mode change: v.setInside(on)
 *
 * The Sun-3/50 as Sun sized it: the monitor's base holds the machine itself
 * ("These dimension include the base of the monitor which contains the logic
 * enclosure of the system": 55.1 cm high, 53.3 wide, 43.7 deep), the 19-inch
 * tube showing 1152 × 900 dots. The screen is painted from the frame
 * buffer's bits (one canvas pixel a dot) with the cursor laid over them;
 * in Inside, the rasterop running (or the last one) is outlined, its source
 * amber and dashed, its destination green, and the band of scan lines it has
 * done so far filled. Point at the screen and the Sun's mouse slides on its
 * pad until the cursor is under your pointer; press to press its left button
 * (the right button too, where the browser lets it through; Shift with a
 * press is the right button). The case and the colours are the bench's own,
 * with no maker's name or mark.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { buildKeyboardView, defineKeyboardLook, type KeyboardView } from '../../parts/keyboard/view';
import { buildOpticalMouseView, type OpticalMouseView } from '../../parts/mouse/optical-view';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { SUN_ARROW, SUN_SCREEN } from './machines';
import type { SunWorkstation } from './workstation';

defineMaterial('sun-case', { color: 0xcfc9bb, metalness: 0.05, roughness: 0.6 });
defineMaterial('sun-case-dark', { color: 0x46443f, metalness: 0.1, roughness: 0.55 });
defineMaterial('sun-board', { color: 0x2f6b3a, metalness: 0.15, roughness: 0.6 });
defineMaterial('sun-chip', { color: 0x1d1d1f, metalness: 0.2, roughness: 0.45 });

defineKeyboardLook('sun', { top: '#d8d2c3', ink: '#2a2722', fnTop: '#8f8a7f', fnInk: '#f3efe6', rim: null, stem: 'iron-dark', lever: 'iron-dark', base: 'enamel-cream', font: 'Arial, Helvetica, sans-serif', caps: 'body' });

/** The glass, m: 1152 × 900 dots at 3200 a metre (about 81 an inch) on a 19-inch tube. */
export const SUN_GLASS = { w: SUN_SCREEN.width / 3200, h: SUN_SCREEN.height / 3200 };
/** The whole machine (base and monitor), m. */
export const SUN_SIZE = { w: 0.533, h: 0.551, d: 0.437, base: 0.13 };

export interface SunViewOptions {
  /** Object names start with this ('sun1'): the machine, `${name}-screen`, `${name}-keyboard`, `${name}-mouse`. */
  name: string;
  /** Where it stands on the table (x, z) (the monitor's front centre); the keyboard and mouse in front. */
  at: [number, number];
  /** Repaint the screen at most this often (wall-clock Hz): a second Sun in the background can be slower. */
  maxHz?: number;
  /** Let the person point at and press on the screen (default true). */
  interactive?: boolean;
  /** Called when the person points at this Sun's screen (a bench with several Suns follows which one). */
  onUse?: () => void;
}

export interface SunView {
  readonly group: THREE.Group;
  readonly screen: CanvasSurface;
  readonly keyboard: KeyboardView;
  readonly mouse: OpticalMouseView;
  /** World point of the screen's centre (for camera views and a person's gaze). */
  readonly screenCentre: THREE.Vector3;
  frame(): void;
  setInside(on: boolean): void;
  dispose(): void;
}

const INK = 0xff1b1916; // ABGR: a dot that is on
const PAPER = 0xffe8ebec; // the white phosphor
const ARROW = Bitmap.fromRows(SUN_ARROW);

function box(w: number, h: number, d: number, m: string): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export function buildSunView(stage: Stage, sun: SunWorkstation, o: SunViewOptions): SunView {
  const group = new THREE.Group();
  group.name = o.name;
  const machine = new THREE.Group();
  machine.name = `${o.name}-machine`;
  machine.position.set(o.at[0], 0, o.at[1] - SUN_SIZE.d / 2);
  group.add(machine);

  // ---- the base (the machine itself) and the monitor on it ----
  const base = box(SUN_SIZE.w, SUN_SIZE.base, SUN_SIZE.d, 'sun-case');
  base.position.y = SUN_SIZE.base / 2;
  base.userData.casing = true;
  const vents = box(SUN_SIZE.w * 0.6, 0.004, 0.002, 'sun-case-dark');
  vents.position.set(0, SUN_SIZE.base * 0.45, SUN_SIZE.d / 2 + 0.001);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.003, 10, 8), glowMaterial(0x7ee081, 1.4));
  led.position.set(SUN_SIZE.w / 2 - 0.04, SUN_SIZE.base * 0.5, SUN_SIZE.d / 2 + 0.002);
  const monH = SUN_SIZE.h - SUN_SIZE.base;
  const mon = box(0.49, monH, 0.4, 'sun-case');
  mon.position.set(0, SUN_SIZE.base + monH / 2, -0.01);
  mon.userData.casing = true;
  const bezel = box(SUN_GLASS.w + 0.05, SUN_GLASS.h + 0.05, 0.012, 'sun-case-dark');
  const cy = SUN_SIZE.base + monH * 0.52;
  bezel.position.set(0, cy, 0.19 + 0.006);
  machine.add(base, vents, led, mon, bezel);
  // inside: the board in the base (the 68020, the memory with the screen in it), the tube's neck
  const board = box(SUN_SIZE.w * 0.85, 0.004, SUN_SIZE.d * 0.8, 'sun-board');
  board.position.set(0, 0.02, 0);
  const cpu = box(0.035, 0.006, 0.035, 'sun-chip');
  cpu.position.set(-0.12, 0.027, 0.05);
  const memory = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const chip = box(0.012, 0.005, 0.03, 'sun-chip');
    chip.position.set(0.02 + i * 0.018, 0.026, -0.04);
    memory.add(chip);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.17, 0.32, 24), mat('crt-glass'));
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, cy, -0.05);
  machine.add(board, cpu, memory, neck);
  stage.label(cpu, 'MC68020, 15 MHz', { inside: true, offset: [0, 0.03, 0] });
  stage.label(memory, '4 MB of memory: 128 KB of it is the screen', { inside: true, offset: [0.07, 0.03, 0] });
  stage.tagPart(machine, `${o.name}-sun`, () => sunState(sun), {
    name: `${sun.hostname}: a Sun-3/50`,
    rule: 'A Unix machine on a desk: a Motorola 68020 at 15 MHz, four megabytes of memory, the Ethernet, and a screen of 1152 × 900 dots, black and white, every dot a bit in the machine’s own memory (on the 3/50 the kernel sets 128 KB of it aside for the screen). The processor draws everything itself, by rasterop. Its users’ files are on a server, by NFS.',
  });

  // ---- the screen ----
  const screen = stage.surface({ width: SUN_GLASS.w, height: SUN_GLASS.h, pxPerMetre: SUN_SCREEN.width / SUN_GLASS.w, emissive: true, crisp: true, name: `${o.name}-screen` });
  screen.texture.minFilter = THREE.LinearMipmapLinearFilter;
  screen.texture.generateMipmaps = true;
  screen.mesh.position.set(0, cy, 0.19 + 0.0125);
  machine.add(screen.mesh);
  stage.tagPart(screen.mesh, `${o.name}-frame-buffer`, () => screenState(sun), {
    name: 'The screen: a bit map in memory',
    rule: '1152 × 900 dots, one bit each, 72 sixteen-bit words a scan line: 129,600 bytes. The monitor shows whatever is in those words 66 times a second. A window, a letter, the cursor’s place: all of it is bits the processor put there with rasterops (pixrect’s pr_rop), each one copying a rectangle of bits from somewhere to somewhere, combined by a rule.',
  });

  // ---- keyboard and mouse ----
  const keyboard = buildKeyboardView(stage, sun.kbd.keyboard, { name: `${o.name}-keyboard` });
  keyboard.object.position.set(o.at[0] - 0.02, 0, o.at[1] + 0.2);
  group.add(keyboard.object);
  const mouse = buildOpticalMouseView(stage, sun.mouse.mouse, { name: `${o.name}-mouse` });
  group.add(mouse.object, mouse.pad);

  // ---- painting the screen ----
  const W = SUN_SCREEN.width;
  const H = SUN_SCREEN.height;
  const ctx = screen.ctx;
  const img = ctx.createImageData(W, H);
  const px = new Uint32Array(img.data.buffer);
  let inside = false;
  let lastKey = '';
  let lastPaint = 0;
  const paint = () => {
    const b = sun.screen;
    const words = b.words;
    const rw = b.rowWords;
    for (let y = 0; y < H; y++) {
      const row = y * rw;
      let i = y * W;
      for (let c = 0; c < rw; c++) {
        const v = words[row + c];
        if (v === 0) {
          px.fill(PAPER, i, i + 16);
          i += 16;
          continue;
        }
        for (let k = 15; k >= 0; k--) px[i++] = (v >> k) & 1 ? INK : PAPER;
      }
    }
    // the cursor, laid over the picture at its place
    const { x: cx, y: cy0 } = sun.cursor;
    for (let j = 0; j < 16; j++)
      for (let k = 0; k < 16; k++) {
        if (!ARROW.get(k, j)) continue;
        const x = cx + k;
        const y = cy0 + j;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        px[y * W + x] = INK;
      }
    // the arrow's white edge, so it shows over black
    for (let j = 0; j < 16; j++)
      for (let k = 0; k < 16; k++) {
        if (ARROW.get(k, j)) continue;
        const near = ARROW.get(k - 1, j) || ARROW.get(k + 1, j) || ARROW.get(k, j - 1) || ARROW.get(k, j + 1);
        const x = cx + k;
        const y = cy0 + j;
        if (!near || x < 0 || y < 0 || x >= W || y >= H) continue;
        px[y * W + x] = PAPER;
      }
    ctx.putImageData(img, 0, 0);
    if (inside) {
      const s = sun.queue.showing();
      if (s) {
        const r = s.rec;
        if (r.src && r.from === 'screen') {
          ctx.setLineDash([8, 5]);
          ctx.strokeStyle = '#ff9f1c';
          ctx.lineWidth = 3;
          ctx.strokeRect(r.src.x + 1, r.src.y + 1, r.src.w - 2, r.src.h - 2);
          ctx.setLineDash([]);
        }
        if (r.toScreen) {
          if (s.band) {
            ctx.fillStyle = 'rgba(60,200,90,0.28)';
            ctx.fillRect(r.dst.x, s.band.from, r.dst.w, s.band.to - s.band.from);
          }
          ctx.strokeStyle = '#2fbf4f';
          ctx.lineWidth = 3;
          ctx.strokeRect(r.dst.x + 1, r.dst.y + 1, r.dst.w - 2, r.dst.h - 2);
        }
      }
    }
    screen.update();
  };

  // ---- pointing at the screen ----
  const offs: (() => void)[] = [];
  const dots = (u: number, v: number) => ({ x: Math.round(u * W), y: Math.round((1 - v) * H) });
  let hover = false;
  let held = -1;
  if (o.interactive !== false) {
    offs.push(
      stage.interact(screen.mesh, {
        cursor: 'none',
        card: false,
        dragPlane: 'vertical',
        onHover: (over) => {
          hover = over;
        },
        onMove: (e) => {
          if (!e.uv) return;
          const p = dots(e.uv.x, e.uv.y);
          sun.pointTo(p.x, p.y);
          o.onUse?.();
        },
        onDown: (e) => {
          if (e.uv) {
            const p = dots(e.uv.x, e.uv.y);
            sun.pointTo(p.x, p.y);
          }
          o.onUse?.();
          held = e.native.shiftKey ? 2 : 0;
          sun.button(held, true);
        },
        onDrag: (e) => {
          if (!e.planePoint) return;
          const local = screen.mesh.worldToLocal(e.planePoint.clone());
          const p = dots(local.x / SUN_GLASS.w + 0.5, local.y / SUN_GLASS.h + 0.5);
          sun.pointTo(p.x, p.y);
        },
        onUp: () => {
          if (held >= 0) sun.button(held, false);
          held = -1;
        },
      }),
    );
    // the right and middle buttons: the stage takes only the left, so listen for the others while over the screen
    const dom = stage.renderer?.domElement;
    if (dom) {
      const down = (ev: PointerEvent) => {
        if (!hover || ev.button === 0) return;
        ev.preventDefault();
        sun.button(ev.button === 2 ? 2 : 1, true);
      };
      const up = (ev: PointerEvent) => {
        if (ev.button === 0) return;
        if (sun.mouse.mouse.buttons[ev.button === 2 ? 2 : 1]) sun.button(ev.button === 2 ? 2 : 1, false);
      };
      const menu = (ev: Event) => {
        if (hover) ev.preventDefault();
      };
      dom.addEventListener('pointerdown', down);
      window.addEventListener('pointerup', up);
      dom.addEventListener('contextmenu', menu);
      offs.push(() => {
        dom.removeEventListener('pointerdown', down);
        window.removeEventListener('pointerup', up);
        dom.removeEventListener('contextmenu', menu);
      });
    }
  }

  const screenCentre = new THREE.Vector3(o.at[0], cy, o.at[1] - SUN_SIZE.d / 2 + 0.2);
  const minGap = o.maxHz ? 1000 / o.maxHz : 0;
  return {
    group,
    screen,
    keyboard,
    mouse,
    screenCentre,
    frame() {
      keyboard.update();
      mouse.update();
      const q = sun.queue;
      const cur = q.current();
      const key = `${q.version}|${sun.cursor.x},${sun.cursor.y}|${inside}|${inside && cur ? `${cur.rec.n}:${cur.band?.to ?? 0}` : ''}`;
      if (key === lastKey) return;
      const now = performance.now();
      if (minGap && now - lastPaint < minGap) return;
      lastKey = key;
      lastPaint = now;
      paint();
    },
    setInside(on) {
      inside = on;
      keyboard.setInside?.(on);
      mouse.setInside?.(on);
      lastKey = '';
    },
    dispose() {
      for (const off of offs) off();
      keyboard.dispose?.();
      mouse.dispose?.();
    },
  };
}

function sunState(sun: SunWorkstation): Record<string, unknown> {
  const k = sun.unix.kernel;
  return {
    host: sun.hostname,
    user: sun.sessionUser ?? 'nobody (the console)',
    windows: sun.ws.desk.windows.length,
    processes: k.live.length,
    'processor busy (last minute)': `${Math.round(k.utilization().run * 100)}%`,
    'NFS calls waiting': sun.rpc.waiting,
  };
}

function screenState(sun: SunWorkstation): Record<string, unknown> {
  const q = sun.queue;
  const last = q.showing()?.rec;
  return {
    dots: `${sun.screen.width} × ${sun.screen.height}`,
    'rasterops so far': q.totals.rops,
    'words moved': q.totals.words.toLocaleString('en-US'),
    'last to the screen': last ? `${last.label}: ${last.opWords}, ${last.dst.w} × ${last.dst.h}` : '—',
    cursor: `${sun.cursor.x}, ${sun.cursor.y}`,
  };
}
