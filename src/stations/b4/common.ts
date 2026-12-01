/**
 * What the B4 office is made of: ten subscribers on the ten verticals of one
 * crossbar switch, ten junctors on its ten rows, two registers, one marker.
 * Figures that are assumed say so; sources are in then.ts.
 */
import { ms, sec, type Time } from '../../core/time';

export interface Subscriber {
  /** The vertical the line is wired to. */
  vertical: number;
  /** The directory number. Numbers and verticals are not in step: the marker's translator joins them. */
  number: string;
  who: string;
}

/** The ten lines. You are on vertical 0; your friend on vertical 6. */
export const SUBSCRIBERS: Subscriber[] = [
  { vertical: 0, number: '21', who: 'you' },
  { vertical: 1, number: '35', who: 'the grocer' },
  { vertical: 2, number: '62', who: 'Dr. Hale' },
  { vertical: 3, number: '18', who: 'the Moores' },
  { vertical: 4, number: '90', who: 'the hardware store' },
  { vertical: 5, number: '53', who: 'the school' },
  { vertical: 6, number: '47', who: 'your friend' },
  { vertical: 7, number: '74', who: 'the Brennans' },
  { vertical: 8, number: '26', who: 'the garage' },
  { vertical: 9, number: '89', who: 'the Kellys' },
];

export const YOU = 0;
export const FRIEND = 6;

/** Registers (senders): 2 to begin with (the Code lens changes it). The marker: one. */
export const REGISTERS = 2;

/**
 * The marker's steps and how long each takes (ASSUMED relay times; the whole
 * comes to about a quarter of a second, "considerably less than one second":
 * Scudder and Reynolds 1939). Steps that work magnets wait for the magnets.
 */
export const MARKER_STEPS: { id: MarkerStep; label: string; time: Time }[] = [
  { id: 'seize', label: 'connects to the register', time: ms(30) },
  { id: 'read', label: 'reads the two digits off its relays', time: ms(20) },
  { id: 'translate', label: 'translates the number to a vertical', time: ms(20) },
  { id: 'test', label: 'tests the called line', time: ms(20) },
  { id: 'path', label: 'finds a free row (a free junctor)', time: ms(30) },
  { id: 'select', label: 'operates the row’s select magnet', time: ms(5) },
  { id: 'hold', label: 'operates the two hold magnets', time: ms(5) },
  { id: 'unselect', label: 'lets the select magnet go', time: ms(5) },
  { id: 'check', label: 'checks the crosspoints are closed', time: ms(20) },
  { id: 'handover', label: 'hands the call to the junctor, frees the register', time: ms(20) },
  { id: 'release', label: 'lets go', time: ms(20) },
];

export type MarkerStep = 'seize' | 'read' | 'translate' | 'test' | 'path' | 'select' | 'hold' | 'unselect' | 'check' | 'handover' | 'release';

/** The register finder: from a line's relay pulling in to a free register bridged on (dial tone), ASSUMED. */
export const FIND_REGISTER: Time = ms(80);

/* Ringing (20 cycles a second, two seconds on and four off; 75 V assumed) is the telephone part's MACHINE_RINGING. */

/** Each line: about a mile and a half of copper (assumed); No. 16 copper, 19 Ω a mile each wire. */
export const LINE_OHMS = 2 * 1.5 * 19;

/** The people's pace (assumed). */
export const PACE = {
  beforeDialling: ms(900),
  answerMin: sec(3),
  answerMax: sec(9),
  afterHello: ms(600),
  beforeHangUp: sec(1.5),
  busyHangUp: sec(2.5),
  giveUp: sec(30),
  /** Rush hour: each of the eight others calls, talks a while, and calls again. */
  talkMin: sec(20),
  talkMax: sec(75),
  betweenCallsMin: sec(10),
  betweenCallsMax: sec(45),
  firstCallWithin: sec(40),
} as const;

export type LineState = 'idle' | 'waiting for dial tone' | 'dial tone' | 'dialling' | 'waiting for the marker' | 'ringing' | 'ringing them' | 'talking' | 'busy tone';
