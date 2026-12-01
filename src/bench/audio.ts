/**
 * The Bench's sound: one AudioContext for the whole app, every sound
 * synthesized (no sample files). Implements AudioEngine (src/contracts/view.ts).
 *
 * How it works
 *  - The AudioContext is created on the first user gesture (pointer, key or
 *    touch), or as soon as a sound is asked for after the page has had one
 *    (navigator.userActivation), because browsers keep audio silent until
 *    the person has interacted. Until then context() returns null and play()
 *    does nothing; a startTone() made before then starts when the context
 *    does. If the browser suspends the context later (a phone call, a
 *    backgrounded tab), the next gesture resumes it.
 *  - Mechanical sounds are rendered once each, in three slightly different
 *    takes, by a small pure synthesizer (synthesizeSound below): exponentially
 *    decaying resonances for the struck metal and wood, plus short band-passed
 *    noise bursts for the impact. play() then costs one buffer source and one
 *    gain node, disconnected when it ends, so dozens a second are fine. At
 *    most MAX_VOICES play at once; past that new ones are dropped.
 *  - Everything goes through one master gain (the mute) and a gentle limiter
 *    so many overlapping clicks don't clip. Mute is remembered in
 *    localStorage under 'bench.audio.muted' ('1' or '0').
 *  - Tones are oscillators. Their volume changes glide (time constant 6 ms)
 *    so they never click; frequency changes keep the phase continuous, as an
 *    oscillator does, with a 0.3 ms glide: fast enough for 300-baud FSK.
 *
 * The sounds (what each stands for, and the choices made)
 *  - click / clack: a telegraph sounder's armature striking down onto its
 *    anvil, and returning against the back stop. Operators read Morse from
 *    the difference: "The lever of the telegraphic sounder makes a sound at
 *    each movement, the downward motion producing the heavier one. The
 *    down-stroke indicates the commencement of a dot or a dash and the
 *    up-stroke its termination" (F. L. Pope, Modern Practice of the Electric
 *    Telegraph, 1891, §378). So click is heavier and lower (a brass knock
 *    with a woody body), clack lighter, shorter and brighter.
 *  - relay: a small armature closing, with the double tick of contact bounce.
 *  - key-down / key-up: a telegraph key's lever meeting its contact, and its
 *    spring lifting it back against the upper stop.
 *  - typebar: a typebar slapping the platen through the ribbon, then the
 *    escapement letting the carriage step.
 *  - carriage: a carriage return: the line-space pawl, the slide with the
 *    escapement rack ticking past, the thump at the margin stop.
 *  - bell: a small struck dome bell (inharmonic partials 1 : 2.32 : 4.25 :
 *    6.63 with a beating twin of the fundamental; our choice, by ear).
 *  - dial-tick: one dial pulse (the impulse contacts). ratchet: a pawl lifting
 *    over a tooth and dropping. punch: a die shearing through card or tape.
 *    thunk: something heavy settling. tick: a clock's escapement. chime: a
 *    soft two-note chime (C6, E6) for "done", not a period sound.
 *  - Frequencies and decay times are chosen by ear to read clearly through
 *    laptop speakers; they are not measurements of particular instruments.
 */
import type { AudioEngine, SoundName, ToneHandle } from '../contracts/view';

export const MUTED_KEY = 'bench.audio.muted';
const MASTER_LEVEL = 0.8;
const MAX_VOICES = 48;
const TAKES = 3;
const GESTURES = ['pointerdown', 'pointerup', 'mousedown', 'keydown', 'touchend', 'click'] as const;

/** An AudioEngine that can also be shut down (closing its AudioContext). */
export interface BenchAudioEngine extends AudioEngine {
  dispose(): void;
}

// --- Synthesis (pure; no Web Audio) -------------------------------------------------

