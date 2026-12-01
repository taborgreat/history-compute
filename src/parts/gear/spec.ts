/** The gear parts, born at M8 and collected by src/parts/registry.ts. */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec[] = [
  {
    id: 'gear',
    name: 'Digit wheels and the carry',
    bornAt: 'm8',
    showsUpAt: ['c2'],
    carried: false,
    rule: "One wheel per place, with one position per digit; it only turns forward as it counts. When a wheel passes from its top digit back to 0 it must turn the next wheel on by one: the carry. In Pascal's machine a weighted lever, the sautoir, is lifted by pins as the wheel turns from 4 to 9; at 9 to 0 it is released, falls of its own weight, and its pawl kicks the next wheel on one step, so a carry runs through any number of wheels, one after another. Because the wheels turn one way only, subtraction is done by adding the nines' complement. In Babbage's Difference Engine the carriage is warned and successive: a wheel passing from 9 to 0 as it is added to only trips a warning lever; afterwards the carriage sweeps up the column from the units, its carry arms passing the places one after another, and wherever a warning is set the wheel above is turned on one. A carry that turns a 9 to 0 trips that wheel's warning in time for the next arm, so a run of nines is carried in the same sweep. A column gives its number by having its wheels turned back to zero, each figure turning a wheel of the next column on; in the next turn they are restored (Difference Engine No. 2).",
  },
  {
    id: 'stepped-drum',
    name: 'Stepped drum (Leibniz wheel)',
    bornAt: 'm8',
    showsUpAt: [],
    carried: false,
    rule: 'A drum with nine teeth of graded lengths. A small counting gear slides along beside it; set to d, it is met by the d longest teeth in each turn, so one turn of the crank adds d to the result wheel. Turning n times adds n times: multiplication. Shift the carriage one place and turn again for the next digit of the multiplier.',
  },
];
