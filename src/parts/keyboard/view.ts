/**
 * The keyboard's look: key tops with their legends, on levers, in banks that
 * rise to the back. One builder for every style the part has: the 1874
 * typewriter's round glass-topped keys on long levers, the teleprinter's three
 * banks (letter keys cream, function keys black, as early Teletype drew them),
 * the Model 33's and the VT100's caps.
 *
 * The group's origin is at the middle of the front bank, on the surface the
 * keyboard stands on; x to the right, rows going back (−z) and up. Press keys
 * with the pointer; `bindComputerKeys` lets the computer's keyboard press the
 * key in the same place.
 *
 * Inside: the levers are shown running back from each key, and a key that is
 * down lights in the signal colour.
 *
 * Looks are open, like materials: a station adds its own with
 * defineKeyboardLook('ibm-electric', { top, ink, fnTop, fnInk, … }) and names it
 * as its layout's `style` (see defineLayout in layouts.ts). A key with `h: 2`
 * stands two rows high (the VT100 keypad's ENTER).
 *
 * Your keyboard: bindComputerKeys presses the key in the same place;
 * bindCtrlKeys gives a terminal Ctrl with a letter (its control code);
 * InputClock puts each keystroke on the sim clock when it happened, in the
 * order typed.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { FLOW, mat } from '../materials';
import type { KeyDef, KeyboardLayout } from './layouts';
import { keyIdForComputerKey, type Keyboard } from './model';

export interface KeyboardViewOptions {
  /** Object name, for the version glow and the tour. */
  name?: string;
  /** Let the pointer press keys (default true). */
  clickable?: boolean;
  /** What pressing a key with the pointer does (default: keyboard.press). */
  onPress?: (id: string, down: boolean) => void;
  /** How far the levers run back from the front bank, m (0: no levers). */
  leverLength?: number;
  /** How far a key goes down, m. */
  keyTravel?: number;
}

export interface KeyboardView extends PartView {
  /** The 3D object of a key (its top), for a hand or a label. */
  keyObject(id: string): THREE.Object3D | undefined;
  /** World position of a key's top. */
  keyTop(id: string, target?: THREE.Vector3): THREE.Vector3 | null;
  /** Width and depth of the whole keyboard, m. */
  readonly size: { width: number; depth: number };
}

/** How a style's keys look. */
export interface KeyboardLook {
  top: string; // CSS colour of a character key's top
  ink: string; // its legend
  fnTop: string; // function / shift key top
  fnInk: string;
  rim: string | null; // material name for a ring round the top (glass-topped keys)
  stem: string;
  lever: string;
  base: string;
  font: string;
  /** Typewriter keys: glossy tops, deep travel, steel levers, a wooden spacer bar. Default: the style's name starts with 'typewriter'. */
  typewriter?: boolean;
  /** Square caps: 'body' (the key tops' own colours) or a material name. Default 'body' on the Model 33, the Alto and the Star, 'enamel-cream' on the VT100, 'bakelite' otherwise. */
  caps?: string;
}

type StyleLook = KeyboardLook;

