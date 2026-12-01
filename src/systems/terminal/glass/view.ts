/**
 * A glass terminal in 3D: its cabinet, the tube with the screen drawn dot by
 * dot from screen memory through the character ROM (the glyphs part), the
 * keyboard (the keyboard part), the lights, and, opened up, the tube's neck,
 * the logic board and the character ROM shown as its grid of dots.
 *
 *   const v = buildGlassTerminalView({ stage, audio, sim }, vt100, { name: 'your terminal' });
 *   stage.root.add(v.object);          // origin: the middle of its foot, facing +z
 *   const keys = bindGlassKeys(stage, sim, vt100);
 *   // every frame: keys.frame(); v.update();   on mode change: v.setInside(on)
 *
 * The screen is painted from the terminal's state at sim.now: each text row's
 * codes are looked up in the ROM one scan at a time, each dot stretched as
 * the VT100's video did, with the attributes (bold brighter, underline on the
 * ninth scan, reverse over the whole cell, blink) and the blinking cursor.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { AudioEngine } from '../../../contracts/view';
import type { Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';
import { Bitmap } from '../../../parts/glyphs/bitmap';
import { rasterRomScreen, romAddress, romByte, romGlyphRows, type RomTextRow } from '../../../parts/glyphs/rom';
import { paintDotGrid } from '../../../parts/glyphs/view';
import { bindCtrlKeys, buildKeyboardView, InputClock, type KeyboardView } from '../../../parts/keyboard/view';
import { defineMaterial, mat } from '../../../parts/materials';
import { glassStrokesFor, type GlassStroke } from './typist';
import type { GlassTerminal } from './terminal';

defineMaterial('vt-putty', { color: 0xd8ccb2, metalness: 0.02, roughness: 0.55 });
defineMaterial('vt-bezel', { color: 0x2b211b, metalness: 0.1, roughness: 0.4 });
defineMaterial('vt52-body', { color: 0xc9c4b8, metalness: 0.05, roughness: 0.5 });
defineMaterial('vt05-body', { color: 0x9aa3a6, metalness: 0.08, roughness: 0.5 });
defineMaterial('vt-board', { color: 0x2f6b3c, metalness: 0.1, roughness: 0.6 });
defineMaterial('vt-chip', { color: 0x1c1c1f, metalness: 0.2, roughness: 0.45 });

export interface GlassViewOptions {
  /** Object name (version glow, tour). Default the terminal's kind ('vt100'). */
  name?: string;
  /** Let the pointer press its keys (default true). */
  interactive?: boolean;
  /** Sound volume, 0–1 (keyclick, bell). Default 0.5. */
  volume?: number;
  /** Label the boards' chips in the Inside lens (default true; turn off for a second terminal). */
  insideLabels?: boolean;
}

export interface GlassView {
  readonly object: THREE.Group;
  /** The screen's mesh (named 'screen'). */
  readonly screen: THREE.Mesh;
  readonly keyboard: KeyboardView;
  /** The character ROM chip (named 'char-rom'), tagged as the glyphs part. */
  readonly rom: THREE.Object3D;
  /** Positions for camera views, in the view's own space. */
  readonly spots: { screen: THREE.Vector3; keyboard: THREE.Vector3; rom: THREE.Vector3; romFacing: THREE.Vector3; eye: THREE.Vector3 };
  update(): void;
  setInside(on: boolean): void;
  dispose(): void;
}

interface Shape {
  /** The cabinet's width, height, depth. */
  w: number;
  h: number;
  d: number;
  /** The text area on the tube, m, and its centre's height. */
  sw: number;
  sh: number;
  sy: number;
  /** The keyboard sits in front (detached) or in the cabinet's front shelf. */
  detached: boolean;
  body: string;
  bezel: string;
}

const SHAPES: Record<GlassTerminal['kind'], Shape> = {
  // VT100: about 18 in wide, 14 in high, 20 in deep; a 12-inch tube; the keyboard on its own cord
  vt100: { w: 0.457, h: 0.36, d: 0.5, sw: 0.216, sh: 0.135, sy: 0.205, detached: true, body: 'vt-putty', bezel: 'vt-bezel' },
  // VT52: one piece, keyboard in front: about 21 in wide, 14 in high, 27 in deep
  vt52: { w: 0.533, h: 0.36, d: 0.69, sw: 0.216, sh: 0.135, sy: 0.245, detached: false, body: 'vt52-body', bezel: 'vt-bezel' },
  // VT05: one piece, its display 10 1/8 × 7 5/8 in
  vt05: { w: 0.56, h: 0.46, d: 0.72, sw: 0.257, sh: 0.194, sy: 0.3, detached: false, body: 'vt05-body', bezel: 'enamel-black' },
};

