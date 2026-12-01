/**
 * ENIAC's program and digit terminals as one cable board (the plugboard part's
 * PanelLayout), and the switches each unit is set by.
 *
 * On ENIAC every unit's terminals were on the front of its panels; program
 * cables ran from a terminal to a line of a program tray, digit cables (eleven
 * wires: ten digits and the sign) from a terminal to a digit trunk. Here the
 * terminals of the bench's units are gathered on one board on the table, and a
 * cable is a wire from terminal to terminal (two cables on one terminal share
 * the line, as on a tray).
 *
 * Units (Report on the ENIAC, 1946): the initiating unit's Io (the initiating
 * pulse out); the constant transmitter (here two of its constants, J and K, set
 * on switches, each with a program control and one digit output); two steppers
 * of the master programmer; the printer that drives the card punch; four
 * accumulators, each with twelve program controls (1–4 receive only; 5–12
 * also have a repeat switch and an output terminal), five digit inputs α β γ δ ε
 * and two digit outputs A (add) and S (subtract).
 */
import { PanelLayout, type HubGroupDef } from '../../parts/plugboard';

export const ACCUMULATORS = 4;
export const CONTROLS = 12;
export const DIGIT_INPUTS = ['α', 'β', 'γ', 'δ', 'ε'] as const;
export type DigitInput = (typeof DIGIT_INPUTS)[number];
export type Op = DigitInput | 'A' | 'S' | 'AS' | '0';
export const OPS: Op[] = ['α', 'β', 'γ', 'δ', 'ε', 'A', 'S', 'AS', '0'];
export const STEPPERS = ['A', 'B'] as const;
export type StepperId = (typeof STEPPERS)[number];
export const STAGES = 6;

const accGroups = (k: number): HubGroupDef[] => {
  const row = 4 + (k - 1) * 3;
  return [
    { id: `a${k}-pi`, label: `ACCUMULATOR ${k} · PROGRAM IN`, kind: 'entry', count: CONTROLS, at: [0, row], gapEvery: 4, hint: 'a program pulse here starts that program control (1–4 receive only; 5–12 repeat and pulse out)' },
    { id: `a${k}-po`, label: 'PROGRAM OUT', kind: 'exit', count: 8, at: [14, row], gapEvery: 4, labels: ['5', '6', '7', '8', '9', '10', '11', '12'], hint: 'the program pulse out when that control’s repeats are done' },
    { id: `a${k}-di`, label: 'DIGIT IN', kind: 'entry', count: 5, at: [0, row + 1], labels: [...DIGIT_INPUTS], hint: 'a digit trunk in: a number arrives as pulses, ten digits and the sign' },
    { id: `a${k}-do`, label: 'DIGIT OUT', kind: 'exit', count: 2, at: [7, row + 1], labels: ['A', 'S'], hint: 'A sends the number, S its complement (to subtract)' },
  ];
};

/** Why the board refuses a cable from a digit terminal, or from a program terminal, to the other kind. */
const DIGIT_ONLY = 'a digit terminal takes only an eleven-wire digit cable (ten digits and the sign), not a program cable';
const PROGRAM_ONLY = 'a program terminal takes only a program cable (one pulse line), not a digit cable';

