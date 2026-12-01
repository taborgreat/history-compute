/**
 * The message desk: keeps the one shared message in step with what YOUR Model
 * 33 puts on the line to the computer. Each character of the message wants
 * the codes the Model 33 sends for it (capitals; a new line is CR and LF; a
 * character with no key on the machine wants nothing and is passed over).
 * When what goes out is the next thing the message wants, the message moves
 * on; another printing character is a slip (it goes out, but the message
 * doesn't move). Spacing and CR/LF the message doesn't ask for pass freely.
 */
import type { Courier } from '../../contracts/thread';
import type { Model33 } from '../../systems/terminal';
import { strokesFor } from '../../systems/terminal';

interface Want {
  /** The seven-bit codes this message character goes out as ([] if it can't be sent). */
  codes: number[];
  /** The message index just past it. */
  end: number;
}

/** The seven-bit codes a Model 33 sends for a character, as its keys make them. */
export function codesFor(tty: Model33, ch: string): number[] {
  const strokes = strokesFor(tty, ch);
  if (!strokes) return [];
  const out: number[] = [];
  for (const s of strokes) {
    const key = tty.keyboard.key(s.key);
    if (!key) continue;
    const shifts: ('shift' | 'ctrl')[] = [];
    if (s.shift) shifts.push('shift');
    if (s.ctrl) shifts.push('ctrl');
    const c = tty.codeFor(key, shifts);
    if (c !== null) out.push(c);
  }
  return out;
}

export class MessageDesk {
  private msgId: string | null = null;
  private wants: Want[] = [];
  private cursor = 0;
  private within = 0;
  /** Printing characters that went out but were not the message's next one. */
  slips = 0;
  /** The message's characters that the Model 33 could not send at all. */
  unsendable = '';

  constructor(
    private readonly courier: Courier,
    private readonly tty: Model33,
  ) {
    this.plan();
  }

  /** What the message still wants sent, as text the Model 33 can type (for an operator or a tape). */
  remainingText(): string {
    this.ensure();
    const m = this.courier.message;
    if (!m) return '';
    return Array.from(m.text).slice(m.sent).join('');
  }

  /** A character went out on the line to the computer. Returns true if it moved the message on. */
  sent(code: number): boolean {
    this.ensure();
    this.skipEmpty();
    const w = this.wants[this.cursor];
    if (!w) return false;
    const c = code & 0x7f;
    if (w.codes[this.within] === c) {
      this.within++;
      if (this.within >= w.codes.length) this.finish();
      return true;
    }
    // spacing, returns and line feeds the message didn't ask for pass freely; a printing character is a slip
    const printing = ((c >> 5) & 1) !== ((c >> 6) & 1) && c !== 0x20;
    if (printing) this.slips++;
    return false;
  }

  private finish(): void {
    const w = this.wants[this.cursor];
    this.cursor++;
    this.within = 0;
    const m = this.courier.message;
    if (m && w.end > m.sent) this.courier.advance(w.end - m.sent);
    this.skipEmpty();
  }

  private plan(): void {
    const m = this.courier.message;
    this.msgId = m?.id ?? null;
    this.wants = [];
    this.cursor = 0;
    this.within = 0;
    this.unsendable = '';
    if (!m) return;
    const rest = Array.from(m.text).slice(m.sent);
    rest.forEach((ch, i) => {
      const codes = codesFor(this.tty, ch);
      if (!codes.length) this.unsendable += ch;
      this.wants.push({ codes, end: m.sent + i + 1 });
    });
  }

  private ensure(): void {
    if ((this.courier.message?.id ?? null) !== this.msgId) this.plan();
  }

  /** Characters that can't be sent are passed over (they never leave the desk). */
  private skipEmpty(): void {
    const m = this.courier.message;
    while (this.cursor < this.wants.length && this.wants[this.cursor].codes.length === 0) {
      const w = this.wants[this.cursor++];
      if (m && w.end > m.sent) this.courier.advance(w.end - m.sent);
    }
  }
}
