/**
 * D5 · Vacuum tubes and the flip-flop (1918, used from the late 1930s). An
 * opened triode whose grid you turn; Eccles and Jordan's pair of triodes
 * holding one bit, wired as a "message waiting" flag; a counter of four
 * flip-flops; one gate shown as relays, tubes or the bare rule.
 *
 *   model.ts   the bench; demo.ts the opened tube; faces.ts one gate, three faces
 *   line.ts    the teleprinter line that brings the telegram to your friend's desk
 *   view.ts    the bench in 3D; code.ts the Code lens (the flag's wiring, the gate)
 *   The tube and the flip-flop are parts: src/parts/tube, src/parts/flip-flop;
 *   the tube face of the gates is src/parts/logic/tube-face.ts.
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { createD5, type D5Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildD5View } from './view';

export default defineStation<D5Model>({
  id: 'd5',
  model: createD5,
  view: buildD5View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'opened-tube', view: 'The tube', text: 'An opened triode. The heater makes the cathode glow and give off electrons; the plate pulls them across. Turn the knob (or ↑ ↓): a negative grid turns them back, and past about −11 V none get through. H switches the heater.' },
    { target: 'flag', view: 'The flip-flop', text: 'Two triodes, each plate joined to the other’s grid: whichever conducts holds the other cut off. That is one bit, held with nothing moving. S pulses its SET input, R its RESET. Watch it change over at 1/1000000×.' },
    { target: 'desk', view: 'Your friend’s desk', text: 'Your friend’s desk: the teleprinter prints the telegram as it comes in, and the lamp says one is waiting. The READ button is pressed once it has been read.' },
    { target: 'counter', view: 'The counter', text: 'Four flip-flops in a chain: each one falling back to 0 turns the next one over. Press C: it counts 0 to 15 in binary and wraps round.' },
    { target: 'gates', view: 'The gates', text: 'One gate, built three ways at once: relays, tubes, and the rule itself. Throw A and B: the tubes follow in about a microsecond, the relays in milliseconds. The Code lens picks the gate and the face.' },
    { view: 'Overview', text: 'The Code lens wires the flag: what sets it, what resets it, which neon is the lamp. The Then lens has the figures and the sources.' },
  ],
  speeds: { presets: [0.000001, 0.001, 0.1, 1, 60, 600], initial: 1 },
  then: THEN,
});