/** A small seeded generator (mulberry32), so each take of a sound is the same every time. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A resonance of a struck part: a sine starting at zero phase, decaying with time constant `decay` (s). */
function mode(out: Float32Array, sr: number, t0: number, hz: number, amp: number, decay: number, attack = 0): void {
  const start = Math.round(t0 * sr);
  const n = Math.min(out.length - start, Math.ceil(decay * 8 * sr));
  if (n <= 0 || hz >= sr / 2) return;
  const w = (2 * Math.PI * hz) / sr;
  const k = Math.exp(-1 / (decay * sr));
  const a = Math.max(1, attack * sr);
  let env = amp;
  for (let i = 0; i < n; i++) {
    out[start + i] += env * Math.sin(w * i) * (i < a ? i / a : 1);
    env *= k;
  }
}

/** A noise burst (decaying with time constant `decay`) through a band-pass at `hz` with quality `q`. */
function burst(out: Float32Array, sr: number, t0: number, amp: number, decay: number, hz: number, q: number, rand: () => number): void {
  const start = Math.round(t0 * sr);
  const n = Math.min(out.length - start, Math.ceil(decay * 10 * sr) + Math.ceil(sr * 0.004));
  if (n <= 0) return;
  const k = Math.exp(-1 / (decay * sr));
  const src = new Float32Array(n);
  let env = amp;
  for (let i = 0; i < n; i++) {
    src[i] = (rand() * 2 - 1) * env;
    env *= k;
  }
  bandpass(src, sr, Math.min(hz, sr * 0.45), q);
  for (let i = 0; i < n; i++) out[start + i] += src[i];
}

/** In place: RBJ cookbook band-pass (0 dB peak), one biquad. */
function bandpass(x: Float32Array, sr: number, hz: number, q: number): void {
  const w0 = (2 * Math.PI * hz) / sr;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = b0 * x0 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

/** A sine whose pitch falls from `from` to `to` Hz over `glide` s, decaying with time constant `decay`. */
function sweep(out: Float32Array, sr: number, t0: number, from: number, to: number, glide: number, amp: number, decay: number): void {
  const start = Math.round(t0 * sr);
  const n = Math.min(out.length - start, Math.ceil(decay * 8 * sr));
  let phase = 0;
  let env = amp;
  const k = Math.exp(-1 / (decay * sr));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = t < glide ? from + (to - from) * (t / glide) : to;
    phase += (2 * Math.PI * f) / sr;
    out[start + i] += env * Math.sin(phase);
    env *= k;
  }
}

interface Recipe {
  seconds: number;
  /** Peak level after normalizing, before the play() volume. */
  peak: number;
  /** d: this take's small detune (about ±2.5%); r: its noise. */
  render(out: Float32Array, sr: number, d: number, r: () => number): void;
}

