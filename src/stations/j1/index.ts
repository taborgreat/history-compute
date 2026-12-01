/**
 * J1 · The microprocessor: the Intel 4004 (1971), 8008 (1972) and 8080 (1974),
 * each on the stored-program framework (src/systems/cpu/machines: i4004,
 * i8008, i8080, with their assemblers), on one bench board with keys, a
 * display and a Teletype Model 33.
 *
 *   board.ts     the board: the chip, the key matrix, the display latches, the Teletype's line
 *   programs.ts  the bench's own programs: an adding machine and a message printer for each chip
 *   model.ts     the station: versions, the message, the add's timing, Wire and Paper
 *   view.ts      the bench in 3D (and the 4004's die, the bench's floorplan); code.ts the Code lens
 */
import { defineStation } from '../../contracts/station';
import { mountJ1Code } from './code';
import { missions } from './missions';
import { createJ1, type J1Model } from './model';
import { THEN } from './then';
import { buildJ1View } from './view';

export default defineStation<J1Model>({
  id: 'j1',
  model: createJ1,
  view: buildJ1View,
  code: { kind: 'program', mount: (el, ctx, model) => mountJ1Code(el, ctx, model) },
  missions,
  versions: {
    v1: { glow: ['cpu-4004', 'memory-chips', 'die'] },
    v2: { glow: ['cpu-8008', 'memory-chips'] },
    v3: { glow: ['cpu-8080', 'memory-chips', 'uart'] },
  },
  tour: [
    { target: 'cpu-4004', view: 'The board', text: 'The 4004: a whole processor on one chip, in a 16-pin package. Beside it, two 4001 ROMs hold the program (256 bytes each, made to order) and three 4002 RAMs hold the numbers: four registers of sixteen 4-bit characters each.', versions: ['v1'] },
    { target: 'die', view: 'The 4004’s die', text: 'Its die, enlarged sixty times (the bench’s own floorplan of what each part does). In the Inside lens, slow the clock to 10 µs/s and watch the blocks light up: A1 A2 A3 send the address out, M1 M2 bring the instruction in, X1 X2 X3 do it.', versions: ['v1'] },
    { target: 'cpu-8008', view: 'The board', text: 'The 8008: eight bits, but slow: 20 µs for its simplest instruction, against the 4004’s 10.8. It has no decimal adjust, so the adding machine corrects each digit by hand.', versions: ['v2'] },
    { target: 'cpu-8080', view: 'The board', text: 'The 8080: 2 MHz, 2 µs for its simplest instruction, and a UART beside it for the Teletype. It is the chip the Altair was built around (J3).', versions: ['v3'] },
    { target: 'keys-and-display', view: 'The keys and display', text: 'The adding machine: type a number, +, another, =. The program scans the keys a column at a time, adds in decimal, and writes each digit to its latch on the display.' },
    { target: 'teletype', view: 'The Teletype’s paper', text: 'The Teletype prints the message when the message program runs (“Print the message”). On the 4004 and 8008 the program times every unit of the line itself.' },
    { target: 'memory bytes', view: 'The memory, byte by byte', text: 'The program in memory, a byte at each address (the byte, carried from the System/360). The highlighted bytes are the instruction under way.' },
    { text: 'The Code lens has the program in the chip’s own assembly language: change it and put it in. The Paper lens writes one row per instruction when the clock runs slowly.' },
  ],
  speeds: { presets: [0.000001, 0.00001, 0.0001, 0.001, 0.01, 0.1, 1, 10], initial: 1 },
  then: THEN,
});
