/**
 * The telegram's way to your friend's desk: a teleprinter circuit (headless).
 * The far office's operator types the telegram on a teleprinter; each key
 * sends its five-unit combination (ITA2, with a figures or letters shift when
 * the case changes) as a start-stop character on the line (core/serial.ts,
 * 45.45 baud: the 60-words-a-minute teleprinter); the teleprinter at your
 * friend's desk prints each character as it arrives. When a telegram starts
 * coming in after the line has been quiet, the line sends one pulse out: the
 * station wires it to the flip-flop (or not). The teleprinter line is the
 * office part's (src/parts/office); this is D5's operator, its words on the
 * trail, its pace and its line watcher.
 */
import type { Courier } from '../../contracts/thread';
import type { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { TeleprinterLine, type TeleprinterLineOptions } from '../../parts/office';

/** The far operator's pace (assumed): a key every 0.2 s, about 60 words a minute, as fast as the line takes them. */
export const TYPIST = { perKey: ms(200), settle: sec(1.5) };
/** The line has been quiet this long: the next start unit begins a new telegram. */
export const QUIET = sec(1);

export const FAR_TELEPRINTER: TeleprinterLineOptions = {
  typist: TYPIST,
  operator: 'the far operator',
  pronoun: 'his',
  sender: 'the far office’s teleprinter',
  printer: 'the teleprinter at your friend’s desk',
  deliver: 'printed on the roll at your friend’s desk',
  carried: (n) => `${n} five-unit combinations on the line`,
  quietUs: QUIET,
};

export function createLine(sim: Sim, courier: Courier): TeleprinterLine {
  return new TeleprinterLine(sim, courier, FAR_TELEPRINTER);
}
