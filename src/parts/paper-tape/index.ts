/**
 * Paper tape: a carried part (spec 1.3), born at A5, the same object at D6,
 * A7 and F1. Five- and eight-hole tape, a punch and a reader. Its PartSpec is
 * 'paper-tape' in src/parts/registry.ts; the punch and reader are in spec.ts.
 *
 *   import { PaperTape, TapePunch, TapeReader } from '../../parts/paper-tape';
 *   import { buildTapeView, buildPunchView, buildReaderView } from '../../parts/paper-tape/view';
 */
export * from './model';
