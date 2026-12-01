/**
 * Circuits to lay on the board: Shannon's first examples, gates from the
 * drawer, exclusive or built gate by gate and then simplified, and the D1
 * routing rule in relays. Each is a netlist of the breadboard's posts.
 */
import { gateWires, type Netlist, type TerminalId } from '../../parts/breadboard';

export type PresetId = 'empty' | 'series' | 'parallel' | 'and' | 'or' | 'not' | 'xor-gates' | 'xor' | 'routing' | 'routing-start';

export interface Preset {
  id: PresetId;
  name: string;
  /** What it shows, in a sentence. */
  about: string;
  netlist: Netlist;
}

const AB = [
  { label: 'A', caption: '' },
  { label: 'B', caption: '' },
  { label: 'C', caption: '' },
];
const feedSwitches: [TerminalId, TerminalId][] = [
  ['plus1', 'S1.in'],
  ['plus1', 'S2.in'],
  ['plus1', 'S3.in'],
];

/** The routing rule's switches and lamps. */
export const ROUTING_SWITCHES = [
  { label: 'L', caption: 'Lyon' },
  { label: 'M', caption: 'Marseille' },
  { label: 'C', caption: 'after closing' },
];
export const ROUTING_LAMPS = ['south line', 'hold till morning', 'other lines'];

/** The relays that follow the three switches, and the lamps returned to the − rail: the start of the routing board. */
const routingInputs: [TerminalId, TerminalId][] = [
  ...feedSwitches,
  ['S1.out', 'R1.coil1'],
  ['R1.coil2', 'minus1'],
  ['S2.out', 'R2.coil1'],
  ['R2.coil2', 'minus2'],
  ['S3.out', 'R3.coil1'],
  ['R3.coil2', 'minus3'],
  ['L1.b', 'minus6'],
  ['L2.b', 'minus6'],
  ['L3.b', 'minus6'],
];

