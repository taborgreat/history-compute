/**
 * F1's mission (spec: "Make the machine print HI on the teletype, entering
 * everything by switches. The wall: slow and error-prone: it needs names
 * instead of numbers."). Goals are read from the machine's state only: what
 * the Teletype printed, and how every word got into core.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { F1Model } from './model';

type Ctx = MissionContext<F1Model>;

const printedHI = (c: Ctx) => c.model.stats().printed.includes('HI');
const byHand = (c: Ctx) => {
  const s = c.model.stats();
  return s.deposits > 0 && s.tapeWords === 0 && s.shortcutWords === 0;
};

export const printHiMission: MissionDef<F1Model> = {
  id: 'print-hi',
  brief:
    'Make the PDP-8 print HI on its Teletype, entering everything by the switches. Work out each word in octal (the Code lens has the instruction codes and a coding sheet), set it on the switch register, and DEP it; LOAD ADD sets where it goes. The letters go as their Teletype codes: H is 310, I is 311. Then the start address on the switches, LOAD ADD, START.',
  setup(thread) {
    thread.write('HI');
  },
  goals: [
    { text: 'Every word goes in by the switch register (no tape, no shortcut)', done: (c) => byHand(c) && printedHI(c) },
    { text: 'The Teletype prints HI', done: printedHI },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const mins = s.handTime !== null ? formatDuration(s.handTime) : 'some minutes';
      return (
        `You set ${s.flips} switches and lifted DEP ${s.deposits} times to put ${s.deposits - s.redeposits} words into core, ` +
        `${s.redeposits ? `${s.redeposits} of them again to put a mistake right, ` : ''}` +
        `and ${mins} passed from the first switch to the I on the paper, for two letters. ` +
        `Every word was a number you worked out by hand: 1213 means “add the word at 0213”, and one switch the wrong way makes it another instruction, found only by reading the lamps. ` +
        `People wanted to write TAD and TLS and LOOP and let a program work out the numbers: the assembler.`
      );
    },
    hit: (c) => byHand(c) && printedHI(c),
  },
  next: 'f2',
};

export const missions = [printHiMission];
