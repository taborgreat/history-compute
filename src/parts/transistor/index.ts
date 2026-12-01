/**
 * The transistor (born at E3; the switch of G2's TX-0, J1's 4004 and every
 * chip since) and the integrated circuit. PartSpecs 'transistor' and
 * 'integrated-circuit' (spec.ts).
 *
 * ─ The rule (model.ts), on the shared circuit solver ─────────────────────────────────────────────
 *   const t = createTransistor(circuit, { collector, base, emitter, spec: TRANSISTOR_2N706, initial: 'off' | 'on' })
 *     the Ebers–Moll law (n-p-n or p-n-p), stamped as its tangent and re-fitted after every solve
 *     until the junction voltages stop moving (Newton's method, steps limited as SPICE's pnjlim).
 *   t.ic · t.ib · t.ie · t.vbe · t.vce · t.region ('cut off' | 'active' | 'saturated' | 'reverse')
 *   t.conducting · t.watts · t.settled · t.state()
 *   createDiode(circuit, name, anode, cathode) · pnjlim · fmtCurrent
 *   Presets: TRANSISTOR_2N706 (a 1960 silicon planar switching transistor: on in 40 ns, off in 75 ns),
 *            TRANSISTOR_TTL (the n-p-n of a TTL chip: β 50, βR 0.1, textbook values).
 *
 * ─ The flip-flop of transistors (flip-flop.ts) ──────────────────────────────────────────────────────
 *   const ff = createTransistorFlipFlop(sim, { lamp: true, initial: 0 })   Eccles and Jordan's pair
 *   with transistors (the carried part 'flip-flop'; the tube version is src/parts/flip-flop):
 *   ff.set() · ff.reset() · ff.q · ff.value · ff.changed · ff.lampOn · ff.power() · ff.parts() · ff.state()
 *
 * Gates made of transistors are the logic part's transistor face: buildTransistorGate
 * (src/parts/logic/transistor-face.ts), the SN7400's TTL NAND.
 *
 * ─ The look (view.ts) ──────────────────────────────────────────────────────────────────────────────
 *   buildTransistorCan(stage, t, { scale })          a TO-18 can on three leads
 *   buildTransistorSection(stage, t, { width })      the planar n-p-n cut open, the electrons crossing
 *   buildDipChip(stage, { pins: 14, label })         a chip in its plastic package; Inside, the die
 *   buildPointContactTransistor(scale)               a model of the first transistor (1947)
 *   drawTtlDie(ctx, W, H, gates) · drawTtlGate(ctx, W, H, levels)   the zoom: the die, one gate
 */
export * from './model';
export * from './flip-flop';
export { spec } from './spec';
