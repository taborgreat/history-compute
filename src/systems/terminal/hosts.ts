/**
 * Simple hosts for a terminal line. The smallest is the echo host: a computer
 * running a loop of a few instructions that reads each character from the
 * terminal and (if echo is on) sends it straight back. It is A7's far end and
 * the README's example; time-sharing (G3), Unix (G5) and the ARPANET hosts
 * (H2) attach to a TerminalPort the same way.
 */
import { decodeAscii } from '../../codes/ascii';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { type Time } from '../../core/time';
import type { PortChar, TerminalPort } from './line';

export interface EchoHostOptions {
  /** Send each character back. Default true. */
  echo?: boolean;
  /** Also send a LINE FEED after each CARRIAGE RETURN it echoes (many systems did; a plain echo loop does not). */
  crlf?: boolean;
  /** The program's time from the character arriving to the echo starting out, µs (a few instructions). */
  programUs?: Time;
  /** Which ASCII it decodes with, for `text`. */
  ascii?: 1963 | 1967;
}

export interface HostChar extends PortChar {
  /** As the host's program reads it: the seven-bit code decoded ('' for a control it keeps no text for). */
  ch: string;
}

export class EchoHost {
  echo: boolean;
  crlf: boolean;
  readonly programUs: Time;
  readonly ascii: 1963 | 1967;
  /** Every character received, in order. */
  readonly chars: HostChar[] = [];
  /** What it has read, as text: printing characters and spaces, LF as a new line (CR and other controls dropped). */
  text = '';
  readonly received = new Emitter<HostChar>();
  private readonly off: () => void;

  constructor(
    private readonly sim: Sim,
    readonly port: TerminalPort,
    opts: EchoHostOptions = {},
  ) {
    this.echo = opts.echo ?? true;
    this.crlf = opts.crlf ?? false;
    this.programUs = opts.programUs ?? 20;
    this.ascii = opts.ascii ?? 1963;
    this.off = port.received.on((c) => this.onChar(c));
  }

  private onChar(c: PortChar): void {
    const raw = decodeAscii([c.code], { version: this.ascii });
    const ch = c.code === 0x0a ? '\n' : c.code < 0x20 || c.code === 0x7f || raw === '�' ? '' : raw;
    const hc: HostChar = { ...c, ch };
    this.chars.push(hc);
    this.text += ch;
    this.received.emit(hc);
    if (!this.echo) return;
    this.sim.after(
      this.programUs,
      () => {
        this.port.send(c.byte);
        if (this.crlf && c.code === 0x0d) this.port.send(0x0a); // LF (two marking units: its even parity bit is a space)
      },
      'the echo program sends the character back',
    );
  }

  dispose(): void {
    this.off();
    this.received.clear();
  }
}
