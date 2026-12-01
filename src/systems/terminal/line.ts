/**
 * A terminal's line, and the host's end of it: the TerminalPort.
 *
 * A terminal and a computer are joined by two loops of current (the Model 33's
 * 20 mA current loop; later an RS-232 cable): one carries what the terminal
 * sends, the other what the computer sends back. Both rest at MARK (current
 * flowing) and carry start-stop characters (src/core/serial.ts).
 *
 *   terminal  ── toHost ──────────▶  port.received   (the host's receiver)
 *   terminal  ◀───────── toTerminal ── port.send()    (the host's transmitter)
 *
 * Every host attaches the same way: A7's echo computer, G3's CTSS, G5's Unix,
 * H2's host, F1's loader. It listens to `port.received` and calls `port.send`.
 * Timing is the line's, on the sim clock: a byte sent takes its eleven units
 * (100 ms at 110 baud) to go out, one after another.
 */
import { Emitter } from '../../core/emitter';
import { charTime, FORMATS, SerialRx, SerialTx, type SerialFormat } from '../../core/serial';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';

/**
 * The Model 33's line: 110 baud; a start unit, eight intelligence units (the
 * seven ASCII bits, low-order first, then the eighth: the keyboard's even
 * parity bit, or whatever the tape's eighth channel holds), and two stop units.
 * Eleven units, 100 ms a character, 10 characters a second.
 *
 * On the wire this is `FORMATS.model33` exactly (7 bits + even parity + 2
 * stops). The receivers take the eighth unit as a bit instead of checking it,
 * because the Model 33 never checked parity: its typing unit has eight
 * codebars and its punch punches all eight (Bulletin 310B, 574-122-100TC
 * §3.02–3.04: "The next eight pulses are the intelligence pulses").
 */
export const MODEL33_LINE: SerialFormat = {
  baud: FORMATS.model33.baud,
  dataBits: 8,
  parity: 'none',
  stopBits: FORMATS.model33.stopBits,
};

/** One character as a host's receiver got it. */
export interface PortChar {
  /** The eight intelligence units as received: bits 0–6 the ASCII code, bit 7 the eighth unit (the parity bit). */
  byte: number;
  /** The seven-bit ASCII code (byte & 0x7f). */
  code: number;
  /** An even number of marking units among the eight (the Model 33 keyboard's even parity holds). */
  evenParity: boolean;
  /** The stop unit was spacing: a BREAK, or a line held open. */
  framingError: boolean;
  /** When its stop unit was sampled, µs. */
  t: Time;
}

/**
 * The host's end of a terminal line. A host (any computer) attaches here.
 *
 *   port.received.on(({ code }) => port.send(code));   // an echo host
 */
export interface TerminalPort {
  /** Which line this is ('tty0', 'the Model 33'). */
  readonly name: string;
  readonly format: SerialFormat;
  /** A character arrived from the terminal (its stop unit has been sampled). */
  readonly received: Emitter<PortChar>;
  /** Queue bytes for the terminal: a number (0–255), a string (its char codes) or a list. They go out one at a time at the line's speed. */
  send(data: number | string | Iterable<number>): void;
  /** Nothing queued and nothing going out to the terminal. */
  readonly idle: boolean;
  /** Bytes waiting behind the one going out. */
  readonly queued: number;
  /** Fires as each byte has gone out (the end of its stop units). */
  readonly sentByte: Emitter<{ byte: number; t: Time }>;
  /** Fires when the last queued byte has gone out. */
  readonly drained: Emitter<{ t: Time }>;
  /** Drop whatever is still queued (the byte going out finishes). */
  flush(): void;
  /** Is the terminal at the other end switched to LINE? (Otherwise what is sent goes nowhere.) */
  readonly terminalOnLine: boolean;
  /** One character's time on this line, µs. */
  readonly charUs: Time;
  /**
   * Let the terminal's tape reader send its next row: a reader "operated under
   * program control" (the PDP-8's Teletype: KCC and KRB "enable advance of the
   * tape feed mechanism", Users Handbook F-85) holds each row until the host
   * says so. Only such a reader acts on it (the Model 33 with
   * `readerControl: 'host'`); a free-running reader, or a terminal with none,
   * ignores it. Optional: a port with no reader behind it may leave it out
   * (a TerminalLine's port always has it), so a host calls `port.readerAdvance?.()`.
   */
  readerAdvance?(): void;
}

/** Two loops of current between one terminal and one host, and the host's end of them. */
export class TerminalLine {
  /** Terminal → host. Mark (true) is current flowing. The terminal drives it. */
  readonly toHost: Signal<boolean>;
  /** Host → terminal. The host's transmitter drives it. */
  readonly toTerminal: Signal<boolean>;
  /** The host's receiver (on toHost) and transmitter (on toTerminal), for Wire and Inside views. */
  readonly hostRx: SerialRx;
  readonly hostTx: SerialTx;
  readonly port: TerminalPort;
  /** Set by the terminal: its line switch is on LINE. */
  terminalOnLine = true;
  /** The host's `port.readerAdvance()`: the terminal's reader may send its next row (a reader under program control listens). */
  readonly readerAdvanced = new Emitter<{ t: Time }>();

  constructor(
    readonly sim: Sim,
    readonly format: SerialFormat = MODEL33_LINE,
    readonly name = 'line',
  ) {
    this.toHost = boolSignal(sim, `${name}: terminal to host`, true);
    this.toTerminal = boolSignal(sim, `${name}: host to terminal`, true);
    this.hostRx = new SerialRx(sim, format, this.toHost);
    this.hostTx = new SerialTx(sim, format, this.toTerminal);
    const received = new Emitter<PortChar>();
    const sentByte = new Emitter<{ byte: number; t: Time }>();
    const drained = new Emitter<{ t: Time }>();
    const width = format.dataBits;
    this.hostRx.received.on((r) => {
      const byte = r.code & ((1 << width) - 1);
      let ones = 0;
      for (let i = 0; i < width; i++) ones += (byte >> i) & 1;
      received.emit({ byte, code: byte & 0x7f, evenParity: ones % 2 === 0, framingError: r.framingError, t: r.t });
    });
    this.hostTx.sent.on(({ code, t }) => {
      sentByte.emit({ byte: code, t });
      if (this.hostTx.idle) drained.emit({ t });
    });
    const tx = this.hostTx;
    const mask = (1 << width) - 1;
    const line = this;
    this.port = {
      name,
      format,
      received,
      sentByte,
      drained,
      charUs: charTime(format),
      send(data) {
        if (typeof data === 'number') tx.send(data & mask);
        else if (typeof data === 'string') for (const ch of data) tx.send(ch.charCodeAt(0) & mask);
        else for (const b of data) tx.send(b & mask);
      },
      get idle() {
        return tx.idle;
      },
      get queued() {
        return tx.queue.length;
      },
      flush() {
        tx.queue.length = 0;
      },
      get terminalOnLine() {
        return line.terminalOnLine;
      },
      readerAdvance() {
        line.readerAdvanced.emit({ t: sim.now });
      },
    };
  }

  dispose(): void {
    this.hostTx.queue.length = 0;
    this.port.received.clear();
    this.port.sentByte.clear();
    this.port.drained.clear();
    this.readerAdvanced.clear();
  }
}