export const ENIAC_BOARD = new PanelLayout('ENIAC (the bench’s units)', [
  { id: 'io', label: 'INITIATING · Io', kind: 'exit', count: 1, at: [0, 0], labels: ['Io'], hint: 'the initiating pulse, two addition times after the button' },
  { id: 'ct-pi', label: 'CONSTANT · IN', kind: 'entry', count: 2, at: [4, 0], labels: ['J', 'K'], hint: 'a program pulse here sends constant J (or K) out on the digit output' },
  { id: 'ct-po', label: 'OUT', kind: 'exit', count: 2, at: [7, 0], labels: ['J', 'K'], hint: 'the program pulse out when the constant has been sent' },
  { id: 'ct-do', label: 'DIGITS', kind: 'exit', count: 1, at: [10, 0], labels: ['out'], hint: 'the constant transmitter’s digit output' },
  { id: 'pr-pi', label: 'PRINTER · IN', kind: 'entry', count: 1, at: [14, 0], labels: ['in'], hint: 'punch a card with the printed accumulators' },
  { id: 'pr-po', label: 'OUT', kind: 'exit', count: 1, at: [17, 0], labels: ['out'], hint: 'the program pulse out when the card is punched' },
  ...STEPPERS.flatMap((s, i): HubGroupDef[] => [
    { id: `mp${s}-i`, label: `STEPPER ${s} · IN`, kind: 'entry', count: 1, at: [0, 1.5 + i], labels: ['i'], hint: 'a pulse here comes out of the present stage’s output, and is counted' },
    { id: `mp${s}-di`, label: 'DI', kind: 'entry', count: 1, at: [4, 1.5 + i], labels: ['di'], hint: 'direct input: moves the stepper to its next stage' },
    { id: `mp${s}-cdi`, label: 'CLEAR', kind: 'entry', count: 1, at: [6, 1.5 + i], labels: ['c'], hint: 'clears the stepper back to stage 1' },
    { id: `mp${s}-o`, label: 'STAGE OUT', kind: 'exit', count: STAGES, at: [9, 1.5 + i], hint: 'outputs of stages 1–6' },
  ]),
  ...[1, 2, 3, 4].flatMap(accGroups),
], {
  // a program terminal takes a program cable (one pulse line), a digit terminal an eleven-wire digit cable: one won't plug into the other
  canConnect: (a, b) => isDigitHub(a.id) === isDigitHub(b.id) || (isDigitHub(b.id) ? DIGIT_ONLY : PROGRAM_ONLY),
});

/** Hub ids. */
export const HUB = {
  io: 'io.1',
  ctIn: (c: 'J' | 'K') => `ct-pi.${c === 'J' ? 1 : 2}`,
  ctOut: (c: 'J' | 'K') => `ct-po.${c === 'J' ? 1 : 2}`,
  ctDigits: 'ct-do.1',
  prIn: 'pr-pi.1',
  prOut: 'pr-po.1',
  mpIn: (s: StepperId) => `mp${s}-i.1`,
  mpDi: (s: StepperId) => `mp${s}-di.1`,
  mpClear: (s: StepperId) => `mp${s}-cdi.1`,
  mpOut: (s: StepperId, stage: number) => `mp${s}-o.${stage}`,
  accIn: (k: number, control: number) => `a${k}-pi.${control}`,
  accOut: (k: number, control: number) => `a${k}-po.${control - 4}`,
  accDigitIn: (k: number, input: DigitInput) => `a${k}-di.${DIGIT_INPUTS.indexOf(input) + 1}`,
  accDigitOut: (k: number, out: 'A' | 'S') => `a${k}-do.${out === 'A' ? 1 : 2}`,
};

/** Program hubs (carry program pulses) and digit hubs (carry numbers): a cable joins only its own kind. */
export function isDigitHub(id: string): boolean {
  return /^(a\d-d[io]|ct-do)\./.test(id);
}

// --- switches --------------------------------------------------------------------------------------------------

export interface ControlSwitches {
  op: Op;
  /** Clear-correct: C clears after transmitting, or adds the 1′P in the units when receiving. */
  cc: 'C' | '0';
  /** Repeat 1–9 (controls 5–12 only). */
  repeat: number;
}

export interface ConstantSwitches {
  sign: 'P' | 'M';
  /** Ten digits, units first. */
  digits: number[];
}

export interface StepperSwitches {
  /** Stages in use (1–6): after the last it goes back to stage 1. */
  stages: number;
  /** For each stage, the pulses it passes before the stepper moves on (1–99, set on two decade switches). */
  counts: number[];
}

export interface Switches {
  acc: ControlSwitches[][];
  ct: { J: ConstantSwitches; K: ConstantSwitches };
  mp: Record<StepperId, StepperSwitches>;
  /** Which accumulators the printer punches on each card. */
  printer: boolean[];
}

export function blankSwitches(): Switches {
  return {
    acc: Array.from({ length: ACCUMULATORS }, () => Array.from({ length: CONTROLS }, () => ({ op: '0' as Op, cc: '0' as const, repeat: 1 }))),
    ct: { J: { sign: 'P', digits: new Array(10).fill(0) }, K: { sign: 'P', digits: new Array(10).fill(0) } },
    mp: { A: { stages: 1, counts: new Array(STAGES).fill(1) }, B: { stages: 1, counts: new Array(STAGES).fill(1) } },
    printer: new Array(ACCUMULATORS).fill(false),
  };
}

