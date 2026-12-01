/**
 * The type wheel and the tape it prints on (born at A3; Baudot's printer at A4
 * and the Model 33's type cylinder at A7 print the same way).
 *
 *   const letters = new TypeWheel('letters', ['', '.', 'A', 'B', …]);
 *   letters.charAt(ratchet.position);                       // what is at the printing point
 *   const tape = new PrintedTape(sim, 2);                    // two tracks: letters above, figures below
 *   tape.impress([letters.charAt(p), figures.charAt(q)]);  tape.feed();
 */
export * from './model';
export { buildTypeWheelView, buildTapeView, type TypeWheelView, type TypeWheelViewOptions, type TapeView, type TapeViewOptions } from './view';
export { spec } from './spec';
