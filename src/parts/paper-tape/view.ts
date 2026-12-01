/**
 * Paper tape's look: a strip with its rows of holes (real holes: you can see
 * the table through them) and the small feed holes off-centre, so it can be
 * read by eye; the punch with its pins and die; the reader with its sensing
 * pins and sprocket. No station logic: they pose from the models.
 *
 * A strip lies flat (in the x–z plane), its rows running along +x. Channel 1
 * is on the −z edge (away from you).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import type { PaperTape, TapePunch, TapeReader } from './model';

const PX = 8000; // canvas pixels per metre

export interface TapeStripOptions {
  /** Rows shown at once. */
  rows: number;
  name?: string;
  /** Highlight one row (the one under the pins). */
  highlight?: () => number | null;
}

/** A strip of tape showing a window of rows; call `show(first, offset)` to slide it. */
export class TapeStrip {
  readonly mesh: THREE.Mesh;
  readonly object = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private key = '';
  readonly length: number;
  readonly width: number;

  constructor(
    private shown: PaperTape,
    private readonly o: TapeStripOptions,
  ) {
    const f = shown.format;
    this.width = f.widthMm / 1000;
    this.length = (o.rows * f.pitchMm) / 1000;
    this.canvas.width = Math.round(this.length * PX);
    this.canvas.height = Math.round(this.width * PX);
    this.g = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({ map: this.texture, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(this.length, this.width), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.object.name = o.name ?? 'paper tape';
    this.object.add(this.mesh);
  }

  /** The tape this strip shows. */
  get tape(): PaperTape {
    return this.shown;
  }

  setTape(t: PaperTape): void {
    this.shown = t;
    this.key = '';
  }

  /** Draw rows first … first + rows − 1, slid by `offset` rows toward −x. Row `first` is at the strip's −x end. */
  show(first: number, offset = 0): void {
    const tape = this.shown;
    const hl = this.o.highlight?.() ?? null;
    const key = `${tape.version}|${tape.length}|${first}|${offset.toFixed(3)}|${hl}`;
    if (key === this.key) return;
    this.key = key;
    const f = tape.format;
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const pitch = (f.pitchMm / 1000) * PX;
    g.clearRect(0, 0, W, H);
    // the paper: only where there is tape
    const startX = Math.max(0, (-first - offset) * pitch);
    const endX = Math.min(W, (tape.length - first - offset) * pitch);
    if (endX > startX) {
      g.fillStyle = '#ece2bd';
      g.fillRect(startX, 0, endX - startX, H);
      // channel positions across the tape: holes on a 0.1 in pitch, the feed hole between two channels
      const across = (k: number) => {
        const slots = f.channels + 1;
        const pos = k < 0 ? f.feedAfter : k < f.feedAfter ? k : k + 1;
        return (H - (slots - 1) * pitch) / 2 + pos * pitch;
      };
      const rCode = ((f.codeHoleMm / 1000) * PX) / 2;
      const rFeed = ((f.feedHoleMm / 1000) * PX) / 2;
      g.globalCompositeOperation = 'destination-out';
      for (let i = -1; i < this.o.rows + 2; i++) {
        const row = first + i;
        if (row < 0 || row >= tape.length) continue;
        const x = (i + 0.5 - offset) * pitch;
        if (x < -pitch || x > W + pitch) continue;
        g.beginPath();
        g.arc(x, across(-1), rFeed, 0, Math.PI * 2);
        g.fill();
        const holes = tape.holes(row);
        for (let k = 0; k < holes.length; k++) {
          if (!holes[k]) continue;
          g.beginPath();
          g.arc(x, across(k), rCode, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.globalCompositeOperation = 'source-over';
      if (hl !== null && hl >= first - 1 && hl < first + this.o.rows + 1) {
        const x = (hl - first + 0.5 - offset) * pitch;
        g.strokeStyle = 'rgba(111, 211, 255, 0.95)';
        g.lineWidth = Math.max(2, pitch * 0.12);
        g.strokeRect(x - pitch / 2, 1, pitch, H - 2);
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

/**
 * The tape itself is the carried part (spec 1.3, 'paper-tape', born at A5): the punch and the
 * reader are machines that use it. Clicking the strip in Inside shows the tape's card.
 */
function tagTape(stage: Stage, strip: TapeStrip): void {
  stage.tagPart(strip.object, 'paper-tape', () => {
    const t = strip.tape;
    return {
      rows: t.length,
      'tape length': `${Math.round(t.lengthMm)} mm`,
      'holes across': t.format.channels,
      'last row': t.length ? t.rowText(t.length - 1) : '—',
    };
  });
}

export interface PunchViewOptions {
  name?: string;
  /** Rows of punched tape shown coming out of the punch. */
  rows?: number;
}

export interface PunchView extends PartView {
  readonly strip: TapeStrip;
}

/** The tape punch: its die at x = 0, the body to the right, the punched tape coming out to the left (−x). */
export function buildPunchView(stage: Stage, punch: TapePunch, o: PunchViewOptions = {}): PunchView {
  const group = new THREE.Group();
  group.name = o.name ?? 'punch';
  const f = punch.tape.format;
  const pitch = f.pitchMm / 1000;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.09), mat('enamel-grey'));
  body.position.set(0.056, 0.035, 0);
  body.castShadow = true;
  body.userData.casing = true;
  group.add(body);
  const die = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.03), mat('steel'));
  die.position.set(0, 0.005, 0);
  group.add(die);
  const pins: THREE.Mesh[] = [];
  const pinMat = mat('nickel');
  const hotMat = new THREE.MeshStandardMaterial({ color: 0xd4d6d8, metalness: 0.8, roughness: 0.3, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0.9 });
  for (let k = 0; k < f.channels; k++) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.014, 8), pinMat);
    const z = (k + (k >= f.feedAfter ? 1 : 0) - f.channels / 2) * pitch;
    pin.position.set(0, 0.02, z);
    pins.push(pin);
    group.add(pin);
  }
  const rows = o.rows ?? 40;
  const strip = new TapeStrip(punch.tape, { rows, name: 'punched tape' });
  strip.object.position.set(-strip.length / 2, 0.0105, 0);
  group.add(strip.object);
  tagTape(stage, strip);
  stage.tagPart(group, punch.partId, () => ({
    punch: punch.on ? 'on' : 'off',
    'rows punched': punch.count,
    'last row': punch.tape.length ? punch.tape.rowText(punch.tape.length - 1) : '—',
    'tape length': `${Math.round(punch.tape.lengthMm)} mm`,
  }));
  let inside = false;
  return {
    partId: punch.partId,
    object: group,
    strip,
    update() {
      if (strip.tape !== punch.tape) strip.setTape(punch.tape);
      const p = punch.pins.at();
      const code = punch.current ?? 0;
      pins.forEach((pin, k) => {
        const on = ((code >> k) & 1) === 1;
        pin.position.y = 0.02 - (on ? p : 0) * 0.012;
        pin.material = inside && on && p > 0.1 ? hotMat : pinMat;
      });
      // the newest row at the die, older rows out to the left
      const fed = punch.feed.at();
      const whole = Math.floor(fed);
      strip.show(whole - rows, fed - whole);
    },
    setInside(on) {
      inside = on;
    },
    state: () => ({ rows: punch.count }),
    dispose() {
      strip.dispose();
      hotMat.dispose();
    },
  };
}

export interface ReaderViewOptions {
  name?: string;
  /** Rows shown either side of the pins. */
  before?: number;
  after?: number;
}

export interface ReaderView extends PartView {
  /** The strip in the reader (null until a tape is loaded). */
  strip(): TapeStrip | null;
}

/** The tape reader (transmitter-distributor): a block with a tape guide, sensing pins and a sprocket; the tape runs through left to right. */
export function buildReaderView(stage: Stage, reader: TapeReader, o: ReaderViewOptions = {}): ReaderView {
  const group = new THREE.Group();
  group.name = o.name ?? 'reader';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.1), mat('enamel-grey'));
  body.position.set(0, 0.025, 0);
  body.castShadow = true;
  body.userData.casing = true;
  group.add(body);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.005, 0.032), mat('steel'));
  lid.position.set(-0.014, 0.0585, 0);
  group.add(lid);
  const sprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.004, 16), mat('brass'));
  sprocket.position.set(0.016, 0.052, 0.0);
  group.add(sprocket);
  const before = o.before ?? 22;
  const after = o.after ?? 22;
  const pinMat = mat('nickel');
  const hotMat = new THREE.MeshStandardMaterial({ color: 0xd4d6d8, metalness: 0.8, roughness: 0.3, emissive: new THREE.Color(FLOW.mark), emissiveIntensity: 0.9 });
  const pins: THREE.Mesh[] = [];
  for (let k = 0; k < 8; k++) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.01, 8), pinMat);
    pin.visible = false;
    pins.push(pin);
    group.add(pin);
  }
  let strip: TapeStrip | null = null;
  stage.tagPart(group, reader.partId, () => ({
    reading: reader.running ? 'yes' : 'no',
    row: reader.position + 1,
    'under the pins': reader.tape ? reader.tape.rowText(reader.position) : '—',
    'rows left': reader.remaining,
    'rows read': reader.count,
  }));
  let inside = false;
  return {
    partId: reader.partId,
    object: group,
    strip: () => strip,
    update() {
      const t = reader.tape;
      if (t && (!strip || strip.tape !== t)) {
        if (!strip) {
          strip = new TapeStrip(t, { rows: before + after, name: 'tape in the reader', highlight: () => (reader.running || reader.current !== null ? reader.position : null) });
          strip.object.position.set(0, 0.0515, 0);
          group.add(strip.object);
          tagTape(stage, strip);
        } else strip.setTape(t);
        const f = t.format;
        pins.forEach((pin, k) => {
          pin.visible = k < f.channels;
          const z = (k + (k >= f.feedAfter ? 1 : 0) - f.channels / 2) * (f.pitchMm / 1000);
          pin.position.set(0, 0.048, z);
        });
      }
      if (!strip || !t) return;
      strip.object.visible = true;
      const travel = reader.travel.at();
      const whole = Math.floor(travel);
      strip.show(whole - before, travel - whole);
      sprocket.rotation.y = travel * 0.9;
      const p = reader.pins.at();
      const code = reader.current ?? 0;
      pins.forEach((pin, k) => {
        if (k >= t.channels) return;
        const through = ((code >> k) & 1) === 1;
        pin.position.y = 0.046 + p * (through ? 0.012 : 0.004);
        pin.material = inside && through && p > 0.5 ? hotMat : pinMat;
      });
    },
    setInside(on) {
      inside = on;
    },
    state: () => ({ row: reader.position }),
    dispose() {
      strip?.dispose();
      hotMat.dispose();
    },
  };
}
