/**
 * The byte's look: a strip of memory, one cell per byte, each with its own
 * address above, its eight bits as dots (most significant on the left), its
 * value in hex, and the character it stands for in the machine's code. A
 * heavy line marks where each word begins (every four bytes on the 360); a
 * run of cells can be highlighted (the word or the bytes in use). Born at F4;
 * the 8080's memory at J1 and J3 is the same strip.
 *
 *   const strip = buildByteStripView(stage, {
 *     source: cpu.memory, count: 16, width: 0.6, height: 0.1,
 *     addressDigits: 4, group: 2, charOf: asciiChar, name: 'memory',
 *   });
 *   parent.add(strip.object);           // a plane facing +z at the group's origin (rotate it to lie on the table)
 *   strip.show(0x100, { from: 0x102, to: 0x104 });   // every frame: redraws only when a byte or the window changed
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { asciiChar, hex2, hexAddress, type ByteStore } from './model';

export interface ByteStripOptions {
  /** The bytes: a store (a WordMemory of 8-bit words) or a function giving n bytes from an address. */
  source: ByteStore | ((at: number, n: number) => number[]);
  /** Cells across. */
  count: number;
  /** Size of the strip in metres, and the canvas resolution (default 1800 px a metre). */
  width: number;
  height: number;
  pxPerMetre?: number;
  name?: string;
  /** Hex digits in an address (6 for the 360's 24 bits, 4 for the 8080's 16). */
  addressDigits?: number;
  /** A heavy line where a group of this many bytes begins (4: the 360's word; 0: none). */
  group?: number;
  /** The character a byte stands for in the machine's code (EBCDIC on the 360); default 7-bit ASCII. */
  charOf?: (v: number) => string | null | undefined;
  /** The Inside card's live state (default: the bytes shown and the highlighted ones). */
  state?: () => Record<string, unknown>;
}

export interface ByteStripView {
  /** The strip's group (tagged as the 'byte' part); the canvas plane is `mesh`, at the group's origin. */
  readonly object: THREE.Group;
  readonly mesh: THREE.Mesh;
  /** The first address shown, and the highlighted run [from, to). */
  readonly at: number;
  readonly highlight: { from: number; to: number } | null;
  /** Show `count` bytes from `at`, with [from, to) highlighted. Redraws only when something changed. */
  show(at: number, highlight?: { from: number; to: number } | null): void;
  /** The address under a point on the strip (from a stage event's uv), or null. */
  addressAt(uv: THREE.Vector2 | null): number | null;
  dispose(): void;
}

export function buildByteStripView(stage: Stage, opts: ByteStripOptions): ByteStripView {
  const name = opts.name ?? 'bytes';
  const n = opts.count;
  const digits = opts.addressDigits ?? 4;
  const group = opts.group ?? 4;
  const read = typeof opts.source === 'function' ? opts.source : (at: number, k: number) => Array.from({ length: k }, (_, i) => (opts.source as ByteStore).read(at + i) & 0xff);
  const surface = stage.surface({ width: opts.width, height: opts.height, pxPerMetre: opts.pxPerMetre ?? 1800, name });
  const g = new THREE.Group();
  g.name = name;
  g.add(surface.mesh);
  let at = 0;
  let hi: { from: number; to: number } | null = null;
  let key = '';
  stage.tagPart(
    g,
    'byte',
    opts.state ??
      (() => {
        const bytes = read(at, n);
        const shown = bytes.map((v, i) => `${hexAddress(at + i, digits)}: ${hex2(v)}`);
        return { bytes: shown.join('  '), ...(hi ? { highlighted: `${hexAddress(hi.from, digits)}–${hexAddress(hi.to - 1, digits)}` } : {}) };
      }),
  );

  const draw = (bytes: number[]) => {
    const { ctx: c, canvas } = surface;
    const W = canvas.width;
    const H = canvas.height;
    c.fillStyle = '#ebe6d8';
    c.fillRect(0, 0, W, H);
    const cw = W / n;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = at + i;
      const v = bytes[i];
      const x = i * cw;
      if (hi && a >= hi.from && a < hi.to) {
        c.fillStyle = 'rgba(255, 179, 71, 0.38)';
        c.fillRect(x, 0, cw, H);
      }
      // a heavy line where a word (group) begins
      const starts = group > 0 && a % group === 0;
      c.fillStyle = starts ? '#2a2520' : 'rgba(42,37,32,0.22)';
      c.fillRect(x, 0, starts ? 4 : 1.5, H);
      c.fillStyle = '#5a5246';
      c.font = `${Math.floor(cw * 0.2)}px monospace`;
      c.fillText(hexAddress(a, digits), x + cw / 2, H * 0.11);
      for (let b = 0; b < 8; b++) {
        const on = (v >> (7 - b)) & 1;
        c.fillStyle = on ? '#1d1a16' : 'rgba(29,26,22,0.14)';
        c.beginPath();
        c.arc(x + cw * (0.15 + b * 0.1), H * 0.3, cw * 0.04, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#1d1a16';
      c.font = `bold ${Math.floor(cw * 0.3)}px monospace`;
      c.fillText(hex2(v), x + cw / 2, H * 0.58);
      const ch = opts.charOf ? opts.charOf(v) : asciiChar(v);
      c.font = `${Math.floor(cw * 0.26)}px monospace`;
      c.fillStyle = '#7a3d1a';
      c.fillText(ch && ch.length === 1 && ch > ' ' ? ch : '·', x + cw / 2, H * 0.84);
    }
    surface.update();
  };

  return {
    object: g,
    mesh: surface.mesh,
    get at() {
      return at;
    },
    get highlight() {
      return hi;
    },
    show(start, highlight = null) {
      at = Math.max(0, start);
      hi = highlight;
      const bytes = read(at, n);
      const k = `${at}:${hi ? `${hi.from}-${hi.to}` : ''}:${bytes.join(',')}`;
      if (k === key) return;
      key = k;
      draw(bytes);
    },
    addressAt(uv) {
      if (!uv) return null;
      const i = Math.floor(uv.x * n);
      return i >= 0 && i < n ? at + i : null;
    },
    dispose() {
      surface.texture.dispose();
    },
  };
}
