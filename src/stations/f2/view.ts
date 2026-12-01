/** F2's bench: EDSAC's tape room (v1) or the PDP-8 with the assembler's desk (v2). */
import type { StationView, ViewContext } from '../../contracts/station';
import type { F2Model } from './model';
import { buildEdsacOrdersView } from './view-edsac';
import { buildPalView } from './view-pal';
import './f2.css';

export function buildF2View(ctx: ViewContext, model: F2Model): StationView {
  return model.kind === 'edsac' ? buildEdsacOrdersView(ctx, model) : buildPalView(ctx, model);
}
