/**
 * The vacuum tube (born at D5; the switch of D6 Colossus, D7 ENIAC, E1 and E2,
 * compared with the transistor at E3). Headless, on the shared circuit solver.
 *
 * The rule (the triode, Lee de Forest's audion of 1906 made hard-vacuum):
 *  1. A heater makes the cathode hot enough to boil electrons off its surface
 *     (an indirectly heated cathode takes some seconds to come up to heat).
 *  2. The plate, positive, pulls them across the vacuum: a current flows into
 *     the plate and out of the cathode.
 *  3. Between them a wire mesh, the grid, sits much closer to the cathode. Made
 *     negative, it turns the electrons back; a few volts on the grid do what
 *     many volts on the plate would. Made negative enough, no electron gets
 *     through at all: the tube is CUT OFF. Nothing moves but electrons, so it
 *     switches in about a microsecond, where a relay takes milliseconds.
 *  4. The plate current follows the three-halves power law (Child and
 *     Langmuir): Ia = k·(Va + µ·Vg)^1.5 while Va + µ·Vg is positive, nothing
 *     when it is not (Va the plate's and Vg the grid's voltage from the
 *     cathode; µ the amplification factor: a volt on the grid counts µ volts).
 *  5. A grid made positive of the cathode draws current itself, like a diode,
 *     which holds it near the cathode's voltage.
 *
 *   const t = createTriode(sim, circuit, { plate, grid, cathode: circuit.gnd, spec: TUBE_6J5 });
 *   t.plateCurrent · t.gridVolts · t.conducting · t.setHeater(false) · t.state()
 *
 * How it is solved: the circuit solver is linear, so each tube stands in the
 * circuit as a companion (a voltage source behind a resistance, from its plate
 * to its cathode) re-fitted to the three-halves law at the solved voltages
 * after every solve, until nothing moves (Newton's method on the plate path;
 * the grid's own diode is a resistance switched in when the grid goes
 * positive). The currents you see are solved, not drawn.
 *
 * Simplifications (name them in the Then panel of a station that relies on
 * them): the three-halves law with one fitted constant (it gives the 6J5's
 * 9 mA at 250 V and −8 V; its plate resistance and transconductance then come
 * out within about 15% of the data sheet's); a soft knee of half a volt at
 * cut-off; the grid's current as a fixed 1 kΩ from grid to cathode; no
 * capacitance (a stage's switching time is given by the parts that use it);
 * electron transit time, contact potential and the heater's own resistance
 * change are left out; warm-up is one exponential.
 */
import type { Battery, Circuit, NodeId, Resistor } from '../../core/circuit';
import type { Unsub } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';

export interface TriodeSpec {
  /** '6J5' */
  id: string;
  label: string;
  /** Amplification factor µ: a volt on the grid counts as µ volts on the plate. */
  mu: number;
  /** Perveance in the three-halves law, A/V^1.5. */
  k: number;
  heaterVolts: number;
  /** Heater current, A (per triode: a twin triode's heater is shared by its two sections). */
  heaterAmps: number;
  /** Cathode coming up to heat: within 2% of its full temperature (about 93% of its emission) after this long. */
  warmUp: Time;
  /** The grid's current when it is driven positive of the cathode: like a diode of this resistance, Ω. */
  gridOhms: number;
  /** Largest safe plate dissipation, W. */
  maxPlateWatts: number;
  /** The data sheet's operating point, for the Inside card. */
  rated: { plateVolts: number; gridVolts: number; plateAmps: number; plateOhms: number; mhos: number };
  source: string;
}

/**
 * The 6J5, a general-purpose triode of the late 1930s (the 6SN7 of ENIAC's
 * flip-flops is two of them in one bottle). Data sheet: heater 6.3 V at 0.3 A;
 * with 250 V on the plate and −8 V on the grid, 9 mA; µ 20, plate resistance
 * 7,700 Ω, transconductance 2,600 µmhos; plate dissipation up to 2.5 W.
 * The warm-up time is assumed (an indirectly heated cathode: some seconds).
 */
export const TUBE_6J5: TriodeSpec = {
  id: '6J5',
  label: '6J5 triode',
  mu: 20,
  k: 0.009 / Math.pow(250 - 20 * 8, 1.5),
  heaterVolts: 6.3,
  heaterAmps: 0.3,
  warmUp: sec(10),
  gridOhms: 1000,
  maxPlateWatts: 2.5,
  rated: { plateVolts: 250, gridVolts: -8, plateAmps: 0.009, plateOhms: 7700, mhos: 0.0026 },
  source: 'RCA receiving tube data for the 6J5 (and each section of the 6SN7GT): 6.3 V 0.3 A heater; 250 V plate, −8 V grid, 9 mA; µ 20; rp 7,700 Ω; gm 2,600 µmhos; 2.5 W. Warm-up assumed.',
};

