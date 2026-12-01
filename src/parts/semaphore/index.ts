/**
 * The Chappe semaphore (born at A1): the regulator, the two indicators and the
 * manipulator that works them; the 98 positions and the 92 numbered signals.
 *
 *   const sem = createSemaphore(sim, 'Lille');
 *   sem.set({ reg: 'OL', a: 0, b: 0 });            // the regulator to the left oblique, arms folded
 *   sem.set(formationFor(displayFor(17), 'OL'));    // the indicators set for signal 17
 *   sem.set(displayFor(17));                        // carried to completion: signal 17 counts
 *   const view = buildSemaphoreView(stage, sem, { scale: 0.02 });
 */
export * from './model';
export * from './signals';
export { buildSemaphoreView, buildManipulator, type SemaphoreView, type SemaphoreViewOptions, type ManipulatorView } from './view';
export { spec } from './spec';