const LOOK: Record<string, StyleLook> = {
  'typewriter-1874': { top: '#f4f1e6', ink: '#16130f', fnTop: '#f4f1e6', fnInk: '#16130f', rim: 'nickel', stem: 'steel', lever: 'iron-dark', base: 'enamel-black', font: 'Georgia, "Times New Roman", serif' },
  'typewriter-1878': { top: '#f4f1e6', ink: '#16130f', fnTop: '#f4f1e6', fnInk: '#16130f', rim: 'nickel', stem: 'steel', lever: 'iron-dark', base: 'enamel-black', font: 'Georgia, "Times New Roman", serif' },
  teleprinter: { top: '#ece6d2', ink: '#16130f', fnTop: '#1b1b1d', fnInk: '#f1ede2', rim: 'nickel', stem: 'steel', lever: 'iron-dark', base: 'enamel-grey', font: 'Arial, Helvetica, sans-serif' },
  // grey keytops with white legends, the function keys the same grey (photographs of the CHM ASR-33)
  'model-33': { top: '#5c5f64', ink: '#f6f4ee', fnTop: '#5c5f64', fnInk: '#f6f4ee', rim: null, stem: 'iron-dark', lever: 'iron-dark', base: 'enamel-cream', font: 'Arial, Helvetica, sans-serif' },
  vt100: { top: '#d9cfb9', ink: '#3a2a1c', fnTop: '#6a4a32', fnInk: '#f0e8d8', rim: null, stem: 'iron-dark', lever: 'iron-dark', base: 'enamel-cream', font: 'Arial, Helvetica, sans-serif' },
  // the Alto's and the Star's: the bench's own colours (none were sourced)
  alto: { top: '#e8e3d6', ink: '#1e1c19', fnTop: '#9a968c', fnInk: '#141311', rim: null, stem: 'iron-dark', lever: 'iron-dark', base: 'enamel-grey', font: 'Arial, Helvetica, sans-serif' },
  star: { top: '#ece4d2', ink: '#2a241c', fnTop: '#b9ab90', fnInk: '#1d1914', rim: null, stem: 'iron-dark', lever: 'iron-dark', base: 'enamel-cream', font: 'Arial, Helvetica, sans-serif' },
};

/**
 * Add a look for the keys under a style name of your own (a machine whose keys
 * look like none of the part's), the way defineMaterial adds a material: call
 * it in your own module and give your layout that `style`. The part's own
 * looks can't be replaced; the first definition of a name wins.
 */
export function defineKeyboardLook(style: string, look: KeyboardLook): void {
  if (!hasLook(style)) LOOK[style] = look;
}

/** The look for a style (the VT100's for a style no one has defined). */
export function keyboardLook(style: string): KeyboardLook {
  return hasLook(style) ? LOOK[style] : LOOK.vt100;
}

function hasLook(style: string): boolean {
  return Object.prototype.hasOwnProperty.call(LOOK, style);
}

/** A key's top, width over depth (a wide key > 1, a tall one < 1). */
function keyAspect(l: KeyboardLayout, k: KeyDef): number {
  const w = (k.w ?? 1) * l.pitch - (k.w && k.w > 1 ? l.pitch - l.keySize : 0);
  const h = k.h ?? 1;
  const d = h > 1 ? h * l.rowDepth - (l.rowDepth - l.keySize) : l.keySize;
  return w / d;
}

const CELL = 128;

