/**
 * The MITS 88-SIO (1975): the Altair's serial board, joining an 8080's IN and
 * OUT instructions to a terminal line (here the Model 33's). Two ports,
 * jumpered to any pair, MITS's default 0 and 1: the status port and the data
 * port. A UART on the board does the start-stop framing; the program only
 * reads the status, then reads or writes one byte.
 *
 * The status bits are active LOW (0 means yes), as on the 88-SIO (the later
 * 88-2SIO's 6850 ACIA used positive logic):
 *   bit 0  input device ready: 0 when a character has come in and is waiting
 *   bit 7  output device ready: 0 when the UART can take a character to send
 *
 * So the classic loops are
 *   WAITIN:  IN 0 / RRC / JC WAITIN / IN 1        (wait for a key, read it)
 *   WAITOUT: IN 0 / RAL / JC WAITOUT / MOV A,… / OUT 1
 *
 * The UART is double-buffered: a byte written while another is going out
 * waits in the holding register, and the output is not ready again until
 * that one has moved on to be sent. A character that arrives before the last
 * one was read replaces it (an overrun).
 *
 *   const sio = new Sio88(sim, tty.port);
 *   cpu.io = { in: (p) => sio.in(p) ?? 0xff, out: (p, v) => sio.out(p, v) };
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { TerminalPort } from './line';

export interface Sio88Options {
  /** The status port (MITS's default 0); the data port is the next one up. */
  statusPort?: number;
  name?: string;
}

export class Sio88 {
  readonly statusPort: number;
  readonly dataPort: number;
  readonly name: string;
  /** The received character waiting to be read, or null. */
  rx: number | null = null;
  /** Characters that arrived before the one before them was read. */
  overruns = 0;
  /** The control bits last written to the status port (bit 0 input, bit 1 output interrupt enable; interrupts are not wired here). */
  control = 0;
  /** Every byte the program sent, and every one it read, with the time. */
  readonly sent = new Emitter<{ byte: number; t: Time }>();
  readonly read = new Emitter<{ byte: number; t: Time }>();
  readonly arrived = new Emitter<{ byte: number; t: Time }>();
  readonly changed = new Emitter<void>();
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    readonly port: TerminalPort,
    opts: Sio88Options = {},
  ) {
    this.statusPort = opts.statusPort ?? 0;
    this.dataPort = (this.statusPort + 1) & 0xff;
    this.name = opts.name ?? '88-SIO';
    this.offs.push(
      port.received.on((c) => {
        if (this.rx !== null) this.overruns++;
        this.rx = c.byte & 0xff;
        this.arrived.emit({ byte: this.rx, t: c.t });
        this.changed.emit();
      }),
    );
    this.offs.push(port.sentByte.on(() => this.changed.emit()));
  }

  /** The UART can take a byte (nothing waiting in its holding register). */
  get txReady(): boolean {
    return this.port.queued === 0;
  }

  get rxReady(): boolean {
    return this.rx !== null;
  }

  /** The status byte: bit 0 low when a character is waiting, bit 7 low when the output is ready. */
  status(): number {
    return (this.rx !== null ? 0 : 0x01) | (this.txReady ? 0 : 0x80);
  }

  handles(port: number): boolean {
    return port === this.statusPort || port === this.dataPort;
  }

  /** IN from one of its ports (null if not ours). Reading the data port takes the character. */
  in(port: number): number | null {
    if (port === this.statusPort) return this.status();
    if (port === this.dataPort) {
      const v = this.rx ?? 0;
      if (this.rx !== null) {
        this.rx = null;
        this.read.emit({ byte: v, t: this.sim.now });
        this.changed.emit();
      }
      return v;
    }
    return null;
  }

  /** OUT to one of its ports (false if not ours). A byte to the data port goes to the UART. */
  out(port: number, value: number): boolean {
    if (port === this.statusPort) {
      this.control = value & 0xff;
      return true;
    }
    if (port === this.dataPort) {
      this.port.send(value & 0xff);
      this.sent.emit({ byte: value & 0xff, t: this.sim.now });
      this.changed.emit();
      return true;
    }
    return false;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.sent.clear();
    this.read.clear();
    this.arrived.clear();
    this.changed.clear();
  }
}
