/**
 * The transistor (born at E3; the switch of every machine after: G2's TX-0,
 * J1's 4004, every chip). Headless, on the shared circuit solver.
 *
 * The rule (the junction transistor, Shockley 1948; the n-p-n sandwich):
 *  1. A thin p-type layer, the BASE, lies between two n-type layers, the
 *     EMITTER and the COLLECTOR. Each boundary is a p-n junction: a one-way
 *     gate for current, open above about 0.6 V forward on silicon (0.2 V on
 *     germanium), shut backward.
 *  2. Push a small current into the base and the emitter junction opens:
 *     electrons pour from the emitter into the base. The base is so thin that
 *     almost all of them cross it and are swept into the collector before they
 *     can meet a hole: a collector current β times the base current (β, the
 *     current gain, 20 to 100 in a switching transistor).
 *  3. No base current: both junctions shut, nothing flows (CUT OFF). Enough
 *     base current that the collector cannot take β times it: the transistor
 *     is fully on with a tenth of a volt across it (SATURATED). Cut off and
 *     saturated are the two positions of the switch.
 *  4. Nothing moves but charge in a crystal: no heater, no vacuum, no armature.
 *
 *   const t = createTransistor(circuit, { collector, base, emitter, spec: TRANSISTOR_2N706 });
 *   t.ic · t.ib · t.vbe · t.vce · t.region · t.watts · t.settled · t.state()
 *
 * How it is solved: the Ebers–Moll model (1954), which holds in every region:
 *   iF = Is·(e^(Vbe/Vt) − 1)   iR = Is·(e^(Vbc/Vt) − 1)
 *   into the collector  iF − iR·(1 + 1/βR)
 *   into the base       iF/βF + iR/βR
 *   out of the emitter  iF·(1 + 1/βF) − iR
 * The circuit solver is linear, so the transistor stands in the circuit as its
 * tangent at the last junction voltages (conductances and current sources
 * between its three terminals) and is re-fitted after every solve until the
 * voltages stop moving: Newton's method, with each junction's step limited as
 * circuit simulators do (SPICE's pnjlim), so an exponential far off cannot
 * throw the next guess further. The currents you see are solved, not drawn.
 *
 * Simplifications (name them in the Then panel of a station that relies on
 * them): direct current only: the junctions' capacitance and the time charge
 * takes to cross the base are left out, so a circuit's switching time is given
 * by the parts that use it (the transistor's own tOn/tOff, a gate's data
 * sheet); no series resistances in the leads, no breakdown, no temperature
 * (the junctions are at 27 °C); the Ebers–Moll constants Is, βF and βR are
 * typical values, not one device's measured ones.
 */
import { Component, type Circuit, type NodeId } from '../../core/circuit';
import type { Unsub } from '../../core/emitter';
import { ns, type Time } from '../../core/time';

export interface TransistorSpec {
  /** '2N706' */
  id: string;
  label: string;
  polarity: 'npn' | 'pnp';
  material: 'silicon' | 'germanium';
  /** Saturation current in the Ebers–Moll law, A. */
  is: number;
  /** Forward and reverse current gain (common emitter). */
  betaF: number;
  betaR: number;
  /** Thermal voltage kT/q at the junction, V (25.85 mV at 27 °C). */
  vt: number;
  /** Switching times for circuits that use it (turning on; turning off, storage and fall), µs; with where they come from. */
  switching?: { on: Time; off: Time; source: string };
  source: string;
}

/**
 * A silicon planar switching transistor of 1960, of the 2N706's class (Fairchild's
 * planar process): turning on in up to 40 ns, off in up to 75 ns (the 2N706's
 * catalogue maxima). Its Ebers–Moll constants are typical values (assumed): β 40,
 * within the 2N706's 20 to 60; Is 10 fA, so 0.71 V on the base gives 10 mA.
 */
export const TRANSISTOR_2N706: TransistorSpec = {
  id: '2N706',
  label: '2N706 silicon planar switching transistor (1960)',
  polarity: 'npn',
  material: 'silicon',
  is: 1e-14,
  betaF: 40,
  betaR: 0.5,
  vt: 0.02585,
  switching: { on: ns(40), off: ns(75), source: '2N706 catalogue maxima: turn-on 40 ns, turn-off 75 ns' },
  source: '2N706: turn-on time 40 ns and turn-off time 75 ns (maxima, as catalogued by Microchip and others); β 20–60 (2N706A). Is, βF and βR here are typical values, assumed.',
};

