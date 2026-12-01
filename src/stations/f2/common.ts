/** What F2's two versions share: the model surface the view, the Code lens and the missions use. */
import type { StationModel } from '../../contracts/station';
import type { Emitter } from '../../core/emitter';

export type F2Version = 'v1' | 'v2';

export function versionOf(v: string | null): F2Version {
  return v === 'v1' ? 'v1' : 'v2';
}

export interface F2Common extends StationModel {
  readonly version: F2Version;
  readonly kind: 'edsac' | 'pal';
  /** Fires when something the view or the Code lens shows changed outside the clock. */
  readonly changed: Emitter<void>;
  /** How much the traces record (set by the view from the clock's speed). */
  readonly detail: string;
  setDetail(d: 'full' | 'instructions' | 'quiet', simPerWall?: number): void;
}
