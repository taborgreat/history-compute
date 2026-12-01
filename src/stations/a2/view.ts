/** A2's bench: the one-wire telegraph (v1, v2) or the quadruplex (v3). */
import type { StationView, ViewContext } from '../../contracts/station';
import type { TelegraphModel } from './model';
import { buildQuadView } from './view-quad';
import { buildSimplexView } from './view-simplex';

export function buildTelegraphView(ctx: ViewContext, model: TelegraphModel): StationView {
  return model.kind === 'quadruplex' ? buildQuadView(ctx, model) : buildSimplexView(ctx, model);
}
