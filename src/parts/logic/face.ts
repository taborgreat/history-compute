/**
 * A gate at work on the sim, whatever it is made of. Every FACE of a gate (the
 * relay face here; tubes at D5, transistors at E3; the bare symbol) gives the
 * same surface, so a station can swap one for another and check any of them
 * against the rule in gates.ts.
 *
 *   const g = buildSymbolGate(sim, 'AND', { inputs: [a, b] });   // the rule itself, after a nominal delay
 *   g.out.on(({ value }) => …);                                   // the output as this face makes it
 *   g.expected()                                                   // what the rule says it should be now
 */
import type { Signal } from '../../core/signal';
import { boolSignal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { GATES, type GateKind } from './gates';

/** What a gate is made of. D5 adds 'tube', E3 'transistor'; D4's Z1 is 'mechanical' (Zuse's sliding plates). */
export type FaceId = 'symbol' | 'relay' | 'tube' | 'transistor' | 'mechanical';

export interface GateInstance {
  readonly kind: GateKind;
  readonly face: FaceId;
  /** The output as this face makes it, with its own delays (a relay takes milliseconds, a tube microseconds). */
  readonly out: Signal<boolean>;
  /** The inputs as this face sees them now (1 = driven). */
  inputs(): boolean[];
  /** What the rule (gates.ts) says the output should be for the inputs now. */
  expected(): boolean;
  /** Live state for the Inside card. */
  state(): Record<string, string | number | boolean>;
  dispose(): void;
}

export interface SymbolGateOptions {
  inputs: Signal<boolean>[];
  /** Time from an input changing to the output following, µs (default 0: the rule, instantly). */
  delay?: Time;
  name?: string;
}

/** The symbol face: the rule itself, on logic levels, after a nominal delay. No physics. */
export function buildSymbolGate(sim: Sim, kind: GateKind, o: SymbolGateOptions): GateInstance {
  const def = GATES[kind];
  const name = o.name ?? def.name;
  const read = () => o.inputs.map((s) => s.value);
  const out = boolSignal(sim, `${name} out`, def.rule(read()));
  let pending: EventHandle | null = null;
  const offs = o.inputs.map((s) =>
    s.on(() => {
      const v = def.rule(read());
      if (!o.delay) {
        out.set(v);
        return;
      }
      sim.cancel(pending);
      pending = sim.after(o.delay, () => out.set(def.rule(read())), `${name} follows its inputs`);
    }),
  );
  return {
    kind,
    face: 'symbol',
    out,
    inputs: read,
    expected: () => def.rule(read()),
    state: () => ({ gate: def.name, inputs: read().map((x) => (x ? '1' : '0')).join(' '), output: out.value ? '1' : '0', rule: def.says }),
    dispose() {
      for (const off of offs) off();
      sim.cancel(pending);
    },
  };
}
