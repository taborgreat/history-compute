/**
 * The light gun and the light pen, headless: a photocell in a hand-held tube,
 * held against the face of a point-plotting CRT (a CrtFace in 'points' mode).
 *
 * The device knows nothing about where it is. It only fires a pulse when the
 * beam strikes the phosphor in the small patch its optics look at, bright
 * enough to see. The COMPUTER knows what it was drawing at that instant, so
 * the pulse's timing says what was picked. That is the whole trick, and this
 * model keeps it honest: the aim (where the person holds it) decides only
 * which flashes the photocell can see; WHAT was picked is decided by time,
 * from the display's own record of what it was drawing when the pulse came.
 *
 *   const gun = new LightPen<Item>(sim, LIGHT_GUN_SAGE);
 *   gun.watch(face, (t) => display.drawingAt(t));   // what the computer was drawing at time t
 *   gun.aimAt(0.31, -0.2);                           // the person holds it there (face units, −1..1)
 *   gun.pull();                                      // SAGE: the trigger arms it until the next bright spot under it
 *   gun.hit.on((h) => h.item);                       // h.t: the pulse; h.flashT: the flash; h.seq: drawing order
 *
 * Two kinds, one part:
 *  - 'gun' (SAGE's MX-1900/FSQ data-selecting light gun, born with Whirlwind):
 *    trigger-actuated. Pulling the trigger arms it; it fires ONCE, on the next
 *    flash under it bright enough to see, then waits for the next pull.
 *  - 'pen' (a 1960s light pen: the PDP-1's Type 32, the TX-2's): live all
 *    the time; every flash it sees sends a pulse (the PDP-1 sets its light-pen
 *    status bit and program flag 3; the program clears them).
 *
 * The photocell sees only the FLASH as the beam strikes (the blue fluorescence
 * of a P7 or P14 screen), never the long afterglow: SAGE's gun was "limited to
 * the bright blue light emitted from the viewing screen". So it reacts to
 * `plot` calls, not to what is still glowing.
 */
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { CrtFace } from '../crt/model';

export type PenKind = 'gun' | 'pen';

export interface LightPenOptions {
  kind?: PenKind;
  /** Radius of the patch of the face the photocell sees, in face units (the CrtFace's −1..1). */
  aperture?: number;
  /** From the flash to the pulse at the computer (photocell, amplifier, cable), µs. */
  latency?: Time;
  /** How long the pulse lasts, µs. */
  pulse?: Time;
  /** The intensity a flash needs for the photocell to fire (0–1 of the display's brightest). */
  threshold?: number;
  /**
   * 'once': armed by the trigger, fires on the first flash it sees, then waits
   * for the next pull (the gun). 'every': every flash it sees fires (the pen).
   */
  mode?: 'once' | 'every';
}

/** SAGE's light gun (MX-1900/FSQ): a trigger, one pick per pull, only high-intensity spots fire it. */
export const LIGHT_GUN_SAGE: LightPenOptions = { kind: 'gun', aperture: 0.03, latency: 1, pulse: 2, threshold: 0.7, mode: 'once' };
/** A 1960s light pen (the PDP-1's Type 32): always live, every flash it sees is a pulse. */
export const LIGHT_PEN_1960S: LightPenOptions = { kind: 'pen', aperture: 0.02, latency: 0.5, pulse: 1, threshold: 0.3, mode: 'every' };

/** One flash the beam made on a watched face, in drawing order. */
export interface PenFlash {
  /** Drawing order: the flash's number since `watch` began (1, 2, 3 …). */
  seq: number;
  t: Time;
  x: number;
  y: number;
  intensity: number;
}

/** A pulse from the photocell, and what the computer made of it. */
export interface PenHit<T = unknown> {
  /** When the pulse reached the computer. */
  t: Time;
  /** When the beam struck the spot that fired it. */
  flashT: Time;
  /** That flash's place in the display's drawing order. */
  seq: number;
  /**
   * The coordinates the display was plotting when the pulse came (the
   * computer's own registers: the PDP-1 leaves them in AC and IO). Nothing the
   * pen measured.
   */
  x: number;
  y: number;
  /** What the computer was drawing at the instant the pulse arrived, from `identify(t)`; null if it can't say. */
  item: T | null;
}

