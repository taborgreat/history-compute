/**
 * Devices a stored-program machine waits for: a paper-tape reader (the one
 * from the parts library, src/parts/paper-tape) and a printing teleprinter.
 * An input or output instruction asks the device whether it is ready; if not,
 * the machine's preview says it is blocked and the runner waits for `wake`.
 *
 *   const input = new TapeInput(sim, new TapeReader(sim, { senseUs: ms(150), motionUs: ms(20) }));
 *   input.load(tape);                      // thread a tape; the reader senses the first row
 *   if (input.ready) code = input.take();  // the row's holes; the tape steps on one row
 *
 *   const tty = new Printer(sim, { charUs: ms(150) });
 *   tty.busy  → an output instruction waits for `tty.free`
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { PaperTape, TapeReader } from '../../parts/paper-tape/model';

/** A paper-tape reader as an input device: one row at a time, on request. */
export class TapeInput {
  /** Fires when a row has been sensed and is waiting under the pins. */
  readonly wake = new Emitter<void>();
  /** Fires when the reader runs off the end of the tape. */
  readonly out = new Emitter<void>();
  private row: number | null = null;
  private offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    readonly reader: TapeReader,
  ) {
    this.offs.push(reader.tapeOut.on(() => this.out.emit()));
  }

  /** Thread a tape into the reader (from row `at`) and start it: it senses the first row after its sense time. */
  load(tape: PaperTape, at = 0): void {
    this.row = null;
    this.reader.load(tape, at);
    this.reader.start((code) => {
      this.row = code;
      this.wake.emit();
    });
  }

  /** A row is under the pins, sensed. */
  get ready(): boolean {
    return this.row !== null;
  }

  /** The reader has a tape with rows still to read (or one waiting). */
  get hasTape(): boolean {
    return this.row !== null || (this.reader.running && this.reader.remaining > 0);
  }

  /** Take the row under the pins (its holes, bit 0 = channel 1) and step the tape on. */
  take(): number {
    const r = this.row ?? 0;
    this.row = null;
    this.reader.ready();
    return r;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.reader.dispose();
    this.wake.clear();
  }
}

export interface PrinterSpec {
  /** One character printed (the type and the carriage moving), µs. */
  charUs: Time;
}

/** A printing teleprinter as an output device: one character at a time, busy while it prints. */
export class Printer {
  /** Fires when the printer becomes free. */
  readonly wake = new Emitter<void>();
  /** Every code printed (with its time), for the view and the courier. */
  readonly printed = new Emitter<{ code: number; t: Time }>();
  /** Codes printed so far. */
  readonly codes: number[] = [];
  busyUntil: Time = 0;
  /** The code being printed now (for the view), or null. */
  current: number | null = null;
  private pending: EventHandle[] = [];

  constructor(
    readonly sim: Sim,
    readonly spec: PrinterSpec,
  ) {}

  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  /** Print a code: the printer is busy for one character time (queued behind any still printing); it counts as printed at the end. */
  print(code: number): void {
    const t0 = Math.max(this.sim.now, this.busyUntil);
    this.busyUntil = t0 + this.spec.charUs;
    const h = this.sim.at(
      this.busyUntil,
      () => {
        this.pending = this.pending.filter((x) => x !== h);
        this.current = null;
        this.codes.push(code);
        this.printed.emit({ code, t: this.sim.now });
        this.wake.emit();
      },
      'the teleprinter prints a character',
    );
    this.pending.push(h);
    this.current = code;
  }

  dispose(): void {
    for (const h of this.pending) this.sim.cancel(h);
    this.pending = [];
    this.wake.clear();
    this.printed.clear();
  }
}
