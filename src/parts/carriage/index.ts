/**
 * The carriage and platen (escapement, carriage return and line feed as two
 * motions, the margin bell) and the typebar basket that strikes onto it.
 * Born at A3b; used by A5's page printer, A6's CR / LF and A7's Model 33.
 *
 *   import { createCarriage, SHOLES_GLIDDEN_CARRIAGE, createTypebars } from '../../parts/carriage';
 *   import { buildCarriageView, buildTypebarsView } from '../../parts/carriage/view';
 */
export * from './model';
export * from './typebars';
