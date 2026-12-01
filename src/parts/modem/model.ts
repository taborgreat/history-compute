/**
 * The modem (born at H5; used again at H6 for UUCP's nightly calls, and at Z):
 * the Bell 103 data set of 1962, headless, on the sim clock.
 *
 * The telephone network carried sound, not current switched on and off, so a
 * modem turns each bit into a tone (frequency-shift keying) and back:
 *
 *   terminal ── TD ─▶ oscillator: mark → one tone, space → another ─▶ the telephone line
 *   terminal ◀─ RD ── slicer ◀─ mark or space? ◀─ two tone detectors ◀─ band-pass filter ◀─ the line
 *
 * Both directions share one telephone pair at the same time (full duplex),
 * because the two ends use different tone pairs: the modem that placed the
 * call (originate) sends 1070 Hz for a space and 1270 Hz for a mark and
 * listens for 2025 and 2225 Hz; the modem that answered sends those. The
 * answering modem's first sound is its mark tone, 2225 Hz: the answer tone.
 * Hearing it, the calling modem starts its own carrier, and when each hears
 * the other's carrier the connection is up. The bits are start-stop
 * characters exactly as a teleprinter's (core/serial.ts): the modem doesn't
 * know about characters at all; it turns the line level into a tone at every
 * moment, so it carries anything up to 300 bits a second.
 *
 * Everything is computed as sound, at the telephone's own 8,000 samples a
 * second, in blocks of 10 ms (ModemLine): each modem's tone, what the line
 * adds (hiss, clicks from switching equipment, moments when the line drops
 * out), and each receiver's filter and detectors. Noise garbles bits because
 * it really garbles the tones: a click in the middle of a character flips a
 * bit, a click on an idle line looks like a start unit and a whole garbage
 * character arrives.
 *
 * Figures: the frequencies are the Bell 103's (mark 1270 / space 1070 Hz
 * originate, 2225 / 2025 Hz answer), "up to 300 bits per second". The
 * detector, the filters, the handshake times (150 ms to believe a carrier,
 * the answering set's 2 s of silence before its tone) and the levels are the
 * bench's, named in the stations' Then panels.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { boolSignal, numSignal, type Signal } from '../../core/signal';
import { ms, sec, type Time } from '../../core/time';
import { Biquad, SAMPLE_US, VOICE_RATE } from '../telephone/dsp';
import { sampleAt, SoundRing, timeOfSample } from '../telephone/talk';

/** The Bell 103 (Bell System Data-Phone data set 103A, 1962). */
export const BELL_103 = {
  name: 'Bell 103',
  year: 1962,
  /** "Up to 300 bits per second", asynchronous: it follows the line level, whatever the speed. */
  maxBaud: 300,
  originate: { mark: 1270, space: 1070 },
  answer: { mark: 2225, space: 2025 },
  /** The answering modem's mark tone, the first thing the caller hears from it. */
  answerTone: 2225,
} as const;

export type ModemMode = 'originate' | 'answer';

/** How long a modem must hear the other's tone before it believes it (assumed). */
export const CARRIER_ON_US: Time = ms(150);
/** How long the tone may vanish before the modem says the carrier is lost (assumed). */
export const CARRIER_OFF_US: Time = ms(120);
/** After answering, the answering set keeps quiet this long before its tone (assumed; the "billing delay" of later rules). */
export const ANSWER_SILENCE_US: Time = sec(2);
/** What a receiver's sample changed (bits of demodulate's result). */
export const MODEM_DATA_CHANGED = 1;
export const MODEM_CD_CHANGED = 2;
/** The line is computed in blocks this long; the received data comes out this much later than the tone. */
export const MODEM_BLOCK_US: Time = ms(10);

/** What the line adds. */
export interface LineNoiseSpec {
  /** Hiss: the received tone's power over the noise's, dB. */
  snrDb: number;
  /** Clicks (impulse noise from switching equipment, lightning, a crossed line), on average per second. */
  clicksPerSecond: number;
  /** A click's size, relative to the received tone. */
  clickSize: number;
  /** Moments when the line drops out (the tone vanishes for 20–80 ms), per minute. */
  dropoutsPerMinute: number;
  /** For lenses. */
  label: string;
}

