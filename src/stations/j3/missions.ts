/**
 * J3's missions. The spec's: "Make the Altair print HELLO on the teletype.
 * The wall: hobbyists only, until machines came ready-made." And a first one
 * to learn the panel: make the lights move. Goals are read from the machine's
 * state: what the Teletype printed, what the lights showed, how bytes got in.
 */
import type { MissionContext, MissionDef } from '../../contracts/mission';
import { formatDuration } from '../../core/time';
import type { J3Model } from './model';

type Ctx = MissionContext<J3Model>;

const hello = (c: Ctx) => c.model.stats().printed.split('\n').some((l) => l.trim() === 'HELLO');

export const helloMission: MissionDef<J3Model> = {
  id: 'hello',
  brief:
    'Make the Altair print HELLO on the Teletype. Toggle a program in by the switches (the Code lens has HELLO’s 29 bytes, in octal), or toggle in the bootstrap loader, read BASIC from the paper tape and type PRINT "HELLO".',
  setup(thread) {
    thread.write('HELLO');
  },
  goals: [{ text: 'A line of the Teletype’s paper says HELLO, printed by the Altair', done: hello }],
  wall: {
    text(c) {
      const s = c.model.stats();
      const how =
        s.helloBy === 'basic'
          ? `You toggled in a loader (${s.deposits} bytes by the switches, ${s.flips} switch flips), read ${s.tapeRows.toLocaleString('en-GB')} rows of tape at ten a second${s.basicLoadUs ? ` (${formatDuration(s.basicLoadUs)})` : ''}, and typed a line of BASIC.`
          : `You set ${s.flips} switches and pressed DEPOSIT ${s.deposits} times.`;
      const t = s.helloAfter !== null ? ` From the first switch to HELLO on the paper: ${formatDuration(s.helloAfter)}.` : '';
      return (
        `${how}${t} That was the Altair: a kit for $397 that you soldered together yourself, with 256 bytes of memory, no keyboard, no screen and no programs, and a Teletype that cost more than the computer. ` +
        `Hobbyists loved it, and almost nobody else could use it. Personal computers for everyone came when machines came ready-made, with a keyboard, a screen and BASIC in ROM from the moment they were switched on (the Apple II, the Commodore PET and the TRS-80, all in 1977).`
      );
    },
    hit: hello,
  },
  next: 'h7',
};

export const lightsMission: MissionDef<J3Model> = {
  id: 'lights',
  brief: 'Make the Altair’s lights move: toggle the light show in by the switches (Code lens: its bytes in octal), then RESET and RUN. The sense switches (A15–A8) slow it down.',
  goals: [
    {
      text: 'The program goes in by the switches (no shortcut)',
      done: (c) => c.model.stats().deposits >= 40 && c.model.stats().shortcutBytes === 0,
    },
    { text: 'The address lights show a light running back and forth', done: (c) => c.model.lightsMoving() },
  ],
  wall: {
    text(c) {
      const s = c.model.stats();
      return `${s.flips} switch flips and ${s.deposits} DEPOSITs for a few dozen bytes, and one switch the wrong way is another instruction. A program bigger than a page went in from paper tape instead, through a loader you toggled in first: next, make it print HELLO.`;
    },
  },
  next: 'j3',
};

export const missions = [helloMission, lightsMission];