/**
 * An n-p-n transistor as made on a TTL chip of the 1960s (the SN7400's): the
 * textbook values for analysing the TTL gate, β 50 forward and 0.1 backward
 * (assumed: no data sheet gives a chip transistor's own figures). A gate's timing
 * comes from the gate's data sheet, not from here.
 */
export const TRANSISTOR_TTL: TransistorSpec = {
  id: 'ttl-npn',
  label: 'n-p-n transistor on a TTL chip',
  polarity: 'npn',
  material: 'silicon',
  is: 1e-14,
  betaF: 50,
  betaR: 0.1,
  vt: 0.02585,
  source: 'Typical textbook values for the transistors of a TTL gate (β 50, βR 0.1), assumed.',
};

export const TRANSISTORS = { '2N706': TRANSISTOR_2N706, ttl: TRANSISTOR_TTL } as const;

/** A junction's tiny leak in parallel, S (as simulators add): keeps a shut junction's node from floating. */
const G_LEAK = 1e-12;
/** Newton has converged when no junction moved more than this, V. */
const V_TOL = 1e-6;

/**
 * Limit a junction's step (SPICE's pnjlim): above the critical voltage, a step up
 * of more than 2 Vt is taken along the logarithm instead, so the exponential
 * never overflows and a far guess comes in gently.
 */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    }
    return vt * Math.log(vnew / vt);
  }
  return vnew;
}

function stampG(G: number[][], a: NodeId, b: NodeId, g: number): void {
  if (a > 0) G[a - 1][a - 1] += g;
  if (b > 0) G[b - 1][b - 1] += g;
  if (a > 0 && b > 0) {
    G[a - 1][b - 1] -= g;
    G[b - 1][a - 1] -= g;
  }
}

/** Where a transistor is working: off, the switch open; saturated, the switch closed; active, an amplifier. */
export type TransistorRegion = 'cut off' | 'active' | 'saturated' | 'reverse';

export interface TransistorOptions {
  name?: string;
  spec?: TransistorSpec;
  collector: NodeId;
  base: NodeId;
  emitter: NodeId;
  /** The solver's first guess: 'off' (default) or 'on' (conducting). A flip-flop starts one side each way. */
  initial?: 'off' | 'on';
}

/** An n-p-n (or p-n-p) junction transistor in the circuit: Ebers–Moll, solved by Newton's method. */
export class Transistor extends Component {
  readonly spec: TransistorSpec;
  readonly collector: NodeId;
  readonly base: NodeId;
  readonly emitter: NodeId;
  /** True after a solve in which the junction voltages agreed with the last fit (the circuit and the law agree). */
  settled = true;
  /** Newton passes since the circuit last settled for this transistor (for tests). */
  passes = 0;
  /** The fit: junction voltages (+ for an n-p-n forward), as the polarity sees them. */
  private uLin: number;
  private wLin: number;
  private readonly s: 1 | -1;
  private readonly vcrit: number;
  private readonly off: Unsub;

  constructor(circuit: Circuit, o: TransistorOptions) {
    const spec = o.spec ?? TRANSISTOR_2N706;
    super(circuit, o.name ?? spec.id, o.collector, o.emitter);
    this.spec = spec;
    this.collector = o.collector;
    this.base = o.base;
    this.emitter = o.emitter;
    this.s = spec.polarity === 'npn' ? 1 : -1;
    this.vcrit = spec.vt * Math.log(spec.vt / (Math.SQRT2 * spec.is));
    const on = o.initial === 'on';
    const vOn = spec.vt * Math.log(1e-3 / spec.is); // the base-emitter voltage at 1 mA
    this.uLin = on ? vOn : 0;
    this.wLin = on ? vOn - 0.1 : 0;
    this.off = circuit.solved.on(() => this.relinearize());
  }

  // --- reading ------------------------------------------------------------------------------------------

