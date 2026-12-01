/**
 * The Wire lens joins an analog track's samples with straight lines, so a
 * current that jumps (a key closing a circuit) would be drawn as a slow ramp.
 * This records a hold sample at every change, so the trace is drawn as the
 * step it is. (Suggested to the lead as a step mode for analog tracks.)
 */
import type { Signal } from '../../core/signal';
import type { WireTrack } from '../../core/wire';

/** Follow a numeric signal on an analog track, scaled (1000: amps to mA), drawn as steps. */
export function stepTrack(track: WireTrack, signal: Signal<number>, scale = 1): () => void {
  let last = signal.value * scale;
  track.push(last);
  return signal.on((c) => {
    const v = c.value * scale;
    // the old level held until this instant (a hair different, or the track would skip it as a repeat)
    track.push(last + (v > last ? -1e-9 : 1e-9), c.t);
    track.push(v, c.t);
    last = v;
  });
}
