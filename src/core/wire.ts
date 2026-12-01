/**
 * The Wire recorder: everything on the medium, as it happens. Stations declare
 * tracks and write to them from their headless model; the Wire lens draws them.
 *
 * Three kinds of record, one shared time axis:
 *  - level tracks: a level over time (digital on/off, or analog volts/amps),
 *    with marks underneath (dot/dash, the decoded letter, a word) on layers 0..2
 *  - sequence tracks: messages between parties (TCP segments, DNS queries)
 *  - byte logs: raw characters with controls made visible (HTTP, terminals)
 */
import { Emitter } from './emitter';
import type { Signal } from './signal';
import type { Sim } from './sim';
import type { Time } from './time';

export interface WireTrackDef {
  id: string;
  label: string;
  kind?: 'digital' | 'analog';
  /** Unit for analog readouts ('mA', 'V'). */
  unit?: string;
  /** Analog range for drawing. */
  min?: number;
  max?: number;
  /** CSS color; defaults to the lens palette. */
  color?: string;
  /** Text for the high/low levels of a digital track ('mark'/'space', 'closed'/'open'). */
  high?: string;
  low?: string;
  /**
   * How to draw between samples of an analog track. 'step' (default): the value
   * holds until the next sample (a current switched by a key or relay); 'linear':
   * straight lines between samples (a sampled waveform, like a voice on a line).
   */
  interp?: 'step' | 'linear';
}

export interface WireSample {
  t: Time;
  v: number;
}

export interface WireMark {
  t0: Time;
  t1: Time;
  text: string;
  /** 0 = element (dot, dash, bit), 1 = character, 2 = word or frame. */
  layer: number;
  color?: string;
}

const MAX_SAMPLES = 50_000;
const MAX_MARKS = 20_000;

export class WireTrack {
  readonly samples: WireSample[] = [];
  readonly marks: WireMark[] = [];

  constructor(
    readonly def: WireTrackDef,
    private readonly rec: WireRecorder,
  ) {}

  /** Record the level at time t (default now). Repeated equal values are skipped. */
  push(v: number | boolean, t: Time = this.rec.sim.now): void {
    const n = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    const s = this.samples;
    const last = s[s.length - 1];
    if (last && last.v === n) {
      // a step track holds its value until the next change; a linear track must
      // also mark where a flat stretch ENDS, or it would draw a ramp across it
      if (this.def.interp === 'linear') {
        const prev = s[s.length - 2];
        if (prev && prev.v === n) last.t = t;
        else s.push({ t, v: n });
        this.rec.touch();
      }
      return;
    }
    this.samples.push({ t, v: n });
    if (this.samples.length > MAX_SAMPLES * 1.25) this.samples.splice(0, this.samples.length - MAX_SAMPLES); // trim in batches: one splice per many pushes
    this.rec.touch();
  }

  /** Follow a signal: record its current value now and every change. */
  bind(signal: Signal<boolean> | Signal<number>): () => void {
    this.push(signal.value as number | boolean);
    return (signal as Signal<number | boolean>).on((c) => this.push(c.value, c.t));
  }

  /** Label a span under the trace. */
  mark(t0: Time, t1: Time, text: string, layer = 0, color?: string): void {
    this.marks.push({ t0, t1, text, layer, color });
    if (this.marks.length > MAX_MARKS * 1.25) this.marks.splice(0, this.marks.length - MAX_MARKS);
    this.rec.touch();
  }

  /** Value at time t (step interpolation). */
  valueAt(t: Time): number | undefined {
    let lo = 0;
    let hi = this.samples.length - 1;
    if (hi < 0 || this.samples[0].t > t) return undefined;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.samples[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    return this.samples[lo].v;
  }
}

export interface SequenceDef {
  id: string;
  label: string;
  /** Parties, left to right ('Client', 'Router', 'Server'). */
  lanes: string[];
}

export interface SequenceMsg {
  t0: Time;
  t1: Time;
  from: string;
  to: string;
  label: string;
  /** Lost on the way: drawn ending in a cross. */
  lost?: boolean;
  color?: string;
  detail?: string;
}

export class SequenceTrack {
  readonly msgs: SequenceMsg[] = [];
  constructor(
    readonly def: SequenceDef,
    private readonly rec: WireRecorder,
  ) {}
  send(m: SequenceMsg): void {
    this.msgs.push(m);
    this.rec.touch();
  }
}

export interface ByteEvent {
  t: Time;
  byte: number;
  dir: 'tx' | 'rx';
}

export interface BytesDef {
  id: string;
  label: string;
}

export class BytesTrack {
  readonly events: ByteEvent[] = [];
  constructor(
    readonly def: BytesDef,
    private readonly rec: WireRecorder,
  ) {}
  /** Record bytes (a number, or a string taken as char codes). */
  push(data: number | string, dir: 'tx' | 'rx' = 'tx', t: Time = this.rec.sim.now): void {
    if (typeof data === 'number') this.events.push({ t, byte: data, dir });
    else for (const ch of data) this.events.push({ t, byte: ch.charCodeAt(0), dir });
    if (this.events.length > MAX_SAMPLES * 1.25) this.events.splice(0, this.events.length - MAX_SAMPLES);
    this.rec.touch();
  }
}

/** Visible names for control characters, for the byte log ('␍', '␊'). */
export function visibleByte(b: number): string {
  if (b < 32) return String.fromCharCode(0x2400 + b);
  if (b === 127) return '␡';
  if (b === 32) return '·';
  return String.fromCharCode(b);
}

export class WireRecorder {
  readonly tracks: WireTrack[] = [];
  readonly sequences: SequenceTrack[] = [];
  readonly byteLogs: BytesTrack[] = [];
  /** Fires (throttled by the lens) whenever anything is recorded. */
  readonly changed = new Emitter<void>();
  version = 0;
  /** How much time the Wire lens shows across, to start with (µs). Set it to suit the machine: 5 s for a telegraph, 2 ms for 9600 baud. */
  span: Time = 2e6;

  constructor(readonly sim: Sim) {}

  track(def: WireTrackDef): WireTrack {
    const t = new WireTrack({ kind: 'digital', ...def }, this);
    this.tracks.push(t);
    this.touch();
    return t;
  }

  sequence(def: SequenceDef): SequenceTrack {
    const s = new SequenceTrack(def, this);
    this.sequences.push(s);
    this.touch();
    return s;
  }

  bytes(def: BytesDef): BytesTrack {
    const b = new BytesTrack(def, this);
    this.byteLogs.push(b);
    this.touch();
    return b;
  }

  get empty(): boolean {
    return !this.tracks.length && !this.sequences.length && !this.byteLogs.length;
  }

  /** @internal */
  touch(): void {
    this.version++;
    this.changed.emit();
  }
}
