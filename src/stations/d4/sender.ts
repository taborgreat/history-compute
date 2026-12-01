/**
 * The office's teleprinter (headless): once the day is tallied, the
 * teleprinter operator types your telegram; each key sends its five-unit
 * combination (ITA2, with a figures or letters shift when the case changes)
 * as a start-stop character on the line (core/serial.ts, 45.45 baud: the
 * 60-words-a-minute machine); the far office's teleprinter, off the bench,
 * prints it. The teleprinter line is the office part's (src/parts/office);
 * this is D4's operator, its words on the trail and its pace.
 */
import type { Courier } from '../../contracts/thread';
import type { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { TeleprinterLine, type TeleprinterLineOptions } from '../../parts/office';

export const TYPIST = { perKey: ms(200), settle: sec(2) };

export const OFFICE_TELEPRINTER: TeleprinterLineOptions = {
  typist: TYPIST,
  operator: 'the teleprinter operator',
  pronoun: 'her',
  sender: 'the office teleprinter',
  printer: 'the far office’s teleprinter',
  wire: { label: 'Teleprinter line (your telegram going on)', letters: false },
};

/** The office teleprinter on its line to the far office. */
export type TeleprinterSender = TeleprinterLine;

export function createSender(sim: Sim, courier: Courier): TeleprinterSender {
  return new TeleprinterLine(sim, courier, OFFICE_TELEPRINTER);
}
