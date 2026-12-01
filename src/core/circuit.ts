/**
 * A small DC circuit solver (modified nodal analysis), event-driven on the sim
 * clock. Every electrical station builds its circuits from these components so
 * the current you see in the Inside lens is computed, not drawn.
 *
 * - Node 0 is ground (earth). Telegraph lines used the earth as the return path.
 * - Components: battery (with internal resistance), resistor, coil, lamp, switch.
 * - Whenever a switch or value changes, the circuit re-solves at sim.now and
 *   every component whose current changed fires its `changed` emitter.
 *   Listeners may flip switches in response (relays); the solver loops until stable.
 *
 * Simplification (name it in Then panels that rely on it): steady-state DC.
 * Inductance, capacitance and line charging are not modelled; time delays such
 * as a relay's pull-in time are given by the parts themselves.
 */
import { Emitter } from './emitter';
import type { Sim } from './sim';

export type NodeId = number;

const R_ON = 1e-3; // a closed switch, ohms
const G_MIN = 1e-9; // leak from every node to ground, keeps the matrix solvable
const EPS = 1e-9;

export abstract class Component {
  /** Current in amps, flowing from terminal a to terminal b through the component. */
  current = 0;
  /** Fires with the new current whenever it changes. */
  readonly changed = new Emitter<number>();

  constructor(
    readonly circuit: Circuit,
    readonly name: string,
    readonly a: NodeId,
    readonly b: NodeId,
  ) {}

  /** Voltage across the component, a minus b. */
  get volts(): number {
    return this.circuit.voltage(this.a) - this.circuit.voltage(this.b);
  }

  /** @internal */ abstract stamp(G: number[][], I: number[]): void;
  /** @internal */ abstract computeCurrent(): number;
}

function stampG(G: number[][], a: NodeId, b: NodeId, g: number): void {
  if (a > 0) G[a - 1][a - 1] += g;
  if (b > 0) G[b - 1][b - 1] += g;
  if (a > 0 && b > 0) {
    G[a - 1][b - 1] -= g;
    G[b - 1][a - 1] -= g;
  }
}

function stampI(I: number[], into: NodeId, outOf: NodeId, amps: number): void {
  if (into > 0) I[into - 1] += amps;
  if (outOf > 0) I[outOf - 1] -= amps;
}

export class Resistor extends Component {
  constructor(circuit: Circuit, name: string, a: NodeId, b: NodeId, private _ohms: number) {
    super(circuit, name, a, b);
  }
  get ohms(): number {
    return this._ohms;
  }
  setOhms(ohms: number): void {
    if (ohms === this._ohms) return;
    this._ohms = ohms;
    this.circuit.solve();
  }
  stamp(G: number[][]): void {
    stampG(G, this.a, this.b, 1 / Math.max(this._ohms, 1e-6));
  }
  computeCurrent(): number {
    return this.volts / Math.max(this._ohms, 1e-6);
  }
}

/** A coil is a resistor whose current pulls an armature. Same maths, its own name. */
export class Coil extends Resistor {}

export class Lamp extends Resistor {
  constructor(circuit: Circuit, name: string, a: NodeId, b: NodeId, ohms: number, readonly ratedWatts: number) {
    super(circuit, name, a, b, ohms);
  }
  /** 0..1, by power against the rating. */
  get brightness(): number {
    const p = this.current * this.current * this.ohms;
    return Math.min(1, p / this.ratedWatts);
  }
}

export class Switch extends Component {
  constructor(circuit: Circuit, name: string, a: NodeId, b: NodeId, private _closed: boolean) {
    super(circuit, name, a, b);
  }
  get closed(): boolean {
    return this._closed;
  }
  set(closed: boolean): void {
    if (closed === this._closed) return;
    this._closed = closed;
    this.circuit.solve();
  }
  toggle(): void {
    this.set(!this._closed);
  }
  stamp(G: number[][]): void {
    if (this._closed) stampG(G, this.a, this.b, 1 / R_ON);
  }
  computeCurrent(): number {
    return this._closed ? this.volts / R_ON : 0;
  }
}

/** A battery: an ideal source of `volts` behind an internal resistance. `plus` is a, `minus` is b. */
export class Battery extends Component {
  constructor(
    circuit: Circuit,
    name: string,
    plus: NodeId,
    minus: NodeId,
    private _volts: number,
    readonly rInternal: number,
  ) {
    super(circuit, name, plus, minus);
  }
  get emf(): number {
    return this._volts;
  }
  setVolts(v: number): void {
    if (v === this._volts) return;
    this._volts = v;
    this.circuit.solve();
  }
  stamp(G: number[][], I: number[]): void {
    const g = 1 / this.rInternal;
    stampG(G, this.a, this.b, g);
    stampI(I, this.a, this.b, this._volts * g);
  }
  /** Current delivered out of the + terminal into the external circuit. */
  computeCurrent(): number {
    return (this._volts - this.volts) / this.rInternal;
  }
}

