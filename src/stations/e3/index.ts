/**
 * E3 · The transistor and the integrated circuit (1947, 1958–59). An opened
 * transistor whose base you turn; one NAND gate made of relays, of tubes and of
 * transistors side by side, with real size, power and speed; the chip it is one
 * gate of, zoomed down to its gates; and the "message waiting" flag built three
 * ways, wired by hand.
 *
 *   model.ts   the bench; demo.ts the opened transistor; nand.ts the NAND three ways;
 *   flags.ts   the flag three ways; line.ts the telegram's teleprinter line
 *   view.ts    the bench in 3D; code.ts the Code lens (the flags' wiring, the side-by-side)
 *   The transistor (and its flip-flop, its can, the chip) is a part: src/parts/transistor;
 *   the transistor face of the gates is src/parts/logic/transistor-face.ts.
 */
import { defineStation } from '../../contracts/station';
import { mountE3Code } from './code';
import { createE3, type E3Model } from './model';
import { missions } from './missions';
import { THEN } from './then';
import { buildE3View } from './view';

export default defineStation<E3Model>({
  id: 'e3',
  model: createE3,
  view: buildE3View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountE3Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'opened-transistor', view: 'The transistor', text: 'A transistor cut open: an n-type emitter, a thin p-type base, an n-type collector. Turn the knob (or ↑ ↓): a few microamps into the base let milliamps through the collector and light the lamp. Knob at 0: cut off.' },
    { target: 'point-contact-transistor', view: 'The transistor', text: 'Beside it, a model of the first transistor (Bell Labs, December 1947): two gold contacts on a slab of germanium, held by a plastic wedge and a spring.' },
    { target: 'nand-gates', view: 'The gates', text: 'One NAND gate, built three ways at once and fed by the same two switches (A and B): two telephone relays, four triodes in two bottles, a quarter of a chip. Throw both: the transistors follow in 7 ns, the tubes in about a microsecond, the relays in milliseconds.' },
    { target: 'chip', view: 'The chip', text: 'The chip: an SN7400, four NAND gates in a 14-pin package. Zoom in (Z) to its die, then to one gate, its four transistors lit as they conduct, then to one transistor.' },
    { target: 'flags', view: 'The flags', text: 'The “message waiting” flag three ways: a relay that holds itself in, a pair of triodes, a pair of transistors. Each must be wired by hand (in the Code lens): the line SETs it, READ resets it.' },
    { target: 'desk', view: 'Your friend’s desk', text: 'Your friend’s desk: the teleprinter prints the telegram, and three lamps say one is waiting. READ is pressed once it has been read.' },
    { view: 'Overview', text: 'The Code lens wires the flags and puts the three gates side by side: what each is made of, its size, its power and its speed, with the sources. Slow the clock to 10 ns/s to watch a transistor switch.' },
  ],
  speeds: { presets: [1e-8, 1e-6, 0.001, 0.1, 1, 60, 600], initial: 1 },
  then: THEN,
});
