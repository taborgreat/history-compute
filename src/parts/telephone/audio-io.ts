/**
 * The telephone's sound in the browser, through the Bench's one AudioContext
 * (`AudioEngine.context()`; never a second context). For views only: models
 * stay headless and take and give plain samples at VOICE_RATE.
 *
 *  - MicMouthpiece: your microphone, opened ONLY when you press a button
 *    (`MicMouthpiece.open`), resampled to VOICE_RATE and handed to the model
 *    in small blocks. `close()` stops the stream (call it from the view's
 *    dispose). The browser asks your permission; if you refuse, or there is no
 *    microphone, `open` rejects with a MicError whose `problem` says why, so
 *    the view can fall back to the test voice.
 *  - EarpiecePlayer: plays what came out of a receiver, scheduled a little
 *    ahead of the AudioContext's clock so the frames' jitter doesn't gap it.
 *    It respects the Bench's mute.
 *
 * Echo: with speakers rather than headphones, the far earpiece can reach your
 * microphone again. The microphone is opened with the browser's echo
 * cancellation on; headphones are still best.
 */
import type { AudioEngine } from '../../contracts/view';
import { clamp, Resampler, VOICE_RATE } from './dsp';

export type MicProblem = 'unsupported' | 'denied' | 'no-device' | 'no-audio' | 'error';

export class MicError extends Error {
  constructor(
    readonly problem: MicProblem,
    message: string,
  ) {
    super(message);
    this.name = 'MicError';
  }
}

/** Plain words for why the microphone isn't available. */
export function micProblemText(p: MicProblem): string {
  switch (p) {
    case 'unsupported':
      return 'This browser cannot open a microphone here (it needs a secure page, https or localhost).';
    case 'denied':
      return 'Microphone permission was refused.';
    case 'no-device':
      return 'No microphone was found.';
    case 'no-audio':
      return 'Sound is not running yet: click anywhere on the Bench first.';
    default:
      return 'The microphone could not be opened.';
  }
}

const TAP_NAME = 'bench-telephone-mouthpiece-tap';
const TAP_SOURCE = `
class BenchTelephoneTap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      const copy = new Float32Array(ch);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('${TAP_NAME}', BenchTelephoneTap);
`;
const tapLoaded = new WeakMap<BaseAudioContext, Promise<void>>();

function loadTap(ctx: AudioContext): Promise<void> {
  let p = tapLoaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([TAP_SOURCE], { type: 'text/javascript' }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    tapLoaded.set(ctx, p);
  }
  return p;
}

export class MicMouthpiece {
  /** RMS of the last block from the microphone, 0–1 (for a level meter). */
  level = 0;
  private closed = false;

  private constructor(
    private readonly stream: MediaStream,
    private readonly nodes: AudioNode[],
  ) {}

  /**
   * Ask for the microphone and start handing its sound to `onSamples`
   * (Float32Array at VOICE_RATE, values about −1…1). Call from a click.
   */
  static async open(audio: AudioEngine, onSamples: (samples: Float32Array) => void): Promise<MicMouthpiece> {
    const ctx = audio.context();
    if (!ctx) throw new MicError('no-audio', micProblemText('no-audio'));
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported', micProblemText('unsupported'));
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      const name = (err as { name?: string }).name ?? '';
      const problem: MicProblem = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no-device' : 'error';
      throw new MicError(problem, micProblemText(problem));
    }
    if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
    const resampler = new Resampler(ctx.sampleRate, VOICE_RATE);
    let mic: MicMouthpiece | null = null;
    const handle = (chunk: Float32Array) => {
      if (!mic || mic.closed) return;
      let s = 0;
      for (let i = 0; i < chunk.length; i++) s += chunk[i] * chunk[i];
      mic.level = 0.8 * mic.level + 0.2 * Math.sqrt(s / Math.max(1, chunk.length));
      const out = resampler.push(chunk);
      if (out.length) onSamples(out);
    };
    const source = ctx.createMediaStreamSource(stream);
    // a silent sink keeps the tap pulled by the graph without being heard
    const sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    let tap: AudioNode;
    try {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') throw new Error('no worklet');
      await loadTap(ctx);
      const node = new AudioWorkletNode(ctx, TAP_NAME, { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (e: MessageEvent<Float32Array>) => handle(e.data);
      tap = node;
    } catch {
      // older browsers: a ScriptProcessorNode does the same job
      const sp = ctx.createScriptProcessor(1024, 1, 1);
      sp.onaudioprocess = (e) => handle(new Float32Array(e.inputBuffer.getChannelData(0)));
      tap = sp;
    }
    source.connect(tap);
    tap.connect(sink);
    mic = new MicMouthpiece(stream, [source, tap, sink]);
    return mic;
  }

  get open(): boolean {
    return !this.closed;
  }

  /** Stop the microphone (the browser's recording light goes out). */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.stream.getTracks()) t.stop();
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
      if ((n as AudioWorkletNode).port) (n as AudioWorkletNode).port.onmessage = null;
      if ((n as ScriptProcessorNode).onaudioprocess !== undefined) (n as ScriptProcessorNode).onaudioprocess = null;
    }
  }
}

