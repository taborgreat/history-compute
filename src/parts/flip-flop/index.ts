/**
 * The flip-flop (a carried part, spec 1.3): born at D5 (Eccles and Jordan's trigger relay, 1918),
 * the same object in E2's registers and every memory after; D6 and D7 count with it.
 * Its PartSpec is 'flip-flop' in src/parts/registry.ts; the counter's is 'binary-counter' (spec.ts).
 *
 * ─ The rule (model.ts), with the tube part's triodes on the shared circuit solver ───────────────────
 *   const ff = createFlipFlop(sim, { initial: 0, tube: TUBE_6SN7, circuit?, supplies?,
 *                                    flipTime: 1 µs, resolvingTime: 6.5 µs, pulseWidth: 1 µs });
 *   ff.set() · ff.reset() · ff.trigger()      pulses on the sim clock (a trigger is steered to the
 *                                            conducting tube; one within the resolving time is lost)
 *   ff.q (Signal: 1 while tube B conducts) · ff.value · ff.changed · ff.fell (1 → 0: a carry) · ff.pulsed
 *   ff.tubes [A, B] · ff.plates · ff.grids · ff.plateVolts(side) · ff.gridVolts(side)
 *   ff.conductingSide (as solved) · ff.neon(side) (the neon across that plate resistor is lit)
 *   ff.heaterWatts · ff.flips · ff.lost · ff.lastChange · ff.state()
 *   FLIP_FLOP_CIRCUIT (20 kΩ plate loads, 100 kΩ dividers, B+ 250 V, bias −150 V) · FLIP_FLOP_TIMES
 *
 *   const c = createCounter(sim, { bits: 4 })  a scale-of-two chain: each stage falling 1 → 0 triggers
 *   c.pulse() · c.value · c.clear()            the next; counts 0 … 2^bits − 1 and wraps round to 0
 *   c.counted (value, t0, t, wrapped) · c.lastRipple (µs) · c.stages · c.lost · c.heaterWatts
 *
 *   By its rule: createFlipFlop(sim, { solve: false, initial, tube, flipTime, resolvingTime, pulseWidth })
 *     → RuleFlipFlop: the same interface and timings, event for event (value, set, reset, trigger, q,
 *     changed, fell, pulsed, flips, lost, lastChange, times, conductingSide, neon(side), heaterWatts,
 *     state()), with no circuit: for machines that change millions of times or hold hundreds of bits.
 *     It has no tubes or voltages, so the views below need the circuit flip-flop.
 *   Of transistors: createFlipFlop(sim, { face: 'transistor', lamp, initial, … }) → the transistor part's
 *     TransistorFlipFlop (src/parts/transistor/flip-flop.ts, born at E3): one part across technologies.
 *   FlipFlopBit: what all three have (name, q, value, changed, flips, lastChange, set, reset, state, dispose).
 *
 * ─ The look (view.ts) ──────────────────────────────────────────────────────────────────────────────
 *   buildFlipFlopView(stage, ff, { twin: true (one 6SN7) | false (two tubes, as in 1918), scale,
 *                                  neonLabels, terminals, labels })
 *     → { object, tubes, inputs: { set, trigger, reset }, neons, update(), step(dt), setInside(on) }
 *   buildCounterView(stage, counter, { scale, gap }) → { object, stages, input, update(), step(dt), setInside(on) }
 *   A steel chassis, the tube(s), the plate resistors and the crossed coupling resistors, a neon
 *   lamp for each tube. Inside: the electrons in the conducting tube, the currents, the carry.
 *
 * ─ A register of flip-flops (register.ts, register-view.ts; K-7, for E2's core buffer) ───────────────
 *   const reg = new FlipFlopRegister(sim, { bits: 16, times, opened: [0] })   digit i holds bit i; by rule,
 *   reg.clear() · reg.setDigits([0, 3]) · reg.load(word) · reg.value          the `opened` digits as circuits
 *   reg.circuit(i) · reg.powerOff() · reg.powerOn() · reg.changed · reg.pulsed · reg.state()
 *   buildRegisterView(stage, reg, { card, open: { digit, scale, at } }) → a row of plug-in units with neon
 *   lamps, tagged 'flip-flop'; the opened digit drawn by buildFlipFlopView. The memory part's core stack
 *   takes one as its buffer (CoreStack.buffer).
 */
import type { PartSpec } from '../../contracts/part';
import { partSpec } from '../registry';

export * from './model';
export * from './register';
export const spec: PartSpec = partSpec('flip-flop')!;
