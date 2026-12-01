/**
 * One gate, three faces (headless): the same gate built at once from relays
 * (A2's relay, the logic part's relay recipe, 24 V), from triodes (the logic
 * part's tube face, B+ 250 V, bias −150 V) and as the bare rule (the symbol
 * face), all fed by the same two switches. Throw a switch and the three
 * outputs follow, each in its own time: the relays in milliseconds, the tubes
 * in about a microsecond, the rule at once.
 */
import { Circuit, type Lamp, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { buildRelayGate, buildSymbolGate, buildTubeGate, GATES, type GateInstance, type GateKind, type RelayGate, type TubeGate } from '../../parts/logic';
import { TELEPHONE_RELAY } from '../../parts/relay/model';
import { tubeSupplies, type TubeSupplies } from '../../parts/tube/model';

export type FaceName = 'relay' | 'tube' | 'symbol';
export const FACES: FaceName[] = ['relay', 'tube', 'symbol'];
export const FACE_KINDS: GateKind[] = ['NOT', 'AND', 'OR', 'NAND', 'NOR', 'XOR'];

export class FaceBench {
  kind: GateKind = 'NAND';
  /** Which face the bench shows (all three are always built and working). */
  shown: FaceName = 'tube';
  /** The two switches, A and B. */
  readonly inputs: [Signal<boolean>, Signal<boolean>];
  /** Each face's output, steady across rebuilding the gate (for the Wire lens). */
  readonly outs: Record<FaceName, Signal<boolean>>;
  /** When the switches last moved, and when each face's output followed. */
  lastThrow: Time | null = null;
  followed: Record<FaceName, Time | null> = { relay: null, tube: null, symbol: null };
  readonly changed = new Emitter<void>();
  relay!: RelayGate;
  tube!: TubeGate;
  symbol!: GateInstance;
  relayCircuit!: Circuit;
  tubeCircuit!: Circuit;
  supplies!: TubeSupplies;
  relayLamp!: Lamp;
  private relaySwitches: Switch[] = [];
  private tubeSwitches: Switch[] = [];
  private offs: (() => void)[] = [];

  constructor(readonly sim: Sim) {
    this.inputs = [boolSignal(sim, 'switch A'), boolSignal(sim, 'switch B')];
    this.outs = { relay: boolSignal(sim, 'relays: output'), tube: boolSignal(sim, 'tubes: output'), symbol: boolSignal(sim, 'symbol: output') };
    this.build();
  }

  get arity(): number {
    return GATES[this.kind].arity;
  }

  setKind(kind: GateKind): void {
    if (kind === this.kind) return;
    this.teardown();
    this.kind = kind;
    this.build();
    this.changed.emit();
  }

  /** Show the gate as relays, tubes or the symbol. */
  setShown(face: FaceName): void {
    if (face === this.shown) return;
    this.shown = face;
    this.changed.emit();
  }

  /** Throw switch i (A = 0, B = 1). */
  setInput(i: 0 | 1, v: boolean): void {
    if (i >= this.arity || this.inputs[i].value === v) return;
    this.lastThrow = this.sim.now;
    this.followed = { relay: null, tube: null, symbol: null };
    this.inputs[i].set(v);
    this.relaySwitches[i]?.set(v);
    this.tubeSwitches[i]?.set(v);
    this.changed.emit();
  }

  /** What the rule says the output is now. */
  get expected(): boolean {
    return GATES[this.kind].rule(this.inputs.slice(0, this.arity).map((s) => s.value));
  }

  private build(): void {
    const sim = this.sim;
    const n = this.arity;
    // relays on 24 V, a 24 V 3 W lamp on the output
    const rc = (this.relayCircuit = new Circuit(sim, 'the gate, in relays'));
    const plus = rc.node('+24 V');
    rc.battery('battery', plus, rc.gnd, 24, 0.5);
    const rIns = Array.from({ length: n }, (_, i) => rc.node(`input ${'AB'[i]}`));
    this.relaySwitches = rIns.map((nd, i) => rc.switch(`switch ${'AB'[i]}`, plus, nd, this.inputs[i].value));
    const rOut = rc.node('output');
    this.relayLamp = rc.lamp('output lamp', rOut, rc.gnd, 192, 3);
    this.relay = buildRelayGate(sim, this.kind, { circuit: rc, supply: plus, inputs: rIns, output: rOut, preset: TELEPHONE_RELAY, name: `${GATES[this.kind].name} of relays` });
    // triodes: B+ and bias; a switch holds an input at 0 V (1), open it falls to the bias (0)
    const tc = (this.tubeCircuit = new Circuit(sim, 'the gate, in tubes'));
    const s = (this.supplies = tubeSupplies(tc));
    const tIns = Array.from({ length: n }, (_, i) => {
      const nd = tc.node(`input ${'AB'[i]}`);
      tc.resistor(`input ${'AB'[i]} pull-down`, nd, s.bias, 470_000);
      return nd;
    });
    this.tubeSwitches = tIns.map((nd, i) => tc.switch(`switch ${'AB'[i]}`, tc.gnd, nd, this.inputs[i].value));
    const tOut = tc.node('output');
    this.tube = buildTubeGate(sim, this.kind, { circuit: tc, supplies: s, inputs: tIns, output: tOut, name: `${GATES[this.kind].name} of tubes` });
    this.symbol = buildSymbolGate(sim, this.kind, { inputs: this.inputs.slice(0, n), name: `${GATES[this.kind].name} (the rule)` });
    // mirror each face's output onto the steady signals, timing when each followed the switches
    const follow = (face: FaceName, g: GateInstance) => {
      this.outs[face].set(g.out.value);
      this.offs.push(
        g.out.on((ch) => {
          this.outs[face].set(ch.value);
          if (this.lastThrow !== null && this.followed[face] === null) this.followed[face] = this.sim.now - this.lastThrow;
          this.changed.emit();
        }),
      );
    };
    follow('relay', this.relay);
    follow('tube', this.tube);
    follow('symbol', this.symbol);
  }

  private teardown(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.relay.dispose();
    this.tube.dispose();
    this.symbol.dispose();
  }

  /** Size, power and speed of the three faces, for the Code lens and the Then panel. */
  compare(): Record<FaceName, { parts: string; power: string; time: string }> {
    const tp = this.tube.power();
    const relayWatts = this.relay.relays.reduce((s, r) => s + r.coils.reduce((q, c) => q + c.current * c.current * c.ohms, 0), 0) + this.relayLamp.current * this.relayLamp.current * this.relayLamp.ohms;
    return {
      relay: { parts: `${this.relay.relays.length} relays, ${this.relay.network.contacts.length} contacts`, power: `${relayWatts.toFixed(1)} W now (coils and lamp, only while they are fed)`, time: 'about 8 ms to pull in, 10 ms to let go' },
      tube: { parts: `${this.tube.tubes.length} triodes in ${this.tube.bottles} bottle${this.tube.bottles > 1 ? 's' : ''}`, power: `${tp.heaters.toFixed(1)} W of heaters always, ${tp.circuit.toFixed(1)} W from the supplies now`, time: `about ${this.tube.delay.toFixed(1)} µs` },
      symbol: { parts: 'none: the rule itself', power: '—', time: 'at once' },
    };
  }

  dispose(): void {
    this.teardown();
    this.changed.clear();
  }
}
