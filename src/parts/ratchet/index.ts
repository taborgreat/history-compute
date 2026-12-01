/**
 * The ratchet and pawl (born at A3; B3's stepping selector is built on it).
 *
 *   const r = createRatchet(sim, 'letter wheel', { teeth: 28 });
 *   r.driveFrom(magnet);        // one tooth each time the magnet pulls its armature
 *   r.slip();                   // the next stroke misses
 *   const view = buildRatchetView(stage, r, { radius: 0.012, lever: () => magnet.armature.at() });
 */
export * from './model';
export { buildRatchetView, type RatchetView, type RatchetViewOptions } from './view';
export { spec } from './spec';
