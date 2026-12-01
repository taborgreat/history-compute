/**
 * The optical mouse the Sun workstations used (Mouse Systems; Steven T.
 * Kirsch, "Electro-optical mouse", US patent 4,364,035, filed 15 June 1981,
 * issued 14 December 1982): a variant of the mouse part (born at I3).
 *
 * No ball and no wheels: it slides on a metal pad printed with a grid of
 * lines, one colour running one way and another colour the other, and it
 * shines two lights down on it. Each colour of line is dark to one of the
 * lights and not to the other (Kirsch's European filing: "The preferred
 * colours are red and infra-red"; a 1987 Mouse Systems mouse has "two LEDs
 * (IR and Red)"), so one detector sees only the lines running one way and
 * the other only those running the other. Each counts the lines its light
 * crosses, in pairs of detectors a little apart so that it knows which way
 * it is going: those counts are the mouse's X and Y. Lifted, or turned
 * across the grid, it counts wrong: "orient the mouse perpendicular to one
 * of the long sides of the tablet" (Sun, Windows and Window-Based Tools,
 * 1986). Three buttons.
 *
 * Here it is counted the way the part counts its encoders: so many counts an
 * inch of travel along each axis (each "wheel" below is one detector's
 * channel: its place, the direction it counts in, and a circumference of one
 * inch). How many counts an inch the Sun's mice gave was not found: 100 is
 * assumed; which colour ran which way differs between the patents and
 * surviving pads (blue and black lines are drawn).
 */
import type { MouseVariant } from './model';

/** Counts an inch of travel (assumed: no figure for the 1983–86 Sun mouse was found). */
export const OPTICAL_COUNTS_PER_INCH = 100;

export const MOUSE_SUN_OPTICAL: MouseVariant = {
  id: 'msc-optical-1983',
  name: 'Optical mouse (Mouse Systems, for Sun, 1983)',
  year: 1983,
  wheels: [
    { name: 'X detectors (cross the lines running up the pad)', at: [0, 0.01], rolls: [1, 0], diameter: 0.0254 / Math.PI },
    { name: 'Y detectors (cross the lines running across it)', at: [0, 0.01], rolls: [0, -1], diameter: 0.0254 / Math.PI },
  ],
  transducer: { kind: 'encoder', countsPerTurn: OPTICAL_COUNTS_PER_INCH },
  buttons: 3,
  body: { width: 0.062, length: 0.1, height: 0.034 },
  look: { case: 'mouse-optical', button: 'mouse-button' },
  source: 'Kirsch, US patent 4,364,035 (1982) and EP 0078809; Sun, Windows and Window-Based Tools (1986): the pad and its lines; three buttons; counts an inch assumed',
};

/** The pad it slides on: a sheet of metal printed with the grid (the bench's: about 8 × 9 inches, 25 lines an inch). */
export const OPTICAL_PAD = { width: 0.2, depth: 0.23, linesPerInch: 25 } as const;
