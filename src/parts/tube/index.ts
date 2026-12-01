/**
 * The vacuum tube (triode): born at D5, the switch of D6 Colossus, D7 ENIAC, E1
 * and E2, set beside the transistor at E3. Its PartSpec is 'tube' (spec.ts).
 *
 * ─ The rule (model.ts), on the shared circuit solver ──────────────────────────────
 *   const s = tubeSupplies(circuit, { plus: 250, bias: -150 })      B+ and the negative bias
 *   const t = createTriode(sim, circuit, { plate, grid, cathode, spec: TUBE_6J5,
 *                                         drive: 'grid' | 'cathode', warm, conducting })
 *     drive 'grid' (default): a common-cathode stage (inverter, flip-flop half);
 *     drive 'cathode': a cathode follower (its cathode carries the grid with it).
 *   t.plateCurrent · t.plateVolts · t.gridVolts · t.drivingVolts (Va + µVg: < 0 is cut off)
 *   t.conducting · t.settled (the circuit agrees with the tube's law after the last solve)
 *   t.setHeater(on) · t.temperature() · t.emission()  (an indirectly heated cathode warms in seconds)
 *   t.heaterWatts · t.plateWatts · t.law(va, vg) · t.state()
 *   Presets: TUBE_6J5 (a late-1930s triode: 6.3 V 0.3 A heater; 9 mA at 250 V, −8 V; µ 20),
 *            TUBE_6SN7 (one section of the twin triode in ENIAC's flip-flops: electrically a 6J5).
 *   fmtVolts(v)
 *
 * ─ The look (view.ts) ──────────────────────────────────────────────────────────────────
 *   buildTubeView(stage, triode | [sectionA, sectionB], { scale, cutaway, labels, iRef, electrons })
 *     → TubeView { object, top, update(), step(dt), setInside(on) }
 *   A GT tube on an octal base; inside, the glowing cathode, the grid helix, the plate box
 *   (its front cut away in Inside), and the electrons: out to the plate as the current says,
 *   or turned back by a negative grid into a cloud round the cathode.
 *
 * Gates made of tubes are the logic part's tube face: buildTubeGate (src/parts/logic/tube-face.ts).
 * Two tubes holding each other off are the flip-flop: src/parts/flip-flop.
 */
export * from './model';
export { spec } from './spec';