/** One section of the 6SN7 twin triode: electrically a 6J5; the bottle's 0.6 A heater serves both sections. */
export const TUBE_6SN7: TriodeSpec = { ...TUBE_6J5, id: '6SN7', label: '6SN7 twin triode (one section)' };

export const TUBES = { '6J5': TUBE_6J5, '6SN7': TUBE_6SN7 } as const;

/** How a tube is worked, for the solver: 'grid' when its cathode is held (a common-cathode stage); 'cathode' for a cathode follower, whose cathode follows its grid. */
export type TubeDrive = 'grid' | 'cathode';

export interface TriodeOptions {
  name?: string;
  spec?: TriodeSpec;
  plate: NodeId;
  grid: NodeId;
  cathode: NodeId;
  drive?: TubeDrive;
  /** Heater on and the cathode already hot (default true). False: a cold tube, heater off. */
  warm?: boolean;
  /** The solver's first guess: conducting (default) or cut off. A flip-flop starts one side each way. */
  conducting?: boolean;
}

const OFF = 1e12; // an open path, Ω
const G_MIN = 1e-10; // the slope of a cut-off tube's companion, S
const R_SRC = 1e-3; // the companion source's own resistance, Ω
const KNEE = 0.5; // the soft knee at cut-off, V
const PLATE_KNEE = 4; // below a few volts on the plate its current falls away, V

/** u·softplus: the drive Va + µ·Vg with a soft knee of half a volt at cut-off. */
function soft(u: number): number {
  return u > 20 * KNEE ? u : KNEE * Math.log1p(Math.exp(u / KNEE));
}
function dsoft(u: number): number {
  return u > 20 * KNEE ? 1 : 1 / (1 + Math.exp(-u / KNEE));
}

export class Triode {
  readonly spec: TriodeSpec;
  readonly name: string;
  readonly drive: TubeDrive;
  readonly plate: NodeId;
  readonly grid: NodeId;
  readonly cathode: NodeId;
  /** The grid's own path to the cathode: open while the grid is negative, gridOhms when it goes positive. */
  readonly gridPath: Resistor;
  /** True after a solve in which the tube's companion did not have to move (the circuit agrees with the law). */
  settled = true;
  private readonly src: Battery;
  private readonly rs: Resistor;
  private readonly offs: Unsub[] = [];
  // heater: cathode temperature (0 cold … 1 hot) moves exponentially toward 1 (on) or 0 (off)
  private heaterOn: boolean;
  private temp0: number;
  private tempT0: Time;
  private warmTimer: Unsub | null = null;

  constructor(
    readonly sim: Sim,
    readonly circuit: Circuit,
    o: TriodeOptions,
  ) {
    this.spec = o.spec ?? TUBE_6J5;
    this.name = o.name ?? this.spec.id;
    this.drive = o.drive ?? 'grid';
    this.plate = o.plate;
    this.grid = o.grid;
    this.cathode = o.cathode;
    const warm = o.warm ?? true;
    this.heaterOn = warm;
    this.temp0 = warm ? 1 : 0;
    this.tempT0 = sim.now;
    const mid = circuit.node(`${this.name} (inside)`);
    // a first guess: conducting with about the data sheet's plate resistance, or cut off
    const on = o.conducting ?? true;
    this.rs = circuit.resistor(`${this.name} plate path`, this.plate, mid, on ? this.spec.rated.plateOhms : 1 / G_MIN);
    this.src = circuit.battery(`${this.name} plate law`, this.cathode, mid, on ? -this.spec.rated.plateVolts * 0.6 : -this.spec.rated.plateVolts, R_SRC);
    this.gridPath = circuit.resistor(`${this.name} grid current`, this.grid, this.cathode, OFF);
    this.offs.push(circuit.solved.on(() => this.relinearize()));
    circuit.solve();
  }

  // --- reading --------------------------------------------------------------------------------------

