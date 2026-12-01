/**
 * The question's way to the ENIAC room: a Teletype line from the Ballistic
 * Research Laboratory at Aberdeen, Maryland, to the Moore School in
 * Philadelphia (headless). The operator at Aberdeen types the message; each
 * key sends its five-unit combination (the US Teletype variant of ITA2) as a
 * start-stop character at 45.45 baud (60 words a minute); the machine at the
 * Moore School prints it. The answer goes back the same way.
 *
 * The line is the office part's teleprinter line (src/parts/office, shared
 * with D4, D5 and E3); this is D7's operator, its pace and its words on the
 * trail (the long encode and decode forms keep only their last characters).
 * Its timing is pinned in teleprinter.test.ts.
 */
import type { Courier } from '../../contracts/thread';
import type { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { TeleprinterLine, type TeleprinterLineOptions } from '../../parts/office';

/** The operator at Aberdeen: a key every 0.2 s, as fast as the line takes them (assumed). */
export const TYPIST = { perKey: ms(200), settle: sec(1.5) };

/** The trail keeps the last characters of a long form, after an ellipsis. */
const lastOf = (n: number) => (s: string) => (s.length > n ? `…${s.slice(-n)}` : s);

export const ABERDEEN_TELETYPE: TeleprinterLineOptions = {
  typist: TYPIST,
  operator: 'the operator at Aberdeen',
  pronoun: 'his',
  sender: 'the Teletype at Aberdeen',
  printer: 'the Teletype at the Moore School',
  lineName: 'the Teletype line from Aberdeen',
  carrier: 'the Teletype line, Aberdeen to Philadelphia',
  carried: () => 'five-unit combinations on the line',
  encoded: lastOf(120),
  decoded: lastOf(80),
  code: { variant: 'us-tty' },
};

/** D7's Teletype line: the office part's teleprinter line with D7's operator and words. */
export type TeletypeLine = TeleprinterLine;

export function createTeletype(sim: Sim, courier: Courier): TeletypeLine {
  return new TeleprinterLine(sim, courier, ABERDEEN_TELETYPE);
}
