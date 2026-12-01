/**
 * F2 · the assembler: the headless machine for each version.
 *
 *  v1  EDSAC's initial orders (1949): edsac-station.ts
 *  v2  a two-pass assembler for F1's PDP-8, PAL III style (1965): pal-station.ts
 */
import type { ModelContext } from '../../contracts/station';
import { versionOf } from './common';
import { createEdsacOrdersStation, type EdsacOrdersStation } from './edsac-station';
import { createPalStation, type PalStation } from './pal-station';

export type F2Model = EdsacOrdersStation | PalStation;

export function createF2(ctx: ModelContext): F2Model {
  return versionOf(ctx.version) === 'v1' ? createEdsacOrdersStation(ctx) : createPalStation(ctx);
}

export type { EdsacOrdersStation, PalStation };