  private get u(): number {
    return this.s * (this.circuit.voltage(this.base) - this.circuit.voltage(this.emitter));
  }
  private get w(): number {
    return this.s * (this.circuit.voltage(this.base) - this.circuit.voltage(this.collector));
  }
  /** The two junction currents of the fit, evaluated (linearly) at the solved voltages. */
  private junctions(): { iF: number; iR: number } {
    const sp = this.spec;
    const eF = Math.exp(this.uLin / sp.vt);
    const eR = Math.exp(this.wLin / sp.vt);
    const gF = (sp.is / sp.vt) * eF + G_LEAK;
    const gR = (sp.is / sp.vt) * eR + G_LEAK;
    const iF0 = sp.is * (eF - 1) + G_LEAK * this.uLin;
    const iR0 = sp.is * (eR - 1) + G_LEAK * this.wLin;
    return { iF: iF0 + gF * (this.u - this.uLin), iR: iR0 + gR * (this.w - this.wLin) };
  }
  /** Collector current, A (into the collector of an n-p-n; out of a p-n-p's). */
  get ic(): number {
    const { iF, iR } = this.junctions();
    return this.s * (iF - iR * (1 + 1 / this.spec.betaR));
  }
  /** Base current, A. */
  get ib(): number {
    const { iF, iR } = this.junctions();
    return this.s * (iF / this.spec.betaF + iR / this.spec.betaR);
  }
  /** Emitter current, A (out of an n-p-n's emitter). */
  get ie(): number {
    return this.ic + this.ib;
  }
  /** Base-emitter and collector-emitter voltage, V (signed as the polarity sees them). */
  get vbe(): number {
    return this.u;
  }
  get vce(): number {
    return this.u - this.w;
  }
  /** Where it is working now. */
  get region(): TransistorRegion {
    const on = this.spec.material === 'silicon' ? 0.45 : 0.12;
    const fwdE = this.u > on;
    const fwdC = this.w > on;
    if (fwdE && fwdC) return 'saturated';
    if (fwdE) return 'active';
    if (fwdC) return 'reverse';
    return 'cut off';
  }
  /** Conducting: a collector current above 10 µA. */
  get conducting(): boolean {
    return Math.abs(this.ic) > 1e-5;
  }
  /** Heat in the crystal, W: (collector − emitter volts) × collector current + (base − emitter volts) × base current. */
  get watts(): number {
    return Math.max(0, this.s * (this.vce * this.ic + this.vbe * this.ib));
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const ic = this.s * this.ic;
    const ib = this.s * this.ib;
    const r = this.region;
    return {
      transistor: this.spec.label,
      now:
        r === 'cut off'
          ? 'cut off: no base current, both junctions shut, the switch is open'
          : r === 'saturated'
            ? `saturated: the base gives more than the collector can take, the switch is closed (${(this.vce * 1000).toFixed(0)} mV across it)`
            : r === 'active'
              ? `active: the collector carries β = ${this.spec.betaF} times the base current`
              : 'working backwards (collector and emitter swapped)',
      base: `${fmtCurrent(ib)} in, ${this.vbe.toFixed(2)} V above the emitter`,
      collector: `${fmtCurrent(ic)}, ${this.vce.toFixed(2)} V above the emitter`,
      'current gain': ib > 1e-9 && r === 'active' ? `${(ic / ib).toFixed(0)}` : `β ${this.spec.betaF} when active`,
      heat: `${(this.watts * 1000).toFixed(1)} mW`,
      solved: this.settled ? 'yes' : 'still settling',
    };
  }

  dispose(): void {
    this.off();
  }

  // --- the solver's side -----------------------------------------------------------------------------------

  /** @internal Stamp the tangent at the fit: three terminals' conductances and the Norton currents. */
  stamp(G: number[][], I: number[]): void {
    const sp = this.spec;
    const s = this.s;
    const u0 = this.uLin;
    const w0 = this.wLin;
    const eF = Math.exp(u0 / sp.vt);
    const eR = Math.exp(w0 / sp.vt);
    const gF = (sp.is / sp.vt) * eF + G_LEAK;
    const gR = (sp.is / sp.vt) * eR + G_LEAK;
    const iF = sp.is * (eF - 1) + G_LEAK * u0;
    const iR = sp.is * (eR - 1) + G_LEAK * w0;
    const kF = 1 + 1 / sp.betaF;
    const kR = 1 + 1 / sp.betaR;
    // per terminal: f (current in), a = ∂f/∂u, b = ∂f/∂w (u = Vbe, w = Vbc as the polarity sees them)
    const rows: [NodeId, number, number, number][] = [
      [this.base, iF / sp.betaF + iR / sp.betaR, gF / sp.betaF, gR / sp.betaR],
      [this.collector, iF - kR * iR, gF, -kR * gR],
      [this.emitter, -kF * iF + iR, -kF * gF, gR],
    ];
    for (const [x, f, a, b] of rows) {
      if (x <= 0) continue;
      const r = x - 1;
      // ∂F/∂Vb = a + b, ∂F/∂Vc = −b, ∂F/∂Ve = −a
      if (this.base > 0) G[r][this.base - 1] += a + b;
      if (this.collector > 0) G[r][this.collector - 1] -= b;
      if (this.emitter > 0) G[r][this.emitter - 1] -= a;
      I[r] += s * (-f + a * u0 + b * w0);
    }
  }

