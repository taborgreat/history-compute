/**
 * The message desk: keeps the one shared message in step with a Unix
 * machine and its Model 33s (G5's mail and write, G6's letter under SCCS).
 *
 *  - Going out: each character of the message typed on the writer's Model 33
 *    while it is being written into the machine moves the message on when it
 *    reaches the computer. A character the Model 33 has no key for is passed
 *    over; a RETURN may stand for a space (the line was broken there).
 *  - Arriving (the station's part): what the reader's typing unit prints is
 *    what the far end received, in capitals (the Model 33 has no small
 *    letters); lineBytes() says how many bytes a text becomes on the line, to
 *    find it in what was sent.
 */
import type { Courier } from '../../contracts/thread';
import type { Model33 } from '../terminal';
import { model33Strokes } from '../timeshare';

export class MessageDesk {
  /** Characters typed that the message wasn't waiting for. */
  slips = 0;
  /** Characters of the message the Model 33 couldn't type at all. */
  unsendable = '';

  constructor(
    private readonly courier: Courier,
    private readonly tty: Model33,
  ) {}

  /** What the Model 33 sends for a message character: its 7-bit code, or null if it has no key. */
  codeFor(ch: string): number | null {
    if (ch === '\n') return 0x0d;
    if (ch === '\t') return 0x20;
    const strokes = model33Strokes(this.tty, ch);
    if (!strokes.length) return null;
    const s = strokes[0];
    const key = this.tty.keyboard.key(s.key);
    if (!key) return null;
    const shifts: ('shift' | 'ctrl')[] = [];
    if (s.shift) shifts.push('shift');
    if (s.ctrl) shifts.push('ctrl');
    return this.tty.codeFor(key, shifts);
  }

  private skip(): void {
    for (let ch = this.courier.peek(); ch !== null && this.codeFor(ch) === null; ch = this.courier.peek()) {
      this.unsendable += ch;
      this.courier.advance();
    }
  }

  /** The text still to type, as the Model 33 can type it. */
  remainingText(): string {
    this.skip();
    return this.courier.remaining();
  }

  /** A character from the writer's terminal reached the machine. True if it moved the message on. */
  typed(code: number): boolean {
    this.skip();
    const ch = this.courier.peek();
    if (ch === null) return false;
    const want = this.codeFor(ch);
    const c = code & 0x7f;
    if (c === 0x0a) return false;
    if (want === c || (c === 0x0d && ch === ' ')) {
      this.courier.advance();
      this.skip();
      return true;
    }
    if (c >= 0x21 && c < 0x7f) this.slips++;
    return false;
  }
}

/** How many bytes a text becomes on a terminal line in upper-case mode (NEWLINE as RETURN LINE FEED; | { } ~ ` escaped). */
export function lineBytes(text: string, escapes: boolean): number {
  let n = 0;
  for (const ch of text) {
    if (ch === '\n') n += 2;
    else if (escapes && '{}|~`'.includes(ch)) n += 2;
    else n += 1;
  }
  return n;
}
