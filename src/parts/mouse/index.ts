/**
 * The mouse (born at I3; its PartSpec 'mouse' is in spec.ts). One part, more
 * variants to come: the 1968 SRI mouse (wheels on potentiometers read by an
 * A/D converter) now; the Alto's (I4) and later mice as further MouseVariants
 * (an `encoder` transducer: counts, no end stops; a ball turning the two
 * wheels instead of the table, which only changes `wheels[].at`).
 *
 *   import { createMouse, MOUSE_SRI_1968 } from '../../parts/mouse';
 *   import { buildMouseView } from '../../parts/mouse/view';
 *   const mouse = createMouse(sim, MOUSE_SRI_1968, [0.4, 0.2]);  // its place on the table (x, z), m
 *   mouse.move(0.01, -0.01);        // table frame: 1 cm right, 1 cm away from you: both wheels turn
 *   mouse.turn(0.2);                // turned in place: the wheels turn too
 *   mouse.setLifted(true);          // lifted: moves turn nothing
 *   mouse.read()                    // { x, y }: the A/D codes (or encoder counts) the computer reads
 *   mouse.wheels[0].angle, .slid, .skidded, .atStop; mouse.voltage(0); mouse.press(2, true)
 *   mouse.xOut / yOut / buttonSignals  — signals for the Wire lens
 *   const view = buildMouseView(stage, mouse);  stage.root.add(view.object);  view.update() each frame
 */
export * from './model';
export { spec } from './spec';
// I5's optical mouse on its line-grid pad (Mouse Systems, for Sun); its view is './optical-view'
export * from './optical';
