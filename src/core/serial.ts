/**
 * Start-stop serial framing on the sim clock: the carried part born at A5 and
 * used by A7 (110 baud Model 33), H5 (300 baud modems), I1 (9600 baud VT100)
 * and every serial port since.
 *
 * The line rests at MARK (true, current on). A character is:
 *   start unit (SPACE) · data units, least significant first · optional parity · stop (MARK)
 * The receiver wakes on the falling edge of the start unit and samples each
 * unit in the middle of its slot, then stops and waits for the next start.
 * A receiver whose clock runs a little fast or slow (`clockError`) still reads
 * correctly as long as the drift over one character stays under half a unit:
 * that is the whole point of start-stop.
 */
import { Emitter } from './emitter';
import { Signal } from './signal';
import type { Sim } from './sim';
import type { Time } from './time';

export type Parity = 'none' | 'even' | 'odd' | 'mark' | 'space';

export interface SerialFormat {
  /** Signalling units per second. */
  baud: number;
  /** 5 (ITA2), 7 (ASCII), 8 (bytes). */
  dataBits: number;
  parity: Parity;
  /** Stop units: 1, 1.42 (ITA2 teleprinters), 1.5, 2 (Model 33). */
  stopBits: number;
}

export const FORMATS = {
  /** ITA2 teleprinter, 45.45 baud, 1.42 stop units (60 wpm). */
  teleprinter60wpm: { baud: 45.45, dataBits: 5, parity: 'none', stopBits: 1.42 },
  /** Teletype Model 33: 110 baud, 7 data + even parity + 2 stop = 11 units, 10 chars/s. */
  model33: { baud: 110, dataBits: 7, parity: 'even', stopBits: 2 },
  /** Bell 103 modem line: 300 baud, 8N1. */
  bell103: { baud: 300, dataBits: 8, parity: 'none', stopBits: 1 },
  /** VT100 at 9600 baud, 8N1. */
  vt100: { baud: 9600, dataBits: 8, parity: 'none', stopBits: 1 },
} satisfies Record<string, SerialFormat>;

/** µs per unit. */
export function unitTime(f: SerialFormat): Time {
  return 1e6 / f.baud;
}

/** Units per character, start to end of stop. */
export function frameUnits(f: SerialFormat): number {
  return 1 + f.dataBits + (f.parity === 'none' ? 0 : 1) + f.stopBits;
}

/** µs per character on the line. */
export function charTime(f: SerialFormat): Time {
  return frameUnits(f) * unitTime(f);
}

export function parityBit(code: number, dataBits: number, parity: Parity): boolean {
  let ones = 0;
  for (let i = 0; i < dataBits; i++) if ((code >> i) & 1) ones++;
  switch (parity) {
    case 'even':
      return ones % 2 === 1;
    case 'odd':
      return ones % 2 === 0;
    case 'mark':
      return true;
    case 'space':
    case 'none':
      return false;
  }
}

export type UnitKind = 'start' | 'data' | 'parity' | 'stop';

export interface FrameUnit {
  kind: UnitKind;
  /** Data bit index (0 = first sent, least significant) for 'data'. */
  index: number;
  value: boolean;
  t0: Time;
  t1: Time;
  code: number;
}

/** The sending half: puts characters on a line signal. */
export class SerialTx {
  readonly queue: number[] = [];
  /** Fires as each unit goes onto the line. */
  readonly unit = new Emitter<FrameUnit>();
  /** Fires when a character starts / finishes. */
  readonly started = new Emitter<{ code: number; t: Time }>();
  readonly sent = new Emitter<{ code: number; t: Time }>();
  private busy = false;

  constructor(
    readonly sim: Sim,
    public format: SerialFormat,
    readonly line: Signal<boolean>,
  ) {
    line.set(true); // idle at mark
  }

  get idle(): boolean {
    return !this.busy && this.queue.length === 0;
  }

  send(code: number): void {
    this.queue.push(code);
    if (!this.busy) this.next();
  }

  sendAll(codes: Iterable<number>): void {
    for (const c of codes) this.send(c);
  }

