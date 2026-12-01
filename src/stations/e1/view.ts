/** E1's bench: the Baby (v1), EDSAC (v2) or the Ferranti Mark 1 (v3). */
import type { StationView, ViewContext } from '../../contracts/station';
import type { E1Model } from './model';
import { buildBabyView } from './view-baby';
import { buildEdsacView } from './view-edsac';
import { buildFerrantiView } from './view-ferranti';
import './e1.css';

export function buildE1View(ctx: ViewContext, model: E1Model): StationView {
  if (model.kind === 'edsac') return buildEdsacView(ctx, model);
  if (model.kind === 'ferranti') return buildFerrantiView(ctx, model);
  return buildBabyView(ctx, model);
}
