/**
 * The line: a long wire on poles whose resistance grows with every mile, with
 * the earth as the return path. Headless, on the circuit solver.
 *
 * Steinheil found in 1838 that the earth could carry the return current, so a
 * telegraph needed only one wire: each end is joined to a plate buried in damp
 * ground (Baltimore's was a copper sheet in the dock water, Washington's a plate
 * in the Capitol cellar: Vail 1845). In the solver both ends of the earth return
 * are `circuit.gnd`.
 *
 * Wire figures (sources):
 *  - No. 9 (B.W.G.) galvanized iron, the usual American line wire: about 18 Ω a
 *    mile. Pope (Modern Practice of the Electric Telegraph, 11th ed. 1881, appendix)
 *    gives 395,000 / d² ohms a mile, d in thousandths of an inch (No. 9 is 0.148 in),
 *    and says that with No. 9 "it approximates closely to" 20 units a mile.
 *  - No. 8 galvanized iron (0.165 in): about 14.5 Ω a mile by the same rule.
 *  - No. 16 copper, Morse's 1844 Washington–Baltimore wire (Prescott 1878 p. 292):
 *    "about 19 ohms" a mile (Pope 1881).
 *
 * Simplification: the line is a plain series resistance. Leakage to earth at the
 * insulators (bad in wet weather) and the line's capacitance are not modelled.
 */
import type { Circuit, NodeId, Resistor } from '../../core/circuit';

export interface WireType {
  id: string;
  name: string;
  ohmsPerMile: number;
  source: string;
}

export const LINE_WIRES = {
  'iron-no9': { id: 'iron-no9', name: 'No. 9 galvanized iron', ohmsPerMile: 18, source: 'Pope 1881, appendix (395,000/d²)' },
  'iron-no8': { id: 'iron-no8', name: 'No. 8 galvanized iron', ohmsPerMile: 14.5, source: 'Pope 1881, appendix (395,000/d²)' },
  'copper-no16': { id: 'copper-no16', name: 'No. 16 copper', ohmsPerMile: 19, source: 'Pope 1881; Prescott 1878 p. 292 (the 1844 wire)' },
} as const satisfies Record<string, WireType>;

export type WireId = keyof typeof LINE_WIRES;

export const KM_PER_MILE = 1.609344;

export interface LineOptions {
  name?: string;
  miles: number;
  wire?: WireType | WireId;
}

export class LineWire {
  readonly resistor: Resistor;
  readonly type: WireType;
  private _miles: number;

  constructor(
    readonly circuit: Circuit,
    /** The near end. */
    readonly a: NodeId,
    /** The far end. */
    readonly b: NodeId,
    opts: LineOptions,
  ) {
    this.type = typeof opts.wire === 'string' ? LINE_WIRES[opts.wire] : (opts.wire ?? LINE_WIRES['iron-no9']);
    this._miles = Math.max(0, opts.miles);
    this.resistor = circuit.resistor(opts.name ?? 'line', a, b, this.ohmsFor(this._miles));
  }

  get miles(): number {
    return this._miles;
  }

  setMiles(miles: number): void {
    this._miles = Math.max(0, miles);
    this.resistor.setOhms(this.ohmsFor(this._miles));
  }

  get ohms(): number {
    return this.resistor.ohms;
  }

  /** Current along the line from the near end to the far end, A. */
  get current(): number {
    return this.resistor.current;
  }

  state(): Record<string, string | number | boolean> {
    return {
      wire: this.type.name,
      length: `${round(this._miles)} miles (${round(this._miles * KM_PER_MILE)} km)`,
      resistance: `${Math.round(this.ohms)} Ω (${this.type.ohmsPerMile} Ω a mile)`,
      current: `${(this.current * 1000).toFixed(1)} mA`,
      'return path': 'the earth',
    };
  }

  private ohmsFor(miles: number): number {
    // a line of no length is a short piece of wire
    return Math.max(miles * this.type.ohmsPerMile, 0.01);
  }
}

export function createLine(circuit: Circuit, a: NodeId, b: NodeId, opts: LineOptions): LineWire {
  return new LineWire(circuit, a, b, opts);
}

function round(x: number): number {
  return Math.round(x * 10) / 10;
}
