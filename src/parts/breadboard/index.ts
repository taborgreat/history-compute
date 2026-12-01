/**
 * The relay breadboard (born at D2): a battery's + and − rails, input switches,
 * relays (A2's relay, the carried part) with two changeover contact sets each,
 * and lamps, on binding posts you join with wires. Reusable wherever relays are
 * wired by hand.
 *
 *   model.ts     createBreadboard(sim, { switches, relays, lamps }) · connect / disconnect / load(netlist) / setSwitch
 *   analysis.ts  readBoard(board): every lamp and coil as an expression of the switches (Shannon's reading)
 *   gates.ts     gateWires(kind, { relays, inputs, output, plus, minus }): the gate drawer (the logic part's recipes as wires)
 *   view.ts      buildBreadboardView(stage, board): drag post to post to wire, click a wire to remove it, 1 2 3 throw switches
 */
export * from './model';
export * from './analysis';
export * from './gates';
export { spec } from './spec';
