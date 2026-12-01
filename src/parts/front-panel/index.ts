/**
 * The front panel (born at F1, the PDP-8's console; reused by J3's Altair):
 * toggle switches making a word, spring-return keys, and lamps per register
 * bit. Headless rule in model.ts; the 3D panel in view.ts.
 *
 *   import { ToggleRow, MomentaryKey, LampRow, bindToggles } from '../../parts/front-panel';
 *   import { buildFrontPanelView } from '../../parts/front-panel/view';
 */
export * from './model';
export { spec } from './spec';
