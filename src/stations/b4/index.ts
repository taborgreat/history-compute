/**
 * B4 · The crossbar switch (1938 onward): a 10 × 10 grid, two registers and a
 * marker. See docs/BUILDING.md.
 *
 *   common.ts   the ten subscribers, the marker's steps, the people's pace
 *   office.ts   the crossbar, the lines, registers, marker and junctors, on the shared parts
 *   voice.ts    the message as a voice
 *   model.ts    the people (you, your friend, the town at rush hour), the lenses, the message
 *   view.ts, code.ts, missions.ts, then.ts
 * Births src/parts/crossbar/ (the crossbar switch).
 */
import { defineStation } from '../../contracts/station';
import { mountCode } from './code';
import { missions } from './missions';
import { createCrossbarModel, type CrossbarModel } from './model';
import { THEN } from './then';
import { buildB4View } from './view';

export default defineStation<CrossbarModel>({
  id: 'b4',
  model: createCrossbarModel,
  view: buildB4View,
  code: { kind: 'configuration', mount: (el, ctx, model) => mountCode(el, ctx, model) },
  missions,
  tour: [
    { target: 'crossbar', view: 'The crossbar switch', text: 'The crossbar switch: ten vertical units, one for each subscriber’s line, crossed by five horizontal bars that rock up or down to choose one of ten rows. Each row is a path, with its own junctor. A call closes two crosspoints on one free row.' },
    { target: 'registers', view: 'The registers and the marker', text: 'The registers: lift a receiver and one is bridged onto the line (dial tone). Its pulsing relay follows your dial, and it stores each digit on relays, two of five.' },
    { target: 'marker', view: 'The registers and the marker', text: 'The marker, the relay “brain”: when a register has the number, the marker translates it to a vertical, tests the line, finds a free row, works one select magnet and two hold magnets, and lets go, in about a quarter of a second. Then it is free for the next call.' },
    { target: 'your-telephone', view: 'Your telephone', text: 'Your telephone: lift the receiver (click it), wait for dial tone, and dial 47 (click the holes). Watch the Wire lens: the register busy for seconds, the marker for a blink.' },
    { text: 'Start rush hour (top left) and the eight others call one another. Each call stands on its own row of the grid; the registers and the marker are shared by all and held only while deciding. The Code lens shows the marker’s translator: rewire a number and see.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 4, 20], initial: 1 },
  then: THEN,
});
