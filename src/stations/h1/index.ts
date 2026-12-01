/**
 * H1 · Packet switching (1960s): Baran's distributed network of eight
 * switching nodes. The message is cut into numbered 1024-bit blocks that find
 * their own ways by hot-potato routing; cut links (click them) and the carbon
 * copies go round; at H the blocks are put back in order by number.
 *
 *   mesh.ts      the eight nodes and fourteen links, at scale
 *   model.ts     the switching nodes, the multiplexing stations at A and H, the adapter, Wire and Paper
 *   view.ts      the map, the towers, the blocks in flight; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createPacketNet, type H1Model } from './model';
import { THEN } from './then';
import { buildPacketView } from './view';

export default defineStation<H1Model>({
  id: 'h1',
  model: createPacketNet,
  view: buildPacketView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  tour: [
    { target: 'node-A', view: 'Overview', text: 'Eight switching nodes, each a small computer with a microwave tower, joined to three to five others: a mesh with no centre.' },
    { target: 'station-A', text: 'At A, your message is cut into numbered message blocks of 1024 bits: a 94-bit header (to, from, handover number, block number) and the text.' },
    { target: 'link-A-D', text: 'Each block goes on the best link that is free. If the best is busy, it doesn’t wait: it takes the next best. Hot potato.' },
    { target: 'node-D', text: 'Each node stores a block whole, confirms it, adds one to its handover number and passes it on, keeping a carbon copy until the next node confirms.' },
    { text: 'Click any link to cut it while the blocks are on their way. Blocks on it are lost, but the node behind keeps a copy and sends it another way.' },
    { target: 'station-H', text: 'At H the blocks arrive by different paths, out of order and sometimes twice. They are put back in order by number; repeats are thrown away.' },
  ],
  speeds: { presets: [1 / 10000, 1 / 2000, 1 / 500, 1 / 100, 1 / 10, 1], initial: 1 / 2000 },
  then: THEN,
});
