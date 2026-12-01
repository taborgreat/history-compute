/**
 * Stibitz's "Model K" (November 1937), headless: on his kitchen table, two
 * relays from the Bell Labs scrap pile on a piece of plywood, two strips cut
 * from a tobacco can for the input switches, two dry cells and two flashlight
 * bulbs: a one-digit binary adder. Press a strip and its relay pulls in; the
 * bulbs show the sum in binary (the carry bulb is the 2s digit).
 *
 * The 1937 circuit itself is not recorded in the sources found; this is the
 * two-relay half adder (each relay with a changeover and a front contact),
 * the circuit such an adder needs. The relays' windings and the bulbs' rating
 * are assumed.
 */
import { Circuit, type Lamp, type Switch } from '../../core/circuit';
import { ms } from '../../core/time';
import type { Sim } from '../../core/sim';
import { createBattery, type CellBattery } from '../../parts/battery/model';
import { DRY_CELL } from '../../parts/breadboard/model';
import { buildRelayAdder, type RelayAdder } from '../../parts/logic/relay-face';
import { createRelay, type Relay, type RelayPreset } from '../../parts/relay/model';

/** A telephone relay with a low-resistance winding, to pull in on two dry cells (assumed figures). */
export const MODEL_K_RELAY: RelayPreset = {
  label: 'telephone relay, low-resistance winding, on two dry cells',
  ohms: 12,
  pullIn: 0.08,
  dropOut: 0.048,
  tau: ms(3),
  travel: ms(4.5),
  travelBack: ms(4),
  source: 'assumed: a winding that pulls in on 3 volts with a margin, timed like a general-purpose telephone relay',
};

/** A two-cell flashlight bulb: about 2.4 V, 0.3 A, so about 8 Ω hot (assumed). */
export const FLASHLIGHT_BULB = { ohms: 8, watts: 0.72 };

export class ModelK {
  readonly circuit: Circuit;
  readonly battery: CellBattery;
  readonly strips: [Switch, Switch];
  readonly relays: [Relay, Relay];
  readonly adder: RelayAdder;
  readonly sumBulb: Lamp;
  readonly carryBulb: Lamp;

  constructor(readonly sim: Sim) {
    const c = (this.circuit = new Circuit(sim, 'the Model K'));
    const plus = c.node('+');
    this.battery = createBattery(c, plus, c.gnd, { cells: 2, cell: DRY_CELL, name: 'two dry cells' });
    const strip = (k: number) => {
      const n = c.node(`strip ${k}`);
      return { sw: c.switch(`tobacco-tin strip ${k}`, plus, n, false), n };
    };
    const s1 = strip(1);
    const s2 = strip(2);
    this.strips = [s1.sw, s2.sw];
    this.relays = [
      createRelay(sim, { ...MODEL_K_RELAY, name: 'relay 1', windings: [{ circuit: c, a: s1.n, b: c.gnd }] }),
      createRelay(sim, { ...MODEL_K_RELAY, name: 'relay 2', windings: [{ circuit: c, a: s2.n, b: c.gnd }] }),
    ];
    const sum = c.node('sum bulb');
    const carry = c.node('carry bulb');
    this.sumBulb = c.lamp('sum bulb (1s)', sum, c.gnd, FLASHLIGHT_BULB.ohms, FLASHLIGHT_BULB.watts);
    this.carryBulb = c.lamp('carry bulb (2s)', carry, c.gnd, FLASHLIGHT_BULB.ohms, FLASHLIGHT_BULB.watts);
    this.adder = buildRelayAdder(sim, { circuit: c, supply: plus, a: this.relays[0], b: this.relays[1], carryIn: null, sum, carry, name: 'the Model K' });
  }

  /** Press (or let go of) a tobacco-tin strip. */
  press(k: 0 | 1, down: boolean): void {
    this.strips[k].set(down);
  }

  /** The bulbs, as the binary number they show (carry, sum). */
  value(): number {
    return (this.carryBulb.brightness > 0.5 ? 2 : 0) + (this.sumBulb.brightness > 0.5 ? 1 : 0);
  }

  dispose(): void {
    this.adder.dispose();
    for (const r of this.relays) r.dispose();
  }
}
