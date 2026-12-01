/** A silent AudioEngine, used until the real engine (src/bench/audio.ts) is in place, and in tests. */
import type { AudioEngine, ToneHandle } from '../contracts/view';

const silentTone: ToneHandle = { setFreq() {}, setVolume() {}, stop() {} };

export const nullAudio: AudioEngine = {
  muted: true,
  setMuted() {},
  play() {},
  tone() {},
  startTone: () => silentTone,
  noise() {},
  context: () => null,
  output: () => null,
};
