/**
 * Baudot's receiver, the printer at the far end, headless.
 *
 * Five electromagnets, one for each unit, are joined in turn to the local
 * relay by the receiving distributor; a positive (marking) unit works its
 * magnet, a negative one leaves it at rest (Herbert: the local relay "repeats
 * only the positive currents"). When the fifth unit is in, the combiner (two
 * discs with hollows turning with the typewheel) finds the one position where
 * all five selecting levers can drop, and that releases the printing arm,
 * which presses the paper strip against the typewheel: the character is
 * printed. The letter and figure blanks turn the typewheel to the other case
 * and feed the paper without printing; they print a space. The levers are put
 * back ready for the next turn.
 */
import { BAUDOT, FiveUnitDecoder, type Case } from '../../codes';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { UNITS } from './common';

export interface PrintedChar {
  /** What was printed: a character, ' ' for a blank, '' when nothing was (no keys). */
  ch: string;
  combination: number;
  t: Time;
  /** All five units came from this sector's own five keys, in one turn. */
  ok: boolean;
}

const TAPE_KEEP = 600;

export class BaudotReceiver {
  /** The magnets worked this turn, unit I first. */
  readonly magnets: boolean[] = Array(UNITS).fill(false);
  /** When each magnet last worked (for the view's armatures). */
  readonly magnetAt: (Time | null)[] = Array(UNITS).fill(null);
  /** Everything printed, in order: the paper strip. */
  readonly tape: PrintedChar[] = [];
  /** The strip as text. */
  printed = '';
  readonly printedE = new Emitter<PrintedChar>();
  prints = 0;
  wrong = 0;
  lastPrint: Time | null = null;
  private readonly decoder: FiveUnitDecoder;

  constructor(
    readonly sim: Sim,
    readonly sector: number,
    startCase: Case = 'letters',
  ) {
    this.decoder = new FiveUnitDecoder(BAUDOT, { shift: startCase });
  }

  /** The case the typewheel is in. */
  get case(): Case {
    return this.decoder.shift;
  }

  /** The distributor has joined magnet `unit` to the relay; `on`: a marking current worked it. */
  setMagnet(unit: number, on: boolean): void {
    this.magnets[unit] = on;
    if (on) this.magnetAt[unit] = this.sim.now;
  }

  /** The fifth unit is in: read the combination off the levers, and set them back for the next turn. */
  take(): number {
    let c = 0;
    for (let u = 0; u < UNITS; u++) if (this.magnets[u]) c |= 1 << u;
    this.magnets.fill(false);
    return c;
  }

  /** The typewheel comes round and the printing arm strikes. */
  print(combination: number, ok: boolean): PrintedChar {
    const ch = this.decoder.push(combination);
    const p: PrintedChar = { ch, combination, t: this.sim.now, ok };
    if (combination !== 0) {
      this.tape.push(p);
      if (this.tape.length > TAPE_KEEP) this.tape.splice(0, this.tape.length - TAPE_KEEP);
      this.printed += ch;
      this.prints++;
      if (!ok) this.wrong++;
      this.lastPrint = this.sim.now;
    }
    this.printedE.emit(p);
    return p;
  }

  state(): Record<string, string | number | boolean> {
    const names = ['I', 'II', 'III', 'IV', 'V'];
    const lit = names.filter((_, u) => this.magnets[u]);
    return {
      'magnets set this turn': lit.length ? lit.join(' ') : 'none',
      typewheel: this.case === 'letters' ? 'letters' : 'figures',
      'printed so far': this.printed.slice(-24) || '(nothing yet)',
      'characters printed': this.prints,
      'printed wrong': this.wrong,
    };
  }

  dispose(): void {
    this.printedE.clear();
  }
}
