/**
 * The message desk: keeps the one shared message in step with what happens
 * at the terminals.
 *
 *  - Going out: each character of the message typed on your Model 33 while you
 *    are writing it into a file (EDL's Input mode, or the 1961 INPUT) moves
 *    the message on when it reaches CTSS. A character the Model 33 has no key
 *    for is passed over; a RETURN may stand for a space (the line was broken
 *    there).
 *  - Arriving: the far end's Model 33 prints the message (PRINT MAIL BOX on
 *    your colleague's terminal, or PRINTF on yours in 1961): each character
 *    the typing unit prints is what the far end received.
 */
import type { Courier } from '../../contracts/thread';
import type { Model33 } from '../../systems/terminal';
import { model33Strokes } from '../../systems/timeshare';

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
  private codeFor(ch: string): number | null {
    if (ch === '\n') return 0x0d;
    if (ch === '\t') return 0x20;
    const strokes = model33Strokes(this.tty, ch);
    if (!strokes || !strokes.length) return null;
    const s = strokes[0];
    const key = this.tty.keyboard.key(s.key);
    if (!key) return null;
    const shifts: ('shift' | 'ctrl')[] = [];
    if (s.shift) shifts.push('shift');
    if (s.ctrl) shifts.push('ctrl');
    return this.tty.codeFor(key, shifts);
  }

  /** Pass over characters that can't be typed. */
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

  /** A character from the writer's terminal reached CTSS. True if it moved the message on. */
  typed(code: number): boolean {
    this.skip();
    const ch = this.courier.peek();
    if (ch === null) return false;
    const want = this.codeFor(ch);
    const c = code & 0x7f;
    if (c === 0x0a) return false; // the line feed after a RETURN
    if (want === c || (c === 0x0d && ch === ' ')) {
      this.courier.advance();
      this.skip();
      return true;
    }
    if (c >= 0x21 && c < 0x7f) this.slips++;
    return false;
  }
}
