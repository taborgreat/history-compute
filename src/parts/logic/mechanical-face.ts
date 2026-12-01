/**
 * The MECHANICAL face of the gates: Konrad Zuse's sliding plates, as in the Z1
 * (1936–38), after Raúl Rojas's reading of its blueprints (2014).
 *
 * Zuse's "mechanical relay", the elementary gate: three thin steel plates in
 * layers, joined by a vertical pin. The ACTOR plate is driven back and forth
 * by the machine's cycle. The CONTROL plate is a bit: it stands at 0 or 1, and
 * carries the pin with it. With the pin in one place the actor's opening
 * catches it and pushes the ACTUATED plate along (the bit is passed on, turned
 * through 90 degrees); in the other the opening slides past and the actuated
 * plate stays put. A gate drawn closed at 0 is a negation. Two control pins in
 * the path in series make AND; two actors pushing one actuated plate make OR.
 * Zuse drew them as relay contacts, and the rules are Shannon's: the same
 * recipes as the relay face.
 *
 * The Z1's cycle had four "engagements", the plates moving in turn in four
 * directions; each layer of gates acts in one engagement, so a signal passes
 * through four layers of logic a cycle. Zuse aimed for 4 cycles a second; the
 * Berlin reconstruction runs at about 1.
 *
 *   const g = buildMechanicalGate(sim, 'AND', { inputs: [a, b], engagement: ms(250) });
 *   g.out · g.actor.at() · g.actuated.at() · g.pins()    // the plates, for the view
 *
 * Simplification: a gate's output plate takes the rule's position during its
 * engagement and holds it until the next cycle's (a sampled, clocked switch);
 * the plates' friction, springs and the stress that made the Z1 unreliable are
 * not modelled.
 */
import { Motion } from '../../core/motion';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { GateInstance } from './face';
import { GATES, type GateKind } from './gates';

export interface MechanicalGateOptions {
  inputs: Signal<boolean>[];
  /** One engagement, a quarter of the machine's cycle, µs (the reconstruction: 250 ms). */
  engagement: Time;
  /** Which engagement of the cycle this gate's layer acts in, 0 … 3 (default 0). */
  phase?: number;
  name?: string;
}

export interface MechanicalGate extends GateInstance {
  /** The actor plate: 0 home … 1 driven across, once a cycle in its engagement. */
  readonly actor: Motion;
  /** The actuated (output) plate: 0 or 1, moving during the engagement. */
  readonly actuated: Motion;
  /** The control pins' positions (the inputs as the plates hold them). */
  pins(): boolean[];
  readonly cycle: Time;
}

export function buildMechanicalGate(sim: Sim, kind: GateKind, o: MechanicalGateOptions): MechanicalGate {
  const def = GATES[kind];
  const name = o.name ?? `${def.name} (plates)`;
  const E = o.engagement;
  const cycle = 4 * E;
  const phase = ((o.phase ?? 0) % 4) * E;
  const read = () => o.inputs.map((s) => s.value);
  const out = boolSignal(sim, `${name} out`, def.rule(read()));
  const actor = new Motion(sim, 0);
  const actuated = new Motion(sim, out.value ? 1 : 0);
  // the cycle: in this gate's engagement the actor goes across (carrying the actuated plate if the
  // pins couple it) and comes back in the next. The bench turns the cycle only when a control
  // plate has moved, so a machine standing still has no events.
  let timer: EventHandle | null = null;
  const t0 = sim.now;
  const nextEngagement = () => {
    const k = Math.ceil((sim.now - t0 - phase) / cycle);
    return t0 + phase + Math.max(0, k) * cycle;
  };
  const engage = () => {
    timer = null;
    const v = def.rule(read());
    actor.go(1, E, 'inOut');
    if (v !== out.value) actuated.go(v ? 1 : 0, E, 'inOut');
    sim.after(E, () => {
      out.set(v);
      actor.go(0, E, 'inOut');
      // a control plate moved while this engagement ran: take it on the next cycle
      if (def.rule(read()) !== out.value && !timer) timer = sim.at(nextEngagement(), engage, `${name}: the actor plate moves`);
    }, `${name}: the actuated plate is across`);
  };
  const offs = o.inputs.map((s) =>
    s.on(() => {
      if (!timer) timer = sim.at(nextEngagement(), engage, `${name}: the actor plate moves`);
    }),
  );
  return {
    kind,
    face: 'mechanical',
    out,
    actor,
    actuated,
    cycle,
    pins: read,
    inputs: read,
    expected: () => def.rule(read()),
    state: () => ({
      gate: `${def.name}, of sliding plates`,
      rule: def.says,
      'control plates': read().map((x) => (x ? '1' : '0')).join(' '),
      'actuated plate': out.value ? '1: pushed across' : '0: at home',
      cycle: `${(cycle / 1e6).toFixed(2)} s, four engagements of ${(E / 1e3).toFixed(0)} ms`,
    }),
    dispose() {
      sim.cancel(timer);
      for (const off of offs) off();
    },
  };
}
