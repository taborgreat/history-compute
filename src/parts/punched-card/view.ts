/**
 * The punched card's look. Reusable pieces, no station logic:
 *
 *  CardView     one card of any format with real holes (you see through them), its printed
 *               face (IBM), peg and lacing holes (Jacquard); positions can be marked (a ring
 *               where a needle or pin is touching, a colour where a hole was just felt)
 *  DeckView     a stack of cards lying on the table, the top card showing
 *  ChainView    a run of cards from a deck, posed by the station along its own path (a
 *               Jacquard chain over its cylinder, an IBM deck through a feed)
 *  PunchView    a bench punch: die plate, stripper plate, the card between, a punch that
 *               strikes over the hole being cut (poses from a CardPunch)
 *  ReaderView   a pin box over a card (all at once, Hollerith's press) or a line of brushes
 *               the card passes under (row by row, IBM), posed from a CardReader
 *
 * A CardView stands in its own XY plane: long side along x, top edge (row 0) at +y, face
 * toward +z. Lay it on the table with `object.rotation.x = -Math.PI / 2` (then row 0 is at −z).
 * Sizes are real: a Jacquard card for 16 hooks is about 61 × 59 mm, an IBM card 187 × 83 mm.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { defineMaterial, FLOW, mat } from '../materials';
import type { CardFormat } from './formats';
import type { CardDeck, CardPunch, CardReader, PunchedCard } from './model';

defineMaterial('card-die-steel', { color: 0x8d9399, metalness: 0.85, roughness: 0.35 });
defineMaterial('card-stack', { color: 0xd8c9a4, metalness: 0, roughness: 0.9 });

/** A card's size in metres: [length (x), width (y)]. */
export function cardSize(f: CardFormat): [number, number] {
  return [f.lengthMm / 1000, f.widthMm / 1000];
}

/** Position (row, col) on a card's face in its own XY plane, metres from the card's centre (+y is the top edge). */
export function positionOnCard(f: CardFormat, row: number, col: number): THREE.Vector2 {
  const p = f.holeAt(row, col);
  return new THREE.Vector2(p.x / 1000 - f.lengthMm / 2000, f.widthMm / 2000 - p.y / 1000);
}

export interface FaceOptions {
  /** Canvas pixels per mm (default: 10 for loom cards, 6 for others). */
  pxPerMm?: number;
  /** Mark positions: a CSS colour for a ring round that position, or null. Called on every redraw. */
  mark?: (index: number) => string | null;
  /** Something that changes the marks (redraw when it changes). */
  markKey?: () => string;
  /** Write the card's label on its face, at the top left (default: on loom cards only). */
  label?: boolean;
  /**
   * Writing on the card's face: a string, or a function of the card shown (null for none),
   * redrawn when it changes. On an IBM card it is printed along the top edge, each character over
   * its column from column 1, as a printing keypunch prints what it punches (one line, as many
   * characters as the card has columns); on any other card it is written in ink across the face
   * from the top left, a line for each '\n', long lines wrapped (a telegram written on its card).
   */
  text?: string | ((card: PunchedCard) => string | null);
}

/** The writing `o.text` asks for on this card ('' for none). */
export function faceText(o: FaceOptions, card: PunchedCard): string {
  return (typeof o.text === 'function' ? o.text(card) : o.text) ?? '';
}