export function cloneSwitches(s: Switches): Switches {
  return JSON.parse(JSON.stringify(s)) as Switches;
}

/** A constant's switches from a number. */
export function constantOf(n: number): ConstantSwitches {
  const a = Math.abs(Math.trunc(n));
  return { sign: n < 0 ? 'M' : 'P', digits: Array.from({ length: 10 }, (_, i) => Math.floor(a / 10 ** i) % 10) };
}

export function constantValue(c: ConstantSwitches): number {
  const v = c.digits.reduce((s, d, i) => s + d * 10 ** i, 0);
  return c.sign === 'M' ? -v : v;
}

/** Every switch as a path and a value, for comparing two set-ups switch by switch. */
export function switchList(s: Switches): Map<string, string> {
  const m = new Map<string, string>();
  s.acc.forEach((controls, k) =>
    controls.forEach((c, i) => {
      m.set(`acc${k + 1}.${i + 1}.op`, c.op);
      m.set(`acc${k + 1}.${i + 1}.cc`, c.cc);
      if (i >= 4) m.set(`acc${k + 1}.${i + 1}.repeat`, String(c.repeat));
    }),
  );
  for (const k of ['J', 'K'] as const) {
    m.set(`ct.${k}.sign`, s.ct[k].sign);
    s.ct[k].digits.forEach((d, i) => m.set(`ct.${k}.d${i + 1}`, String(d)));
  }
  for (const st of STEPPERS) {
    m.set(`mp.${st}.stages`, String(s.mp[st].stages));
    s.mp[st].counts.forEach((c, i) => {
      m.set(`mp.${st}.${i + 1}.tens`, String(Math.floor(c / 10)));
      m.set(`mp.${st}.${i + 1}.units`, String(c % 10));
    });
  }
  s.printer.forEach((p, k) => m.set(`printer.acc${k + 1}`, p ? 'on' : 'off'));
  return m;
}

/** Set one switch by its path (the inverse of switchList). */
export function setSwitch(s: Switches, path: string, value: string): void {
  const p = path.split('.');
  if (p[0].startsWith('acc')) {
    const k = Number(p[0].slice(3)) - 1;
    const c = s.acc[k][Number(p[1]) - 1];
    if (p[2] === 'op') c.op = value as Op;
    else if (p[2] === 'cc') c.cc = value as 'C' | '0';
    else c.repeat = Number(value);
  } else if (p[0] === 'ct') {
    const c = s.ct[p[1] as 'J' | 'K'];
    if (p[2] === 'sign') c.sign = value as 'P' | 'M';
    else c.digits[Number(p[2].slice(1)) - 1] = Number(value);
  } else if (p[0] === 'mp') {
    const st = s.mp[p[1] as StepperId];
    if (p[2] === 'stages') st.stages = Number(value);
    else {
      const i = Number(p[2]) - 1;
      const c = st.counts[i];
      st.counts[i] = p[3] === 'tens' ? Number(value) * 10 + (c % 10) : Math.floor(c / 10) * 10 + Number(value);
    }
  } else if (p[0] === 'printer') s.printer[Number(p[1].slice(3)) - 1] = value === 'on';
}

/** 'accumulator 2, program control 5: operation' — a switch's name for the job list. */
export function switchName(path: string): string {
  const p = path.split('.');
  if (p[0].startsWith('acc')) return `accumulator ${p[0].slice(3)}, control ${p[1]}: ${p[2] === 'op' ? 'operation' : p[2] === 'cc' ? 'clear-correct' : 'repeat'}`;
  if (p[0] === 'ct') return `constant ${p[1]}: ${p[2] === 'sign' ? 'sign' : `digit ${p[2].slice(1)}`}`;
  if (p[0] === 'mp') return p[2] === 'stages' ? `stepper ${p[1]}: stages` : `stepper ${p[1]}, stage ${p[2]}: ${p[3]}`;
  return `printer: accumulator ${p[1].slice(3)}`;
}