/** Draw every key's legend into one canvas; each key's top maps one cell of it. */
function legendAtlas(l: KeyboardLayout, look: StyleLook): { texture: THREE.CanvasTexture; cell: Map<string, [number, number, number]> } {
  const n = l.keys.length;
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * CELL;
  canvas.height = rows * CELL;
  const g = canvas.getContext('2d')!;
  const cell = new Map<string, [number, number, number]>();
  l.keys.forEach((k, i) => {
    const cx = (i % cols) * CELL;
    const cy = Math.floor(i / cols) * CELL;
    const fn = k.kind === 'shift' || k.kind === 'function';
    g.fillStyle = k.colors?.top ?? (fn ? look.fnTop : look.top);
    g.fillRect(cx, cy, CELL, CELL);
    g.fillStyle = k.colors?.ink ?? (fn ? look.fnInk : look.ink);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const tall = (k.h ?? 1) > 1;
    const w = tall ? CELL * 0.86 * Math.min(1, keyAspect(l, k)) : (k.w ?? 1) > 1.2 ? CELL * 0.9 : CELL * 0.74;
    /** Draw a legend centred at (x, y) within the cell, shrinking it to fit; returns its width. */
    const fit = (text: string, size: number, y: number, weight = 'bold', x = CELL / 2, room = w) => {
      let s = size;
      g.font = `${weight} ${s}px ${look.font}`;
      while (s > 12 && g.measureText(text).width > room) g.font = `${weight} ${(s -= 2)}px ${look.font}`;
      g.fillText(text, cx + x, cy + y);
      return g.measureText(text).width;
    };
    /** The small control legend (X-ON, BELL …), struck through when crossed (TAPE off). */
    const control = (c: NonNullable<KeyDef['control']>, size: number, y: number, x = CELL / 2, room = w) => {
      const tw = fit(c.label, size, y, 'bold', x, room);
      if (!c.crossed) return;
      g.fillRect(cx + x - tw / 2 - 2, cy + y - 2, tw + 4, 4);
    };
    const label = k.label;
    if (k.kind !== 'space' && label) {
      const words = label.split(' ');
      if (tall) fit(label, 30, CELL * 0.5);
      else if (words.length > 1 && label.length > 5) {
        fit(words[0], 30, CELL * 0.4);
        fit(words.slice(1).join(' '), 30, CELL * 0.64);
      } else if (k.sub && k.control) {
        // both a shifted sign and a control legend: side by side above the letter
        fit(k.sub, 34, CELL * 0.3, 'bold', CELL * 0.33, w / 2);
        control(k.control, 22, CELL * 0.3, CELL * 0.67, w / 2);
        fit(label, 54, CELL * 0.68);
      } else if (k.sub) {
        fit(k.sub, k.sub.length > 2 ? 26 : 40, CELL * 0.3, 'bold');
        fit(label, 58, CELL * 0.66);
      } else if (k.control) {
        control(k.control, 24, CELL * 0.3);
        fit(label, 58, CELL * 0.66);
      } else fit(label, label.length > 2 ? 34 : 66, CELL * 0.53);
    }
    cell.set(k.id, [cx / canvas.width, 1 - (cy + CELL) / canvas.height, CELL / canvas.width]);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, cell };
}

/** A geometry's UVs squeezed into one atlas cell (a wide key shows a band across the middle of its cell, a tall one a band down it). */
function intoCell(geo: THREE.BufferGeometry, cell: [number, number, number], aspect = 1): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const [u0, v0, s] = cell;
  for (let i = 0; i < uv.count; i++) {
    const u = aspect < 1 ? 0.5 + (uv.getX(i) - 0.5) * aspect : uv.getX(i);
    const v = aspect > 1 ? 0.5 + (uv.getY(i) - 0.5) / aspect : uv.getY(i);
    uv.setXY(i, u0 + u * s, v0 + v * s);
  }
  uv.needsUpdate = true;
  return geo;
}

