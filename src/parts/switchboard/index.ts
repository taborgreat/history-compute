/**
 * The manual switchboard (born at B2). Import from here.
 *
 * HEADLESS (model.ts): a common-battery lamp board on the circuit solver.
 *
 *   const board = createSwitchboard(sim, {
 *     lines: [{ number: '12', label: 'you', ohms: 120 }, { number: '15', label: 'your friend', ohms: 150 }],
 *     pairs: 4,                      // cord pairs at the position
 *   });
 *   // put a telephone on each line (src/parts/telephone): its talk terminals in the line's loop,
 *   // its bell in the board's ringing circuit
 *   const l = board.lines[0];
 *   const phone = createTelephoneSet(sim, { name: 'you', talk: { circuit: l.loop, ...l.subscriber }, ring: { circuit: board.ringing, ...l.bell } });
 *   phone.hook.lift();               // the loop closes: line relay pulls in, board.lineLampLit(0) is true
 *   board.plug(0, 'answer', 0);      // cord 1's answering plug into jack 12: cut-off relay, lamp out
 *   board.setListening(0, true);     // the operator is on the line
 *   board.plug(0, 'call', 1);        // the calling plug into jack 15
 *   board.setRinging(0, true);       // ring 15 while held
 *   board.connected(0, 1);           // true once both plugs are in and the ringing key is up
 *   board.supervisoryLit(0, 'call'); // lit while 15's receiver is on the hook
 *   board.changed.on((e) => …);      // plugs, keys and every lamp turning on or off
 *
 * The board carries no voice: a station joins the voices of the lines in a
 * cord (`connected`, the pairs' `listening` keys) in its own model.
 *
 * VIEW (view.ts): buildSwitchboardView — the cabinet with its jack field and
 * lamps, the keyshelf with cord pairs, plugs you can drag into jacks, keys you
 * can throw and hold. Callbacks decide what a drag or a click means.
 */
export * from './model';
export * from './view';
export { spec } from './spec';