  /** Plate voltage from the cathode, V. */
  get plateVolts(): number {
    return this.circuit.voltage(this.plate) - this.circuit.voltage(this.cathode);
  }
  /** Grid voltage from the cathode, V. */
  get gridVolts(): number {
    return this.circuit.voltage(this.grid) - this.circuit.voltage(this.cathode);
  }
  /** The plate current now, A (as solved). */
  get plateCurrent(): number {
    return Math.max(0, this.src.current);
  }
  /** The grid's own current, A (only when the grid is positive). */
  get gridCurrent(): number {
    return Math.max(0, this.gridPath.current);
  }
  /** Conducting: more than a fiftieth of the data sheet's plate current. */
  get conducting(): boolean {
    return this.plateCurrent > this.spec.rated.plateAmps / 50;
  }
  /** Va + µ·Vg: positive lets electrons through to the plate; negative is cut off. */
  get drivingVolts(): number {
    return this.plateVolts + this.spec.mu * this.gridVolts;
  }
  /** 0 cold … 1 hot. */
  temperature(t: Time = this.sim.now): number {
    const target = this.heaterOn ? 1 : 0;
    const tau = this.spec.warmUp / 4;
    return target + (this.temp0 - target) * Math.exp(-Math.max(0, t - this.tempT0) / tau);
  }
  /** Emission, 0 … 1: a hot cathode gives all the electrons the plate can take; a cool one far fewer. */
  emission(t: Time = this.sim.now): number {
    const T = this.temperature(t);
    return T >= 0.999 ? 1 : Math.pow(T, 4);
  }
  get heater(): boolean {
    return this.heaterOn;
  }
  /** Heater power, W (while it is on). */
  get heaterWatts(): number {
    return this.heaterOn ? this.spec.heaterVolts * this.spec.heaterAmps : 0;
  }
  /** Power turned to heat at the plate, W. */
  get plateWatts(): number {
    return Math.max(0, this.plateVolts) * this.plateCurrent;
  }

  // --- working --------------------------------------------------------------------------------------

  /** Switch the heater on or off: the cathode comes up to heat (or cools) over seconds. */
  setHeater(on: boolean): void {
    if (on === this.heaterOn) return;
    this.temp0 = this.temperature();
    this.tempT0 = this.sim.now;
    this.heaterOn = on;
    this.warmTimer?.();
    // re-solve as the emission changes, until it is steady
    this.warmTimer = this.sim.every(
      ms(100),
      () => {
        this.circuit.solve();
        const T = this.temperature();
        if ((on && T >= 0.999) || (!on && T <= 0.001)) {
          this.warmTimer?.();
          this.warmTimer = null;
          this.circuit.solve();
        }
      },
      `${this.name} cathode ${on ? 'warms' : 'cools'}`,
    );
    this.circuit.solve();
  }