/** Phosphor colours (white, P4), as 0xAABBGGRR for the ImageData. */
const RGBA = (r: number, g: number, b: number) => (255 << 24) | (b << 16) | (g << 8) | r;
const BG = RGBA(6, 9, 10);

const NORMAL = RGBA(214, 232, 226);
const BRIGHT = RGBA(255, 255, 250);

const GAP_NORMAL = RGBA(120, 132, 128);
const GAP_BRIGHT = RGBA(150, 156, 152);
const BEAM = RGBA(255, 220, 150);

/** Cursor and blinking characters: the cursor about once a second, blinking characters about half as fast. */
const CURSOR_PERIOD: Time = 1_000_000;
const BLINK_PERIOD: Time = 2_000_000;
/** VT100 video timing for the Inside beam: 60 fields a second, 262 scans a field, 240 shown. */
const FIELD: Time = 1e6 / 60;
const SCANS_PER_FIELD = 262;

export function buildGlassTerminalView(ctx: { stage: Stage; audio: AudioEngine; sim: Sim }, term: GlassTerminal, o: GlassViewOptions = {}): GlassView {
  const { stage, audio, sim } = ctx;
  const S = SHAPES[term.kind];
  const g = new THREE.Group();
  g.name = o.name ?? term.kind;
  const casings: THREE.Object3D[] = [];
  const insideOnly: THREE.Object3D[] = [];

  // ---- the cabinet --------------------------------------------------------------------------------------------------
  const cab = new THREE.Group();
  cab.name = `${term.kind}-cabinet`;
  const body = new THREE.Mesh(new THREE.BoxGeometry(S.w, S.h, S.d), mat(S.body));
  body.position.set(0, S.h / 2, S.detached ? -S.d / 2 : -S.d / 2 + 0.06);
  body.castShadow = true;
  body.receiveShadow = true;
  body.userData.casing = true;
  cab.add(body);
  casings.push(body);
  const frontZ = body.position.z + S.d / 2;
  // the front: a dark bezel with a window for the tube
  const bw = S.sw + 0.036;
  const bh = S.sh + 0.04;
  const bezelShape = new THREE.Shape();
  bezelShape.moveTo(-S.w / 2 + 0.012, S.sy - bh / 2 - 0.035);
  bezelShape.lineTo(S.w / 2 - 0.012, S.sy - bh / 2 - 0.035);
  bezelShape.lineTo(S.w / 2 - 0.012, Math.min(S.h - 0.012, S.sy + bh / 2 + 0.035));
  bezelShape.lineTo(-S.w / 2 + 0.012, Math.min(S.h - 0.012, S.sy + bh / 2 + 0.035));
  bezelShape.closePath();
  const hole = new THREE.Path();
  const hr = 0.018;
  hole.moveTo(-bw / 2 + hr, S.sy - bh / 2);
  hole.lineTo(bw / 2 - hr, S.sy - bh / 2);
  hole.quadraticCurveTo(bw / 2, S.sy - bh / 2, bw / 2, S.sy - bh / 2 + hr);
  hole.lineTo(bw / 2, S.sy + bh / 2 - hr);
  hole.quadraticCurveTo(bw / 2, S.sy + bh / 2, bw / 2 - hr, S.sy + bh / 2);
  hole.lineTo(-bw / 2 + hr, S.sy + bh / 2);
  hole.quadraticCurveTo(-bw / 2, S.sy + bh / 2, -bw / 2, S.sy + bh / 2 - hr);
  hole.lineTo(-bw / 2, S.sy - bh / 2 + hr);
  hole.quadraticCurveTo(-bw / 2, S.sy - bh / 2, -bw / 2 + hr, S.sy - bh / 2);
  bezelShape.holes.push(hole);
  const bezel = new THREE.Mesh(new THREE.ExtrudeGeometry(bezelShape, { depth: 0.012, bevelEnabled: false }), mat(S.bezel));
  bezel.position.z = frontZ;
  bezel.castShadow = true;
  bezel.userData.casing = true;
  cab.add(bezel);
  casings.push(bezel);
  // the tube's face: dark glass behind the window
  const faceGlass = new THREE.Mesh(new THREE.PlaneGeometry(bw + 0.004, bh + 0.004), new THREE.MeshStandardMaterial({ color: 0x070a0a, roughness: 0.38, metalness: 0 }));
  faceGlass.position.set(0, S.sy, frontZ + 0.002);
  cab.add(faceGlass);
  g.add(cab);

  // the tube itself (seen Inside): funnel and neck back into the cabinet
  const tube = new THREE.Group();
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(bw * 0.62, 0.03, S.d * 0.45, 24, 1, true), mat('glass'));
  funnel.rotation.x = -Math.PI / 2;
  funnel.position.set(0, S.sy, frontZ - 0.01 - S.d * 0.225);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, S.d * 0.25, 16), mat('glass'));
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, S.sy, frontZ - 0.01 - S.d * 0.45 - S.d * 0.125);
  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.012, 8, 20), mat('copper-coil'));
  yoke.position.set(0, S.sy, frontZ - 0.01 - S.d * 0.43);
  tube.add(funnel, neck, yoke);
  tube.visible = false;
  insideOnly.push(tube);
  g.add(tube);

  // ---- the screen: a canvas with one column of pixels per dot, two rows per scan --------------------------------------
  const cols = term.columns;
  const rows = term.rows;
  const CW = cols * 10;
  const CH = rows * 10 * 2;
  const surf = stage.surface({ width: CW / 1000, height: CH / 1000, pxPerMetre: 1000, emissive: true, crisp: true, name: 'screen' });
  // sharp when you look closely, smooth (mipmapped) from across the room
  surf.texture.minFilter = THREE.LinearMipmapLinearFilter;
  surf.texture.generateMipmaps = true;
  surf.mesh.scale.set(S.sw / (CW / 1000), S.sh / (CH / 1000), 1);
  // in front of the cabinet's face, a few millimetres back inside the bezel's window
  surf.mesh.position.set(0, S.sy, frontZ + 0.004);
  const screenMesh = surf.mesh;
  g.add(screenMesh);
  const ctx2d = surf.ctx;
  const img = ctx2d.createImageData(CW, CH);
  const px = new Uint32Array(img.data.buffer);

  // ---- the keyboard -------------------------------------------------------------------------------------------------------
  const kbView = buildKeyboardView(stage, term.keyboard, { name: `${g.name} keyboard`, clickable: o.interactive !== false });
  const kbW = kbView.size.width;
  const kbD = kbView.size.depth;
  const kbCase = new THREE.Group();
  kbCase.name = `${g.name} keyboard case`;
  if (S.detached) {
    // the VT100's keyboard on its own, on the table in front, on a coiled cord
    const base = new THREE.Mesh(new THREE.BoxGeometry(kbW + 0.03, 0.035, kbD + 0.03), mat(S.body));
    base.position.set(0, 0.0175, -kbD / 2 + 0.03);
    base.castShadow = true;
    base.receiveShadow = true;
    kbCase.add(base);
    kbView.object.position.set(0, 0.024, 0);
    kbCase.add(kbView.object);
    kbCase.position.set(0, 0, 0.17);
    kbCase.rotation.x = 0.06;
  } else {
    // the VT52's and VT05's keyboards are in the cabinet's front, below the screen
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(S.w, 0.07, kbD + 0.07), mat(S.body));
    shelf.position.set(0, 0.035, -kbD / 2 + 0.035);
    shelf.castShadow = true;
    kbCase.add(shelf);
    kbView.object.position.set(0, 0.058, 0);
    kbCase.add(kbView.object);
    kbCase.position.set(0, 0, frontZ + kbD - 0.02);
  }
  g.add(kbCase);
  if (S.detached) {
    // the coiled cord from the keyboard's back to the cabinet
    const pts: THREE.Vector3[] = [];
    const a = new THREE.Vector3(kbW * 0.3, 0.02, kbCase.position.z - kbD + 0.02);
    const b = new THREE.Vector3(S.w * 0.3, 0.03, frontZ - 0.02);
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const p = a.clone().lerp(b, u);
      p.x += Math.sin(u * Math.PI * 18) * 0.006;
      p.y += Math.cos(u * Math.PI * 18) * 0.006 + Math.sin(u * Math.PI) * 0.01;
      pts.push(p);
    }
    const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.0022, 6, false), mat('enamel-black'));
    g.add(cord);
  }

  // the keyboard's lights: ON LINE, LOCAL, KBD LOCKED, L1–L4 (VT100); ON LINE and LOCAL on the others
  const ledNames = term.kind === 'vt100' ? ['ON LINE', 'LOCAL', 'KBD LOCKED', 'L1', 'L2', 'L3', 'L4'] : ['ON LINE', 'LOCAL'];
  const ledOff = new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.4 });
  const ledOn = new THREE.MeshStandardMaterial({ color: 0xff8a5a, emissive: new THREE.Color(0xff5a2a), emissiveIntensity: 1.6, roughness: 0.4 });
  const leds: THREE.Mesh[] = ledNames.map((n, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.003, 0.004), ledOff);
    m.name = `led ${n}`;
    m.position.set(kbW / 2 - 0.012 - (ledNames.length - 1 - i) * 0.018, S.detached ? 0.037 : 0.072, -kbD + 0.012);
    kbCase.add(m);
    return m;
  });

  // ---- inside: the logic board and the character ROM ------------------------------------------------------------------------
  const board = new THREE.Group();
  board.name = `${g.name} logic board`;
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(S.w * 0.8, 0.003, S.d * 0.5), mat('vt-board'));
  pcb.position.set(0, 0.03, body.position.z + S.d * 0.08);
  board.add(pcb);
  const chipSpec: [string, string, number, number, number][] =
    term.kind === 'vt100'
      ? [
          ['cpu', 'Intel 8080', -0.12, 0.05, 0.05],
          ['char-rom', 'character ROM', 0.0, 0.0, 0.03],
          ['ram', 'screen RAM (3 KB)', 0.1, 0.05, 0.045],
          ['uart', '8251A UART', -0.1, -0.08, 0.035],
          ['avo', 'AVO: attribute RAM', 0.11, -0.08, 0.04],
        ]
      : [
          ['char-rom', 'character ROM', 0.0, 0.0, 0.03],
          ['ram', term.kind === 'vt52' ? 'screen memory' : 'screen memory (1,440 characters)', 0.1, 0.05, 0.05],
          ['uart', 'line receiver and transmitter', -0.1, -0.08, 0.04],
          ['logic', 'TTL logic', -0.1, 0.06, 0.06],
        ];
  let romChip: THREE.Mesh | null = null;
  for (const [id, label, x, z, len] of chipSpec) {
    const chip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.006, 0.014), mat('vt-chip'));
    chip.name = id;
    chip.position.set(x, pcb.position.y + 0.0045, pcb.position.z + z);
    board.add(chip);
    if (o.insideLabels !== false) stage.label(chip, label, { inside: true, offset: [0, 0.02, 0], className: 'small' });
    if (id === 'char-rom') romChip = chip;
    else
      stage.tagPart(chip, `${term.kind}-${id}`, () => term.state(), {
        name: label,
        rule:
          id === 'cpu'
            ? 'The VT100’s own computer: it takes each character from the 64-character silo, acts on it (a letter into screen memory, an escape sequence to move the cursor or erase), and scans the keyboard.'
            : id === 'uart'
              ? 'The serial line’s two ends in the terminal: it sends each key as a start unit, eight data units and a stop unit, and assembles what arrives the same way.'
              : id === 'ram' || id === 'avo'
                ? 'Screen memory holds character codes (and attribute bits), not dots: what the video circuit reads sixty times a second.'
                : 'The terminal’s logic: it acts on each character as it arrives and keeps the screen refreshed.',
      });
  }
  board.visible = false;
  insideOnly.push(board);
  g.add(board);
  const rom = romChip!;
  rom.name = 'char-rom';

  // the ROM opened up: the last character's grid of dots, on a card standing beside the chip, leaning back
  const romCard = stage.surface({ width: 0.11, height: 0.15, pxPerMetre: 2400, emissive: true, name: 'rom-grid' });
  romCard.mesh.position.set(0.02, pcb.position.y + 0.07, pcb.position.z - S.d * 0.2);
  romCard.mesh.rotation.set(-1.05, 0, 0);
  romCard.mesh.visible = false;
  insideOnly.push(romCard.mesh);
  board.add(romCard.mesh);
  let romShown = -1;
  // the last character stored that has dots (a space would show an empty grid)
  let lastCode = 0x41;
  const lastPrinted = (): number => lastCode;
  const offActed = term.acted.on((a) => {
    if (a.cell && a.cell.code !== 0x20) lastCode = a.cell.code;
  });
  const drawRom = (code: number, scan: number) => {
    const c = romCard.ctx;
    const W = romCard.canvas.width;
    const H = romCard.canvas.height;
    c.fillStyle = '#10130f';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#d9e4c8';
    c.font = 'bold 15px monospace';
    c.textAlign = 'left';
    c.fillText('CHARACTER ROM', 10, 20);
    c.font = '13px monospace';
    const shown = term.screen.textOf(code);
    c.fillText(`'${shown}'  code ${hex(code)}`, 10, 40);
    const cell = 22;
    const gx = (W - 8 * cell) / 2;
    const gy = 52;
    const rowsTxt = romGlyphRows(term.rom, code);
    paintDotGrid(c, 8, 10, (cc, rr) => (rowsTxt[rr][cc] === '#' ? 1 : 0), { x: gx, y: gy, cell, on: '#c8ffd8', off: 'rgba(200,255,220,0.07)', round: true, highlightRow: scan, band: 'rgba(255,200,97,0.25)' });
    c.fillStyle = '#d9e4c8';
    c.font = '12px monospace';
    c.fillText(`scan ${scan}: address ${hex3(romAddress(code, scan))}`, 10, gy + 10 * cell + 18);
    c.fillText(`byte ${romByte(term.rom, code, scan).toString(2).padStart(8, '0')}`, 10, gy + 10 * cell + 34);
    romCard.update();
  };
  stage.tagPart(rom, 'glyphs', () => {
    const code = lastPrinted();
    return {
      character: term.screen.textOf(code),
      code: hex(code),
      'ROM address (scan 0)': hex3(romAddress(code, 0)),
      matrix: term.spec.matrix,
      rows: romGlyphRows(term.rom, code).join(' '),
    };
  });

  // ---- painting the screen ------------------------------------------------------------------------------------------------------
  // The glyphs part turns screen memory into dots as the VT100's video did (the ROM, dot stretching, the
  // attributes, the cursor); here each dot becomes a pixel, each scan two canvas rows (the dot, and the
  // dimmer gap below it), a smooth scroll shifts its region, and Inside shows the beam's scan.
  let inside = false;
  let painted = { version: -1, row: -1, col: -1, cursorOn: false, blinkOn: false, scroll: false, light: false, beam: -1 };
  const boldDots = new Bitmap(CW, rows * 10);

  const paint = () => {
    const now = sim.now;
    const cursorOn = Math.floor(now / (CURSOR_PERIOD / 2)) % 2 === 0;
    const blinkOn = Math.floor(now / (BLINK_PERIOD / 2)) % 2 === 0;
    const scr = term.screen;
    const scroll = term.scrolling && now < term.scrolling.end ? term.scrolling : null;
    const light = term.setup.lightScreen;
    const beamScan = inside ? Math.floor(((now % FIELD) / FIELD) * SCANS_PER_FIELD) : -1;
    const p = painted;
    if (p.version === scr.version && p.row === term.row && p.col === term.col && p.cursorOn === cursorOn && p.blinkOn === blinkOn && !scroll && !p.scroll && p.light === light && p.beam === beamScan) return;
    painted = { version: scr.version, row: term.row, col: term.col, cursorOn, blinkOn, scroll: !!scroll, light, beam: beamScan };
    const off = scroll ? Math.round((1 - (now - scroll.start) / (scroll.end - scroll.start)) * 10) : 0;
    const bg = light ? NORMAL : BG;
    const gapOff = light ? NORMAL : BG;
    // the screen's dots, from screen memory through the character ROM (the glyphs part)
    const text: RomTextRow[] = [];
    for (let r = 0; r < rows; r++) text.push({ codes: Array.from(scr.codes.subarray(r * cols, (r + 1) * cols)), attrs: Array.from(scr.attrs.subarray(r * cols, (r + 1) * cols)), size: scr.sizes[r] });
    const cursor = cursorOn ? { row: term.row, col: term.col, style: term.setup.cursor === 'block' ? ('block' as const) : ('underline' as const), scans: term.kind === 'vt100' ? [8] : [8, 9] } : null;
    const dots = rasterRomScreen(term.rom, text, cols, { blinkOn, cursor, bright: boldDots });
    for (let Y = 0; Y < rows * 10; Y++) {
      // which row and scan of screen memory this scan shows (a smooth scroll shifts its region)
      let src = Y;
      if (scroll && Y >= scroll.top * 10 && Y < (scroll.bottom + 1) * 10) {
        src = scroll.dir === 1 ? Y - off : Y + off;
        if (src < scroll.top * 10 || src >= (scroll.bottom + 1) * 10) src = -1;
      }
      const lineA = Y * 2 * CW;
      const lineB = lineA + CW;
      if (src < 0) {
        px.fill(bg, lineA, lineA + 2 * CW);
        continue;
      }
      for (let x = 0; x < CW; x++) {
        if (dots.get(x, src)) {
          const bold = boldDots.get(x, src) === 1;
          px[lineA + x] = light ? BG : bold ? BRIGHT : NORMAL;
          px[lineB + x] = light ? BG : bold ? GAP_BRIGHT : GAP_NORMAL;
        } else {
          px[lineA + x] = bg;
          px[lineB + x] = gapOff;
        }
      }
    }
    // Inside: the beam's scan right now (it paints 60 fields a second; slow the clock right down to watch it)
    if (beamScan >= 0 && beamScan < rows * 10) px.fill(BEAM, beamScan * 2 * CW + CW, beamScan * 2 * CW + 2 * CW);
    ctx2d.putImageData(img, 0, 0);
    surf.update();

  };

  // ---- sounds --------------------------------------------------------------------------------------------------------------
  const vol = o.volume ?? 0.5;
  const offs: (() => void)[] = [];
  offs.push(term.click.on(() => vol > 0 && audio.play('key-down', { volume: 0.25 * vol, pitch: 1.8 })));
  offs.push(term.bell.on(() => vol > 0 && audio.tone(term.kind === 'vt100' ? 780 : 1000, 0.18, { volume: 0.18 * vol, type: 'square' })));

  // ---- tags and labels -------------------------------------------------------------------------------------------------------
  stage.tagPart(screenMesh, 'glyphs', () => ({
    screen: `${rows} lines of ${cols} character codes`,
    cursor: `line ${term.row + 1}, column ${term.col + 1}`,
    'drawn with': `${term.spec.name}'s character ROM (${term.spec.matrix} on the real one; the bench's 8 × 10 here)`,
    'this line': term.screen.rowText(term.row) || '(blank)',
  }));
  stage.tagPart(cab, `${term.kind}-terminal`, () => term.state(), {
    name: term.spec.name,
    rule:
      term.kind === 'vt100'
        ? 'A video terminal with its own microprocessor: characters from the host go into a silo; the 8080 stores letters in screen memory at the cursor and acts on ANSI escape sequences (ESC [ …) that move the cursor, erase, highlight and scroll; the video circuit reads screen memory through the character ROM sixty times a second.'
        : term.kind === 'vt52'
          ? 'A video terminal: letters from the host are stored at the cursor; ESC and a letter move the cursor (ESC Y with a line and a column), erase, or scroll back. 24 lines of 80, upper and lower case.'
          : 'A video terminal that acts like a quiet teletype: 20 lines of 72 capitals. Its own control codes move the cursor (CTRL-N with a line and a column) but need fill characters after them at speed; there are no escape sequences.',
  });

  const spots = {
    screen: new THREE.Vector3(0, S.sy, frontZ),
    keyboard: new THREE.Vector3(0, 0.05, kbCase.position.z - kbD / 2),
    rom: romCard.mesh.position.clone(),
    romFacing: new THREE.Vector3(0, 0, 1).applyEuler(romCard.mesh.rotation),
    eye: new THREE.Vector3(0, S.sy + 0.05, frontZ + 0.55),
  };

  paint();
  drawRom(lastPrinted(), 0);

  return {
    object: g,
    screen: screenMesh,
    keyboard: kbView,
    rom,
    spots,
    update() {
      paint();
      kbView.update();
      const lit = term.kind === 'vt100' ? [term.online, !term.online, term.kbdLocked, ...term.leds] : [term.online, !term.online];
      leds.forEach((m, i) => (m.material = lit[i] ? ledOn : ledOff));
      if (inside) {
        const code = lastPrinted();
        const scan = Math.floor(((sim.now % FIELD) / FIELD) * SCANS_PER_FIELD) % 10;
        const key = code * 16 + scan;
        if (key !== romShown) {
          romShown = key;
          drawRom(code, scan);
        }
      }
    },
    setInside(on: boolean) {
      inside = on;
      for (const x of insideOnly) x.visible = on;
      for (const c of casings) c.visible = true;
      kbView.setInside(on);
      painted.version = -1;
      if (on) drawRom(lastPrinted(), 0);
    },
    dispose() {
      for (const off of offs) off();
      offActed();
      kbView.dispose();
      ledOff.dispose();
      ledOn.dispose();
    },
  };
}

