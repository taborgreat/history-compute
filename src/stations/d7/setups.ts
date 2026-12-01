/**
 * Set-up sheets: the program, as the programmers drew it up and then plugged
 * and switched it into the machine. Two of them:
 *
 *  SQUARES (the bench's first question, wired when you arrive): a table of
 *  n and n² for n = 1 … 10, by repeated addition: n² is the sum of the first
 *  n odd numbers. No constants needed: accumulator 1 makes its own 1s from the
 *  1′P (a receive with the clear-correct switch at C adds one in the units).
 *     Io → A1 c5 (receive with C: A1 = 1) → stepper A
 *     stepper A, stage 1 (10 times) → A1 c6 (send A), A2 c5 (receive with C: n + 1), A3 c5 (receive α: + the odd number)
 *     A3 c5 out → the printer (punches A2 and A3: n and n²) → A1 c7 (receive with C, twice: + 2) → stepper A
 *     stepper A, stage 2: nothing (the run stops)
 *  A digit cable takes A1's A output to A3's α input.
 *
 *  TRAJECTORY (the mission's question): the height of a shell fired straight
 *  up at 800 feet a second, every second to the top of its climb, without air
 *  resistance. h(t) = 800 t − 16 t², tabulated by differences as the firing
 *  tables were: the first difference starts at 784 and falls by 32 a second,
 *  and each second's height is the last plus the difference. The constant
 *  transmitter gives 784 (J) and −32 (K).
 *     Io → constant J and A1 c5 (receive α: A1 = 784) → stepper A
 *     stepper A, stage 1 (25 times) → A1 c6 (send A), A2 c5 (receive with C: t + 1), A3 c5 (receive α: h + v)
 *     A3 c5 out → the printer (t and h) → constant K and A1 c7 (receive α: v − 32) → stepper A
 *  Digit cables: the constant transmitter to A1's α, A1's A to A3's α.
 */
import type { HubId } from '../../parts/plugboard';
import { blankSwitches, cloneSwitches, constantOf, HUB, isDigitHub, setSwitch, switchList, switchName, type Switches } from './layout';
import { minutes, type Time } from '../../core/time';

export interface SetupSheet {
  id: string;
  name: string;
  question: string;
  wires: [HubId, HubId][];
  switches: Switches;
}

function squaresSheet(rows = 10): SetupSheet {
  const s = blankSwitches();
  s.acc[0][4] = { op: 'α', cc: 'C', repeat: 1 }; // A1 c5: +1
  s.acc[0][5] = { op: 'A', cc: '0', repeat: 1 }; // A1 c6: send
  s.acc[0][6] = { op: 'α', cc: 'C', repeat: 2 }; // A1 c7: +2
  s.acc[1][4] = { op: 'α', cc: 'C', repeat: 1 }; // A2 c5: n + 1
  s.acc[2][4] = { op: 'α', cc: '0', repeat: 1 }; // A3 c5: receive the odd number
  s.mp.A = { stages: 2, counts: [rows, 1, 1, 1, 1, 1] };
  s.printer = [false, true, true, false];
  return {
    id: 'squares',
    name: 'A table of squares',
    question: `n and n² for n = 1 to ${rows}`,
    wires: [
      [HUB.io, HUB.accIn(1, 5)],
      [HUB.accOut(1, 5), HUB.mpIn('A')],
      [HUB.mpOut('A', 1), HUB.accIn(1, 6)],
      [HUB.mpOut('A', 1), HUB.accIn(2, 5)],
      [HUB.mpOut('A', 1), HUB.accIn(3, 5)],
      [HUB.accDigitOut(1, 'A'), HUB.accDigitIn(3, 'α')],
      [HUB.accOut(3, 5), HUB.prIn],
      [HUB.prOut, HUB.accIn(1, 7)],
      [HUB.accOut(1, 7), HUB.mpIn('A')],
    ],
    switches: s,
  };
}