interface Watch<T> {
  face: CrtFace;
  identify: ((t: Time) => T | null) | null;
  seq: number;
  last: PenFlash | null;
}

export class LightPen<T = unknown> {
  readonly partId = 'light-pen';
  readonly kind: PenKind;
  aperture: number;
  latency: Time;
  pulse: Time;
  threshold: number;
  mode: 'once' | 'every';
  /** Where the person holds it on the face (face units), or null: away from the screen. */
  aim: { x: number; y: number } | null = null;
  /** The gun's trigger logic: armed by a pull, until a flash fires it (or `release`). Always true for a pen. */
  armed: boolean;
  /** The photocell's output pulse. */
  readonly photocell: Signal<boolean>;
  /** The computer's light-gun (or light-pen status) flip-flop: set by a pulse, cleared by the program. */
  flag = false;
  readonly hit = new Emitter<PenHit<T>>();
  /** Fires on every flash on a watched face (what the beam is doing), seen or not. */
  readonly flashed = new Emitter<PenFlash & { seen: boolean }>();
  /** Fires when the trigger is pulled or let go. */
  readonly triggered = new Emitter<{ t: Time; armed: boolean }>();
  lastHit: PenHit<T> | null = null;
  /** Pulls of the trigger, pulses fired, flashes seen and not seen since built. */
  pulls = 0;
  hits = 0;
  seen = 0;
  missed = 0;
  /** When the trigger was last pulled (sim µs), or null. */
  pulledAt: Time | null = null;

  private watches: Watch<T>[] = [];
  /** This pen's listener on each face it watches (one per face, however many watches). */
  private readonly listening = new Map<CrtFace, () => void>();
  private firing: EventHandle | null = null;
  private readonly pending = new Set<EventHandle>();

  constructor(
    private readonly sim: Sim,
    opts: LightPenOptions = {},
  ) {
    this.kind = opts.kind ?? 'pen';
    this.aperture = opts.aperture ?? 0.025;
    this.latency = opts.latency ?? 1;
    this.pulse = opts.pulse ?? 2;
    this.threshold = opts.threshold ?? 0.5;
    this.mode = opts.mode ?? (this.kind === 'gun' ? 'once' : 'every');
    this.armed = this.mode === 'every';
    this.photocell = boolSignal(sim, `${this.kind === 'gun' ? 'light gun' : 'light pen'} photocell`);
  }

  /**
   * See every spot the beam draws on this face (it listens to the face's
   * `plotted`). `identify(t)` is the computer's side: what it was drawing at
   * sim time t (called when a pulse arrives). Returns a function that stops
   * watching. A display that plots some other way can call `flash()` itself.
   */
  watch(face: CrtFace, identify?: (t: Time) => T | null): () => void {
    const w: Watch<T> = { face, identify: identify ?? null, seq: 0, last: null };
    this.watches.push(w);
    if (!this.listening.has(face)) this.listening.set(face, face.plotted.on((p) => this.onFlash(face, p.x, p.y, p.intensity)));
    return () => this.unwatch(face, w);
  }

  /** The beam has just struck (x, y) on `face` (or on the only watched face): for displays that don't plot through a watched face. */
  flash(x: number, y: number, intensity = 1, face?: CrtFace): void {
    const f = face ?? this.watches[0]?.face;
    if (f) this.onFlash(f, x, y, intensity);
  }

  /** Is (x, y) inside the patch the photocell looks at now? (The optics, not the selection.) */
  sees(x: number, y: number): boolean {
    if (!this.aim) return false;
    const dx = x - this.aim.x;
    const dy = y - this.aim.y;
    return dx * dx + dy * dy <= this.aperture * this.aperture;
  }

