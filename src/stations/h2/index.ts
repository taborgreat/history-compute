/**
 * H2 · ARPANET (1969): four sites, four IMPs, four 50 kbit/s lines, and a
 * Model 33 at UCLA. Characters typed at UCLA go host → IMP → IMP → host to
 * SRI's SDS 940 and are echoed back; on the first try (29 October 1969) the
 * 940 crashes after "LO". In 1971, mail between machines with an @.
 *
 *   sites.ts   the four sites, their hosts and the 1969 lines, on a map
 *   imp.ts     the IMP (packets, acknowledgments, routing, reassembly, RFNMs) and the hosts' 1822 interface
 *   model.ts   the network, the Model 33, the Sigma 7's programs, the 940's Exec, the adapter, Wire and Paper
 *   view.ts    the map and the machines; code.ts; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createArpanet, type H2Model } from './model';
import { THEN } from './then';
import { buildArpanetView } from './view';

export default defineStation<H2Model>({
  id: 'h2',
  model: createArpanet,
  view: buildArpanetView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  tour: [
    { target: 'model 33', view: 'The terminal at UCLA', text: 'The terminal at UCLA: a Model 33, on a 110-baud line to UCLA’s SDS Sigma 7. Type on your keyboard: each key goes to the Sigma 7, then out across the network.' },
    { target: 'site-UCLA', view: 'The map', text: 'Each site has its own computer, the host, and beside it an IMP: a Honeywell DDP-516 that does nothing but switch packets.' },
    { target: 'line-UCLA-SRI', text: 'The IMPs are joined by 50 kbit/s lines leased from AT&T. Every packet is acknowledged by the next IMP, and sent again if no acknowledgment comes.' },
    { target: 'site-SRI', text: 'At SRI, Doug Engelbart’s SDS 940. Its Exec echoes every character you type, and, given LOG, types back the rest: LOGIN.' },
    { text: 'On 29 October 1969 the first try crashed after L and O. Replay it with the HUD, then jump to 22:30, when it worked. In 1971, mail goes between machines with an @.' },
  ],
  speeds: { presets: [1 / 1000, 1 / 100, 1 / 10, 1, 10], initial: 1 },
  then: THEN,
});