const RECIPES: Record<SoundName, Recipe> = {
  click: {
    seconds: 0.14,
    peak: 0.9,
    render(o, sr, d, r) {
      burst(o, sr, 0, 1, 0.0012, 2600 * d, 0.8, r);
      burst(o, sr, 0, 0.5, 0.004, 700 * d, 0.7, r);
      mode(o, sr, 0, 420 * d, 0.55, 0.03);
      mode(o, sr, 0, 1130 * d, 0.42, 0.02);
      mode(o, sr, 0, 2380 * d, 0.3, 0.011);
      mode(o, sr, 0, 3920 * d, 0.16, 0.006);
    },
  },
  clack: {
    seconds: 0.1,
    peak: 0.62,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.8, 0.0008, 4300 * d, 0.9, r);
      mode(o, sr, 0, 780 * d, 0.22, 0.016);
      mode(o, sr, 0, 1720 * d, 0.33, 0.011);
      mode(o, sr, 0, 3150 * d, 0.26, 0.007);
      mode(o, sr, 0, 5200 * d, 0.14, 0.004);
    },
  },
  relay: {
    seconds: 0.05,
    peak: 0.42,
    render(o, sr, d, r) {
      burst(o, sr, 0, 1, 0.0004, 6200 * d, 1, r);
      burst(o, sr, 0.0011, 0.45, 0.0004, 6200 * d, 1, r); // contact bounce
      burst(o, sr, 0.0019, 0.2, 0.0004, 6200 * d, 1, r);
      mode(o, sr, 0, 2950 * d, 0.22, 0.006);
      mode(o, sr, 0, 5100 * d, 0.14, 0.004);
    },
  },
  'key-down': {
    seconds: 0.1,
    peak: 0.5,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.9, 0.0018, 1900 * d, 0.6, r);
      mode(o, sr, 0, 230 * d, 0.5, 0.018);
      mode(o, sr, 0, 960 * d, 0.35, 0.014);
      mode(o, sr, 0, 2650 * d, 0.18, 0.006);
    },
  },
  'key-up': {
    seconds: 0.07,
    peak: 0.34,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.7, 0.001, 3100 * d, 0.7, r);
      mode(o, sr, 0, 1380 * d, 0.28, 0.009);
      mode(o, sr, 0, 3450 * d, 0.16, 0.005);
    },
  },
  typebar: {
    seconds: 0.17,
    peak: 0.78,
    render(o, sr, d, r) {
      burst(o, sr, 0, 1, 0.0035, 1500 * d, 0.5, r);
      mode(o, sr, 0, 135 * d, 0.6, 0.028); // the rubber platen
      mode(o, sr, 0, 2750 * d, 0.16, 0.022);
      mode(o, sr, 0, 4150 * d, 0.09, 0.014);
      burst(o, sr, 0.028, 0.35, 0.0007, 4600 * d, 1, r); // the escapement steps
      mode(o, sr, 0.028, 3300 * d, 0.1, 0.005);
    },
  },
  carriage: {
    seconds: 0.62,
    peak: 0.8,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.55, 0.001, 3600 * d, 0.9, r); // line-space pawl
      mode(o, sr, 0, 2400 * d, 0.18, 0.008);
      // the slide: band-passed noise swelling and fading over 0.4 s
      const s0 = Math.round(0.02 * sr);
      const n = Math.round(0.4 * sr);
      const slide = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const env = Math.min(1, t / 0.1) * Math.min(1, (1 - t) / 0.1);
        slide[i] = (r() * 2 - 1) * 0.22 * env;
      }
      bandpass(slide, sr, 650 * d, 0.5);
      for (let i = 0; i < n && s0 + i < o.length; i++) o[s0 + i] += slide[i];
      for (let k = 0; k < 16; k++) burst(o, sr, 0.04 + k * 0.0225, 0.12, 0.0005, 5200 * d, 1.2, r); // the rack ticking past
      const stop = 0.42; // the margin stop
      mode(o, sr, stop, 92 * d, 0.85, 0.05);
      mode(o, sr, stop, 300 * d, 0.35, 0.03);
      mode(o, sr, stop, 1850 * d, 0.14, 0.04);
      burst(o, sr, stop, 0.6, 0.003, 1200 * d, 0.6, r);
    },
  },
  bell: {
    seconds: 1.9,
    peak: 0.55,
    render(o, sr, d, r) {
      const f0 = 1640 * d;
      const partials: [number, number, number][] = [
        [1, 1, 1.1],
        [2.32, 0.42, 0.55],
        [4.25, 0.22, 0.3],
        [6.63, 0.1, 0.16],
      ];
      for (const [ratio, amp, decay] of partials) mode(o, sr, 0, f0 * ratio, amp, decay, 0.0006);
      mode(o, sr, 0, f0 * 1.0035, 0.35, 1, 0.0006); // a beating twin: the shimmer of a real bell
      burst(o, sr, 0, 0.4, 0.0008, 6000, 1, r); // the striker
    },
  },
  'dial-tick': {
    seconds: 0.04,
    peak: 0.32,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.65, 0.0007, 2700 * d, 0.8, r);
      mode(o, sr, 0, 1900 * d, 0.16, 0.006);
      mode(o, sr, 0, 4300 * d, 0.09, 0.003);
    },
  },
  ratchet: {
    seconds: 0.05,
    peak: 0.45,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.4, 0.0005, 3800 * d, 1, r); // the pawl lifts
      burst(o, sr, 0.006, 1, 0.0006, 4200 * d, 1, r); // and drops into the next tooth
      mode(o, sr, 0.006, 3250 * d, 0.25, 0.008);
      mode(o, sr, 0.006, 6100 * d, 0.12, 0.004);
    },
  },
  punch: {
    seconds: 0.15,
    peak: 0.75,
    render(o, sr, d, r) {
      burst(o, sr, 0, 1, 0.0015, 2600 * d, 0.7, r); // the paper shears
      burst(o, sr, 0, 0.5, 0.0005, 6500 * d, 1, r);
      mode(o, sr, 0, 105 * d, 0.7, 0.04); // the punch bottoming
      mode(o, sr, 0, 420 * d, 0.3, 0.02);
      mode(o, sr, 0, 1420 * d, 0.18, 0.018);
      mode(o, sr, 0, 3100 * d, 0.1, 0.01);
    },
  },
  thunk: {
    seconds: 0.45,
    peak: 0.9,
    render(o, sr, d, r) {
      sweep(o, sr, 0, 88 * d, 52 * d, 0.15, 1, 0.09);
      burst(o, sr, 0, 0.6, 0.012, 380 * d, 0.5, r);
      mode(o, sr, 0, 190 * d, 0.3, 0.05);
      mode(o, sr, 0, 640 * d, 0.1, 0.02);
    },
  },
  tick: {
    seconds: 0.035,
    peak: 0.3,
    render(o, sr, d, r) {
      burst(o, sr, 0, 0.6, 0.0005, 3400 * d, 1.2, r);
      mode(o, sr, 0, 2250 * d, 0.15, 0.005);
      mode(o, sr, 0, 5300 * d, 0.08, 0.002);
    },
  },
  chime: {
    seconds: 1.5,
    peak: 0.4,
    render(o, sr, d) {
      for (const [hz, t0] of [
        [1046.5 * d, 0],
        [1318.5 * d, 0.12],
      ]) {
        mode(o, sr, t0, hz, 1, 0.7, 0.004);
        mode(o, sr, t0, hz * 2, 0.12, 0.3, 0.004);
        mode(o, sr, t0, hz * 3, 0.05, 0.2, 0.004);
      }
    },
  },
};

