/**
 * A tiny signal kit for the telephone's waveforms: one-pole filters, RBJ
 * biquads, and a resampler (a microphone's 44.1 or 48 kHz down to the
 * telephone's own rate). Headless and pure; no Web Audio here.
 *
 * Everything runs one sample at a time on plain numbers, so a station's model
 * can push a voice through a transmitter, a line and a receiver sample by
 * sample, deterministically.
 */

/** The rate the telephone's waveforms are computed at, samples a second. */
export const VOICE_RATE = 8000;

/** µs per sample at VOICE_RATE. */
export const SAMPLE_US = 1e6 / VOICE_RATE;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** A one-pole low-pass (an RC filter). */
export class OnePoleLow {
  private y = 0;
  private readonly a: number;
  constructor(cutHz: number, sampleRate = VOICE_RATE) {
    this.a = 1 - Math.exp((-2 * Math.PI * cutHz) / sampleRate);
  }
  step(x: number): number {
    this.y += this.a * (x - this.y);
    return this.y;
  }
  reset(v = 0): void {
    this.y = v;
  }
}

/** A one-pole high-pass: passes the changes, blocks a steady level (a DC blocker). */
export class OnePoleHigh {
  private x1 = 0;
  private y1 = 0;
  private readonly r: number;
  constructor(cutHz: number, sampleRate = VOICE_RATE) {
    this.r = Math.exp((-2 * Math.PI * cutHz) / sampleRate);
  }
  step(x: number): number {
    const y = x - this.x1 + this.r * this.y1;
    this.x1 = x;
    this.y1 = y;
    return y;
  }
  /** Start from a steady input `x` (no step at the first sample). */
  reset(x = 0): void {
    this.x1 = x;
    this.y1 = 0;
  }
}

/** One second-order section (RBJ "Audio EQ Cookbook" coefficients). */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private constructor(
    private b0: number,
    private b1: number,
    private b2: number,
    private a1: number,
    private a2: number,
  ) {}

  /** Take another section's coefficients, keeping this one's memory (a glide with no click). */
  retune(from: Biquad): void {
    this.b0 = from.b0;
    this.b1 = from.b1;
    this.b2 = from.b2;
    this.a1 = from.a1;
    this.a2 = from.a2;
  }

  private static make(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Biquad {
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
  }

  /** Band-pass with 0 dB gain at its centre. */
  static bandpass(hz: number, q: number, sampleRate = VOICE_RATE): Biquad {
    const w = (2 * Math.PI * Math.min(hz, sampleRate * 0.49)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    return Biquad.make(alpha, 0, -alpha, 1 + alpha, -2 * Math.cos(w), 1 - alpha);
  }

  /** A resonance with unity gain at DC (a formant, a diaphragm). */
  static resonator(hz: number, q: number, sampleRate = VOICE_RATE): Biquad {
    return Biquad.lowpass(hz, q, sampleRate);
  }

  static lowpass(hz: number, q = Math.SQRT1_2, sampleRate = VOICE_RATE): Biquad {
    const w = (2 * Math.PI * Math.min(hz, sampleRate * 0.49)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    return Biquad.make((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  static highpass(hz: number, q = Math.SQRT1_2, sampleRate = VOICE_RATE): Biquad {
    const w = (2 * Math.PI * Math.min(hz, sampleRate * 0.49)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    return Biquad.make((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  /** A peak (or dip) of `gainDb` at `hz`. */
  static peaking(hz: number, q: number, gainDb: number, sampleRate = VOICE_RATE): Biquad {
    const w = (2 * Math.PI * Math.min(hz, sampleRate * 0.49)) / sampleRate;
    const A = Math.pow(10, gainDb / 40);
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    return Biquad.make(1 + alpha * A, -2 * c, 1 - alpha * A, 1 + alpha / A, -2 * c, 1 - alpha / A);
  }

  step(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  reset(): void {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
}

/**
 * Resample a stream from one rate to another, a block at a time: two
 * Butterworth low-pass sections below the new Nyquist rate, then linear
 * interpolation at the new spacing. Good for a voice going to 8 kHz.
 */
export class Resampler {
  private readonly step: number;
  private readonly f1: Biquad;
  private readonly f2: Biquad;
  /** Position of the next output sample, in input samples, relative to `prev`. */
  private pos = 0;
  private prev = 0;
  private primed = false;

  constructor(
    readonly inRate: number,
    readonly outRate = VOICE_RATE,
  ) {
    this.step = inRate / outRate;
    const cut = Math.min(inRate, outRate) * 0.45;
    // a 4th-order Butterworth as two sections (Q 0.541 and 1.307)
    this.f1 = Biquad.lowpass(cut, 0.5412, inRate);
    this.f2 = Biquad.lowpass(cut, 1.3066, inRate);
  }

  /** Feed input samples; returns the output samples they complete. */
  push(input: ArrayLike<number>): Float32Array {
    const out: number[] = [];
    for (let i = 0; i < input.length; i++) {
      const x = this.inRate > this.outRate ? this.f2.step(this.f1.step(input[i])) : input[i];
      if (!this.primed) {
        this.prev = x;
        this.primed = true;
        continue;
      }
      // output samples that fall between prev (at 0) and x (at 1)
      while (this.pos <= 1) {
        out.push(this.prev + (x - this.prev) * this.pos);
        this.pos += this.step;
      }
      this.pos -= 1;
      this.prev = x;
    }
    return Float32Array.from(out);
  }
}

/** Root mean square of a run of samples. */
export function rms(xs: ArrayLike<number>, from = 0, to = xs.length): number {
  let s = 0;
  const n = Math.max(0, to - from);
  for (let i = from; i < to; i++) s += xs[i] * xs[i];
  return n ? Math.sqrt(s / n) : 0;
}

/** Decibels of a power ratio (clamped so silence is finite). */
export function powerDb(signal: number, noise: number): number {
  return 10 * Math.log10(Math.max(signal, 1e-30) / Math.max(noise, 1e-30));
}

/**
 * The largest normalized cross-correlation of b against a, over lags 0…maxLag
 * samples (b may lag a). 1 is the same shape; 0 is unrelated.
 */
export function bestCorrelation(a: ArrayLike<number>, b: ArrayLike<number>, maxLag: number): { r: number; lag: number } {
  let best = { r: 0, lag: 0 };
  const n = Math.min(a.length, b.length);
  for (let lag = 0; lag <= maxLag; lag++) {
    let sab = 0;
    let saa = 0;
    let sbb = 0;
    for (let i = 0; i + lag < n; i++) {
      const x = a[i];
      const y = b[i + lag];
      sab += x * y;
      saa += x * x;
      sbb += y * y;
    }
    const r = saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
    if (Math.abs(r) > Math.abs(best.r)) best = { r, lag };
  }
  return best;
}
