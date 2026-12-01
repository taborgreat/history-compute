/**
 * A5 · The teleprinter, start-stop and paper tape (1900s–1930s), with v1
 * Murray's code (lockstep), v2 start-stop (Morkrum) and v3 the Teletype
 * Model 15 and Telex. It births paper tape (punch and reader) and start-stop
 * framing as used here, and uses the keyboard and carriage born at A3b and
 * the dial born at B3. See docs/BUILDING.md.
 */
import { defineStation } from '../../contracts/station';
import { mountTeleprinterCode } from './code';
import { missions } from './missions';
import { createTeleprinter, type TeleprinterModel } from './model';
import { THEN } from './then';
import { buildTeleprinterView } from './view';

export default defineStation<TeleprinterModel>({
  id: 'a5',
  model: createTeleprinter,
  view: buildTeleprinterView,
  code: { kind: 'configuration', mount: mountTeleprinterCode },
  missions,
  versions: {
    v1: { glow: ['punch', 'reader', 'far-distributor'] },
    v2: { glow: ['far-selector', 'your-selector'] },
    v3: { glow: ['dial', 'exchange', 'answerback'] },
  },
  tour: [
    { target: 'your teleprinter keyboard', text: 'The keyboard: the typewriter’s QWERTY in three banks. Each key’s lever sets five code bars; the figure on each key prints after FIGS. Type on your own keyboard: the bench shifts for you.' },
    { view: 'Inside: selector and code bars', text: 'Inside: the selector magnet follows the line current. A start unit releases the cam, which turns once, sampling each unit in the middle of its slot; the five code bars slide to the combination and pick the typebar.' },
    { target: 'punch', text: 'The tape punch: switch to LOCAL and what you type is punched as rows of five holes, a hole for every mark. Read it by eye against the code table.' },
    { target: 'reader', text: 'The tape reader: it sends the tape exactly as if it were typed, at the line’s full speed.' },
    { target: 'dial', text: 'Telex (v3): press CALL, dial the far firm’s number, and the exchange joins your line to theirs. Their machine starts and prints with no one there.', versions: ['v3'] },
    { view: 'The far office', text: 'The far machine prints everything on the line. At night no one is there; the paper waits on the roll.' },
  ],
  speeds: { presets: [0.05, 0.25, 1, 10, 60, 600, 3600], initial: 1 },
  then: THEN,
});
