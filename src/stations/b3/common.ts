/**
 * What every version of B3 shares: the numbers, the people's pace, and the
 * places on the bench. Sources for each figure are in then.ts.
 */
import { ms, sec, type Time } from '../../core/time';

export type B3Version = 'v1' | 'v2' | 'v3';

/** Your friend's number: two digits in the 100-line exchange (v1, v2); three in the 1,000-line one (v3). */
export const FRIEND: Record<B3Version, string> = { v1: '47', v2: '47', v3: '247' };

/** A line already in use when the bench is set up (someone is talking on it): calling it gives busy. */
export const BUSY_LINE = '23';

/**
 * v3: the trunks from the first selectors' level 2 to the connectors serving
 * the 200 lines. Three are fitted, on the first three contacts of the level;
 * the other seven contacts of the level are not fitted (a selector hunting
 * past them finds no free trunk). Connectors 1 and 2 are held by other callers
 * when the bench is set up; connector 2's caller hangs up after a while.
 */
export const TRUNKS_ON_LEVEL_2 = 3;
export const OTHER_CALLS = [
  { connector: 0, at: '31', endsAfter: null as Time | null },
  { connector: 1, at: '58', endsAfter: sec(45) as Time | null },
];

/** The people's pace (assumed). */
export const PACE = {
  /** A press of a push button, and the gap before the next press (La Porte, 1892). */
  keyDown: ms(110),
  keyUp: ms(160),
  /** Between digit places on the push buttons. */
  keyBetween: ms(700),
  /** Turning the magneto's crank to ring your friend. */
  crank: sec(2),
  /** Hook tapping: a break and a make, about nine taps a second ("approximately ten taps per second"). */
  tapBreak: ms(60),
  tapMake: ms(50),
  /** From lifting the receiver to starting to dial. */
  beforeDialling: ms(900),
  /** Your friend hears the bell and comes to the telephone: from the first ring to lifting the receiver. */
  answerMin: sec(5),
  answerMax: sec(11),
  /** After lifting: "Hello?" and a moment before you start. */
  afterHello: ms(600),
  /** After the last word, before hanging up. */
  beforeHangUp: sec(1.5),
  /** Giving up on a line that does not answer. */
  giveUp: sec(30),
  /** Hearing busy, before hanging up. */
  busyHangUp: sec(3),
} as const;

/* Ringing (20 cycles a second, two seconds on, four off; 75 V assumed) is the telephone part's MACHINE_RINGING. */

/** Each subscriber's line to the exchange: about a mile and a half of copper pair (assumed); No. 16 copper, 19 Ω a mile each wire. */
export const LINE_MILES = 1.5;

/** The phases of your call, for the HUD, the missions and the tests. */
export type CallPhase =
  | 'on hook'
  | 'off hook'
  | 'dialling'
  | 'hunting'
  | 'ringing'
  | 'talking'
  | 'busy'
  | 'no answer'
  | 'waiting';

export function pulsesFor(digit: number): number {
  return digit === 0 ? 10 : digit;
}
