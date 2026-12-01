/**
 * Paper tape (a carried part, spec 1.3): born at A5 with the teleprinter, the
 * same object at D6 (Colossus read it), A7 (the Model 33's 8-hole tape) and
 * F1 (programs loaded from tape). Headless, on the sim clock.
 *
 * The rule: one row of holes across the tape for each character, beside a
 * small feed hole that the sprocket pulls the tape by. A hole is a mark (1),
 * no hole a space (0). Five code holes for teleprinter codes, eight for ASCII.
 * Because the feed holes run off-centre (between channels 2 and 3 on five-hole
 * tape, between 3 and 4 on eight-hole), a tape can only be read one way up and
 * can be read by eye against the code table.
 *
 *   const tape = new PaperTape(5);
 *   const punch = new TapePunch(sim, tape, { cycleUs: ms(100) });
 *   punch.punch(0x03);                       // 'A' in ITA2: channels 1 and 2
 *   const reader = new TapeReader(sim);
 *   reader.load(tape); reader.start((code) => tx.send(code));
 *   tx.sent.on(() => reader.ready());       // the transmitter took it: step to the next row
 *
 * Sizes are the codes library's (TAPE5: 11/16 in wide, ECMA-10 holes; TAPE8:
 * 1 in wide), ten rows to the inch.
 */
import { tapeRow8, TAPE8 } from '../../codes/ascii';
import { tapeRow5, TAPE5 } from '../../codes/five-unit';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export type TapeChannels = 5 | 8;

export interface TapeFormat {
  channels: TapeChannels;
  /** The feed holes lie after this many code channels. */
  feedAfter: number;
  pitchMm: number;
  widthMm: number;
  codeHoleMm: number;
  feedHoleMm: number;
}

export function tapeFormat(channels: TapeChannels): TapeFormat {
  return channels === 5 ? { ...TAPE5 } : { ...TAPE8 };
}

/** A strip of paper tape: the holes in each row, as a number with bit 0 for channel 1. */
export class PaperTape {
  readonly format: TapeFormat;
  /** Each row's holes (bit 0 = channel 1). 0 is a row with only the feed hole. */
  readonly rows: number[] = [];
  /** When each row was punched (sim time), or null. */
  readonly times: (Time | null)[] = [];
  /** Rows punched over to erase them (all holes), by index. */
  readonly erased = new Set<number>();
  readonly changed = new Emitter<void>();
  /** Bumped on every change (views redraw when it moves). */
  version = 0;

  constructor(
    readonly channels: TapeChannels,
    public label = '',
  ) {
    this.format = tapeFormat(channels);
  }

  get length(): number {
    return this.rows.length;
  }

  get lengthMm(): number {
    return this.rows.length * this.format.pitchMm;
  }

  get mask(): number {
    return (1 << this.channels) - 1;
  }

  row(i: number): number {
    return this.rows[i] ?? 0;
  }

  /** The holes in a row, channel 1 first. */
  holes(i: number): boolean[] {
    const r = this.row(i);
    return Array.from({ length: this.channels }, (_, k) => ((r >> k) & 1) === 1);
  }

  /** One row as text, channel 1 on the left, the feed hole as '·': five-hole 'A' → 'oo·   '. */
  rowText(i: number, glyphs?: { hole?: string; blank?: string; feed?: string }): string {
    return this.channels === 5 ? tapeRow5(this.row(i), glyphs) : tapeRow8(this.row(i), glyphs);
  }

  /** Punch holes into row i (holes add to any already there: punching over a row can only add holes). */
  punchRow(i: number, code: number, t: Time | null = null): void {
    while (this.rows.length <= i) {
      this.rows.push(0);
      this.times.push(null);
    }
    const before = this.rows[i];
    this.rows[i] = (before | code) & this.mask;
    this.times[i] = t;
    if (before !== 0 && this.rows[i] === this.mask) this.erased.add(i);
    this.touch();
  }

  /** Add a row at the end. */
  append(code: number, t: Time | null = null): number {
    this.punchRow(this.rows.length, code, t);
    return this.rows.length - 1;
  }

  /** Blank tape: rows with only feed holes (leader and trailer). */
  blank(n: number, t: Time | null = null): void {
    for (let k = 0; k < n; k++) this.append(0, t);
  }

  /** Every row's code from `from` on. */
  codes(from = 0): number[] {
    return this.rows.slice(from);
  }