  /** The law: plate current at plate and grid voltages (from the cathode), A. */
  law(va: number, vg: number): number {
    if (va <= 0) return 0;
    const u = soft(va + this.spec.mu * vg);
    return this.emission() * this.spec.k * Math.pow(u, 1.5) * (1 - Math.exp(-va / PLATE_KNEE));
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const T = this.temperature();
    const ia = this.plateCurrent;
    return {
      tube: this.spec.label,
      heater: this.heaterOn ? `${this.spec.heaterVolts} V × ${this.spec.heaterAmps} A = ${this.heaterWatts.toFixed(1)} W` : 'off',
      cathode: T > 0.995 ? 'hot: giving off electrons' : T < 0.02 ? 'cold: no electrons' : `${this.heaterOn ? 'warming' : 'cooling'}, ${Math.round(this.emission() * 100)}% of its emission`,
      grid: `${this.gridVolts.toFixed(1)} V`,
      plate: `${this.plateVolts.toFixed(0)} V`,
      'plate current': `${(ia * 1000).toFixed(2)} mA`,
      now: this.conducting ? 'conducting: electrons reach the plate' : this.drivingVolts < 0 ? `cut off: the grid turns the electrons back (Va + µ·Vg = ${this.drivingVolts.toFixed(0)} V)` : 'cut off',
      'at the plate': `${this.plateWatts.toFixed(2)} W of heat`,
      'data sheet': `${this.spec.rated.plateVolts} V, ${this.spec.rated.gridVolts} V on the grid: ${this.spec.rated.plateAmps * 1000} mA; µ ${this.spec.mu}`,
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.warmTimer?.();
  }

  // --- the solver's side ------------------------------------------------------------------------------

  /**
   * Re-fit the companion to the law at the solved voltages (one Newton step); flags `settled`.
   * The drive Va + µ·Vg may move at most to double (and 20 V) or half (less 20 V) of where the last
   * fit was made in one step (as circuit simulators limit a junction's voltage), so a guess far off
   * cannot throw the next one further; the grid's diode is judged only once the plate path agrees.
   */
  private relinearize(): void {
    const c = this.circuit;
    const vp = c.voltage(this.plate);
    const vg = c.voltage(this.grid);
    const vk = c.voltage(this.cathode);
    const va = vp - vk;
    const vgk = vg - vk;
    let moved = false;
    // the plate path: the law's current and slope at this point
    const mu = this.spec.mu;
    const e = this.emission();
    let i0 = 0;
    let g = G_MIN;
    let vaLin = va;
    if (va > 0 && e > 0) {
      const raw = va + mu * vgk;
      const up = 2 * Math.max(0, this.uLin) + 20;
      const down = this.uLin > 0 ? this.uLin / 2 - 20 : -Infinity;
      const u = Math.min(up, Math.max(down, raw));
      this.uLin = u;
      // the slope against the plate voltage: with the grid held (a common-cathode stage), or with
      // the plate-to-grid voltage held (a cathode follower, whose cathode carries the grid with it)
      const dudva = this.drive === 'cathode' ? 1 + mu : 1;
      vaLin = Math.max(0.01, va + (u - raw) / dudva);
      const su = soft(u);
      const p = Math.pow(su, 1.5);
      // the plate's knee: as the plate voltage falls to nothing, so does its current (the electrons go to the grid)
      const f = 1 - Math.exp(-vaLin / PLATE_KNEE);
      const df = Math.exp(-vaLin / PLATE_KNEE) / PLATE_KNEE;
      i0 = e * this.spec.k * p * f;
      g = Math.max(G_MIN, e * this.spec.k * (1.5 * Math.sqrt(su) * dsoft(u) * dudva * f + p * df));
    } else this.uLin = va > 0 ? va + mu * vgk : -1;
    const R = Math.max(1, 1 / g - R_SRC);
    const E = i0 / g - vaLin;
    // what the companion passes at the solved point against what the law says: if they agree (and
    // the slope has hardly changed) the circuit and the tube agree, and nothing needs to move
    const passed = (this.src.emf + va) / (this.rs.ohms + R_SRC);
    const want = i0 + g * (va - vaLin);
    const slopeMoved = Math.abs(Math.log(R / this.rs.ohms)) > 1e-3;
    if (Math.abs(passed - want) > 1e-9 + 1e-6 * Math.abs(want) || slopeMoved || vaLin !== va) {
      this.rs.setOhms(R);
      this.src.setVolts(E);
      moved = true;
    }
    // the grid's diode: it conducts only while the grid is positive of the cathode. It opens the
    // moment the grid falls below the cathode (it never passes current backwards); it closes at once
    // when the grid is plainly positive, and near zero only once the plate path agrees, so the two
    // never chase each other
    const gridOn = this.gridPath.ohms < OFF / 2;
    if (gridOn && vgk < -0.02) {
      this.gridPath.setOhms(OFF);
      moved = true;
    } else if (!gridOn && (vgk > 1 || (vgk > 0.02 && !moved))) {
      this.gridPath.setOhms(this.spec.gridOhms);
      moved = true;
    }
    this.settled = !moved;
  }

  /** The drive Va + µ·Vg at the last fit (for limiting the next step). */
  private uLin = 0;
}

export function createTriode(sim: Sim, circuit: Circuit, o: TriodeOptions): Triode {
  return new Triode(sim, circuit, o);
}

// --- the supplies every tube circuit of the period needs --------------------------------------------------

export interface TubeSupplies {
  /** The high-voltage supply for the plates ("B+"). */
  plus: NodeId;
  /** The negative bias supply that holds grids below cut-off. */
  bias: NodeId;
  plusBattery: Battery;
  biasBattery: Battery;
  volts: { plus: number; bias: number };
}

/**
 * B+ and the negative bias, from the circuit's ground. In a laboratory or a computer of the period
 * they came from rectifier power supplies off the mains; here each is a source behind a small
 * resistance. Default +250 V and −150 V (assumed, typical of the period's flip-flop circuits).
 */
export function tubeSupplies(circuit: Circuit, o: { plus?: number; bias?: number; name?: string } = {}): TubeSupplies {
  const plusV = o.plus ?? 250;
  const biasV = o.bias ?? -150;
  const name = o.name ?? 'supply';
  const plus = circuit.node(`${name} B+ (${plusV} V)`);
  const bias = circuit.node(`${name} bias (${biasV} V)`);
  const plusBattery = circuit.battery(`${name} B+`, plus, circuit.gnd, plusV, 5);
  const biasBattery = circuit.battery(`${name} bias`, bias, circuit.gnd, biasV, 5);
  return { plus, bias, plusBattery, biasBattery, volts: { plus: plusV, bias: biasV } };
}

/** '250 V', '−42 V', '0.5 V' */
export function fmtVolts(v: number): string {
  const s = Math.abs(v) >= 10 ? Math.round(v).toString() : v.toFixed(1);
  return `${s.replace('-', '−')} V`;
}