export function buildKeyboardView(stage: Stage, kb: Keyboard, o: KeyboardViewOptions = {}): KeyboardView {
  const l = kb.layout;
  const look = keyboardLook(l.style);
  const typewriter = look.typewriter ?? l.style.startsWith('typewriter');
  // the Model 33's wide keys are the same grey as the rest (the Alto's and the Star's their own colours); the VT100's caps cream; others bakelite
  const caps = look.caps ?? (l.style === 'model-33' || l.style === 'alto' || l.style === 'star' ? 'body' : l.style === 'vt100' ? 'enamel-cream' : 'bakelite');
  const group = new THREE.Group();
  group.name = o.name ?? 'keyboard';
  const atlas = legendAtlas(l, look);
  const topMat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: typewriter ? 0.18 : 0.45, metalness: 0 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.top), roughness: 0.3 });
  const fnBodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.fnTop), roughness: 0.35 });
  const litMat = new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.3, emissive: new THREE.Color(FLOW.signal), emissiveIntensity: 0.6 });
  // a key coloured unlike the rest of its kind (KeyDef.colors: the 026's green correction key) has its own body
  const ownBody = new Map<string, THREE.MeshStandardMaterial>();
  const bodyOf = (k: KeyDef) => {
    if (!k.colors) return k.kind === 'char' ? bodyMat : fnBodyMat;
    let m = ownBody.get(k.colors.top);
    if (!m) ownBody.set(k.colors.top, (m = new THREE.MeshStandardMaterial({ color: new THREE.Color(k.colors.top), roughness: 0.35 })));
    return m;
  };
  const travel = o.keyTravel ?? (typewriter ? 0.008 : 0.005);
  const leverLen = o.leverLength ?? 0;
  const keyObjs = new Map<string, { obj: THREE.Group; top: THREE.Mesh; base: THREE.Vector3 }>();
  const levers = new THREE.Group();
  levers.name = 'key levers';
  let minX = Infinity;
  let maxX = -Infinity;
  const rows = Math.max(...l.keys.map((k) => k.row));
  const frontRow = Math.max(...l.keys.filter((k) => k.kind !== 'space').map((k) => k.row + (k.h ?? 1) - 1));
  const stemBase = 0.012;

  for (const k of l.keys) {
    const w = (k.w ?? 1) * l.pitch - (k.w && k.w > 1 ? l.pitch - l.keySize : 0);
    const x = k.x * l.pitch;
    // a key two rows high stands between its two rows
    const tall = k.h ?? 1;
    const midRow = k.row + (tall - 1) / 2;
    const zz = k.kind === 'space' ? l.rowDepth * 0.95 : -(frontRow - midRow) * l.rowDepth;
    const y = stemBase + (k.kind === 'space' ? -0.005 : (frontRow - midRow) * l.rowRise);
    minX = Math.min(minX, x - w / 2);
    maxX = Math.max(maxX, x + w / 2);
    const key = new THREE.Group();
    key.name = `key ${k.id}`;
    key.position.set(x, y, zz);
    let top: THREE.Mesh;
    if (k.kind === 'space') {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.006, l.keySize * 0.55), mat(typewriter ? 'walnut' : look.base === 'enamel-cream' ? 'enamel-cream' : 'bakelite'));
      bar.castShadow = true;
      key.add(bar);
      top = bar;
    } else if (l.shape === 'round' && (k.w ?? 1) <= 1.05 && tall <= 1) {
      const r = l.keySize / 2;
      if (look.rim) {
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.0035, 28, 1, true), mat(look.rim));
        rim.position.y = 0.00175;
        key.add(rim);
      }
      const capBody = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.97, r * 0.97, 0.003, 28), bodyOf(k));
      capBody.position.y = 0.0015;
      const disc = new THREE.Mesh(intoCell(new THREE.CircleGeometry(r * 0.95, 32), atlas.cell.get(k.id)!), topMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.00305;
      capBody.castShadow = true;
      key.add(capBody, disc);
      top = disc;
    } else {
      const d = tall > 1 ? tall * l.rowDepth - (l.rowDepth - l.keySize) : l.keySize;
      const capMat = caps === 'body' || k.colors ? bodyOf(k) : mat(caps);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w, 0.007, d), capMat);
      cap.position.y = 0.0035;
      cap.castShadow = true;
      const face = new THREE.Mesh(intoCell(new THREE.PlaneGeometry(w * 0.92, d * 0.9), atlas.cell.get(k.id)!, w / d), topMat);
      face.rotation.x = -Math.PI / 2;
      face.position.y = 0.0071;
      key.add(cap, face);
      top = face;
    }
    // the stem down to the lever
    const stemH = y - 0.003;
    if (stemH > 0.002 && k.kind !== 'space') {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0011, stemH, 6), mat(look.stem));
      stem.position.y = -stemH / 2;
      key.add(stem);
    }
    group.add(key);
    keyObjs.set(k.id, { obj: key, top, base: key.position.clone() });
    if (leverLen > 0 && k.kind !== 'space') {
      const len = leverLen + zz;
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.003, len), mat(typewriter ? 'steel' : look.lever));
      lever.position.set(x, 0.0035, zz - len / 2);
      levers.add(lever);
    }
    if (o.clickable !== false) {
      const press = o.onPress ?? ((id: string, down: boolean) => kb.press(id, down, 'hand'));
      stage.interact(key, { cursor: 'pointer', onDown: () => press(k.id, true), onUp: () => press(k.id, false) });
    }
  }
  group.add(levers);
  const width = maxX - minX;
  const depth = (rows + 1) * l.rowDepth;
  stage.tagPart(group, kb.partId, () => kb.state());

  const lit = new Set<string>();
  let inside = false;
  return {
    partId: kb.partId,
    object: group,
    size: { width, depth },
    keyObject: (id) => keyObjs.get(id)?.obj,
    keyTop(id, target = new THREE.Vector3()) {
      const k = keyObjs.get(id);
      if (!k) return null;
      return k.top.getWorldPosition(target);
    },
    update() {
      for (const [id, k] of keyObjs) {
        const t = kb.travel(id);
        k.obj.position.y = k.base.y - t * travel;
        const on = inside && t > 0.5 && k.top.material !== undefined;
        if (on !== lit.has(id) && k.top.geometry.type !== 'BoxGeometry') {
          k.top.material = on ? litMat : topMat;
          if (on) lit.add(id);
          else lit.delete(id);
        }
      }
    },
    setInside(on) {
      inside = on;
    },
    state: () => kb.state(),
    dispose() {
      atlas.texture.dispose();
      topMat.dispose();
      litMat.dispose();
      bodyMat.dispose();
      fnBodyMat.dispose();
      for (const m of ownBody.values()) m.dispose();
    },
  };
}

