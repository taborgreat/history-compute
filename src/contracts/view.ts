/**
 * CONTRACT — owned by the lead. The services a station's VIEW gets besides the
 * stage: sound, people figures, and the HUD. Implementations live in
 * src/bench/audio.ts, src/parts/people/, src/bench/hud.ts.
 */
import type { Object3D, Vector3 } from 'three';
import type { Time } from '../core/time';

// --- Sound ----------------------------------------------------------------

/** Synthesized mechanical sounds every station shares (no sample files). */
export type SoundName =
  | 'click' // a sounder armature striking down
  | 'clack' // a sounder armature returning
  | 'relay' // a small relay closing
  | 'key-down'
  | 'key-up'
  | 'typebar' // a typebar striking paper
  | 'carriage' // a carriage returning
  | 'bell'
  | 'dial-tick' // one dial pulse / selector step
  | 'ratchet'
  | 'punch' // a hole punched in card or tape
  | 'thunk' // something heavy settling
  | 'tick' // a clock tick
  | 'chime';

export interface ToneHandle {
  setFreq(hz: number): void;
  setVolume(v: number): void;
  stop(): void;
}

export interface AudioEngine {
  readonly muted: boolean;
  setMuted(m: boolean): void;
  play(name: SoundName, opts?: { volume?: number; pitch?: number }): void;
  /** A tone for a fixed duration (seconds of wall time). */
  tone(hz: number, seconds: number, opts?: { volume?: number; type?: OscillatorType }): void;
  /** A tone that holds until stopped (a sounder hum, an FSK carrier). */
  startTone(hz: number, opts?: { volume?: number; type?: OscillatorType }): ToneHandle;
  noise(seconds: number, opts?: { volume?: number }): void;
  /** Raw access for stations that need it (B1 voice, H5 modem tones). Null until the user has interacted. */
  context(): AudioContext | null;
  /** Where to connect your own audio nodes so the shared mute and limiter apply. Null until the context exists. */
  output(): AudioNode | null;
}

// --- People ---------------------------------------------------------------

/** What a figure is doing. Each loops until another starts. */
export type PersonAction =
  | 'idle'
  | 'write' // pen, stylus, chisel
  | 'read'
  | 'walk'
  | 'carry' // walking with a bundle
  | 'key' // working a telegraph key
  | 'listen' // head cocked to a sounder
  | 'crank'
  | 'type'
  | 'press' // pressing down: a press, a punch, a seal
  | 'look' // through a telescope, at a screen
  | 'hand-over'
  | 'think'
  | 'sleep'
  | 'kneel' // kneeling at work: a counting board on the ground, a hearth
  | 'cut' // working a blade back and forth: notching a bone, trimming a quill
  | 'phone'; // a telephone receiver held to the ear, speaking into the mouthpiece

export interface PersonFigure {
  readonly object: Object3D;
  readonly name: string;
  /**
   * Start an action (it loops until another starts). With `drive`, the hand
   * follows the machine instead, read every frame: key and press 0–1 (how far
   * down), crank the crank's angle in radians, type 0–1 strike (each new strike
   * changes hand), listen 0–1 (a click heard), write 0–1 (the pen along the
   * line), cut 0–1 (the blade drawn back or pushed), phone 1 speaking / 0 listening.
   * `down` (0–1) puts the pen or stylus on the work exactly when the model's nib does.
   */
  do(action: PersonAction, opts?: { drive?: () => number; down?: () => number }): void;
  /** Walk to (x, z) on the bench over `duration` µs of simulated time, then resume the action. */
  walkTo(x: number, z: number, duration: Time): void;
  /** Turn to face a direction (radians about y; 0 faces +z, toward the viewer) over `duration` µs. */
  face(yaw: number, duration?: Time): void;
  /**
   * Put a hand on something on the bench (a key, a crank handle, a lever): a
   * world point, or a function giving one each frame; null lets go. The arm
   * reaches it over whatever the action is doing, blending in and out.
   */
  reach(target: Vector3 | (() => Vector3 | null) | null, hand?: 'right' | 'left'): void;
  /**
   * Sit for desk work (most desk work was done sitting), or stand. The seat
   * defaults to a stool; 'ground' sits cross-legged with no furniture (the
   * ancient Near East, a scribe on the floor), 'chair' and 'bench' for later desks.
   */
  setSeated(on: boolean, seat?: 'stool' | 'chair' | 'bench' | 'ground'): void;
  /**
   * Hold or wear a thing: it follows that body part (a headset, a tool in the
   * hand, a hat). A hand holds one thing: while something you attached to the
   * right hand is visible, the figure's own pen, blade or letter there stays
   * hidden, so a station can put its real tool in the hand (hide or remove
   * yours to give the figure's back).
   */
  attach(object: Object3D, to: 'head' | 'chest' | 'right-hand' | 'left-hand'): void;
  /** Whether a walkTo is under way. */
  readonly walking: boolean;
  /** A speech bubble for `ms` of wall time. */
  say(text: string, ms?: number): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

export type CarrierMode =
  | 'foot'
  | 'runner'
  | 'donkey'
  | 'horse'
  | 'relay-riders'
  | 'coach'
  | 'ship'
  | 'train'
  | 'messenger-boy';

export interface JourneyView {
  dispose(): void;
}

export interface PersonDirector {
  /**
   * A low-poly person on the bench, timed by the sim. About 0.30 m tall at
   * scale 1 (a person beside tabletop machines); 5.7 for a room at real size.
   * `role` adds small props: scribe, monk, messenger, clerk, telegrapher or
   * operator (green eyeshade), telephone-operator (headset), boy,
   * and 'seated' sits the figure on a stool. `label: false` hides the name tag.
   */
  figure(opts: { name: string; role?: string; color?: string; position?: [number, number, number]; scale?: number; label?: boolean }): PersonFigure;
  /**
   * Show a carry over distance: a strip map from one place to another with the
   * carrier moving between departsAt and arrivesAt (sim time). Purely visual:
   * the MODEL decides the times (see core/carry.ts) and schedules the arrival.
   */
  journey(opts: {
    from: string;
    to: string;
    km: number;
    by: CarrierMode;
    departsAt: Time;
    arrivesAt: Time;
    position?: [number, number, number];
  }): JourneyView;
}

// --- HUD ------------------------------------------------------------------

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Small 2D panels floating over the stage, styled the same on every Bench. */
export interface Hud {
  readonly root: HTMLElement;
  panel(opts?: { title?: string; corner?: Corner; className?: string }): HTMLElement;
  /** A labelled live value in a panel; returns a setter. */
  readout(panel: HTMLElement, label: string, initial?: string): (value: string) => void;
  button(panel: HTMLElement, label: string, onClick: () => void, opts?: { title?: string; primary?: boolean }): HTMLButtonElement;
  toast(text: string, ms?: number): void;
}