function hex(n: number): string {
  return `0x${n.toString(16).toUpperCase().padStart(2, '0')}`;
}

function hex3(n: number): string {
  return `0x${n.toString(16).toUpperCase().padStart(3, '0')}`;
}

export interface GlassKeys {
  frame(): void;
  dispose(): void;
}

/**
 * Let the computer's keyboard work a glass terminal's keys: each character
 * typed presses the terminal key that types it (with SHIFT where needed);
 * Enter is RETURN, Backspace BACK SPACE, Delete DELETE, Escape ESC, the arrow
 * keys the terminal's own, Ctrl with a letter CTRL and that key (^C, ^D, ^S
 * X-OFF, ^Q X-ON; `ctrl: false` leaves Ctrl keys to the browser). Keystrokes
 * land on the sim clock when they happened, in the order they were typed.
 */
export function bindGlassKeys(stage: Stage, sim: Sim, term: GlassTerminal, opts: { enabled?: () => boolean; hold?: Time; ctrl?: boolean } = {}): GlassKeys {
  const hold = opts.hold ?? 40_000;
  // keystrokes keep the order they were typed in (the input clock's rule), each key up again before the next goes down
  const input = new InputClock(sim, { gap: hold + 2_000 });
  const kb = term.keyboard;
  const offs: (() => void)[] = [];
  const strike = (st: GlassStroke, t: Time) => {
    if (st.shift) kb.pressAt(t, 'shift', true, 'hand');
    if (st.ctrl) kb.pressAt(t, 'ctrl', true, 'hand');
    kb.tapAt(t, st.key, hold, 'hand');
    if (st.ctrl) kb.pressAt(t + hold + 1, 'ctrl', false, 'hand');
    if (st.shift) kb.pressAt(t + hold + 1, 'shift', false, 'hand');
  };
  const go = (e: KeyboardEvent, strokes: GlassStroke[] | null) => {
    if (!strokes || (opts.enabled && !opts.enabled())) return;
    for (const s of strokes) strike(s, input.now(e.timeStamp || performance.now()));
  };
  const chars = new Set<string>();
  for (const k of kb.defs) for (const c of [k.char, k.alt]) if (c && c.length === 1 && c >= ' ') chars.add(c);
  chars.delete('*'); // the stage's wildcard: type it on the terminal's own keys
  for (const c of chars) offs.push(stage.keys.on(c, { down: (e) => go(e, glassStrokesFor(term, e.key.length === 1 ? e.key : c)) }));
  const named: Record<string, string> = { Enter: 'cr', Backspace: 'backspace', Delete: 'delete', Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  for (const [name, id] of Object.entries(named)) {
    if (!kb.key(id)) continue;
    offs.push(stage.keys.on(name, { down: (e) => go(e, [{ key: id, ch: '' }]) }));
  }
  // Ctrl with a letter: CTRL held with that key (the terminal sends the letter's code & 0x1f)
  if (opts.ctrl !== false) offs.push(bindCtrlKeys(stage, (code, e) => go(e, glassStrokesFor(term, String.fromCharCode(code)))));
  return {
    frame: () => input.frame(),
    dispose() {
      for (const off of offs) off();
    },
  };
}