/**
 * Render one take (0, 1 or 2) of a sound at a sample rate: mono samples
 * normalized to the sound's peak, ending in a 3 ms fade. Pure and
 * deterministic; exported for offline rendering and tests.
 */
export function synthesizeSound(name: SoundName, sampleRate: number, take = 0): Float32Array<ArrayBuffer> {
  const recipe = RECIPES[name];
  const out = new Float32Array(Math.ceil(recipe.seconds * sampleRate));
  const detune = 1 + 0.025 * ((take % TAKES) - 1);
  recipe.render(out, sampleRate, detune, seeded(0x5eed + take * 7919 + name.length * 131));
  let max = 0;
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]));
  const gain = max > 0 ? recipe.peak / max : 0;
  const fade = Math.min(out.length, Math.round(0.003 * sampleRate));
  for (let i = 0; i < out.length; i++) {
    const tail = out.length - i;
    out[i] *= gain * (tail < fade ? tail / fade : 1);
  }
  return out;
}

// --- The engine ---------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}

function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMuted(m: boolean): void {
  try {
    localStorage.setItem(MUTED_KEY, m ? '1' : '0');
  } catch {
    /* storage blocked (private window, sandbox): mute just isn't remembered */
  }
}

/** True once the page has had a user gesture, where the browser can tell us (navigator.userActivation). */
function pageHasBeenActive(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
  return ua?.hasBeenActive === true;
}

/** A held tone. Made before the AudioContext exists, it waits and starts when the context does. */
class HeldTone implements ToneHandle {
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private ctx: AudioContext | null = null;
  private stopped = false;
  private hz: number;
  private volume: number;
  private readonly type: OscillatorType;
  private readonly onStop: (t: HeldTone) => void;

  constructor(hz: number, volume: number, type: OscillatorType, onStop: (t: HeldTone) => void) {
    this.hz = hz;
    this.volume = volume;
    this.type = type;
    this.onStop = onStop;
  }

