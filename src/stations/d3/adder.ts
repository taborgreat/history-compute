/**
 * The 4-bit relay adder, headless: switches for A and B, a relay for every
 * input bit (A2's relay, the carried part), and in each column a full adder
 * laid on those relays' contacts (the logic part's recipe). Column 0 is a half
 * adder. Each column's carry works a CARRY RELAY whose contacts feed the next
 * column, so the carry ripples from bit to bit at one relay time per bit.
 *
 *   inputs circuit:   battery + ─ switch A_i ─ coil of relay A_i ─ −   (and B_i)
 *   column i circuit: battery + ─ contacts of A_i, B_i (and carry relay C_i) ─┬─ sum lamp S_i ─ −
 *                                                                              └─ coil of carry relay C_{i+1} ─ −
 *                     (column 3's carry lights the fifth lamp instead)
 *
 * Every circuit has its own copy of the same 24-volt battery (named in Then).
 */
import { Circuit, type Lamp, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { buildRelayAdder, TELEPHONE_RELAY, type RelayAdder } from '../../parts/logic/relay-face';
import { createRelay, type Relay } from '../../parts/relay/model';

export const BITS = 4;
export const VOLTS = 24;
/** A 24-volt, 3-watt lamp: 192 Ω hot. */
export const LAMP = { ohms: 192, watts: 3 };

export interface Column {
  i: number;
  circuit: Circuit;
  adder: RelayAdder;
  sumLamp: Lamp;
}

export interface Ripple {
  /** When the inputs last changed. */
  t0: Time;
  /** When each carry relay pulled in or let go after that (null: it did not move). */
  carries: (Time | null)[];
}

function settledRelay(r: Relay): boolean {
  if (r.magnet.flying) return false;
  const i = Math.abs(r.magnet.steady);
  const want = i >= r.magnet.pullIn;
  const hold = i >= r.magnet.dropOut && i < r.magnet.pullIn;
  return r.operated.value === want || hold;
}

export class RippleAdder {
  readonly inputs: Circuit;
  readonly switchesA: Switch[] = [];
  readonly switchesB: Switch[] = [];
  readonly relaysA: Relay[] = [];
  readonly relaysB: Relay[] = [];
  /** Carry relays C1…C3: C_i is worked by column i−1 and feeds column i. */
  readonly carries: Relay[] = [];
  readonly columns: Column[] = [];
  /** The fifth lamp: column 3's carry. */
  readonly carryLamp: Lamp;
  /** Fires when a switch is thrown. */
  readonly thrown = new Emitter<void>();
  ripple: Ripple = { t0: 0, carries: [null, null, null, null] };

  constructor(readonly sim: Sim) {
    const inp = (this.inputs = new Circuit(sim, 'the input switches and relays'));
    const plus = inp.node('+');
    inp.battery('battery', plus, inp.gnd, VOLTS, 0.5);
    const relay = (name: string, circuit: Circuit, node: number) => createRelay(sim, { ...TELEPHONE_RELAY, name, windings: [{ circuit, a: node, b: circuit.gnd }] });
    for (let i = 0; i < BITS; i++) {
      for (const [which, sws, rs] of [
        ['A', this.switchesA, this.relaysA],
        ['B', this.switchesB, this.relaysB],
      ] as const) {
        const n = inp.node(`${which}${i}`);
        sws.push(inp.switch(`switch ${which}${i}`, plus, n, false));
        rs.push(relay(`relay ${which}${i}`, inp, n));
      }
    }
    let carryLamp: Lamp | null = null;
    for (let i = 0; i < BITS; i++) {
      const c = new Circuit(sim, `column ${i}`);
      const p = c.node('+');
      c.battery('battery', p, c.gnd, VOLTS, 0.5);
      const sum = c.node(`sum ${i}`);
      const carry = c.node(`carry out of column ${i}`);
      const sumLamp = c.lamp(`lamp S${i}`, sum, c.gnd, LAMP.ohms, LAMP.watts);
      if (i < BITS - 1) this.carries.push(relay(`carry relay C${i + 1}`, c, carry));
      else carryLamp = c.lamp(`lamp S${BITS} (the last carry)`, carry, c.gnd, LAMP.ohms, LAMP.watts);
      const adder = buildRelayAdder(sim, {
        circuit: c,
        supply: p,
        a: this.relaysA[i],
        b: this.relaysB[i],
        carryIn: i === 0 ? null : this.carries[i - 1],
        sum,
        carry,
        name: i === 0 ? 'column 0 (half adder)' : `column ${i} (full adder)`,
      });
      this.columns.push({ i, circuit: c, adder, sumLamp });
    }
    this.carryLamp = carryLamp!;
    // time the ripple: when each carry relay moves after the inputs change
    this.carries.forEach((r, k) => r.operated.on(() => (this.ripple.carries[k] = this.sim.now)));
    this.columns[BITS - 1].circuit.solved.on(() => {
      const lit = this.carryLamp.brightness > 0.5;
      if (lit !== this.lastCarryLit) {
        this.lastCarryLit = lit;
        this.ripple.carries[BITS - 1] = this.sim.now;
      }
    });
  }

  private lastCarryLit = false;

  /** Set A (or B) to a number 0–15, all its switches at once. */
  set(which: 'A' | 'B', n: number): void {
    const sws = which === 'A' ? this.switchesA : this.switchesB;
    let any = false;
    sws.forEach((s, i) => {
      const v = ((n >> i) & 1) === 1;
      if (s.closed !== v) {
        if (!any) this.startRipple();
        any = true;
        s.set(v);
      }
    });
    if (any) this.thrown.emit();
  }

  /** Throw one switch. */
  setSwitch(which: 'A' | 'B', bit: number, on: boolean): void {
    const s = (which === 'A' ? this.switchesA : this.switchesB)[bit];
    if (!s || s.closed === on) return;
    this.startRipple();
    s.set(on);
    this.thrown.emit();
  }

  private startRipple(): void {
    this.ripple = { t0: this.sim.now, carries: [null, null, null, null] };
  }

  get a(): number {
    return this.switchesA.reduce((s, sw, i) => s + (sw.closed ? 1 << i : 0), 0);
  }
  get b(): number {
    return this.switchesB.reduce((s, sw, i) => s + (sw.closed ? 1 << i : 0), 0);
  }

  /** The five lamps, least significant first: S0…S3 and the last carry. */
  lamps(): boolean[] {
    return [...this.columns.map((c) => c.sumLamp.brightness > 0.5), this.carryLamp.brightness > 0.5];
  }

  /** The number the lamps show. */
  value(): number {
    return this.lamps().reduce((s, on, i) => s + (on ? 1 << i : 0), 0);
  }

  /** Carry relays pulled now (C1…C3), and the last carry lamp. */
  carryStates(): boolean[] {
    return [...this.carries.map((r) => r.operated.value), this.carryLamp.brightness > 0.5];
  }

  get relays(): Relay[] {
    return [...this.relaysA, ...this.relaysB, ...this.carries];
  }

  get settled(): boolean {
    return this.relays.every(settledRelay);
  }

  dispose(): void {
    for (const c of this.columns) c.adder.dispose();
    for (const r of this.relays) r.dispose();
    this.thrown.clear();
  }
}
