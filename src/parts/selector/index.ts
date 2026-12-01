/**
 * The two-motion Strowger switch (born at B3): the mechanism (model.ts), the
 * relay sets that work it (circuits.ts) and its look (view.ts).
 *
 *   const sw = createStrowgerSwitch(sim, { vertical: {circuit, a, b}, rotary: …, release: … });
 *   const connector = new ConnectorRelaySet(sim, { name: 'connector', loop: { circuit, feed, tip, ring }, test: (l, c) => 'idle' });
 *   const view = buildSelectorView(stage, connector.sw, { bankLabel: (l, c) => … });
 */
export * from './model';
export * from './circuits';
export { buildSelectorView, type SelectorView, type SelectorViewOptions } from './view';
export { spec } from './spec';
