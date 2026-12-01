/**
 * J1's mission (spec): "On the 8080 (v3), print a message on the teletype.
 * The wall: a chip with nothing around it: it needs memory and a way to load
 * programs." Goals are read from the machine's state: the message program
 * ran on the 8080, and the Teletype printed the message.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { J1Model } from './model';

type Ctx = MissionContext<J1Model>;

const ranOn8080 = (c: Ctx) => c.model.chip === '8080' && c.model.stats().messageRuns > 0;
const printed = (c: Ctx) => {
  const want = (c.message?.text ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  const got = c.model.stats().printed.replace(/\s+/g, ' ').trim();
  return want.length > 0 && got.includes(want);
};

export const printMessageMission: MissionDef<J1Model> = {
  id: 'print-message',
  version: 'v3',
  brief:
    'Make the 8080 print your message on the Teletype. Put the message program in (the Code lens, or “Print the message” on the board), with your message as its data, and start it. Watch how the program and its data get into the chip’s memory.',
  setup(thread) {
    thread.write('HELLO FROM A CHIP');
  },
  goals: [
    { text: 'The 8080 runs the message program', done: ranOn8080 },
    { text: 'The Teletype prints the message', done: (c) => ranOn8080(c) && printed(c) },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      const add = s.lastAdd ? ` (its adding machine adds eight digits in ${formatDuration(s.lastAdd.us)})` : '';
      return (
        `The 8080 ran ${s.instructions.toLocaleString('en-GB')} instructions to print it${add}. ` +
        `But the ${s.programBytes} bytes of program and the ${s.messageLoaded} bytes of message went into its memory from the bench, all at once: the chip itself has no way to get them. ` +
        `No switches, no tape reader, no ROM with your program in it; and the RAM forgets everything when the power goes off. ` +
        `A chip with nothing around it needs memory that keeps a program, and a way to load one: Intel’s UV-erasable EPROM (J2), and a whole machine of switches, lights and a tape reader built around the 8080: the Altair (J3).`
      );
    },
    hit: (c) => ranOn8080(c) && printed(c),
  },
  next: 'j2',
};

export const missions = [printMessageMission];
