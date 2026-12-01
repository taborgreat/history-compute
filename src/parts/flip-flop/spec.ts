/**
 * The counter of flip-flops, for the parts library. (The flip-flop itself is the carried part
 * 'flip-flop' in src/parts/registry.ts.)
 */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'binary-counter',
    name: 'Binary counter (scale of two)',
    bornAt: 'd5',
    showsUpAt: ['d6', 'd7'],
    carried: false,
    rule: 'Flip-flops in a chain. Each pulse turns the first one over; whenever a flip-flop goes from 1 back to 0 it turns the next one over: the carry. So the first changes every pulse, the second every two, the third every four: together they hold the count in binary, 0 to 15 for four of them, and the sixteenth pulse sends every one back to 0. The carry ripples down the chain a change-over time (about a microsecond) a stage.',
  },
];