  /** @internal The collector current at the solved voltages (from the fit: exact once settled). */
  computeCurrent(): number {
    return this.ic;
  }

  private relinearize(): void {
    const u = this.u;
    const w = this.w;
    if (Math.abs(u - this.uLin) <= V_TOL && Math.abs(w - this.wLin) <= V_TOL) {
      this.settled = true;
      this.passes = 0;
      return;
    }
    const vt = this.spec.vt;
    this.uLin = pnjlim(u, this.uLin, vt, this.vcrit);
    this.wLin = pnjlim(w, this.wLin, vt, this.vcrit);
    this.settled = false;
    this.passes++;
    this.circuit.solve(); // inside a solve this only asks for another pass
  }
}

export function createTransistor(circuit: Circuit, o: TransistorOptions): Transistor {
  return circuit.addComponent(new Transistor(circuit, o));
}

// --- the p-n junction alone: a diode ---------------------------------------------------------------------------

export interface DiodeSpec {
  id: string;
  is: number;
  /** Emission coefficient (1 for a junction like a transistor's). */
  n: number;
  vt: number;
}

/** A silicon junction diode as on a TTL chip (the totem pole's level-shifting diode): typical values, assumed. */
export const DIODE_SILICON: DiodeSpec = { id: 'silicon junction', is: 1e-14, n: 1, vt: 0.02585 };

/** A p-n junction alone: current one way (anode to cathode) above about 0.6 V, none the other. */
export class Diode extends Component {
  settled = true;
  private vLin = 0;
  private readonly vcrit: number;
  private readonly off: Unsub;

  constructor(
    circuit: Circuit,
    name: string,
    anode: NodeId,
    cathode: NodeId,
    readonly spec: DiodeSpec = DIODE_SILICON,
  ) {
    super(circuit, name, anode, cathode);
    const nvt = spec.n * spec.vt;
    this.vcrit = nvt * Math.log(nvt / (Math.SQRT2 * spec.is));
    this.off = circuit.solved.on(() => this.relinearize());
  }

  private get nvt(): number {
    return this.spec.n * this.spec.vt;
  }

  stamp(G: number[][], I: number[]): void {
    const e = Math.exp(this.vLin / this.nvt);
    const g = (this.spec.is / this.nvt) * e + G_LEAK;
    const i0 = this.spec.is * (e - 1) + G_LEAK * this.vLin;
    const ieq = i0 - g * this.vLin;
    stampG(G, this.a, this.b, g);
    if (this.a > 0) I[this.a - 1] -= ieq;
    if (this.b > 0) I[this.b - 1] += ieq;
  }

  computeCurrent(): number {
    const e = Math.exp(this.vLin / this.nvt);
    const g = (this.spec.is / this.nvt) * e + G_LEAK;
    const i0 = this.spec.is * (e - 1) + G_LEAK * this.vLin;
    return i0 + g * (this.volts - this.vLin);
  }

  /** Conducting forward: more than 10 µA. */
  get conducting(): boolean {
    return this.current > 1e-5;
  }

  private relinearize(): void {
    const v = this.volts;
    if (Math.abs(v - this.vLin) <= V_TOL) {
      this.settled = true;
      return;
    }
    this.vLin = pnjlim(v, this.vLin, this.nvt, this.vcrit);
    this.settled = false;
    this.circuit.solve();
  }

  dispose(): void {
    this.off();
  }
}

export function createDiode(circuit: Circuit, name: string, anode: NodeId, cathode: NodeId, spec?: DiodeSpec): Diode {
  return circuit.addComponent(new Diode(circuit, name, anode, cathode, spec));
}

// --- formatting ---------------------------------------------------------------------------------------------------

/** '4.8 mA', '350 µA', '12 nA' */
export function fmtCurrent(a: number): string {
  const x = Math.abs(a);
  const sign = a < 0 ? '−' : '';
  if (x >= 1) return `${sign}${x.toFixed(2)} A`;
  if (x >= 1e-3) return `${sign}${(x * 1e3).toFixed(x >= 0.01 ? 1 : 2)} mA`;
  if (x >= 1e-6) return `${sign}${(x * 1e6).toFixed(x >= 1e-5 ? 0 : 1)} µA`;
  if (x >= 1e-9) return `${sign}${(x * 1e9).toFixed(0)} nA`;
  return '0';
}