  private next(): void {
    const code = this.queue.shift();
    if (code === undefined) {
      this.busy = false;
      return;
    }
    this.busy = true;
    const f = this.format;
    const u = unitTime(f);
    const t0 = this.sim.now;
    const units: Omit<FrameUnit, 't0' | 't1' | 'code'>[] = [{ kind: 'start', index: 0, value: false }];
    for (let i = 0; i < f.dataBits; i++) units.push({ kind: 'data', index: i, value: ((code >> i) & 1) === 1 });
    if (f.parity !== 'none') units.push({ kind: 'parity', index: 0, value: parityBit(code, f.dataBits, f.parity) });
    this.started.emit({ code, t: t0 });
    let t = t0;
    units.forEach((un) => {
      const start = t;
      const end = start + u;
      this.sim.at(start, () => {
        this.line.set(un.value);
        this.unit.emit({ ...un, t0: start, t1: end, code });
      }, `serial ${un.kind}`);
      t = end;
    });
    const stopStart = t;
    const stopEnd = stopStart + f.stopBits * u;
    this.sim.at(stopStart, () => {
      this.line.set(true);
      this.unit.emit({ kind: 'stop', index: 0, value: true, t0: stopStart, t1: stopEnd, code });
    }, 'serial stop');
    this.sim.at(stopEnd, () => {
      // the line is free before listeners hear about it, so `idle` is true inside
      // a `sent` listener after the last character; a listener may send() again
      this.busy = false;
      this.sent.emit({ code, t: stopEnd });
      if (!this.busy) this.next();
    }, 'serial char done');
  }
}

export interface RxChar {
  code: number;
  t: Time;
  framingError: boolean;
  parityError: boolean;
  samples: { t: Time; v: boolean; kind: UnitKind }[];
}

/** The receiving half: wakes on each start unit and samples mid-unit. */
export class SerialRx {
  /** Fraction by which the receiver's clock runs fast (+) or slow (−). */
  clockError = 0;
  /**
   * Where in each unit the receiver samples, as a fraction of the unit (0.5 =
   * the middle). A teleprinter's range finder moved this point to centre the
   * sampling on a distorted or lagging signal; a slow selector magnet is like
   * sampling later.
   */
  sampleAt = 0.5;
  readonly received = new Emitter<RxChar>();
  /** Fires at each sample, for Inside and Paper views. */
  readonly sampled = new Emitter<{ t: Time; v: boolean; kind: UnitKind; index: number }>();
  private receiving = false;

  constructor(
    readonly sim: Sim,
    public format: SerialFormat,
    readonly line: Signal<boolean>,
  ) {
    line.on((c) => {
      if (!this.receiving && c.prev === true && c.value === false) this.begin(c.t);
    });
  }

  get busy(): boolean {
    return this.receiving;
  }

  private begin(t0: Time): void {
    this.receiving = true;
    const f = this.format;
    const u = unitTime(f) * (1 - this.clockError);
    const samples: RxChar['samples'] = [];
    const take = (k: number, kind: UnitKind, index: number, then?: (v: boolean) => void) => {
      this.sim.at(t0 + (k + this.sampleAt) * u, () => {
        const v = this.line.value;
        samples.push({ t: this.sim.now, v, kind });
        this.sampled.emit({ t: this.sim.now, v, kind, index });
        then?.(v);
      }, `rx sample ${kind}`);
    };
    // start unit: if the line is back at mark mid-start, it was noise
    take(0, 'start', 0, (v) => {
      if (v) {
        this.receiving = false;
        return;
      }
      let code = 0;
      for (let i = 0; i < f.dataBits; i++) {
        take(1 + i, 'data', i, (bit) => {
          if (bit) code |= 1 << i;
        });
      }
      let k = 1 + f.dataBits;
      let parityOk = true;
      if (f.parity !== 'none') {
        take(k, 'parity', 0, (p) => {
          parityOk = p === parityBit(code, f.dataBits, f.parity);
        });
        k++;
      }
      take(k, 'stop', 0, (stop) => {
        this.receiving = false;
        this.received.emit({ code, t: this.sim.now, framingError: !stop, parityError: !parityOk, samples });
      });
    });
  }
}

/** One direction of a serial line: a signal with a sender at one end and a receiver at the other. */
export function serialLink(sim: Sim, format: SerialFormat, name = 'line') {
  const line = new Signal<boolean>(sim, name, true);
  const tx = new SerialTx(sim, format, line);
  const rx = new SerialRx(sim, format, line);
  return { line, tx, rx };
}