  attach(ctx: AudioContext, dest: AudioNode): void {
    if (this.stopped || this.osc) return;
    const osc = ctx.createOscillator();
    osc.type = this.type;
    osc.frequency.value = clamp(this.hz, 0, ctx.sampleRate / 2);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.006);
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    this.osc = osc;
    this.gain = gain;
    this.ctx = ctx;
  }

  setFreq(hz: number): void {
    this.hz = hz;
    if (this.osc && this.ctx) this.osc.frequency.setTargetAtTime(clamp(hz, 0, this.ctx.sampleRate / 2), this.ctx.currentTime, 0.0003);
  }

  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.006);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.onStop(this);
    const { osc, gain, ctx } = this;
    if (!osc || !gain || !ctx) return;
    const t = ctx.currentTime;
    gain.gain.setTargetAtTime(0, t, 0.006);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.stop(t + 0.06);
  }
}

class BenchAudio implements BenchAudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly takes = new Map<SoundName, (AudioBuffer | undefined)[]>();
  private readonly waiting = new Set<HeldTone>();
  private readonly live = new Set<HeldTone>();
  private voices = 0;
  private isMuted: boolean;
  private disarm: (() => void) | null = null;
  private disposed = false;

  constructor() {
    this.isMuted = loadMuted();
    this.arm();
  }

  get muted(): boolean {
    return this.isMuted;
  }

  setMuted(m: boolean): void {
    this.isMuted = m;
    saveMuted(m);
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : MASTER_LEVEL, this.ctx.currentTime, 0.015);
  }

  context(): AudioContext | null {
    return this.ensure(false);
  }

  /** Connect your own sources here (not to the destination), so mute and the limiter apply. */
  output(): AudioNode | null {
    this.ensure(false);
    return this.master;
  }

  play(name: SoundName, opts: { volume?: number; pitch?: number } = {}): void {
    if (this.isMuted || !(name in RECIPES)) return;
    const ctx = this.running();
    if (!ctx || !this.master || this.voices >= MAX_VOICES) return;
    const src = ctx.createBufferSource();
    src.buffer = this.take(name, ctx);
    src.playbackRate.value = clamp(opts.pitch ?? 1, 0.25, 4) * (1 + (Math.random() - 0.5) * 0.02);
    const gain = ctx.createGain();
    gain.gain.value = clamp(opts.volume ?? 1, 0, 4);
    src.connect(gain);
    gain.connect(this.master);
    this.voices++;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      this.voices--;
    };
    src.start();
  }

  tone(hz: number, seconds: number, opts: { volume?: number; type?: OscillatorType } = {}): void {
    if (this.isMuted) return;
    const ctx = this.running();
    if (!ctx || !this.master || this.voices >= MAX_VOICES) return;
    const dur = Math.max(0.01, seconds);
    const v = clamp(opts.volume ?? 0.25, 0, 1);
    const ramp = Math.min(0.005, dur / 4);
    const t0 = ctx.currentTime + 0.002;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.value = clamp(hz, 0, ctx.sampleRate / 2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(v, t0 + ramp);
    gain.gain.setValueAtTime(v, t0 + dur - ramp);
    gain.gain.linearRampToValueAtTime(0, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    this.voices++;
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      this.voices--;
    };
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
  }

  startTone(hz: number, opts: { volume?: number; type?: OscillatorType } = {}): ToneHandle {
    const tone = new HeldTone(hz, clamp(opts.volume ?? 0.25, 0, 1), opts.type ?? 'sine', (t) => {
      this.waiting.delete(t);
      this.live.delete(t);
    });
    const ctx = this.ensure(false);
    if (ctx && this.master && !this.disposed) {
      tone.attach(ctx, this.master);
      this.live.add(tone);
    } else if (!this.disposed) this.waiting.add(tone);
    return tone;
  }

  noise(seconds: number, opts: { volume?: number } = {}): void {
    if (this.isMuted) return;
    const ctx = this.running();
    if (!ctx || !this.master || this.voices >= MAX_VOICES) return;
    if (!this.noiseBuffer) {
      const n = Math.round(ctx.sampleRate * 2);
      const data = new Float32Array(n);
      const r = seeded(0x4015e);
      for (let i = 0; i < n; i++) data[i] = r() * 2 - 1;
      const b = ctx.createBuffer(1, n, ctx.sampleRate);
      b.copyToChannel(data, 0);
      this.noiseBuffer = b;
    }
    const dur = Math.max(0.01, seconds);
    const v = clamp(opts.volume ?? 0.15, 0, 1);
    const ramp = Math.min(0.005, dur / 4);
    const t0 = ctx.currentTime + 0.002;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(v, t0 + ramp);
    gain.gain.setValueAtTime(v, t0 + dur - ramp);
    gain.gain.linearRampToValueAtTime(0, t0 + dur);
    src.connect(gain);
    gain.connect(this.master);
    this.voices++;
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      this.voices--;
    };
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.01);
  }

  /** Stop listening for gestures, stop every tone, close the AudioContext. */
  dispose(): void {
    this.disposed = true;
    this.disarm?.();
    for (const t of [...this.waiting, ...this.live]) t.stop();
    this.waiting.clear();
    this.live.clear();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  /** The context if it exists and is running (sounds made while suspended would all play at once on resume). */
  private running(): AudioContext | null {
    const ctx = this.ensure(false);
    return ctx && ctx.state === 'running' ? ctx : null;
  }

  /** Create the context if the browser will let it run: inside a gesture, or after the page has had one. */
  private ensure(inGesture: boolean): AudioContext | null {
    if (!this.ctx && !this.disposed && (inGesture || pageHasBeenActive())) this.create();
    return this.ctx;
  }

  private create(): void {
    if (typeof window === 'undefined') return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new Ctor(); // older Safari takes no options
      } catch {
        return;
      }
    }
    const master = ctx.createGain();
    master.gain.value = this.isMuted ? 0 : MASTER_LEVEL;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    master.connect(limiter);
    limiter.connect(ctx.destination);
    this.ctx = ctx;
    this.master = master;
    ctx.addEventListener('statechange', () => {
      // keep listening for a gesture only while the context still needs one to run
      if (ctx.state === 'running') this.disarm?.();
      else if (ctx.state !== 'closed') this.arm();
    });
    for (const t of this.waiting) {
      t.attach(ctx, master);
      this.live.add(t);
    }
    this.waiting.clear();
    if (ctx.state === 'running') this.disarm?.();
  }

  private arm(): void {
    if (this.disarm || this.disposed || typeof window === 'undefined') return;
    const onGesture = () => {
      const ctx = this.ensure(true);
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
      else if (ctx && ctx.state === 'running') this.disarm?.();
    };
    for (const ev of GESTURES) window.addEventListener(ev, onGesture, { capture: true, passive: true });
    this.disarm = () => {
      for (const ev of GESTURES) window.removeEventListener(ev, onGesture, { capture: true });
      this.disarm = null;
    };
  }

  /** One of the three takes of a sound, rendered the first time it is needed. */
  private take(name: SoundName, ctx: AudioContext): AudioBuffer {
    let list = this.takes.get(name);
    if (!list) {
      list = new Array<AudioBuffer | undefined>(TAKES).fill(undefined);
      this.takes.set(name, list);
    }
    const i = Math.floor(Math.random() * TAKES);
    let b = list[i];
    if (!b) {
      const data = synthesizeSound(name, ctx.sampleRate, i);
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data, 0);
      list[i] = b;
    }
    return b;
  }
}

/** A separate engine with its own AudioContext. The app uses the shared `audio` below; this is for tests and tools. */
export function createAudio(): BenchAudioEngine {
  return new BenchAudio();
}

/** The one engine (and one AudioContext) for the whole app. */
export const audio: BenchAudioEngine = createAudio();

if (import.meta.hot) import.meta.hot.dispose(() => audio.dispose());
