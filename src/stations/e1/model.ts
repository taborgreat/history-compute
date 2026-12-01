/**
 * E1 · the stored program: the headless machine for each version.
 *
 *  v1  the Manchester Baby (21 June 1948): baby-station.ts
 *  v2  EDSAC (1949): edsac-station.ts
 *  v3  the Ferranti Mark 1 (1951): ferranti-station.ts
 *
 * Each runs on the stored-program framework in src/systems/cpu.
 */
import type { ModelContext } from '../../contracts/station';
import { createBabyStation, type BabyStation } from './baby-station';
import { versionOf } from './common';
import { createEdsacStation, type EdsacStation } from './edsac-station';
import { createFerrantiStation, type FerrantiStation } from './ferranti-station';

export type E1Model = BabyStation | EdsacStation | FerrantiStation;

export function createE1(ctx: ModelContext): E1Model {
  const v = versionOf(ctx.version);
  return v === 'v2' ? createEdsacStation(ctx) : v === 'v3' ? createFerrantiStation(ctx) : createBabyStation(ctx);
}

export type { BabyStation, EdsacStation, FerrantiStation };
