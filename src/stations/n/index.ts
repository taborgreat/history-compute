/**
 * N · Now: the stack today (shown, not simulated). One tall diagram of how the
 * same message moves today, every layer a link to the Bench it came from.
 * A side station: it shows the message (in Unicode, as UTF-8 bytes); it does
 * not carry it, because nothing here is simulated.
 *
 *   rows.ts    the layers, read from the build document's own table
 *   model.ts   the layers, the message's bytes, the adapter (every step a machine's but understanding)
 *   panel.ts   the diagram, drawn and hit-tested; view.ts the bench; code.ts the same as a table of links
 */
import { defineStation } from '../../contracts/station';
import { mountNowCode } from './code';
import { createNow, type NowModel } from './model';
import { THEN } from './then';
import { buildNowView } from './view';

export default defineStation<NowModel>({
  id: 'n',
  sideStation: true,
  model: createNow,
  view: buildNowView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountNowCode(el, model) },
  tour: [
    { target: 'stack', view: 'The stack', text: 'The same message, today, from the keys at the top to the reply at the bottom. Every layer is done by a machine, and every one came from a Bench in this history: click a layer to open it.' },
    { target: 'phone', view: 'The phone', text: 'Where it starts and where it ends: a glass screen, still QWERTY, and letters drawn from outlines, PostScript’s idea.' },
    { text: 'Only one step is not a machine’s: understanding, by the person reading it.' },
  ],
  then: THEN,
});
