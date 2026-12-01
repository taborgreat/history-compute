/**
 * The crossbar switch (born at B4): the mechanism (model.ts) and its look (view.ts).
 *
 *   const xb = createCrossbar(sim, { select: (r) => ({ circuit, a, b }), hold: (c) => ({ circuit, a, b }) });
 *   xb.crosspointContact(r, c, talkCircuit, lineNode, linkNode);   // a contact that closes with the crosspoint
 *   const view = buildCrossbarView(stage, xb, { colLabel: (c) => …, rowLabel: (r) => … });
 */
export * from './model';
export { buildCrossbarView, type CrossbarView, type CrossbarViewOptions } from './view';
export { spec } from './spec';
