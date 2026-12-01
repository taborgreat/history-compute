/**
 * I3 · Engelbart's mouse and the 1968 demo: the two-wheel mouse (born here:
 * src/parts/mouse), the five-key keyset, and NLS's structured text with links
 * on a split screen. A side station: it shows the message, it does not carry it.
 *
 *   model.ts   the mouse, the keyset, the controller reading them every 30 ms, NLS
 *   keyset.ts  the chord code; nls.ts the statements, links and display layout
 *   view.ts    the console in 3D; code.ts the Code lens; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountNlsCode } from './code';
import { missions } from './missions';
import { createNls, type NlsModel } from './model';
import { THEN } from './then';
import { buildNlsView } from './view';

export default defineStation<NlsModel>({
  id: 'i3',
  sideStation: true,
  model: createNls,
  view: buildNlsView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountNlsCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'mouse', view: 'The mouse', text: 'The mouse: drag it across the table (or use the arrow keys). Open Inside to see its two wheels at right angles, each on a potentiometer: a wheel turns only for motion along its own direction, and slides sideways for the rest.' },
    { target: 'screen', view: 'The screen', text: 'Every 30 ms a controller reads the two voltages through an A/D converter, and the numbers place the bug, the tracking spot, on the screen. Your message is frozen at the top; below the dotted line is the scanning frame.' },
    { target: 'keyset', view: 'The keyset', text: 'The keyset: five keys for the left hand. A letter is a chord, its number in binary (a = thumb, b = index finger, c = both). Your keys 1 to 5 are its keys; hold several, let go, and the chord types.' },
    { target: 'sri', text: 'Thirty miles away at SRI, your friend watches the same screen. On the day, the pictures came back by microwave and the mouse went out over a leased line through two home-made modems.' },
    { text: 'To open the linked note: point the bug at the link, type J then L (Jump Link), and press the mouse’s right-hand button.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 4], initial: 1 },
  then: THEN,
});