export interface InputClockOptions {
  /**
   * The least time between two inputs on the sim clock, µs. 0 (the default):
   * two inputs may share an instant, still in the order they came. A glass
   * terminal's binder asks for its stroke time, so each key is up again
   * before the next goes down.
   */
  gap?: Time;
}

/**
 * Turns the moment a key event arrives into a sim time. The bench advances the
 * sim once per animation frame, so every keystroke between two frames would
 * otherwise land at the same instant (and, on a typewriter, two typebars
 * struck at the same instant tangle). Call `frame()` once per frame; `now()`
 * gives the sim time a keystroke arriving now belongs to.
 *
 * Typing order is kept: an input's time is never before the one before it
 * (and `gap` after it), whatever the event time stamps say and however long
 * ago it was, so fast typing lands on the sim clock in the order it was typed.
 * A binder schedules each keystroke at that time (or acts at once when it is
 * not ahead of the clock); events at one instant run in the order scheduled.
 */
export class InputClock {
  private wall = performance.now();
  private simAt: Time;
  /** Sim µs per wall ms over the last frame (1000 at real speed, 0 when paused). */
  private rate = 0;
  private readonly gap: Time;

  constructor(
    private readonly sim: Sim,
    opts: InputClockOptions = {},
  ) {
    this.simAt = sim.now;
    this.gap = opts.gap ?? 0;
  }

  frame(): void {
    const w = performance.now();
    const s = this.sim.now;
    const dw = w - this.wall;
    if (dw > 0) this.rate = Math.max(0, (s - this.simAt) / dw);
    this.wall = w;
    this.simAt = s;
  }

  private lastWall: number | null = null;
  private lastSim = 0;

  /**
   * The sim time for an input that happened at `wallMs` (an event's timeStamp;
   * default: now). Successive inputs keep their spacing even when several
   * arrive together after a long frame, and never come before an earlier one.
   */
  now(wallMs: number = performance.now()): Time {
    const lagMs = Math.min(250, Math.max(0, wallMs - this.wall));
    let t = this.sim.now + lagMs * this.rate;
    if (this.lastWall !== null) {
      if (wallMs >= this.lastWall && wallMs - this.lastWall < 1000) t = Math.max(t, this.lastSim + (wallMs - this.lastWall) * this.rate);
      // typing order: never before the input before it (out-of-order time stamps, or a stroke still
      // waiting ahead of a paused clock), and at least `gap` after it
      t = Math.max(t, this.lastSim + this.gap);
    }
    this.lastWall = wallMs;
    this.lastSim = t;
    return t;
  }
}

export interface ComputerKeysOptions {
  /** Computer keys (KeyboardEvent.key) the station handles itself: they are not bound here. */
  skip?: string[];
  /** Extra mappings: computer key → key id. */
  map?: Record<string, string>;
  /**
   * Strike each key for this long (µs) whatever the computer key does: a clean
   * stroke for every keydown, as typists were taught. Leave out to follow the
   * computer key down and up exactly.
   */
  tapHold?: number;
  /** When a keystroke happens on the sim clock, given the event's wall time (an InputClock's `now`); default: at once. */
  at?: (wallMs: number) => Time;
}