export const LINE_NOISE: Record<'quiet' | 'ordinary' | 'crackly' | 'noisy' | 'storm', LineNoiseSpec> = {
  quiet: { snrDb: 40, clicksPerSecond: 0, clickSize: 0, dropoutsPerMinute: 0, label: 'a quiet line' },
  /** A long-distance line on an ordinary night: a click every minute or so (the Bell System's impulse-noise objectives allowed a few a quarter-hour). */
  ordinary: { snrDb: 30, clicksPerSecond: 1 / 50, clickSize: 6, dropoutsPerMinute: 0.2, label: 'an ordinary line (a click a minute or so)' },
  crackly: { snrDb: 24, clicksPerSecond: 0.3, clickSize: 5, dropoutsPerMinute: 1, label: 'a crackly line' },
  noisy: { snrDb: 16, clicksPerSecond: 0.9, clickSize: 7, dropoutsPerMinute: 3, label: 'a noisy line' },
  storm: { snrDb: 10, clicksPerSecond: 4, clickSize: 9, dropoutsPerMinute: 10, label: 'a thunderstorm on the line' },
};

/** One modem: an oscillator for its tone pair, and a receiver for the other pair. */
export class Bell103 {
  readonly partId = 'modem';
  readonly tx: { mark: number; space: number };
  readonly rx: { mark: number; space: number };
  /** The tone it is sending now, Hz (0: its carrier is off). For the Wire lens and the Inside view. */
  readonly tone: Signal<number>;
  /** It hears the other modem's carrier (CD). */
  readonly carrier: Signal<boolean>;
  /** Received data: the line it drives toward its terminal or computer (rests at mark). */
  rd: Signal<boolean>;
  /** Transmit data: the line its terminal or computer drives (mark = true). */
  td: Signal<boolean> | null = null;
  /** Its own carrier is on: it is sending its tone. */
  private carrierOn = false;
  /** The receiver's latest decision (mark?) and the level it hears (1 ≈ a full-strength tone). */
  decision = true;
  level = 0;
  /** Bits the slicer has decided since the call began (transitions), for readouts. */
  flips = 0;
  readonly changed = new Emitter<void>();

  // the oscillator: phase-continuous, as a voltage-controlled oscillator is (a unit phasor, turned each sample)
  private oc = 1;
  private os = 0;
  private readonly txMc: number;
  private readonly txMs: number;
  private readonly txSc: number;
  private readonly txSs: number;
  private oscCount = 0;
  /** Where in `edges` the last sample's level was found (samples come in order). */
  private edgeAt = 0;
  /** Edges of TD as they happened (the block reads the level at each sample's time). */
  private edges: { t: Time; v: boolean }[] = [];
  // the receiver
  private readonly bp: Biquad[];
  private readonly N: number;
  private readonly ring: Float32Array[];
  private readonly rxMc: number;
  private readonly rxMs: number;
  private readonly rxSc: number;
  private readonly rxSs: number;
  /** The detectors' reference phasors at the mark tone (rmC, rmS) and the space tone (rsC, rsS). */
  private rmC = 1;
  private rmS = 0;
  private rsC = 1;
  private rsS = 0;
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private s3 = 0;
  private bp0: Biquad;
  private bp1: Biquad;
  private refCount = 0;
  private ri = 0;
  private heardFor = 0;
  private lostFor = 0;
  private cd = false;
  private offTd: (() => void) | null = null;

