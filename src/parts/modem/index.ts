/**
 * The modem (born at H5; used again at H6 and Z): the Bell 103 data set
 * (1962), its tones computed as sound, and the telephone line between two of
 * them. Headless here; the acoustic coupler and its handset are in ./view.
 *
 *   import { ModemLine, LINE_NOISE, BELL_103 } from '../../parts/modem';
 *   import { buildCouplerView, ModemSound } from '../../parts/modem/view';
 *
 *   const line = new ModemLine(sim);                         // an originate and an answer modem
 *   line.originate.attach(terminalLine.toHost, terminalLine.toTerminal);   // the terminal's TD, RD
 *   line.answer.attach(computerLine.toTerminal, computerLine.toHost);      // the computer's TD, RD
 *   line.setThrough(true);            // the exchange has joined the two lines
 *   line.answerCall();                // the far data set picks up: 2 s of silence, then 2225 Hz
 *   line.setOnLine('originate', true);   // the handset goes into the coupler (or a data set is wired in)
 *   line.connected.on(() => …);       // both carriers detected: send data
 *   line.setNoise(LINE_NOISE.noisy);  // hiss, clicks, drop-outs: they garble the tones, so the bits
 *   line.sound                        // what the line sounds like at the calling end (play it with ModemSound)
 */
export * from './model';
export { spec } from './spec';
