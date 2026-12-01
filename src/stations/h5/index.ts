/**
 * H5 · Modems over the phone line (1962 onward): your VT05 at home, the
 * telephone and its dial, an acoustic coupler with a Bell 103 inside; the
 * line through the exchange; the computer centre's data set, the computer's
 * message program and the operator's Model 33. Every key goes out as tones;
 * noise on the line garbles them.
 *
 *   model.ts    the call, the modems (src/parts/modem), the terminal, the computer, Wire and Paper
 *   view.ts     the bench; code.ts the configuration; missions.ts; then.ts
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createModemBench, type H5Model } from './model';
import { THEN } from './then';
import { buildModemView } from './view';

export default defineStation<H5Model>({
  id: 'h5',
  model: createModemBench,
  view: buildModemView,
  code: { kind: 'configuration', mount: (el, _ctx, model) => mountConfig(el, model) },
  missions,
  tour: [
    { target: 'vt05', view: 'Home', text: 'Your VT05, a glass terminal, set to 300 baud. Every key you press goes out as a start-stop character: a start unit, eight data units, a stop unit.' },
    { target: 'telephone', view: 'The telephone', text: 'The telephone. Click the handset to pick it up and hear the dial tone; click the dial’s holes, or Dial in the panel, to call the computer centre.' },
    { target: 'exchange', view: 'The exchange and the line', text: 'The exchange counts your dial’s pulses and rings the computer’s line. The data set there answers and, after two seconds, whistles: 2225 Hz.' },
    { target: 'coupler', view: 'The coupler', text: 'Hearing the whistle, press the handset into the coupler’s cups. Its modem answers with its own tone; when each hears the other, the carrier lamp lights.' },
    { target: 'console', view: 'The computer centre', text: 'Type your message and an empty line. The computer echoes every character back, and prints your message on the operator’s Model 33.' },
    { target: 'noise-knob', text: 'The noise knob: turn up the line’s noise and watch characters come out wrong. Listen at 1× speed: you can hear the bits.' },
  ],
  speeds: { presets: [1 / 100, 1 / 10, 1 / 2, 1, 4], initial: 1 },
  then: THEN,
});