  constructor(
    readonly sim: Sim,
    readonly mode: ModemMode,
    readonly name = mode === 'originate' ? 'the calling modem' : 'the answering modem',
    /** The data rate its detector is set for (the window it measures each tone over). */
    readonly baud = 300,
  ) {
    this.tx = mode === 'originate' ? { ...BELL_103.originate } : { ...BELL_103.answer };
    this.rx = mode === 'originate' ? { ...BELL_103.answer } : { ...BELL_103.originate };
    this.tone = numSignal(sim, `${name}: tone`, 0);
    this.carrier = boolSignal(sim, `${name}: carrier detect`, false);
    this.rd = boolSignal(sim, `${name}: received data`, true);
    const fc = (this.rx.mark + this.rx.space) / 2;
    // two band-pass sections around its receive band: its own tones (an octave away) are held down
    this.bp = [Biquad.bandpass(fc, 3), Biquad.bandpass(fc, 3)];
    this.N = Math.max(8, Math.round(VOICE_RATE / baud));
    this.ring = [0, 1, 2, 3].map(() => new Float32Array(this.N));
    const w = (f: number) => (2 * Math.PI * f) / VOICE_RATE;
    this.rxMc = Math.cos(w(this.rx.mark));
    this.rxMs = Math.sin(w(this.rx.mark));
    this.rxSc = Math.cos(w(this.rx.space));
    this.rxSs = Math.sin(w(this.rx.space));
    this.txMc = Math.cos(w(this.tx.mark));
    this.txMs = Math.sin(w(this.tx.mark));
    this.txSc = Math.cos(w(this.tx.space));
    this.txSs = Math.sin(w(this.tx.space));
    this.bp0 = this.bp[0];
    this.bp1 = this.bp[1];
  }

  /** Join the modem to its terminal's (or computer's) two data lines: it reads `td` and drives `rd`. */
  attach(td: Signal<boolean>, rd: Signal<boolean>): void {
    this.offTd?.();
    this.td = td;
    this.rd = rd;
    this.edges = [{ t: this.sim.now, v: td.value }];
    this.edgeAt = 0;
    this.offTd = td.on((c) => {
      this.edges.push({ t: c.t, v: c.value });
      if (this.edges.length > 4096) {
        const cut = this.edges.length - 2048;
        this.edges.splice(0, cut);
        this.edgeAt = Math.max(0, this.edgeAt - cut);
      }
      if (this.carrierOn) this.tone.set(c.value ? this.tx.mark : this.tx.space);
    });
  }

  get sending(): boolean {
    return this.carrierOn;
  }

  /** Turn its carrier on (it sends mark or space by TD) or off. */
  setCarrier(on: boolean): void {
    if (on === this.carrierOn) return;
    this.carrierOn = on;
    this.tone.set(on ? (this.tdAt(this.sim.now) ? this.tx.mark : this.tx.space) : 0);
    this.changed.emit();
  }

