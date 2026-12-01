/**
 * Sounds from sim events, for a Bench view: quiet while the clock runs fast,
 * and never more than one of a kind every 12 ms, so a burst of events (relays
 * chattering, many carries in one frame) doesn't play a hundred clicks a
 * second. Born in A2's view; used by A2, D2, D3.
 *
 *   const sounds = new Sounds(audio);
 *   relay.magnet.struck.on(() => sounds.play('relay', { volume: 0.2 }, `relay-${name}`));   // one key per sound source
 *   // every frame (simDt: simulated seconds since the last frame, dt: wall seconds):
 *   sounds.setRate(dt > 0 ? simDt / dt : 0);
 */
import type { AudioEngine, SoundName } from '../contracts/view';

export class Sounds {
  /** Nothing plays while this is set (setRate sets it while more than 3 simulated seconds pass a wall second). */
  quiet = false;
  private readonly last = new Map<string, number>();

  constructor(
    private readonly audio: AudioEngine,
    /** The shortest time between two sounds with the same key, wall ms. */
    private readonly gapMs = 12,
  ) {}

  /** How many simulated seconds pass per wall second (call each frame). */
  setRate(simPerWall: number): void {
    this.quiet = simPerWall > 3;
  }

  /** Play a sound unless the clock runs fast or the same key sounded within the gap. */
  play(name: SoundName, opts?: { volume?: number; pitch?: number }, key: string = name): void {
    if (this.quiet) return;
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < this.gapMs) return;
    this.last.set(key, now);
    this.audio.play(name, opts);
  }
}