/**
 * Let the computer's keyboard press the keys of this keyboard: each computer
 * key presses the key in the same place, or with the same legend. Registers
 * only the keys this keyboard has (so the browser keeps its own shortcuts).
 * The stage drops these registrations on reset; the returned function drops
 * them sooner.
 */
export function bindComputerKeys(stage: Stage, kb: Keyboard, o: ComputerKeysOptions = {}): () => void {
  const l = kb.layout;
  const names = new Set<string>();
  for (const k of l.keys) {
    for (const c of [k.char, k.alt, k.label]) {
      if (!c || [...c].length !== 1) continue;
      names.add(c);
      names.add(c.toLowerCase());
      names.add(c.toUpperCase());
    }
    if (k.kind === 'space') names.add(' ');
    if (k.fn === 'return') names.add('Enter');
    if (k.kind === 'shift' && (k.shift === 'shift' || k.shift === 'upper')) names.add('Shift');
    if (k.fn === 'backspace' || k.fn === 'rubout') names.add('Backspace');
    if (k.fn === 'escape') names.add('Escape');
    if (k.fn === 'tab') names.add('Tab');
  }
  for (const k of Object.keys(o.map ?? {})) names.add(k);
  for (const s of o.skip ?? []) names.delete(s);
  const held = new Map<string, string>();
  const offs: (() => void)[] = [];
  for (const name of names) {
    offs.push(
      stage.keys.on(name, {
        down: (e) => {
          if (e.repeat) return;
          const id = o.map?.[e.key] ?? keyIdForComputerKey(l, e.key);
          if (!id) return;
          const t = o.at?.(e.timeStamp || performance.now()) ?? 0;
          if (o.tapHold !== undefined) {
            kb.tapAt(t, id, o.tapHold, 'hand');
            return;
          }
          held.set(e.code || e.key, id);
          kb.pressAt(t, id, true, 'hand');
        },
        up: (e) => {
          if (o.tapHold !== undefined) return;
          const id = held.get(e.code || e.key) ?? o.map?.[e.key] ?? keyIdForComputerKey(l, e.key);
          held.delete(e.code || e.key);
          if (id) kb.pressAt(o.at?.(e.timeStamp || performance.now()) ?? 0, id, false, 'hand');
        },
      }),
    );
  }
  return () => {
    for (const off of offs) off();
  };
}

/** The key under the pointer as a key definition (for the Inside card), or undefined. */
export function keyDefOf(kb: Keyboard, obj: THREE.Object3D): KeyDef | undefined {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (o.name.startsWith('key ')) return kb.key(o.name.slice(4));
  return undefined;
}

/** Your keys that a terminal's CTRL turns into control codes: the letters, and [ \ ] (ESC, FS, GS). */
export const CTRL_KEY_NAMES: readonly string[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].flatMap((c) => [c, c.toLowerCase()]).concat(['[', '\\', ']']);

/**
 * Ctrl held with a letter on your keyboard, for a terminal: `type(code, e)`
 * gets the control code its CTRL and that key send, the letter's code & 0x1f
 * (^C 3, ^D 4 end of file, ^Q 17 X-ON, ^S 19 X-OFF, ^U 21 kill the line); Ctrl
 * with [ \ ] gives ESC, FS and GS. The stage delivers Ctrl keys only to
 * handlers that ask for them (`ctrl: true`), and these are registered for
 * those keys alone, so the browser keeps Ctrl with everything else (zoom,
 * tabs); Ctrl+R and Ctrl+Shift stay the browser's. Returns a function that
 * drops them (the stage drops them anyway on reset).
 */
export function bindCtrlKeys(stage: Stage, type: (code: number, e: KeyboardEvent) => void): () => void {
  const offs = CTRL_KEY_NAMES.map((name) =>
    stage.keys.on(name, {
      ctrl: true,
      down: (e) => {
        if (!e.ctrlKey || e.key.length !== 1) return;
        type(e.key.toUpperCase().charCodeAt(0) & 0x1f, e);
      },
    }),
  );
  return () => {
    for (const off of offs) off();
  };
}