  /** TD's level at time t (mark when nothing is attached). */
  tdAt(t: Time): boolean {
    const e = this.edges;
    if (!e.length) return true;
    let lo = 0;
    let hi = e.length - 1;
    if (e[0].t > t) return e[0].v;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (e[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    return e[lo].v;
  }

  /** @internal One sample of the tone it sends at sample n (amplitude 1), or 0. */
  modulate(n: number): number {
    if (!this.carrierOn) return 0;
    // TD's level at this sample's time (samples come in order: walk forward from the last one)
    const t = timeOfSample(n);
    const e = this.edges;
    if (this.edgeAt >= e.length) this.edgeAt = Math.max(0, e.length - 1);
    if (e[this.edgeAt] && e[this.edgeAt].t > t) this.edgeAt = 0;
    while (this.edgeAt + 1 < e.length && e[this.edgeAt + 1].t <= t) this.edgeAt++;
    const mark = e.length ? e[this.edgeAt].v : true;
    const rc = mark ? this.txMc : this.txSc;
    const rs = mark ? this.txMs : this.txSs;
    const c = this.oc * rc - this.os * rs;
    const s = this.oc * rs + this.os * rc;
    this.oc = c;
    this.os = s;
    // keep the phasor on the unit circle
    if (++this.oscCount >= 4000) {
      this.oscCount = 0;
      const m = Math.hypot(c, s);
      this.oc /= m;
      this.os /= m;
    }
    return this.os;
  }

  /**
   * @internal One received sample: filter it, measure the mark and space tones
   * over the last bit's time, and decide. Returns what changed (MODEM_DATA_CHANGED,
   * MODEM_CD_CHANGED bits); the caller schedules the outputs.
   */
  demodulate(x: number, n: number): number {
    void n;
    const y = this.bp1.step(this.bp0.step(x));
    // four correlators over a sliding window one bit long: x·cos and x·sin at the mark and space tones;
    // the reference phasors turn on by one sample each time (no sine or cosine per sample)
    let c = this.rmC * this.rxMc - this.rmS * this.rxMs;
    let s = this.rmC * this.rxMs + this.rmS * this.rxMc;
    this.rmC = c;
    this.rmS = s;
    c = this.rsC * this.rxSc - this.rsS * this.rxSs;
    s = this.rsC * this.rxSs + this.rsS * this.rxSc;
    this.rsC = c;
    this.rsS = s;
    if (++this.refCount >= 4000) {
      this.refCount = 0;
      let m = Math.hypot(this.rmC, this.rmS);
      this.rmC /= m;
      this.rmS /= m;
      m = Math.hypot(this.rsC, this.rsS);
      this.rsC /= m;
      this.rsS /= m;
    }
    const i = this.ri;
    const p0 = y * this.rmC;
    const p1 = y * this.rmS;
    const p2 = y * this.rsC;
    const p3 = y * this.rsS;
    const r0 = this.ring[0];
    const r1 = this.ring[1];
    const r2 = this.ring[2];
    const r3 = this.ring[3];
    this.s0 += p0 - r0[i];
    this.s1 += p1 - r1[i];
    this.s2 += p2 - r2[i];
    this.s3 += p3 - r3[i];
    r0[i] = p0;
    r1[i] = p1;
    r2[i] = p2;
    r3[i] = p3;
    this.ri = i + 1 === this.N ? 0 : i + 1;
    const em = this.s0 * this.s0 + this.s1 * this.s1;
    const es = this.s2 * this.s2 + this.s3 * this.s3;
    // a full-strength tone gives a correlation of about N/2 at its own frequency
    this.level = Math.sqrt(em > es ? em : es) / (this.N / 2);
    const mark = em >= es;
    // carrier detect: a tone strong enough for long enough; lost after a while without one
    if (this.level > 0.2) {
      this.heardFor += SAMPLE_US;
      this.lostFor = 0;
    } else {
      this.lostFor += SAMPLE_US;
      this.heardFor = 0;
    }
    let changed = 0;
    if (!this.cd && this.heardFor >= CARRIER_ON_US) {
      this.cd = true;
      changed |= MODEM_CD_CHANGED;
    } else if (this.cd && this.lostFor >= CARRIER_OFF_US) {
      this.cd = false;
      changed |= MODEM_CD_CHANGED;
    }
    // with no carrier the receiver holds its data line at mark, so a quiet line types nothing
    const data = this.cd ? mark : true;
    if (data !== this.decision) {
      this.decision = data;
      this.flips++;
      changed |= MODEM_DATA_CHANGED;
    }
    return changed;
  }

  /** @internal The carrier detector's own state (the signal follows it a block later). */
  get detecting(): boolean {
    return this.cd;
  }

  /** @internal Start listening afresh (a new call). */
  resetReceiver(): void {
    for (const b of this.bp) b.reset();
    for (const r of this.ring) r.fill(0);
    this.s0 = this.s1 = this.s2 = this.s3 = 0;
    this.heardFor = this.lostFor = 0;
    this.cd = false;
    this.decision = true;
    this.level = 0;
  }

  /** For the Inside card. */
  stateCard(): Record<string, string | number | boolean> {
    return {
      'it sends': this.carrierOn ? `${this.tone.value} Hz (${this.tone.value === this.tx.mark ? 'mark' : 'space'})` : 'nothing (carrier off)',
      'its tones': `mark ${this.tx.mark} Hz · space ${this.tx.space} Hz`,
      'it listens for': `mark ${this.rx.mark} Hz · space ${this.rx.space} Hz`,
      'carrier detect': this.carrier.value ? 'on' : 'off',
      'it hears': this.carrier.value ? (this.decision ? 'mark' : 'space') : '—',
      level: this.level.toFixed(2),
    };
  }

  dispose(): void {
    this.offTd?.();
    this.changed.clear();
  }
}

/** A source of sound at the calling end that is not a modem: the exchange's dial tone and ringing tone. */
export interface CallTone {
  /** The frequencies it is made of, Hz (the precise tone plan: dial tone 350 + 440, ringing 440 + 480, busy 480 + 620). */
  freqs: number[];
  /** Relative level (a modem's tone is 1). */
  level: number;
  /** On and off times, µs (none: steady). */
  cadence?: { on: Time; off: Time };
  /** When it started. */
  since: Time;
}

export const DIAL_TONE = { freqs: [350, 440], level: 0.25 };
export const RINGBACK_TONE = { freqs: [440, 480], level: 0.22, cadence: { on: sec(2), off: sec(4) } };
export const BUSY_TONE = { freqs: [480, 620], level: 0.25, cadence: { on: ms(500), off: ms(500) } };

/**
 * A telephone connection between two modems, computed as sound: each modem's
 * tone goes down the line to the other with whatever the line adds; each
 * receiver filters, detects and decides. The originating end may be an
 * acoustic coupler (its handset in the cups) or a data set wired in.
 */
export class ModemLine {
  readonly originate: Bell103;
  readonly answer: Bell103;
  /** The exchange has joined the two lines (a call is through). */
  through = false;
  /** Each end is on the line: the handset sits in the coupler's cups, or the data set has answered. */
  readonly onLine = { originate: false, answer: false };
  /** The calling modem starts its carrier by itself when it has heard the answer tone (the 103's handshake). */
  autoOriginate = true;
  noise: LineNoiseSpec = LINE_NOISE.quiet;
  /** How much of each modem's own tone reaches its own receiver (the coupler's speaker beside its microphone, the line's echo). */
  echo = 0.5;
  /** Exchange tones heard at the calling end. */
  callTone: CallTone | null = null;
  /** What the line sounds like at the calling end (both tones, the noise, the exchange's tones), for views to play. */
  readonly sound = new SoundRing(2);
  /** A block of the line's sound at the calling end has been computed (for a Wire-lens waveform). */
  readonly block = new Emitter<{ n0: number; samples: Float32Array }>();
  /** A click or a dropout on the line, for lenses and the Paper. */
  readonly hit = new Emitter<{ t: Time; kind: 'click' | 'dropout'; ms: number }>();
  /** Both modems hear each other: data can flow. */
  readonly connected = new Emitter<{ t: Time }>();
  /** A carrier was lost after the connection was made. */
  readonly lost = new Emitter<{ t: Time; who: ModemMode }>();
  readonly counts = { clicks: 0, dropouts: 0, blocks: 0 };
  private clock: EventHandle | null = null;
  private processed = 0;
  private clickLeft = 0;
  private clickAmp = 0;
  private dropLeft = 0;
  /** The sample numbers of the next click and the next drop-out (drawn from an exponential, once per event). */
  private nextClick = -1;
  private nextDrop = -1;
  private noiseFor: LineNoiseSpec | null = null;
  private wasUp = false;
  private readonly pending = new Set<EventHandle>();

  constructor(
    readonly sim: Sim,
    opts: { originate?: Bell103; answer?: Bell103; baud?: number } = {},
  ) {
    this.originate = opts.originate ?? new Bell103(sim, 'originate', undefined, opts.baud);
    this.answer = opts.answer ?? new Bell103(sim, 'answer', undefined, opts.baud);
    this.processed = sampleAt(sim.now);
  }

  /** Both carriers detected at both ends. */
  get up(): boolean {
    return this.originate.carrier.value && this.answer.carrier.value;
  }

  /** Anything to compute: a call through, or an exchange tone at the calling end. */
  get live(): boolean {
    return this.through || this.callTone !== null;
  }

  setNoise(n: LineNoiseSpec): void {
    this.noise = n;
  }

  /** The exchange joins the lines (the far set may ring now) or parts them (a hang-up). */
  setThrough(on: boolean): void {
    this.through = on;
    if (!on) {
      this.originate.setCarrier(false);
      this.answer.setCarrier(false);
    }
    this.wake();
  }

  /** The calling end's handset goes into the coupler's cups (or the data set is switched to the line), or comes out. */
  setOnLine(end: ModemMode, on: boolean): void {
    this.onLine[end] = on;
    const m = end === 'originate' ? this.originate : this.answer;
    if (!on) m.setCarrier(false);
    else m.resetReceiver();
    this.wake();
  }

  /** The answering data set picks up: after its silence, its tone (the answer tone, its mark). */
  answerCall(silence: Time = ANSWER_SILENCE_US): void {
    this.setOnLine('answer', true);
    const h = this.sim.after(
      silence,
      () => {
        this.pending.delete(h);
        if (this.through && this.onLine.answer) this.answer.setCarrier(true);
      },
      'the answering modem sends its tone',
    );
    this.pending.add(h);
  }

  /** Put an exchange tone on the calling end (or none). */
  setCallTone(tone: Omit<CallTone, 'since'> | null): void {
    this.callTone = tone ? { ...tone, since: this.sim.now } : null;
    this.wake();
  }

  /** Hang up both ends. */
  hangUp(): void {
    this.through = false;
    this.callTone = null;
    this.onLine.originate = this.onLine.answer = false;
    this.originate.setCarrier(false);
    this.answer.setCarrier(false);
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
  }

  /** Start computing (if anything is live). */
  wake(): void {
    if (this.clock || !this.live) return;
    this.processed = Math.max(this.processed, sampleAt(this.sim.now));
    this.clock = this.sim.at((Math.floor(this.sim.now / MODEM_BLOCK_US) + 1) * MODEM_BLOCK_US, () => this.run(), 'the line: 10 ms of sound');
  }

  private run(): void {
    this.clock = null;
    const end = sampleAt(this.sim.now);
    const count = Math.max(0, end - this.processed);
    const out = new Float32Array(count);
    const o = this.originate;
    const a = this.answer;
    const rng = this.sim.rng;
    const nz = this.noise;
    // hiss below −40 dB changes nothing a receiver decides: leave it out. Each sample's hiss is one
    // uniform number of the same power (the receiver's band-pass filter makes it Gaussian anyway).
    const hiss = this.through && nz.snrDb < 40 ? Math.SQRT1_2 * Math.pow(10, -nz.snrDb / 20) * 3.4641016 : 0;
    const perSample = SAMPLE_US / 1e6;
    const draw = (perSecond: number, from: number) => (perSecond > 0 ? from + Math.ceil(-Math.log(1 - rng.next()) / (perSecond * perSample)) : -1);
    if (this.noiseFor !== nz) {
      // the noise setting changed: draw when the next click and drop-out come
      this.noiseFor = nz;
      this.nextClick = draw(nz.clicksPerSecond, this.processed);
      this.nextDrop = draw(nz.dropoutsPerMinute / 60, this.processed);
    }
    for (let k = 0; k < count; k++) {
      const n = this.processed + k;
      const t = timeOfSample(n);
      const so = this.onLine.originate ? o.modulate(n) : 0;
      const sa = this.onLine.answer ? a.modulate(n) : 0;
      let lineO = 0;
      let lineA = 0;
      if (this.through) {
        // what the line adds: a click is heard at both ends; a dropout takes the far tone away
        if (this.nextClick >= 0 && n >= this.nextClick) {
          this.nextClick = draw(nz.clicksPerSecond, n);
          const len = Math.round(rng.range(1, 5) * (1000 / SAMPLE_US)); // 1–5 ms
          this.clickLeft = len;
          this.clickAmp = nz.clickSize * rng.range(0.4, 1);
          this.counts.clicks++;
          this.hit.emit({ t, kind: 'click', ms: (len * SAMPLE_US) / 1000 });
        }
        if (this.nextDrop >= 0 && n >= this.nextDrop) {
          this.nextDrop = draw(nz.dropoutsPerMinute / 60, n);
          const len = Math.round(rng.range(20, 80) * (1000 / SAMPLE_US));
          this.dropLeft = len;
          this.counts.dropouts++;
          this.hit.emit({ t, kind: 'dropout', ms: (len * SAMPLE_US) / 1000 });
        }
        let click = 0;
        if (this.clickLeft > 0) {
          click = this.clickAmp * rng.normal();
          this.clickLeft--;
        }
        const gain = this.dropLeft > 0 ? 0.02 : 1;
        if (this.dropLeft > 0) this.dropLeft--;
        lineO = gain * sa + click + (hiss ? hiss * (rng.next() - 0.5) : 0);
        lineA = gain * so + click + (hiss ? hiss * (rng.next() - 0.5) : 0);
      }
      const rxO = this.onLine.originate ? lineO + this.echo * so : 0;
      const rxA = this.onLine.answer ? lineA + this.echo * sa : 0;
      if (this.onLine.originate) {
        const ch = o.demodulate(rxO, n);
        if (ch) this.output(o, ch, t);
      }
      if (this.onLine.answer) {
        const ch = a.demodulate(rxA, n);
        if (ch) this.output(a, ch, t);
      }
      // at the calling end you hear both modems (yours loudest), the line, and the exchange's tones
      let s = this.onLine.originate ? 0.35 * so + 0.6 * lineO : lineO;
      if (this.callTone) s += this.toneAt(this.callTone, t);
      out[k] = s;
      this.sound.write(s);
    }
    this.processed = end;
    this.counts.blocks++;
    if (count) this.block.emit({ n0: end - count, samples: out });
    // the handshake: the caller starts its carrier on hearing the answer tone
    if (this.autoOriginate && this.onLine.originate && o.detecting && !o.sending && this.through) o.setCarrier(true);
    if (this.live) this.clock = this.sim.at(this.sim.now + MODEM_BLOCK_US, () => this.run(), 'the line: 10 ms of sound');
  }

  /** The receiver changed its mind at sample time t: its data line and carrier lamp follow, one block later. */
  private output(m: Bell103, changed: number, t: Time): void {
    const ch = { data: (changed & MODEM_DATA_CHANGED) !== 0, cd: (changed & MODEM_CD_CHANGED) !== 0 };
    const at = t + MODEM_BLOCK_US;
    const data = m.decision;
    const cd = m.detecting;
    const h = this.sim.at(
      at,
      () => {
        this.pending.delete(h);
        if (ch.cd) {
          m.carrier.set(cd);
          m.changed.emit();
          const up = this.up;
          if (up && !this.wasUp) {
            this.wasUp = true;
            this.connected.emit({ t: this.sim.now });
          } else if (!up && this.wasUp && !cd) {
            this.wasUp = false;
            this.lost.emit({ t: this.sim.now, who: m.mode });
          }
        }
        if (ch.data) m.rd.set(data);
      },
      'the modem’s receiver decides',
    );
    this.pending.add(h);
  }

  private toneAt(tone: CallTone, t: Time): number {
    if (tone.cadence) {
      const p = (t - tone.since) % (tone.cadence.on + tone.cadence.off);
      if (p >= tone.cadence.on) return 0;
    }
    let v = 0;
    for (const f of tone.freqs) v += Math.sin((2 * Math.PI * f * t) / 1e6);
    return (tone.level * v) / tone.freqs.length;
  }

  dispose(): void {
    this.sim.cancel(this.clock);
    this.clock = null;
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
    this.originate.dispose();
    this.answer.dispose();
    this.block.clear();
    this.hit.clear();
    this.connected.clear();
    this.lost.clear();
  }
}
