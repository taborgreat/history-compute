/**
 * The Model 33's paper: a roll fed up round the platen, printed at the front
 * of the platen, and growing upward out of the machine as lines are fed. The
 * printed lines are drawn on a canvas (stage.surface); the sheet's visible
 * height grows with every line feed until it reaches `maxHeight`, then the
 * text scrolls up it. Nothing printed can be changed: every strike stays
 * where it landed, overstrikes and all.
 *
 * The group's origin is the bottom edge of the rising sheet, at the front top
 * of the platen; the sheet leans back by `tilt`.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import type { Carriage } from '../../parts/carriage';

export interface PaperViewOptions {
  /** Tallest the sheet grows above the platen, m. */
  maxHeight?: number;
  /** How much shows above the platen before anything is fed, m. */
  startHeight?: number;
  /** Lean back from upright, radians. */
  tilt?: number;
  pxPerMetre?: number;
  /** CSS font family for the typewheel's face. */
  font?: string;
  ink?: string;
}

export class PaperView {
  readonly object = new THREE.Group();
  readonly surface: CanvasSurface;
  readonly width: number;
  readonly maxHeight: number;
  private readonly lineH: number;
  private readonly pitch: number;
  private readonly marginX: number;
  private readonly ppm: number;
  private readonly startH: number;
  private readonly font: string;
  private readonly ink: string;
  private drawnKey = '';
  private height = 0;

  constructor(
    stage: Stage,
    private readonly carriage: Carriage,
    o: PaperViewOptions = {},
  ) {
    const sp = carriage.spec;
    this.width = sp.paperWidthMm / 1000;
    this.lineH = sp.lineMm / 1000;
    this.pitch = sp.pitchMm / 1000;
    this.marginX = sp.marginMm / 1000;
    this.maxHeight = o.maxHeight ?? 0.34;
    this.startH = o.startHeight ?? 0.09;
    this.ppm = o.pxPerMetre ?? 4600;
    this.font = o.font ?? '"Lucida Console", "DejaVu Sans Mono", Menlo, "Courier New", monospace';
    this.ink = o.ink ?? '#141019';
    this.object.name = 'paper';
    this.surface = stage.surface({ width: this.width, height: this.maxHeight, pxPerMetre: this.ppm, name: 'the paper roll' });
    const mesh = this.surface.mesh;
    // a unit-high sheet with its bottom edge at the origin; scaled to the paper fed so far
    mesh.geometry.dispose();
    const geo = new THREE.PlaneGeometry(this.width, 1);
    geo.translate(0, 0.5, 0);
    mesh.geometry = geo;
    mesh.castShadow = true;
    const tex = this.surface.texture;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    (mesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    this.object.rotation.x = -(o.tilt ?? 0.38);
    this.object.add(mesh);
    this.draw(true);
  }

  /** Where column c falls across the sheet, m from its centre. */
  columnX(c: number): number {
    return -this.width / 2 + this.marginX + (c + 0.5) * this.pitch;
  }

  /** The sheet's visible height now, m. */
  get visibleHeight(): number {
    return this.height;
  }

  update(): void {
    this.draw(false);
  }

  private draw(force: boolean): void {
    const car = this.carriage;
    const feed = car.feed.at();
    const n = car.strikes.length;
    const key = `${n}|${feed.toFixed(3)}`;
    if (!force && key === this.drawnKey) return;
    this.drawnKey = key;
    // the sheet grows with the paper fed
    const h = Math.min(this.maxHeight, this.startH + feed * this.lineH);
    this.height = h;
    const mesh = this.surface.mesh;
    mesh.scale.y = h;
    const tex = this.surface.texture;
    tex.repeat.set(1, h / this.maxHeight);
    tex.offset.set(0, 0);
    // the text: the line at the print point sits at the sheet's foot; older lines above it
    const g = this.surface.ctx;
    const W = this.surface.canvas.width;
    const H = this.surface.canvas.height;
    g.fillStyle = '#f2ecdc';
    g.fillRect(0, 0, W, H);
    // a faint fold shadow where it comes off the platen
    const grad = g.createLinearGradient(0, H, 0, H - 30);
    grad.addColorStop(0, 'rgba(60,45,25,0.18)');
    grad.addColorStop(1, 'rgba(60,45,25,0)');
    g.fillStyle = grad;
    g.fillRect(0, H - 30, W, 30);
    const pxLine = this.lineH * this.ppm;
    const pxPitch = this.pitch * this.ppm;
    g.fillStyle = this.ink;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `bold ${Math.round(pxPitch * 1.42)}px ${this.font}`;
    const foot = H - pxLine * 0.25;
    const maxLines = Math.ceil(this.maxHeight / this.lineH) + 2;
    const strikes = car.strikes;
    for (let i = strikes.length - 1; i >= 0; i--) {
      const s = strikes[i];
      const up = feed - s.line;
      if (up > maxLines) break;
      const y = foot - up * pxLine;
      if (y < -pxLine) continue;
      const x = (this.columnX(s.column) + this.width / 2) * this.ppm;
      g.fillText(s.ch, x, y);
    }
    this.surface.update();
  }

  dispose(): void {
    /* the stage disposes the surface's mesh, material and texture with the scene */
  }
}
