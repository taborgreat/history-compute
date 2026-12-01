/**
 * The telegram's way to your friend's desk (headless): a teleprinter line on
 * the core's start-stop framing (core/serial.ts, 45.45 baud, ITA2, the
 * 60-words-a-minute teleprinter). The far office's operator types; each key
 * sends its five-unit combination (with a letters or figures shift when the
 * case changes); the teleprinter at your friend's desk prints each character
 * as it arrives. When a telegram starts coming in after a quiet line, the
 * line watcher sends one pulse: to whichever flags are wired to it.
 *
 * The teleprinter line is the office part's (src/parts/office, shared with D4,
 * D5 and D7); this is E3's operator, its words on the trail, its pace and its
 * line watcher. Its timing is pinned in teleprinter.test.ts.
 */
import type { Courier } from '../../contracts/thread';
import type { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { TeleprinterLine, type TeleprinterLineOptions } from '../../parts/office';

/** The far operator's pace (assumed): a key every 0.2 s, about 60 words a minute, as fast as the line takes them. */
export const TYPIST = { perKey: ms(200), settle: sec(1.5) };
/** After the line has been quiet this long, the next start unit begins a new telegram (an assumed detector). */
export const QUIET = sec(1);

export const FAR_TELEPRINTER: TeleprinterLineOptions = {
  typist: TYPIST,
  operator: 'the far operator',
  pronoun: 'her',
  sender: 'the far office’s teleprinter',
  printer: 'the teleprinter at your friend’s desk',
  deliver: 'printed on the roll at your friend’s desk',
  carried: (n) => `${n} five-unit combinations on the line`,
  quietUs: QUIET,
};

/** E3's telegram line: the office part's teleprinter line with E3's operator and words. */
export type TelegramLine = TeleprinterLine;

export function createLine(sim: Sim, courier: Courier): TelegramLine {
  return new TeleprinterLine(sim, courier, FAR_TELEPRINTER);
}