function trajectorySheet(): SetupSheet {
  const s = blankSwitches();
  s.acc[0][4] = { op: 'α', cc: '0', repeat: 1 }; // A1 c5: receive 784
  s.acc[0][5] = { op: 'A', cc: '0', repeat: 1 }; // A1 c6: send v
  s.acc[0][6] = { op: 'α', cc: '0', repeat: 1 }; // A1 c7: receive −32
  s.acc[1][4] = { op: 'α', cc: 'C', repeat: 1 }; // A2 c5: t + 1
  s.acc[2][4] = { op: 'α', cc: '0', repeat: 1 }; // A3 c5: h + v
  s.ct.J = constantOf(784);
  s.ct.K = constantOf(-32);
  s.mp.A = { stages: 2, counts: [25, 1, 1, 1, 1, 1] };
  s.printer = [false, true, true, false];
  return {
    id: 'trajectory',
    name: 'A shell’s climb, second by second',
    question: 'the height of a shell fired straight up at 800 feet a second, each second to the top of its climb',
    wires: [
      [HUB.io, HUB.accIn(1, 5)],
      [HUB.io, HUB.ctIn('J')],
      [HUB.ctDigits, HUB.accDigitIn(1, 'α')],
      [HUB.accOut(1, 5), HUB.mpIn('A')],
      [HUB.mpOut('A', 1), HUB.accIn(1, 6)],
      [HUB.mpOut('A', 1), HUB.accIn(2, 5)],
      [HUB.mpOut('A', 1), HUB.accIn(3, 5)],
      [HUB.accDigitOut(1, 'A'), HUB.accDigitIn(3, 'α')],
      [HUB.accOut(3, 5), HUB.prIn],
      [HUB.prOut, HUB.accIn(1, 7)],
      [HUB.prOut, HUB.ctIn('K')],
      [HUB.accOut(1, 7), HUB.mpIn('A')],
    ],
    switches: s,
  };
}

export const SQUARES = squaresSheet();
export const TRAJECTORY = trajectorySheet();
export const SHEETS = [SQUARES, TRAJECTORY];

/** The table each sheet should punch: [n, value] rows. */
export function expectedTable(id: string): [number, number][] {
  if (id === 'trajectory') return Array.from({ length: 25 }, (_, i) => [i + 1, 800 * (i + 1) - 16 * (i + 1) ** 2]);
  return Array.from({ length: 10 }, (_, i) => [i + 1, (i + 1) ** 2]);
}

// --- the work of setting up -------------------------------------------------------------------------------------

/**
 * How long each job takes one programmer (assumed): a cable is fetched,
 * plugged at both ends, tagged and ticked off on the set-up sheet; a switch is
 * found on its panel, set and ticked off. When the last is done, two of them
 * check the new set-up, stepping it one addition time at a time against their
 * hand-worked sheet: five minutes for each change.
 */
export const JOB_TIME = { cable: minutes(10), switch: minutes(2), check: minutes(5) };
export const PROGRAMMERS = ['Kay McNulty', 'Betty Jennings', 'Betty Snyder', 'Marlyn Wescoff', 'Fran Bilas', 'Ruth Lichterman'];

export type Job =
  | { kind: 'plug' | 'pull'; a: HubId; b: HubId; key: string; what: string; time: Time }
  | { kind: 'switch'; path: string; value: string; key: string; what: string; time: Time };

const wireKey = (a: HubId, b: HubId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The jobs that turn the machine's set-up into the plan's: cables to pull, cables to plug, switches to set. */
export function jobsBetween(plan: { wires: [HubId, HubId][]; switches: Switches }, machine: { wires: [HubId, HubId][]; switches: Switches }, name: (h: HubId) => string): Job[] {
  const want = new Map(plan.wires.map(([a, b]) => [wireKey(a, b), [a, b] as [HubId, HubId]]));
  const have = new Map(machine.wires.map(([a, b]) => [wireKey(a, b), [a, b] as [HubId, HubId]]));
  const jobs: Job[] = [];
  const cable = (a: HubId, b: HubId) => (isDigitHub(a) || isDigitHub(b) ? 'digit cable' : 'program cable');
  for (const [k, [a, b]] of have) if (!want.has(k)) jobs.push({ kind: 'pull', a, b, key: `pull ${k}`, what: `pull the ${cable(a, b)} ${name(a)} → ${name(b)}`, time: JOB_TIME.cable });
  for (const [k, [a, b]] of want) if (!have.has(k)) jobs.push({ kind: 'plug', a, b, key: `plug ${k}`, what: `plug a ${cable(a, b)} ${name(a)} → ${name(b)}`, time: JOB_TIME.cable });
  const ps = switchList(plan.switches);
  const ms = switchList(machine.switches);
  for (const [path, v] of ps) if (ms.get(path) !== v) jobs.push({ kind: 'switch', path, value: v, key: `switch ${path}=${v}`, what: `set ${switchName(path)} to ${v}`, time: JOB_TIME.switch });
  return jobs;
}

export { cloneSwitches, setSwitch };
