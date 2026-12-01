/**
 * A battery of cells in series. Headless, on the circuit solver.
 *
 * Each cell is an electromotive force behind its own internal resistance, so a
 * battery of n cells pushes n·E volts through n·r ohms of its own. As the
 * outside circuit takes more current, more is lost inside: the terminal voltage
 * sags. (Built as an EMF plus a separate internal resistor, so the number of
 * cells can be changed while it works.)
 *
 * Cell figures (sources):
 *  - Grove (zinc in dilute sulphuric acid, platinum in nitric acid, a porous pot
 *    between): 1.956 V (Prescott, Electricity and the Electric Telegraph, 1878,
 *    p. 77); internal resistance "usually below half an ohm for a pint cell"
 *    (p. 89). The cell of Morse's 1844 line (Vail 1845).
 *  - Daniell (zinc in sulphate of zinc, copper in sulphate of copper): 1.079 V
 *    (Prescott 1878 p. 77); "from 3 to 5 ohms" (p. 89).
 *  - Gravity or Callaud (a Daniell without the porous pot, the two liquids kept
 *    apart by weight): "1.07 to 1.08 volts", "3 to 4 ohms" (Pope, Modern Practice
 *    of the Electric Telegraph, 1891, p. 98); Maver (1892, p. 43) says 2 to 3.
 */
import type { Battery, Circuit, NodeId, Resistor } from '../../core/circuit';

export interface CellType {
  id: string;
  name: string;
  /** EMF of one cell, volts. */
  volts: number;
  /** Internal resistance of one cell, ohms. */
  ohms: number;
  source: string;
}

export const CELLS = {
  grove: {
    id: 'grove',
    name: 'Grove cell',
    volts: 1.956,
    ohms: 0.4,
    source: 'Prescott 1878 pp. 77, 89',
  },
  daniell: {
    id: 'daniell',
    name: 'Daniell cell',
    volts: 1.079,
    ohms: 4,
    source: 'Prescott 1878 pp. 77, 89',
  },
  gravity: {
    id: 'gravity',
    name: 'gravity cell',
    volts: 1.075,
    ohms: 3,
    source: 'Pope 1891 p. 98',
  },
  /** The zinc–carbon (Leclanché) dry cell of flashlights, doorbells and Stibitz's kitchen table (Gassner, 1886). */
  dry: {
    id: 'dry',
    name: 'dry cell',
    volts: 1.5,
    ohms: 0.25,
    source: 'Vinal, Primary Batteries (1950): open-circuit 1.5–1.6 V fresh; internal resistance of a flashlight-size cell taken as a typical 0.25 Ω (assumed)',
  },
} as const satisfies Record<string, CellType>;

export type CellId = keyof typeof CELLS;

export interface BatteryOptions {
  name?: string;
  cells: number;
  cell?: CellType | CellId;
}

export class CellBattery {
  readonly emf: Battery;
  readonly internal: Resistor;
  readonly cell: CellType;
  private _cells: number;

  constructor(
    readonly circuit: Circuit,
    /** The + terminal (the copper or platinum end). */
    readonly plus: NodeId,
    /** The − terminal (the zinc end). */
    readonly minus: NodeId,
    opts: BatteryOptions,
  ) {
    const name = opts.name ?? 'battery';
    this.cell = typeof opts.cell === 'string' ? CELLS[opts.cell] : (opts.cell ?? CELLS.grove);
    this._cells = Math.max(0, Math.round(opts.cells));
    const inside = circuit.node(`${name} (inside)`);
    // the EMF from − to an inside node, then the cells' own resistance out to the + terminal
    this.emf = circuit.battery(name, inside, minus, this._cells * this.cell.volts, 1e-3);
    this.internal = circuit.resistor(`${name} internal resistance`, inside, plus, this.internalOhms(this._cells));
  }

  get cells(): number {
    return this._cells;
  }

  /** Add or take away cells. */
  setCells(n: number): void {
    n = Math.max(0, Math.round(n));
    if (n === this._cells) return;
    this._cells = n;
    this.internal.setOhms(this.internalOhms(n));
    this.emf.setVolts(n * this.cell.volts);
  }

  /** Open-circuit voltage, V. */
  get volts(): number {
    return this._cells * this.cell.volts;
  }

  /** Total internal resistance, Ω. */
  get ohms(): number {
    return this._cells * this.cell.ohms;
  }

  /** Voltage at the terminals now, V. */
  get terminalVolts(): number {
    return this.circuit.voltage(this.plus) - this.circuit.voltage(this.minus);
  }

  /** Current out of the + terminal into the circuit, A. */
  get current(): number {
    return this.emf.current;
  }

  state(): Record<string, string | number | boolean> {
    return {
      cells: `${this._cells} ${this.cell.name}${this._cells === 1 ? '' : 's'}`,
      EMF: `${this.volts.toFixed(1)} V`,
      'internal resistance': `${this.ohms.toFixed(1)} Ω`,
      'at the terminals': `${this.terminalVolts.toFixed(1)} V`,
      current: `${(this.current * 1000).toFixed(1)} mA`,
    };
  }

  private internalOhms(n: number): number {
    // a battery with no cells is a plain wire (keeps the circuit solvable)
    return Math.max(n * this.cell.ohms, 1e-3);
  }
}

export function createBattery(circuit: Circuit, plus: NodeId, minus: NodeId, opts: BatteryOptions): CellBattery {
  return new CellBattery(circuit, plus, minus, opts);
}