  /** The rows that carry holes, without the blank leader and trailer. */
  dataCodes(): number[] {
    let a = 0;
    let b = this.rows.length;
    while (a < b && this.rows[a] === 0) a++;
    while (b > a && this.rows[b - 1] === 0) b--;
    return this.rows.slice(a, b);
  }

  /** The whole tape as rows of text (for reading by eye). */
  picture(glyphs?: { hole?: string; blank?: string; feed?: string }): string[] {
    return this.rows.map((_, i) => this.rowText(i, glyphs));
  }

  clone(label = this.label): PaperTape {
    const t = new PaperTape(this.channels, label);
    this.rows.forEach((r, i) => t.punchRow(i, r, this.times[i]));
    for (const e of this.erased) t.erased.add(e);
    return t;
  }

  private touch(): void {
    this.version++;
    this.changed.emit();
  }
}

export interface PunchSpec {
  /** One punching cycle: pins down through the tape, back, and the tape stepped one row, µs. */
  cycleUs: Time;
}

/**
 * A tape punch: a keyboard perforator (one row per key) or a reperforator
 * (one row per character received). Rows are punched in the order given, one
 * per cycle; the tape steps on one row after each.
 */
export class TapePunch {
  readonly partId = 'tape-punch';
  /** Punching on, or off (the operator's switch): when off, codes pass by unpunched. */
  on = true;
  /** The punch pins: 0 up, 1 through the tape (the view reads it). */
  readonly pins: Motion;
  /** The tape stepping on: rows advanced so far, continuous (the view slides the tape by it). */
  readonly feed: Motion;
  readonly punched = new Emitter<{ row: number; code: number; t: Time }>();
  /** Rows punched so far by this punch. */
  count = 0;
  /** Row under the pins (the next to punch). */
  position: number;
  /** The code in the pins now (for the Inside view), or null. */
  current: number | null = null;
  private readonly queue: { code: number; blank: boolean }[] = [];
  private busy = false;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    public tape: PaperTape,
    readonly spec: PunchSpec,
  ) {
    this.pins = new Motion(sim, 0);
    this.position = tape.length;
    this.feed = new Motion(sim, this.position);
  }

  get idle(): boolean {
    return !this.busy && this.queue.length === 0;
  }

  /** Punch a row (queued behind any rows still being punched). Ignored while the punch is off. */
  punch(code: number): boolean {
    if (!this.on) return false;
    this.queue.push({ code: code & this.tape.mask, blank: false });
    if (!this.busy) this.next();
    return true;
  }

  /** Feed n rows of blank tape (the TAPE FEED key: leader and trailer). */
  feedBlank(n = 1): void {
    for (let k = 0; k < n; k++) this.queue.push({ code: 0, blank: true });
    if (!this.busy) this.next();
  }

  /** Step the tape back one row, so the next punch lands on the last row (to punch it over with all holes and erase it). */
  backspace(): void {
    if (this.position <= 0) return;
    this.position--;
    this.feed.go(this.position, this.spec.cycleUs / 2, 'inOut');
  }

  /** Start a fresh tape in the punch. */
  load(tape: PaperTape): void {
    this.sim.cancel(this.pending);
    this.queue.length = 0;
    this.busy = false;
    this.tape = tape;
    this.position = tape.length;
    this.feed.set(this.position);
    this.pins.set(0);
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.punched.clear();
  }

  private next(): void {
    const job = this.queue.shift();
    if (!job) {
      this.busy = false;
      this.current = null;
      return;
    }
    this.busy = true;
    const c = this.spec.cycleUs;
    this.current = job.code;
    if (!job.blank) this.pins.go(1, c * 0.35, 'in');
    this.pending = this.sim.after(
      c * 0.4,
      () => {
        const row = this.position;
        this.tape.punchRow(row, job.code, this.sim.now);
        if (!job.blank) {
          this.count++;
          this.punched.emit({ row, code: job.code, t: this.sim.now });
        }
        this.pins.go(0, c * 0.25, 'out');
        this.position++;
        this.feed.go(this.position, c * 0.5, 'inOut');
        this.pending = this.sim.after(c * 0.6, () => this.next(), 'punch cycle ends');
      },
      'punch pins through the tape',
    );
  }
}

export interface ReaderSpec {
  /** From stepping to the next row to the pins having sensed it, µs (0: sensed while the last character's stop unit goes out, as a transmitter-distributor does). */
  senseUs: Time;
  /** How long the pins and the sprocket take to move, for the view, µs. */
  motionUs: Time;
}