export class Circuit {
  /** Ground (earth). */
  readonly gnd: NodeId = 0;
  /** Fires after every solve. */
  readonly solved = new Emitter<void>();
  /** Number of solves so far (for tests and the Paper lens). */
  solves = 0;

  private names: string[] = ['ground'];
  private comps: Component[] = [];
  private v: number[] = [0];
  private solving = false;
  private dirty = false;

  constructor(
    readonly sim: Sim,
    readonly name = 'circuit',
  ) {}

  node(name?: string): NodeId {
    this.names.push(name ?? `n${this.names.length}`);
    this.v.push(0);
    return this.names.length - 1;
  }

  nodeName(n: NodeId): string {
    return this.names[n] ?? `n${n}`;
  }

  get components(): readonly Component[] {
    return this.comps;
  }

  battery(name: string, plus: NodeId, minus: NodeId, volts: number, rInternal = 0.5): Battery {
    return this.add(new Battery(this, name, plus, minus, volts, rInternal));
  }
  resistor(name: string, a: NodeId, b: NodeId, ohms: number): Resistor {
    return this.add(new Resistor(this, name, a, b, ohms));
  }
  coil(name: string, a: NodeId, b: NodeId, ohms: number): Coil {
    return this.add(new Coil(this, name, a, b, ohms));
  }
  lamp(name: string, a: NodeId, b: NodeId, ohms: number, ratedWatts = 1): Lamp {
    return this.add(new Lamp(this, name, a, b, ohms, ratedWatts));
  }
  switch(name: string, a: NodeId, b: NodeId, closed = false): Switch {
    return this.add(new Switch(this, name, a, b, closed));
  }

  voltage(n: NodeId): number {
    return this.v[n] ?? 0;
  }

  /** Take a component out of the circuit (a wire unplugged from a breadboard) and re-solve. */
  remove(c: Component): void {
    const i = this.comps.indexOf(c);
    if (i < 0) return;
    this.comps.splice(i, 1);
    if (c.current !== 0) {
      c.current = 0;
      c.changed.emit(0);
    }
    this.solve();
  }

  private add<T extends Component>(c: T): T {
    this.comps.push(c);
    this.solve();
    return c;
  }

  /**
   * Add a component of your own: a subclass of `Component` with its own
   * `stamp(G, I)` and `computeCurrent()`. A NONLINEAR device (a tube, a
   * transistor, a diode) can stamp a linear stand-in fitted to the last solved
   * voltages and call `circuit.solve()` again from a `solved` listener until it
   * settles; the solver loops (up to 200 passes) until nothing changes.
   */
  addComponent<T extends Component>(c: T): T {
    return this.add(c);
  }

  /** Re-solve now. Safe to call from inside a `changed` listener: it loops until stable. */
  solve(): void {
    if (this.solving) {
      this.dirty = true;
      return;
    }
    this.solving = true;
    try {
      let guard = 0;
      do {
        this.dirty = false;
        const changed = this.compute();
        for (const c of changed) c.changed.emit(c.current);
        this.solved.emit();
      } while (this.dirty && ++guard < 200);
    } finally {
      this.solving = false;
    }
  }

  private compute(): Component[] {
    this.solves++;
    const n = this.names.length - 1;
    const G: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    const I: number[] = new Array(n).fill(0);
    for (let i = 0; i < n; i++) G[i][i] += G_MIN;
    for (const c of this.comps) c.stamp(G, I);
    const x = solveLinear(G, I);
    this.v = [0, ...x];
    const changed: Component[] = [];
    for (const c of this.comps) {
      const cur = c.computeCurrent();
      if (Math.abs(cur - c.current) > EPS) {
        c.current = cur;
        changed.push(c);
      } else c.current = cur;
    }
    return changed;
  }
}

/** Gaussian elimination with partial pivoting. G is n×n, I is length n. */
export function solveLinear(G: number[][], I: number[]): number[] {
  const n = I.length;
  const A = G.map((row, i) => [...row, I[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-18) continue;
    if (piv !== col) [A[piv], A[col]] = [A[col], A[piv]];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / A[col][col];
      if (f === 0) continue;
      for (let k = col; k <= n; k++) A[r][k] -= f * A[col][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = A[r][n];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = Math.abs(A[r][r]) < 1e-18 ? 0 : s / A[r][r];
  }
  return x;
}
