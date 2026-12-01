/**
 * The office sending position: an operator who keys the message in Morse at a
 * set speed onto a line, on A2's key part in a circuit with the wire part's
 * line (born with the telegraph office of D1; used at D1, D2 and D3).
 * Headless (model.ts). It has no look or card of its own: a station draws the
 * key with the key part's view (buildKeyView(stage, sender.key, …)) and the
 * line with the wire part's, and those carry their cards.
 *
 *   import { LineSender } from '../../parts/office';
 *
 * The office teleprinter (teleprinter.ts; used at D4 and D5): an operator
 * types the message at a typist's pace; each key's ITA2 combination goes down
 * the line as a start-stop character (core/serial.ts, 45.45 baud) and the
 * teleprinter at the far end prints it. Every word on the trail, the pace and
 * the Wire track are the station's options; see the file's header.
 *
 *   import { TeleprinterLine } from '../../parts/office';
 *   const tp = new TeleprinterLine(sim, courier, { typist: { perKey: ms(200), settle: sec(2) }, operator, sender, printer });
 */
export * from './model';
export * from './teleprinter';
