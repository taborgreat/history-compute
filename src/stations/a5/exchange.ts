/**
 * v3's telex exchange, as small as it can be and still be honest: it watches
 * your line through its line relay, counts the dial's breaks into digits (the
 * library dial part's pulse counter: a digit ends when the line has stayed
 * made for 200 ms), and when four digits make the far firm's number it joins
 * the two loops and starts the far machine's motor. Any other number is
 * unobtainable; a far line already in use is occupied.
 *
 * A real exchange stepped selectors on each pulse (B3 builds the Strowger
 * selector); this one only counts.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { DialPulseCounter } from '../../parts/dial';
import { FIRM_NUMBER, TIMES } from './common';
import type { Loop } from './loop';

export type ExchangeState = 'idle' | 'dialling' | 'switching' | 'connected' | 'unobtainable' | 'occupied';

export class TelexExchange {
  state: ExchangeState = 'idle';
  readonly changed = new Emitter<ExchangeState>();
  readonly digit = new Emitter<{ digit: number; pulses: number; t: Time }>();
  /** Digits received on this call. */
  number = '';
  connectedAt: Time | null = null;
  calls = 0;
  /** The far line is taken by another caller (a night call). */
  farBusy = false;
  private counter: DialPulseCounter | null = null;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly loop: Loop,
    readonly digits = FIRM_NUMBER.length,
  ) {}

  get connected(): boolean {
    return this.state === 'connected';
  }

  /** The CALL key: your line is taken and the exchange waits for digits. */
  call(): boolean {
    if (this.state !== 'idle') return false;
    this.number = '';
    this.counter?.dispose();
    this.counter = new DialPulseCounter(this.sim, this.loop.exRelay!.operated);
    this.counter.digit.on((d) => this.onDigit(d));
    this.set('dialling');
    return true;
  }

  /** The CLEAR key, or the far end done: part the loops and go back to idle. */
  clear(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.counter?.dispose();
    this.counter = null;
    if (this.state === 'connected') this.loop.join(false);
    this.connectedAt = null;
    this.set('idle');
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.counter?.dispose();
    this.changed.clear();
  }

  private set(s: ExchangeState): void {
    this.state = s;
    this.changed.emit(s);
  }

  private onDigit(d: { digit: number; pulses: number; t: Time }): void {
    if (this.state !== 'dialling') return;
    this.number += d.digit >= 0 && d.digit <= 9 ? String(d.digit) : '?';
    this.digit.emit(d);
    if (this.number.length < this.digits) return;
    this.counter?.dispose();
    this.counter = null;
    this.set('switching');
    this.pending = this.sim.after(
      TIMES.switching,
      () => {
        this.pending = null;
        if (this.number !== FIRM_NUMBER) return this.refuse('unobtainable');
        if (this.farBusy) return this.refuse('occupied');
        this.loop.join(true);
        this.calls++;
        this.connectedAt = this.sim.now;
        this.set('connected');
      },
      'the exchange puts the call through',
    );
  }

  private refuse(s: 'unobtainable' | 'occupied'): void {
    this.set(s);
    this.pending = this.sim.after(sec(3), () => {
      this.pending = null;
      this.set('idle');
    }, 'the exchange clears the call');
  }
}