  /** Hold it against the face at (x, y), face units; null takes it away from the screen. */
  aimAt(x: number | null, y?: number): void {
    this.aim = x === null ? null : { x, y: y ?? 0 };
  }

  /** The gun's trigger: arm it until the next flash it sees (a pen is always live). */
  pull(): void {
    this.pulls++;
    this.pulledAt = this.sim.now;
    this.armed = true;
    this.triggered.emit({ t: this.sim.now, armed: true });
  }

  /** Let the trigger go without a pick (the gun moved away, or the operator gave up). */
  release(): void {
    if (this.mode === 'every') return;
    if (this.firing) {
      this.sim.cancel(this.firing);
      this.pending.delete(this.firing);
      this.firing = null;
    }
    if (!this.armed) return;
    this.armed = false;
    this.triggered.emit({ t: this.sim.now, armed: false });
  }

  /** The program clears the flip-flop after reading it. */
  clearFlag(): void {
    this.flag = false;
  }

  /** Flashes drawn on a watched face so far (the drawing order's last number). */
  drawn(face?: CrtFace): number {
    const w = face ? this.watches.find((x) => x.face === face) : this.watches[0];
    return w?.seq ?? 0;
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    return {
      kind: this.kind === 'gun' ? 'light gun (trigger)' : 'light pen',
      aimed: this.aim ? `${this.aim.x.toFixed(3)}, ${this.aim.y.toFixed(3)}` : 'away from the screen',
      armed: this.armed,
      photocell: this.photocell.value ? 'pulse' : '—',
      'flashes seen': this.seen,
      pulses: this.hits,
      'last pick': this.lastHit ? `flash ${this.lastHit.seq} at ${(this.lastHit.t / 1e6).toFixed(6)} s` : '—',
    };
  }

  dispose(): void {
    for (const w of [...this.watches]) this.unwatch(w.face, w);
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
    this.hit.clear();
    this.flashed.clear();
    this.triggered.clear();
  }

  // --- the photocell ---------------------------------------------------------------------------
  private onFlash(face: CrtFace, x: number, y: number, intensity: number): void {
    const w = this.watches.find((q) => q.face === face);
    if (!w) return;
    const fl: PenFlash = { seq: ++w.seq, t: this.sim.now, x, y, intensity };
    w.last = fl;
    const seen = intensity >= this.threshold && this.sees(x, y);
    this.flashed.emit({ ...fl, seen });
    if (!seen) return;
    this.seen++;
    if (!this.armed || this.firing) return;
    // the photocell responds now; its pulse reaches the computer `latency` later
    const h: EventHandle = this.sim.after(
      this.latency,
      () => {
        this.pending.delete(h);
        if (this.firing === h) this.firing = null;
        this.fire(w, fl);
      },
      'light pen pulse',
    );
    this.pending.add(h);
    if (this.mode === 'once') this.firing = h;
  }

  private fire(w: Watch<T>, fl: PenFlash): void {
    if (!this.armed) return;
    const t = this.sim.now;
    this.photocell.set(true);
    const off: EventHandle = this.sim.after(
      this.pulse,
      () => {
        this.pending.delete(off);
        this.photocell.set(false);
      },
      'light pen pulse ends',
    );
    this.pending.add(off);
    // what the computer was drawing when the pulse arrived: by time, not by where the pen is
    const at = w.last ?? fl;
    const h: PenHit<T> = { t, flashT: fl.t, seq: at.seq, x: at.x, y: at.y, item: w.identify ? w.identify(t) : null };
    this.flag = true;
    this.hits++;
    this.lastHit = h;
    if (this.mode === 'once') {
      this.armed = false;
      this.triggered.emit({ t, armed: false });
    }
    this.hit.emit(h);
  }

  private unwatch(face: CrtFace, w: Watch<T>): void {
    const i = this.watches.indexOf(w);
    if (i < 0) return;
    this.watches.splice(i, 1);
    if (this.watches.some((q) => q.face === face)) return;
    this.listening.get(face)?.();
    this.listening.delete(face);
  }
}
