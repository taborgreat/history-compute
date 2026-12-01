/**
 * The logic part: gates and adders whose behaviour is defined ONCE, with
 * interchangeable faces. Born at D2 (Shannon: relays compute logic) and D3
 * (the relay adder); D1's algebra is its symbolic side.
 *
 * ─ The rule (gates.ts) ─────────────────────────────────────────────────────────
 *   GATES[kind].rule(inputs) → boolean      kind: BUF NOT AND OR NAND NOR XOR XNOR
 *   GATES[kind].expr(['A', 'B']) → Expr      the same rule as an expression
 *   gateTable(kind) · halfAdd · fullAdd · rippleAdd · toBits · fromBits
 *
 * ─ The algebra (expr.ts) ───────────────────────────────────────────────────────
 *   parseExpr("(L + M)·C'") · parseBoole('(x + y)(1 − z)')
 *   truthTable · booleTable · equivalent · simplify (steps naming each law) ·
 *   minimalSop · factor · formatExpr(e, 'modern' | 'words' | 'shannon' | 'boole') ·
 *   development (Boole's expansion over constituents)
 *
 * ─ Faces: one surface, any technology (face.ts) ─────────────────────────────────
 *   interface GateInstance {
 *     kind; face: 'symbol' | 'relay' | 'tube' | 'transistor';
 *     out: Signal<boolean>;      // the output as THIS technology makes it, with its own delays
 *     inputs(); expected();      // what it sees, and what the rule says it should give
 *     state(); dispose();
 *   }
 *   buildSymbolGate(sim, kind, { inputs: Signal<boolean>[], delay })    the rule itself
 *   buildRelayGate(sim, kind, { circuit, supply, inputs: NodeId[], output, preset })
 *       relays from src/parts/relay (the carried part, never a copy), wired by
 *       Shannon's recipe, with real pull-in, drop-out and armature flight.
 *   buildTubeGate(sim, kind, { circuit, supplies, inputs: NodeId[], output, tube })   (D5, tube-face.ts)
 *       triodes from src/parts/tube on a real circuit: inverters (NOR: tubes on one
 *       plate resistor, Rossi's coincidence circuit) and cathode followers (OR), the
 *       rest by De Morgan; logic 1 about 0 V, 0 at −20 V or below; about a microsecond
 *       a stage. tubeRecipe(kind, n) · tubeCount · TUBE_STAGE. Its gates report tubes,
 *       bottles, delay and power (heaters and supplies).
 *   buildMechanicalGate(sim, kind, { inputs: Signal<boolean>[], engagement, phase })   (D4, mechanical-face.ts)
 *       Zuse's sliding plates (the Z1): a control plate's pin couples the cycling actor plate
 *       to the actuated plate, or does not; the output moves in the gate's engagement, a
 *       quarter of the machine's cycle (250 ms on the Berlin reconstruction).
 *   A later station adds a face by returning a GateInstance from its own
 *   builder (E3: buildTransistorGate): the same kind, the same rule, checked
 *   against GATES by the same tests.
 *   buildTransistorGate(sim, kind, { circuit, supply, inputs: NodeId[], output, transistor })   (E3, transistor-face.ts)
 *       junction transistors from src/parts/transistor on a real circuit: the SN7400's TTL NAND
 *       (a multi-emitter input transistor, a phase splitter, a totem pole), every other gate made
 *       of NAND stages; 1 above about 1.4 V; 7 ns falling, 11 ns rising, about 10 mW.
 *       ttlSupply(circuit) · ttlInput(circuit, vcc, name) · transistorRecipe · transistorCount · TTL.
 *
 * ─ The relay face's recipes (relay-face.ts) ──────────────────────────────────────
 *   RELAY_RECIPES[kind], relayRecipe(kind, n), HALF_ADDER_RECIPE, FULL_ADDER_RECIPE:
 *   which contact (front NO / back NC) of which relay joins which two points.
 *   wireRecipe(recipe, relays, circuit, { '+': supply, out }) lays one on relays
 *   you made; buildRelayAdder(sim, { circuit, supply, a, b, carryIn, sum, carry }).
 *   TELEPHONE_RELAY: the relay preset (about 8 ms to pull in, 10 ms to let go), now
 *   kept with the relay part's presets (src/parts/relay/model.ts) and exported here too.
 *
 * ─ Drawing (symbol.ts) ─────────────────────────────────────────────────────────
 *   drawGate(ctx2d, kind, { x, y, size, lit, out }) → pins · drawContact(ctx2d, …)
 */
export * from './expr';
export * from './gates';
export * from './face';
export * from './relay-face';
export * from './tube-face';
export * from './transistor-face';
export * from './mechanical-face';
export * from './symbol';
export { spec } from './spec';
