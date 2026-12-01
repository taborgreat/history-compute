/**
 * F1 · Front panels and machine code: the DEC PDP-8 (1965) on the
 * stored-program framework (src/systems/cpu/machines/pdp8.ts and its rig),
 * with its Teletype Model 33 ASR (the terminal system), its console built
 * from the front-panel part born here (src/parts/front-panel), and DEC's RIM
 * loader toggled in by hand to read programs from paper tape.
 *
 *   model.ts     the PDP-8, its console, its Teletype and an operator; the message
 *   view.ts      the bench: the table model PDP-8, the Model 33, the operator
 *   code.ts      the Code lens: the console, core, the coding sheet, tapes, the codes
 *   missions.ts  print HI, entering everything by the switches
 */
import { defineStation } from '../../contracts/station';
import { mountF1Code } from './code';
import { missions } from './missions';
import { createF1, type F1Model } from './model';
import { THEN } from './then';
import { buildF1View } from './view';

export default defineStation<F1Model>({
  id: 'f1',
  model: createF1,
  view: buildF1View,
  code: { kind: 'program', mount: (el, ctx, model) => mountF1Code(el, ctx, model) },
  missions,
  tour: [
    { target: 'pdp-8 console', view: 'The console', text: 'The PDP-8’s console. The lamps show the registers bit by bit: the program counter, the memory address and memory buffer, the link and the accumulator; on the right the instruction under way (AND … OPR) and the major state: FETCH, DEFER or EXECUTE.' },
    { target: 'switch register', view: 'The switches and keys', text: 'The switch register: twelve switches, up for 1, in two colours so a word reads as four octal digits. LOAD ADD puts them in the program counter; DEP (you lift it) stores them in core at that address and steps on to the next; EXAM shows a word; START runs from the program counter; STOP stops at the end of the cycle.' },
    { target: 'single step switches', view: 'The switches and keys', text: 'SING STEP and SING INST: with one up, CONT goes a memory cycle, or an instruction, at a time, so you can watch the lamps change.' },
    { target: 'teletype', view: 'The tape reader', text: 'The Teletype Model 33 ASR is the PDP-8’s only input and output: its keyboard and reader are device 03, its printer and punch device 04. Programs came on paper tape: toggle in DEC’s 16-word RIM loader at 7756, put the tape in the reader, START at 7756 and push the reader’s lever to START.' },
    { target: 'pdp-8 logic', view: 'Inside: core and logic', text: 'Inside: the processor is two swinging palets of FLIP CHIP cards under the plexiglass, and 4096 words of core memory in the base. Every step is a 1.5 µs memory cycle.' },
    { text: 'The Code lens has the console, core memory, a coding sheet for each program, the tapes, and the codes. The Paper lens writes one row per instruction (and per key you press).' },
  ],
  speeds: { presets: [0.000001, 0.00001, 0.0001, 0.001, 0.01, 0.1, 1, 10, 60], initial: 1 },
  then: THEN,
});