/** Plays a receiver's sound (VOICE_RATE samples) as it is made. */
export class EarpiecePlayer {
  /** 0–1. */
  volume = 0.7;
  private head = 0;
  private pending: number[] = [];
  private gain: GainNode | null = null;
  private ctx: AudioContext | null = null;
  private rateOk = true;

  constructor(private readonly audio: AudioEngine) {}

  /** Queue samples to play now (relative sound: `scale` maps them to −1…1). */
  push(samples: ArrayLike<number>, scale = 1): void {
    if (this.audio.muted) {
      this.pending.length = 0;
      return;
    }
    const ctx = this.audio.context();
    if (!ctx || ctx.state !== 'running') return;
    for (let i = 0; i < samples.length; i++) this.pending.push(clamp(samples[i] * scale, -1, 1));
    if (this.pending.length >= VOICE_RATE * 0.02) this.flush(ctx);
  }

  /** Drop whatever is queued: the clock paused, jumped, or left real speed. */
  reset(): void {
    this.pending.length = 0;
    this.head = 0;
  }

  dispose(): void {
    this.reset();
    try {
      this.gain?.disconnect();
    } catch {
      /* already */
    }
    this.gain = null;
  }

  private out(ctx: AudioContext): GainNode {
    if (!this.gain || this.ctx !== ctx) {
      this.gain = ctx.createGain();
      // through the app's master gain and limiter, so the shared mute applies
      this.gain.connect(this.audio.output() ?? ctx.destination);
      this.ctx = ctx;
    }
    this.gain.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.02);
    return this.gain;
  }

  private buffer(ctx: AudioContext, data: Float32Array<ArrayBuffer>): AudioBuffer {
    if (this.rateOk) {
      try {
        const b = ctx.createBuffer(1, data.length, VOICE_RATE);
        b.copyToChannel(data, 0);
        return b;
      } catch {
        this.rateOk = false; // this browser won't make an 8 kHz buffer: resample ourselves
      }
    }
    const k = ctx.sampleRate / VOICE_RATE;
    const n = Math.max(1, Math.floor(data.length * k));
    const up = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / k;
      const a = Math.floor(x);
      const f = x - a;
      up[i] = (data[a] ?? 0) * (1 - f) + (data[Math.min(data.length - 1, a + 1)] ?? 0) * f;
    }
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    b.copyToChannel(up, 0);
    return b;
  }

  private flush(ctx: AudioContext): void {
    const data = Float32Array.from(this.pending);
    this.pending.length = 0;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer(ctx, data);
    src.connect(this.out(ctx));
    const now = ctx.currentTime;
    // too late, or drifted too far ahead: start again a little ahead of the clock
    if (this.head < now + 0.02 || this.head > now + 0.4) this.head = now + 0.08;
    src.start(this.head);
    this.head += data.length / VOICE_RATE;
    src.onended = () => src.disconnect();
  }
}