/**
 * A tape reader (the teleprinter's transmitter-distributor): five (or eight)
 * pins rise against the tape; a pin that finds a hole goes through (a mark),
 * a pin that meets paper stays down (a space). The reader holds each row until
 * whatever it feeds (a line transmitter) has taken it (`ready()`), then steps
 * the tape on one row by the sprocket, so a tape goes out exactly as fast as
 * the line takes it.
 */
export class TapeReader {
  readonly partId = 'tape-reader';
  tape: PaperTape | null = null;
  /** The row under the pins. */
  position = 0;
  running = false;
  /** The sensing pins: 0 down, 1 up against the tape. */
  readonly pins: Motion;
  /** The tape's travel through the reader, rows (continuous). */
  readonly travel: Motion;
  readonly sensed = new Emitter<{ row: number; code: number; t: Time }>();
  readonly tapeOut = new Emitter<{ t: Time }>();
  readonly startedE = new Emitter<{ t: Time }>();
  readonly stoppedE = new Emitter<{ t: Time; out: boolean }>();
  /** Rows read so far. */
  count = 0;
  /** The code the pins found last (for the Inside view). */
  current: number | null = null;
  private sink: ((code: number) => void) | null = null;
  private waiting = false;
  private stopPending = false;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    readonly spec: ReaderSpec = { senseUs: 0, motionUs: ms(12) },
  ) {
    this.pins = new Motion(sim, 0);
    this.travel = new Motion(sim, 0);
  }

  /** Thread a tape into the reader, at row `at`. */
  load(tape: PaperTape, at = 0): void {
    this.stop();
    this.tape = tape;
    this.position = at;
    this.travel.set(at);
  }

  get remaining(): number {
    return this.tape ? Math.max(0, this.tape.length - this.position) : 0;
  }

  /** Start reading: each row is sensed and handed to `sink`; call `ready()` when it has been sent. */
  start(sink: (code: number) => void): boolean {
    if (!this.tape || this.running) return false;
    this.sink = sink;
    this.running = true;
    this.stopPending = false;
    this.startedE.emit({ t: this.sim.now });
    this.senseNext();
    return true;
  }

  /** Whatever the reader feeds has taken the last row: step the tape and sense the next (or stop, if asked to after this row). */
  ready(): void {
    if (!this.running || !this.waiting) return;
    this.waiting = false;
    this.position++;
    this.travel.go(this.position, this.spec.motionUs, 'inOut');
    this.pins.go(0, this.spec.motionUs * 0.4, 'out');
    const stopNow = this.stopPending;
    this.stopPending = false;
    // the tape has fed past the row that went: stop here, unless it has just run out (that stop is tape-out's)
    if (stopNow && this.tape && this.position < this.tape.length) this.stop();
    else this.senseNext();
  }

  /** Stop at once. A row already handed on and not yet taken will be read again on a restart: see stopAfterCurrent. */
  stop(out = false): void {
    if (!this.running) return;
    this.sim.cancel(this.pending);
    this.pending = null;
    this.running = false;
    this.waiting = false;
    this.stopPending = false;
    this.pins.go(0, this.spec.motionUs, 'out');
    this.stoppedE.emit({ t: this.sim.now, out });
  }

  /**
   * Stop after the row in progress: if a row has been handed on and is still
   * going out, the reader keeps running until it is taken (`ready()`), feeds
   * the tape past it, and then stops, as a real reader's feed comes in the
   * stop units. A stopped and restarted tape so never sends a row twice. With
   * no row out (between rows) it stops at once.
   */
  stopAfterCurrent(): void {
    if (!this.running) return;
    if (this.waiting) this.stopPending = true;
    else this.stop();
  }

  /** A stop has been asked for and waits for the row going out (see stopAfterCurrent). */
  get stopping(): boolean {
    return this.running && this.stopPending;
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.sensed.clear();
    this.tapeOut.clear();
  }

  private senseNext(): void {
    const tape = this.tape;
    if (!tape) return;
    if (this.position >= tape.length) {
      this.current = null;
      this.tapeOut.emit({ t: this.sim.now });
      this.stop(true);
      return;
    }
    this.pending = this.sim.after(
      this.spec.senseUs,
      () => {
        this.pending = null;
        if (!this.running) return;
        const code = tape.row(this.position);
        this.current = code;
        this.pins.go(1, this.spec.motionUs * 0.5, 'out');
        this.count++;
        this.waiting = true;
        this.sensed.emit({ row: this.position, code, t: this.sim.now });
        this.sink?.(code);
      },
      'reader pins sense a row',
    );
  }
}
