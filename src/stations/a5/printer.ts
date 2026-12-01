/**
 * The receiving half of a page teleprinter: the selector's five units set the
 * code bars; on the next turn of the main shaft the printing bail pulls the
 * one typebar they select, or works a function (shift, space, carriage
 * return, line feed, bell). The typebars and the carriage are the library
 * parts born at A3b.
 *
 * Each typebar carries a letter and a figure; FIGS shifts the platen so the
 * figure strikes, LTRS shifts it back. CR and LF are two motions and two
 * codes, as on the typewriter.
 */
import type { FiveUnitCode } from '../../codes';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { createCarriage, createTypebars, TELEPRINTER_CARRIAGE, TELEPRINTER_TYPEBARS, type Carriage, type TypebarBasket } from '../../parts/carriage';
import { printerAction, TIMES, typebarSlots, type PrinterAction } from './common';

export interface PrintedEvent {
  code: number;
  action: PrinterAction;
  /** What it put on the page as text: a letter or figure, ' ', '\r', '\n', or '' (shifts, bell, nothing). */
  out: string;
  t: Time;
  /** The case the printer was in when it selected this combination. */
  inCase: 'letters' | 'figures';
}

export class PagePrinter {
  readonly carriage: Carriage;
  readonly basket: TypebarBasket;
  case: 'letters' | 'figures' = 'letters';
  /** The platen's shift, 0 letters – 1 figures (the view reads it). */
  readonly shift: Motion;
  /** The motor: with it stopped the selector cam can't turn and nothing prints. */
  motorOn = true;
  readonly printed = new Emitter<PrintedEvent>();
  readonly bell = new Emitter<{ t: Time }>();
  readonly wru = new Emitter<{ t: Time }>();
  /** Characters received while the motor was stopped (lost). */
  lost = 0;
  /** The combination the code bars were last set to, and when (the view slides the bars by it). */
  lastCode: number | null = null;
  lastAt: Time | null = null;
  count = 0;
  private readonly pendingChar = new Map<number, string>();
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    public code: FiveUnitCode,
  ) {
    this.carriage = createCarriage(sim, TELEPRINTER_CARRIAGE);
    this.basket = createTypebars(sim, { slots: typebarSlots(code), ...TELEPRINTER_TYPEBARS });
    this.shift = new Motion(sim, 0);
    this.offs.push(
      this.basket.struck.on(({ bar }) => {
        const ch = this.pendingChar.get(bar.slot) ?? bar.char;
        this.pendingChar.delete(bar.slot);
        this.carriage.strike(ch);
      }),
    );
  }

  /** A combination has been selected (the stop unit is in): print it on the next turn. */
  receive(code: number, t: Time = this.sim.now): void {
    if (!this.motorOn) {
      this.lost++;
      return;
    }
    const inCase = this.case;
    this.lastCode = code & 31;
    this.lastAt = t;
    const action = printerAction(this.code, code, inCase);
    // the case changes as the code bars are set, so the next character is selected in the new case
    if (action.kind === 'ltrs') this.setCase('letters');
    if (action.kind === 'figs') this.setCase('figures');
    this.sim.at(t + TIMES.printDelay, () => this.act(code, action, inCase), `${this.name} prints`);
  }

  setCase(c: 'letters' | 'figures'): void {
    if (c === this.case) return;
    this.case = c;
    this.shift.go(c === 'figures' ? 1 : 0, ms(25), 'inOut');
  }

  state(): Record<string, string | number | boolean> {
    return {
      motor: this.motorOn ? 'running' : 'stopped',
      case: this.case,
      'characters printed': this.count,
      line: this.carriage.line + 1,
      column: this.carriage.column + 1,
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.basket.dispose();
    this.carriage.dispose();
    this.printed.clear();
  }

  private act(code: number, action: PrinterAction, inCase: 'letters' | 'figures'): void {
    let out = '';
    switch (action.kind) {
      case 'print': {
        const bar = this.basket.swing(action.bar ?? action.ch ?? '');
        if (bar) this.pendingChar.set(bar.slot, action.ch!);
        else this.carriage.strike(action.ch!);
        out = action.ch!;
        break;
      }
      case 'space':
        this.carriage.space();
        out = ' ';
        break;
      case 'ltrs':
      case 'figs':
        if (action.spaces) {
          this.carriage.space(); // Murray's letter and figure spaces move the paper
          out = ' ';
        }
        break;
      case 'cr':
        this.carriage.carriageReturn();
        out = '\r';
        break;
      case 'lf':
        this.carriage.lineFeed();
        out = '\n';
        break;
      case 'crlf':
        this.carriage.lineFeed();
        this.carriage.carriageReturn();
        out = '\n';
        break;
      case 'bell':
        this.bell.emit({ t: this.sim.now });
        break;
      case 'wru':
        this.wru.emit({ t: this.sim.now });
        break;
      case 'none':
        break;
    }
    this.count++;
    this.printed.emit({ code, action, out, t: this.sim.now, inCase });
  }
}
