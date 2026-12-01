/**
 * H3 · Ethernet (Xerox PARC, 1973; the 10 Mbit/s standard, 1980): ten
 * stations on one coaxial cable. Each listens before it sends and while it
 * sends; on a collision it jams, stops and waits a random backoff that
 * doubles with every collision. Signals cross the cable at 0.77 c: watch
 * them in slow motion. A live graph measures throughput against load.
 *
 *   model.ts   the cable and stations (on systems/net's EthernetSegment), the load and its meter, the adapter, Wire and Paper
 *   view.ts    the cable, the taps, the workstations, the signals, the graph; code.ts; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createEthernet, type H3Model } from './model';
import { THEN } from './then';
import { buildEthernetView } from './view';

export default defineStation<H3Model>({
  id: 'h3',
  model: createEthernet,
  view: buildEthernetView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  versions: {
    v1: { glow: ['cable', 'stations'] },
    v2: { glow: ['cable', 'transceivers', 'stations'] },
  },
  tour: [
    { target: 'cable', view: 'The whole cable', text: 'One coaxial cable, shared by every station: the Ether. A signal put on it at one tap spreads both ways at 0.77 times the speed of light, and every station hears it.' },
    { target: 'transceivers', text: 'Each station taps the cable through a transceiver. It listens: is anything passing? It sends only when the cable has been quiet for the gap.', versions: ['v2'] },
    { target: 'station-1', view: 'Your station', text: 'Your station. Click it (or press the space bar) to send your message to your friend’s station at the far end.' },
    { text: 'Click any other station to make it busy: it sends frames of its own. Two stations that start within the time it takes a signal to reach each other collide: both hear it, jam, stop, and wait a random number of slots.' },
    { text: 'The graph measures, live, how much of the cable’s time carries frames that get through, as more stations send. Run at 1/100× or faster to fill it in.' },
  ],
  speeds: { presets: [1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 0.1, 1], initial: 1e-5 },
  then: THEN,
});
