/**
 * A2 · the electric telegraph and Morse code: the headless machine.
 *
 *  v1  the embossing register (1844): the register in the line, read by eye from its strip
 *  v2  the sounder (1850s): a relay at Baltimore works a local sounder, read by ear
 *  v3  Edison's quadruplex (1874): four telegrams on one wire, two each way
 *
 * Settings come from the version's year (common.ts DEFAULTS), then from
 * ctx.params (tests, missions), and can be changed live from the Code lens.
 */
import type { MorseVariant } from '../../codes';
import type { ModelContext } from '../../contracts/station';
import { DEFAULTS, type A2Version, type TelegraphConfig } from './common';
import { createQuad, type QuadModel } from './quad';
import { createSimplex, type SimplexModel } from './simplex';

export type TelegraphModel = SimplexModel | QuadModel;

export function versionOf(v: string | null): A2Version {
  return v === 'v1' || v === 'v3' ? v : 'v2';
}

export function createTelegraph(ctx: ModelContext): TelegraphModel {
  const version = versionOf(ctx.version);
  const p = ctx.params;
  const cfg: TelegraphConfig = { ...DEFAULTS[version] };
  if (p.variant === 'american' || p.variant === 'international') cfg.variant = p.variant as MorseVariant;
  for (const k of ['wpm', 'miles', 'cells', 'repeaters', 'balance'] as const) if (typeof p[k] === 'number') cfg[k] = p[k] as number;
  if (typeof p.relay === 'boolean') cfg.relay = p.relay;
  return version === 'v3' ? createQuad(ctx, cfg) : createSimplex(ctx, version, cfg);
}

export type { SimplexModel, QuadModel };
