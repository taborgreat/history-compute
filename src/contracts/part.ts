/**
 * CONTRACT — owned by the lead. The parts library (spec 2.3).
 *
 * Every part has three faces: how it LOOKS (a 3D view), how it WORKS (its rule,
 * a headless model on the core), and how it OPENS UP (its Inside view).
 * A carried part (spec 1.3) is the SAME module wherever it appears: import it
 * from src/parts, never copy it into a station.
 *
 * Layout of one part:  src/parts/<id>/model.ts   headless rule (no three.js)
 *                      src/parts/<id>/view.ts    3D look + Inside view
 *                      src/parts/<id>/index.ts   re-exports + its PartSpec
 * and one entry in src/parts/registry.ts.
 */
import type { StationId } from './thread';

export type PartId = string;

export interface PartSpec {
  id: PartId; // 'relay'
  name: string; // 'Relay'
  /** The station where it was born. */
  bornAt: StationId;
  /** Where it shows up again (spec 1.3), for the Map's part trace. */
  showsUpAt: StationId[];
  /** The rule in plain words, shown when you click it in the Inside lens. */
  rule: string;
  /** One of the carried parts listed in spec 1.3. */
  carried: boolean;
}

/** A part view's common surface, so the stage can glow it, open it and show its card. */
export interface PartView {
  readonly partId: PartId;
  readonly object: import('three').Object3D;
  /** Pose from the model at sim.now. Called every frame. */
  update(): void;
  /** Opened up (Inside) or closed (Use). */
  setInside(on: boolean): void;
  /** Live state for the Inside card. */
  state?(): Record<string, string | number | boolean>;
  dispose(): void;
}