/** Words of `text` in lines no wider than `width` pixels in the context's current font. */
function wrapLines(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** Draw a card's face on a 2D canvas the size of the card (holes are transparent). */
export function drawCardFace(g: CanvasRenderingContext2D, card: PunchedCard, ppm: number, o: FaceOptions = {}): void {
  const f = card.format;
  const W = g.canvas.width;
  const H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  g.save();
  // the stock, with the corner cut
  g.beginPath();
  const cut = 6 * ppm;
  if (f.cornerCut === 'top-left') {
    g.moveTo(cut, 0);
    g.lineTo(W, 0);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.lineTo(0, cut * 0.6);
  } else if (f.cornerCut === 'top-right') {
    g.moveTo(0, 0);
    g.lineTo(W - cut, 0);
    g.lineTo(W, cut * 0.6);
    g.lineTo(W, H);
    g.lineTo(0, H);
  } else g.rect(0, 0, W, H);
  g.closePath();
  g.fillStyle = f.stock;
  g.fill();
  // a little tone so it reads as card, not plastic
  g.fillStyle = 'rgba(120, 90, 50, 0.06)';
  for (let i = 0; i < 40; i++) g.fillRect(((i * 97) % 100) / 100 * W, 0, 1.5, H);
  // printing
  if (f.printed && f.kind === 'ibm') {
    g.fillStyle = 'rgba(70, 60, 40, 0.55)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.max(6, Math.round(2.1 * ppm))}px "Courier New", monospace`;
    for (let c = 0; c < f.cols; c++) {
      for (let r = 2; r < f.rows; r++) {
        const p = f.holeAt(r, c);
        g.fillText(f.rowLabels[r], p.x * ppm, p.y * ppm);
      }
    }
    g.font = `${Math.max(5, Math.round(1.3 * ppm))}px "Courier New", monospace`;
    for (let c = 0; c < f.cols; c += 1) {
      const p = f.holeAt(f.rows - 1, c);
      g.fillText(String(c + 1), p.x * ppm, (p.y + 3.6) * ppm);
      const q = f.holeAt(2, c);
      g.fillText(String(c + 1), q.x * ppm, (q.y + 3.2) * ppm);
    }
  }
  const labelled = (o.label ?? f.kind === 'jacquard') && !!card.label;
  if (labelled) {
    g.fillStyle = 'rgba(60, 40, 20, 0.7)';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.font = `${Math.max(8, Math.round(3.2 * ppm))}px Georgia, serif`;
    g.fillText(card.label, 9 * ppm, 1.2 * ppm);
  }
  // writing: a printing keypunch's line along an IBM card's top edge, or ink across any other card
  const text = faceText(o, card);
  if (text && f.kind === 'ibm') {
    const line = text.split('\n')[0].slice(0, f.cols);
    g.fillStyle = 'rgba(25, 25, 30, 0.85)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.max(6, Math.round(2.4 * ppm))}px "Courier New", monospace`;
    // midway between the top edge and the top of the first row's holes
    const y = (f.holeAt(0, 0).y - f.hole.acrossMm / 2) / 2;
    for (let c = 0; c < line.length; c++) if (line[c] !== ' ') g.fillText(line[c], f.holeAt(0, c).x * ppm, y * ppm);
  } else if (text) {
    const size = 3.2;
    g.fillStyle = 'rgba(28, 32, 72, 0.85)';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.font = `italic ${Math.max(8, Math.round(size * ppm))}px Georgia, serif`;
    const x = 9;
    let y = labelled ? 1.2 + size * 1.4 : 1.2;
    for (const para of text.split('\n'))
      for (const line of wrapLines(g, para, (f.lengthMm - x - 3) * ppm)) {
        if (y + size > f.widthMm - 0.5) break;
        g.fillText(line, x * ppm, y * ppm);
        y += size * 1.3;
      }
  }
  // marks under the holes (rings stay visible round a hole and on card)
  if (o.mark) {
    for (let i = 0; i < card.positions; i++) {
      const colour = o.mark(i);
      if (!colour) continue;
      const [r, c] = card.rc(i);
      const p = f.holeAt(r, c);
      g.strokeStyle = colour;
      g.lineWidth = Math.max(2, 0.6 * ppm);
      g.beginPath();
      g.arc(p.x * ppm, p.y * ppm, (Math.max(f.hole.alongMm, f.hole.acrossMm) / 2 + 1.1) * ppm, 0, Math.PI * 2);
      g.stroke();
    }
  }
  // the holes: cut right through (with an opaque fill, whatever the printing last left in fillStyle)
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  for (let i = 0; i < card.positions; i++) {
    if (!card.hasAt(i)) continue;
    const [r, c] = card.rc(i);
    const p = f.holeAt(r, c);
    g.beginPath();
    if (f.hole.shape === 'round') g.arc(p.x * ppm, p.y * ppm, (f.hole.alongMm / 2) * ppm, 0, Math.PI * 2);
    else g.rect((p.x - f.hole.alongMm / 2) * ppm, (p.y - f.hole.acrossMm / 2) * ppm, f.hole.alongMm * ppm, f.hole.acrossMm * ppm);
    g.fill();
  }
  for (const e of f.extraHoles) {
    g.beginPath();
    g.arc(e.x * ppm, e.y * ppm, (e.d / 2) * ppm, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** One card, with real holes. */
export class CardView implements PartView {
  readonly partId = 'punched-card';
  readonly object = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardMaterial;
  private key = '';
  private ppm: number;
  private fmt: CardFormat;

  constructor(
    private shown: PunchedCard | null,
    private readonly o: FaceOptions & { format?: CardFormat; name?: string } = {},
  ) {
    const f = shown?.format ?? o.format;
    if (!f) throw new Error('CardView needs a card or a format');
    this.fmt = f;
    this.ppm = o.pxPerMm ?? (f.kind === 'jacquard' ? 10 : 6);
    this.canvas.width = Math.max(2, Math.round(f.lengthMm * this.ppm));
    this.canvas.height = Math.max(2, Math.round(f.widthMm * this.ppm));
    this.g = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new THREE.MeshStandardMaterial({ map: this.texture, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
    const [w, h] = cardSize(f);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.object.name = o.name ?? 'punched card';
    this.object.add(this.mesh);
    this.update();
  }

  get card(): PunchedCard | null {
    return this.shown;
  }

  get format(): CardFormat {
    return this.fmt;
  }

  setCard(card: PunchedCard | null): void {
    if (card === this.shown) return;
    this.shown = card;
    this.key = '';
    this.update();
  }

  /** Redraw if the card (or the marks, or the writing) changed. */
  update(): void {
    const c = this.shown;
    this.object.visible = !!c;
    if (!c) return;
    const key = `${c.id}:${c.version}:${this.o.markKey?.() ?? ''}${this.o.text ? `:${faceText(this.o, c)}` : ''}`;
    if (key === this.key) return;
    this.key = key;
    drawCardFace(this.g, c, this.ppm, this.o);
    this.texture.needsUpdate = true;
  }

  setInside(_on: boolean): void {}

  state(): Record<string, string | number | boolean> {
    const c = this.shown;
    if (!c) return { card: 'none' };
    const s: Record<string, string | number | boolean> = { card: c.label || `#${c.id}`, format: c.format.name, holes: c.count };
    if (c.patches) s.patches = c.patches;
    if (c.format.kind === 'ibm') s.reads = c.ibmText().trimEnd();
    return s;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}

/** A stack of cards lying flat (long side along x), the top card face up. */
export class DeckView implements PartView {
  readonly partId = 'punched-card';
  readonly object = new THREE.Group();
  readonly top: CardView;
  private readonly stack: THREE.Mesh;
  private shownVersion = -1;

  constructor(
    private readonly deck: CardDeck,
    format: CardFormat,
    private readonly o: {
      name?: string;
      /** Which card shows on top (default the first). */ topIndex?: () => number;
      maxHeight?: number;
      /** The top card's face: writing, label, marks (FaceOptions). */ face?: FaceOptions;
    } = {},
  ) {
    this.object.name = o.name ?? 'card deck';
    const [w, h] = cardSize(format);
    this.stack = new THREE.Mesh(new THREE.BoxGeometry(w, 1, h), mat('card-stack'));
    this.stack.castShadow = true;
    this.stack.receiveShadow = true;
    this.object.add(this.stack);
    this.top = new CardView(deck.at(0) ?? null, { ...o.face, format });
    this.top.object.rotation.x = -Math.PI / 2;
    this.object.add(this.top.object);
    this.update();
  }

  update(): void {
    const n = this.deck.length;
    const t = this.top.format.thicknessMm / 1000;
    const height = Math.min(this.o.maxHeight ?? 0.2, Math.max(0, n - 1) * t);
    if (this.shownVersion !== this.deck.version) {
      this.shownVersion = this.deck.version;
      this.stack.visible = n > 1;
      this.stack.scale.y = Math.max(1e-4, height);
      this.stack.position.y = height / 2;
    }
    this.top.setCard(this.deck.at(this.o.topIndex?.() ?? 0) ?? null);
    this.top.object.position.y = height + 0.0003;
    this.top.update();
  }

  setInside(_on: boolean): void {}

  state(): Record<string, string | number | boolean> {
    return { cards: this.deck.length, holes: this.deck.holes, laced: this.deck.laced, loop: this.deck.loop };
  }

  dispose(): void {
    this.top.dispose();
    this.stack.geometry.dispose();
  }
}

/**
 * A run of cards from a deck, each a CardView, posed every frame by the
 * station: `show(first, place)` puts card `first + k` in slot k, and
 * `place(k, object)` sets that object's position and rotation.
 */
export class ChainView {
  readonly object = new THREE.Group();
  readonly views: CardView[] = [];

  constructor(
    private readonly deck: CardDeck,
    format: CardFormat,
    slots: number,
    o: FaceOptions & { name?: string } = {},
  ) {
    this.object.name = o.name ?? 'card chain';
    for (let k = 0; k < slots; k++) {
      const v = new CardView(null, { ...o, format });
      this.views.push(v);
      this.object.add(v.object);
    }
  }

  /** Show cards first … first + slots − 1 (a looped chain wraps round; slots past the end are hidden). */
  show(first: number, place: (slot: number, obj: THREE.Object3D, card: PunchedCard) => void): void {
    this.views.forEach((v, k) => {
      const i = first + k;
      const card = i < 0 && !this.deck.loop ? undefined : this.deck.at(i);
      v.setCard(card ?? null);
      if (card) place(k, v.object, card);
      v.update();
    });
  }

  dispose(): void {
    for (const v of this.views) v.dispose();
  }
}

// --- a bench punch -----------------------------------------------------------------------------------

export interface PunchView extends PartView {
  readonly card: CardView;
}

/**
 * A bench punch: a die plate and a stripper plate (both drilled for every
 * position), the card between them, and a punch over the hole being cut that
 * strikes down through it. Lies on the table, the card's long side along x.
 */
export function buildPunchView(stage: Stage, punch: CardPunch, format: CardFormat, o: { name?: string } = {}): PunchView {
  const g = new THREE.Group();
  g.name = o.name ?? 'card punch';
  const [w, h] = cardSize(format);
  const pad = 0.012;
  const die = new THREE.Mesh(new THREE.BoxGeometry(w + pad * 2, 0.012, h + pad * 2), mat('card-die-steel'));
  die.position.y = 0.006;
  die.castShadow = true;
  die.receiveShadow = true;
  g.add(die);
  const card = new CardView(punch.card, { format });
  card.object.rotation.x = -Math.PI / 2;
  card.object.position.y = 0.0125;
  g.add(card.object);
  // the stripper plate: a frame over the card (see-through in the Inside lens)
  const stripper = new THREE.Mesh(new THREE.BoxGeometry(w + pad * 2, 0.004, h + pad * 2), mat('card-die-steel'));
  stripper.position.y = 0.0155;
  stripper.userData.casing = true;
  g.add(stripper);
  // drilled guide holes in the stripper, drawn as dark dots
  const dotGeo = new THREE.CircleGeometry(Math.max(format.hole.alongMm, format.hole.acrossMm) / 2000, 10);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  for (let r = 0; r < format.rows; r++)
    for (let c = 0; c < format.cols; c++) {
      const p = positionOnCard(format, r, c);
      const d = new THREE.Mesh(dotGeo, dotMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(p.x, 0.0176, -p.y);
      d.userData.casing = true;
      g.add(d);
    }
  // the punch: a steel rod over the aimed position, with a mushroom head for the mallet
  const rod = new THREE.Group();
  const shank = new THREE.Mesh(new THREE.CylinderGeometry(format.hole.alongMm / 2000, format.hole.alongMm / 2000, 0.06, 10), mat('steel'));
  shank.position.y = 0.03;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.008, 14), mat('steel'));
  cap.position.y = 0.064;
  rod.add(shank, cap);
  rod.traverse((m) => ((m as THREE.Mesh).castShadow = true));
  g.add(rod);
  stage.tagPart(g, 'card-punch', () => ({ 'holes punched': punch.holes, strokes: punch.strokes, 'cards finished': punch.cards, 'waiting': punch.queued }));
  return {
    partId: 'card-punch',
    object: g,
    card,
    update() {
      card.setCard(punch.card);
      card.update();
      const p = positionOnCard(format, punch.aimRow.at(), punch.aimCol.at());
      rod.position.set(p.x, 0.0175 + 0.03 * (1 - punch.head.at()) - 0.004 * punch.head.at(), -p.y);
    },
    setInside() {},
    state: () => ({ holes: punch.holes, cards: punch.cards }),
    dispose() {
      card.dispose();
      dotGeo.dispose();
      dotMat.dispose();
    },
  };
}

// --- a reader ---------------------------------------------------------------------------------------------

export interface ReaderView extends PartView {
  readonly card: CardView;
}

/**
 * A reader lying on the table, the card's long side along x. 'pins': a box of
 * spring pins, one over every position, comes down on the card all at once; a
 * pin over a hole goes through (drawn longer, lit in the Inside lens).
 * 'brushes': a bar of brushes, one per column, across the card; the card slides
 * under it from −y to +y, one row at a time (IBM: nine edge first).
 */
export function buildReaderView(stage: Stage, reader: CardReader, format: CardFormat, o: { name?: string; look?: 'pins' | 'brushes' } = {}): ReaderView {
  const g = new THREE.Group();
  g.name = o.name ?? 'card reader';
  const look = o.look ?? (reader.spec.mode === 'all-at-once' ? 'pins' : 'brushes');
  const [w, h] = cardSize(format);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.01, h + 0.03), mat('enamel-black'));
  bed.position.y = 0.005;
  bed.receiveShadow = true;
  g.add(bed);
  const card = new CardView(reader.current, { format });
  card.object.rotation.x = -Math.PI / 2;
  card.object.position.y = 0.0102;
  g.add(card.object);
  const pinMats = new Map<string, THREE.MeshStandardMaterial>();
  const pinMat = (key: string, color: number, emissive = 0) => {
    let m = pinMats.get(key);
    if (!m) pinMats.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: 0.8, roughness: 0.35, emissive, emissiveIntensity: emissive ? 1 : 0 })));
    return m;
  };
  let inside = false;
  const pins: { mesh: THREE.Mesh; index: number }[] = [];
  const head = new THREE.Group();
  g.add(head);
  if (look === 'pins') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.025, h + 0.02), mat('brass-dark'));
    box.position.y = 0.035;
    box.castShadow = true;
    box.userData.casing = true;
    head.add(box);
    const r = Math.min(format.hole.alongMm, format.hole.acrossMm) / 2000 * 0.8;
    const geo = new THREE.CylinderGeometry(r, r, 0.03, 8);
    for (let row = 0; row < format.rows; row++)
      for (let col = 0; col < format.cols; col++) {
        const p = positionOnCard(format, row, col);
        const m = new THREE.Mesh(geo, pinMat('steel', 0xa9adb3));
        m.position.set(p.x, 0.015, -p.y);
        head.add(m);
        pins.push({ mesh: m, index: col * format.rows + row });
      }
  } else {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.012, 0.01), mat('brass-dark'));
    bar.position.y = 0.022;
    bar.castShadow = true;
    head.add(bar);
    const geo = new THREE.BoxGeometry(Math.max(0.0008, (format.hole.alongMm / 1000) * 0.6), 0.01, 0.002);
    for (let col = 0; col < format.cols; col++) {
      const p = positionOnCard(format, 0, col);
      const m = new THREE.Mesh(geo, pinMat('bronze', 0xb5864a));
      m.position.set(p.x, 0.013, 0);
      head.add(m);
      pins.push({ mesh: m, index: col });
    }
  }
  stage.tagPart(g, 'card-reader', () => ({
    'cards read': reader.count,
    reading: reader.current?.label || (reader.current ? `#${reader.current.id}` : '—'),
    ...(reader.running ? { 'cards left': reader.remaining === Infinity ? 'an endless chain' : reader.remaining } : {}),
  }));
  return {
    partId: 'card-reader',
    object: g,
    card,
    update() {
      const c = reader.current;
      card.setCard(c);
      card.update();
      const down = reader.pins.at();
      if (look === 'pins') {
        head.position.y = 0.012 * (1 - down);
        for (const p of pins) {
          const through = !!c && c.hasAt(p.index) && down > 0.6;
          p.mesh.position.y = through ? 0.005 : 0.015 + 0.002 * down;
          p.mesh.material = through && inside ? pinMat('lit', FLOW.mark, FLOW.mark) : pinMat('steel', 0xa9adb3);
        }
      } else {
        // the card slides under the brushes: the row under the bar is the one being sensed
        const travel = reader.travel.at();
        const frac = travel - Math.floor(travel);
        card.object.position.z = (frac - 0.5) * h * 1.6;
        for (const p of pins) {
          const row = Math.round((card.object.position.z / h + 0.5) * (format.rows - 1));
          const touch = !!c && down > 0.5 && c.has(Math.max(0, Math.min(format.rows - 1, row)), p.index);
          p.mesh.material = touch && inside ? pinMat('lit', FLOW.mark, FLOW.mark) : pinMat('bronze', 0xb5864a);
        }
      }
    },
    setInside(on) {
      inside = on;
    },
    state: () => ({ read: reader.count }),
    dispose() {
      card.dispose();
      for (const m of pinMats.values()) m.dispose();
    },
  };
}