export const PRESETS: Record<PresetId, Preset> = {
  empty: { id: 'empty', name: 'An empty board', about: 'Nothing wired: the battery, the rails, three switches, eight relays and three lamps.', netlist: { wires: [], switches: AB } },
  series: {
    id: 'series',
    name: 'Two switches in series (AND)',
    about: 'The lamp lights only when switch A and switch B are both closed. No relay at all: series is AND.',
    netlist: {
      title: 'two switches in series',
      switches: AB,
      lamps: ['A AND B'],
      wires: [
        ['plus1', 'S1.in'],
        ['S1.out', 'S2.in'],
        ['S2.out', 'L1.a'],
        ['L1.b', 'minus6'],
      ],
    },
  },
  parallel: {
    id: 'parallel',
    name: 'Two switches in parallel (OR)',
    about: 'The lamp lights when either switch is closed: parallel is OR.',
    netlist: {
      title: 'two switches in parallel',
      switches: AB,
      lamps: ['A OR B'],
      wires: [
        ['plus1', 'S1.in'],
        ['plus1', 'S2.in'],
        ['S1.out', 'L1.a'],
        ['S2.out', 'L1.a'],
        ['L1.b', 'minus6'],
      ],
    },
  },
  and: {
    id: 'and',
    name: 'AND from relays',
    about: 'Each switch works a relay; the two relays’ front contacts in series carry the current to the lamp.',
    netlist: {
      title: 'AND from two relays',
      switches: AB,
      lamps: ['A AND B'],
      wires: [...feedSwitches.slice(0, 2), ...gateWires('AND', { relays: ['R1', 'R2'], inputs: ['S1.out', 'S2.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus6']],
    },
  },
  or: {
    id: 'or',
    name: 'OR from relays',
    about: 'Two relays’ front contacts side by side: either one carries the current to the lamp.',
    netlist: {
      title: 'OR from two relays',
      switches: AB,
      lamps: ['A OR B'],
      wires: [...feedSwitches.slice(0, 2), ...gateWires('OR', { relays: ['R1', 'R2'], inputs: ['S1.out', 'S2.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus6']],
    },
  },
  not: {
    id: 'not',
    name: 'NOT from a relay',
    about: 'The relay’s back contact is closed while it rests. Close the switch, the relay pulls, the back contact opens: the lamp goes out.',
    netlist: {
      title: 'NOT from a relay’s back contact',
      switches: AB,
      lamps: ['NOT A'],
      wires: [feedSwitches[0], ...gateWires('NOT', { relays: ['R1'], inputs: ['S1.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus6']],
    },
  },
  'xor-gates': {
    id: 'xor-gates',
    name: 'Exclusive or, gate by gate (8 relays)',
    about: 'A·B′ + A′·B built from the drawer: two NOTs, two ANDs and an OR, each a relay per input, every gate’s output driving the next gate’s relays.',
    netlist: {
      title: 'exclusive or from five gates',
      switches: AB,
      lamps: ['A XOR B'],
      wires: [
        ...feedSwitches.slice(0, 2),
        // NOT A (R1) feeds AND 2's first relay; NOT B (R2) feeds AND 1's second
        ...gateWires('NOT', { relays: ['R1'], inputs: ['S1.out'], output: 'R5.coil1', plus: 'plus2', minus: 'minus2' }),
        ...gateWires('NOT', { relays: ['R2'], inputs: ['S2.out'], output: 'R4.coil1', plus: 'plus2', minus: 'minus2' }),
        // AND 1 = A·B′ (R3, R4) and AND 2 = A′·B (R5, R6) feed the OR's relays (R7, R8)
        ...gateWires('AND', { relays: ['R3', 'R4'], inputs: ['S1.out', 'R4.coil1'], output: 'R7.coil1', plus: 'plus3', minus: 'minus3' }).filter(([a, b]) => !(a === 'R4.coil1' && b === 'R4.coil1')),
        ...gateWires('AND', { relays: ['R5', 'R6'], inputs: ['R5.coil1', 'S2.out'], output: 'R8.coil1', plus: 'plus4', minus: 'minus4' }),
        ...gateWires('OR', { relays: ['R7', 'R8'], inputs: ['R7.coil1', 'R8.coil1'], output: 'L1.a', plus: 'plus5', minus: 'minus5' }),
        ['L1.b', 'minus6'],
      ].filter(([a, b]) => a !== b) as [TerminalId, TerminalId][],
    },
  },
  xor: {
    id: 'xor',
    name: 'Exclusive or, simplified (2 relays)',
    about: 'The same function with two relays’ changeover contacts: the staircase switch. Shannon’s algebra finds it: fewer contacts, fewer relays.',
    netlist: {
      title: 'exclusive or from two changeovers',
      switches: AB,
      lamps: ['A XOR B'],
      wires: [...feedSwitches.slice(0, 2), ...gateWires('XOR', { relays: ['R1', 'R2'], inputs: ['S1.out', 'S2.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus6']],
    },
  },
  routing: {
    id: 'routing',
    name: 'The routing rule',
    about: 'South line if the city is Lyon or Marseille and it is not after closing; held till morning if it is; other lines for every other city. Three relays.',
    netlist: {
      title: 'the routing rule',
      switches: ROUTING_SWITCHES,
      lamps: ROUTING_LAMPS,
      wires: [
        ...routingInputs,
        // L + M: the two relays' front contacts in parallel, to the common of C's relay
        ['plus2', 'R1.1.C'],
        ['plus2', 'R2.1.C'],
        ['R1.1.NO', 'R3.1.C'],
        ['R2.1.NO', 'R3.1.C'],
        // C's changeover: at rest (not after closing) to the south line, pulled to the hold lamp
        ['R3.1.NC', 'L1.a'],
        ['R3.1.NO', 'L2.a'],
        // neither Lyon nor Marseille: the two back contacts in series
        ['plus3', 'R1.2.C'],
        ['R1.2.NC', 'R2.2.C'],
        ['R2.2.NC', 'L3.a'],
      ],
    },
  },
  'routing-start': {
    id: 'routing-start',
    name: 'The routing board, contacts not yet wired',
    about: 'The switches already work three relays (L, M, C) and the lamps go back to the − rail. The logic, the contacts, is yours to wire.',
    netlist: { title: 'the routing board (to wire)', switches: ROUTING_SWITCHES, lamps: ROUTING_LAMPS, wires: routingInputs },
  },
};

export const PRESET_ORDER: PresetId[] = ['series', 'parallel', 'and', 'or', 'not', 'xor-gates', 'xor', 'routing', 'routing-start', 'empty'];
