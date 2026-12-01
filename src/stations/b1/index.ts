/**
 * B1 · The telephone (1876). A voice turned into a varying current and back.
 *
 *   model.ts     the talking circuit and the ringing circuit; the voice sample by sample; your friend; the auto-caller
 *   common.ts    settings, figures, the adapter
 *   view.ts      the bench in 3D, the microphone and the far earpiece
 *   code.ts      the Code lens (how it is set up); missions.ts; then.ts
 *
 * The telephone set itself is a part, born here: src/parts/telephone/.
 */
import { defineStation } from '../../contracts/station';
import { mountConfig } from './code';
import { missions } from './missions';
import { createTelephoneLine, type TelephoneLineModel } from './model';
import { THEN } from './then';
import { buildTelephoneView } from './view';

export default defineStation<TelephoneLineModel>({
  id: 'b1',
  model: createTelephoneLine,
  view: buildTelephoneView,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountConfig(el, ctx, model) },
  missions,
  tour: [
    {
      target: 'your-telephone',
      view: 'Your telephone',
      text: 'Your telephone: the transmitter at the top of the stand, the receiver hanging on its hook. Click the receiver (or press H) to lift it: the hook rises and closes your side of the circuit.',
    },
    {
      target: 'your-bell',
      text: 'Your bell box. Its crank turns a magneto: hold it (or the space bar) and about 70 volts at 17 cycles a second go down the line and ring your friend’s bell.',
    },
    { target: 'battery', text: 'The battery: ten Leclanché cells. They push one steady current around a single loop through both telephones, but only when both receivers are off the hook.' },
    {
      target: 'transmitter-opened',
      view: 'The transmitter, opened',
      text: 'The carbon transmitter, opened. Your voice moves the diaphragm; it presses the carbon granules, which conduct better when packed. Watch the resistance follow your voice, and the current with it. Slow the clock to see it move.',
    },
    { target: 'line', view: 'The line', text: 'The line: one iron wire on poles, with the earth for the return. Every mile adds resistance, and picks up noise: the telegraph next door, crackle, the earth’s own currents. The Code lens changes it.' },
    {
      target: 'receiver-opened',
      view: 'The receiver, opened',
      text: 'Your friend’s receiver, opened: a permanent magnet holds an iron diaphragm near two coils. The varying current adds to the pull or takes from it, and the diaphragm moves the air: your voice again.',
    },
    { text: 'Press "Speak (microphone)" to talk into it yourself, or "Say your news" and the Bench speaks for you. The Wire lens shows the sound, the current and what comes out at the far end.' },
  ],
  speeds: { presets: [0.01, 0.1, 1, 10], initial: 1 },
  then: THEN,
});
